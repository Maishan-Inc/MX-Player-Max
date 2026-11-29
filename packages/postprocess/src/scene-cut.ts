import type { AiSceneCutDiagnostics } from '@mx-player-max/types'
import type { PipelineFrame, TemporalStage } from './types'

export interface SceneCutDetector {
  detect(a: PipelineFrame, b: PipelineFrame, epoch: number): Promise<boolean>
  reset?(epoch: number): void
  close(): void
  readonly resourceBytes?: number
  readonly samplingBackend?: 'gpu' | 'planar' | 'mixed'
  readonly cpuReadbackBytes?: number
  readonly planarFallbacks?: number
}

interface Decision {
  readonly first: VideoFrame | GPUTexture
  readonly second: VideoFrame | GPUTexture
  readonly firstTimestamp: number
  readonly secondTimestamp: number
  readonly epoch: number
  readonly cut: Promise<boolean>
  counted: boolean
}

export class SceneCutProtectedStage implements TemporalStage {
  readonly id: string
  readonly lookaheadFrames: number
  readonly #inner: TemporalStage
  readonly #detector: SceneCutDetector
  readonly #now: () => number
  #decision: Decision | null = null
  #epoch = -1
  #closed = false
  #detectedPairs = 0
  #heldSynthesisRequests = 0
  #sampledPairs = 0
  #samples: number[] = []

  constructor(inner: TemporalStage, detector: SceneCutDetector, now: () => number = () => performance.now()) {
    this.id = inner.id
    this.lookaheadFrames = inner.lookaheadFrames ?? 1
    this.#inner = inner
    this.#detector = detector
    this.#now = now
  }
  get sceneCutDiagnostics(): AiSceneCutDiagnostics {
    const sorted = [...this.#samples].sort((a, b) => a - b)
    return { mode: 'conservative', detectedPairs: this.#detectedPairs, heldSynthesisRequests: this.#heldSynthesisRequests,
      sampledPairs: this.#sampledPairs, detectionP50Ms: sorted[Math.floor(sorted.length * .5)] ?? 0, detectionP95Ms: sorted[Math.floor(sorted.length * .95)] ?? 0,
      ...(this.#detector.samplingBackend === undefined ? {} : { samplingBackend: this.#detector.samplingBackend }),
      ...(this.#detector.cpuReadbackBytes === undefined ? {} : { cpuReadbackBytes: this.#detector.cpuReadbackBytes }),
      ...(this.#detector.planarFallbacks === undefined ? {} : { planarFallbacks: this.#detector.planarFallbacks }) }
  }
  reset(epoch: number): void {
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) throw new Error('Invalid scene-cut reset epoch')
    this.#epoch = epoch
    this.#decision = null
    this.#detector.reset?.(epoch)
    this.#inner.reset?.(epoch)
  }
  async synthesize(a: PipelineFrame, b: PipelineFrame, phase: number, epoch: number): Promise<PipelineFrame> {
    this.#prepareSynthesis(phase, epoch)
    if (phase === 0) return a
    if (phase === 1) return b
    const decision = this.#pairDecision(a, b, epoch)
    const cut = await decision.cut
    if (this.#closed) throw new Error('Scene-cut stage is closed')
    if (this.#epoch !== epoch) throw new Error('Scene detection belongs to an old epoch')
    if (cut) {
      if (!decision.counted) { decision.counted = true; this.#detectedPairs++ }
      this.#heldSynthesisRequests++
      return a
    }
    return this.#inner.synthesize(a, b, phase, epoch)
  }
  preparePair(a: PipelineFrame, b: PipelineFrame, epoch: number): void {
    this.#prepareSynthesis(0, epoch)
    // Keep any failure on the cached promise for the eventual synthesis request,
    // while an endpoint-only/EOS pair cannot create an unhandled rejection.
    void this.#pairDecision(a, b, epoch).cut.catch(() => {})
  }
  #pairDecision(a: PipelineFrame, b: PipelineFrame, epoch: number): Decision {
    const first = a.location === 'cpu' ? a.frame : a.texture
    const second = b.location === 'cpu' ? b.frame : b.texture
    let decision = this.#decision
    if (!decision || decision.first !== first || decision.second !== second || decision.firstTimestamp !== a.timestamp || decision.secondTimestamp !== b.timestamp || decision.epoch !== epoch) {
      const started = this.#now()
      decision = { first, second, firstTimestamp: a.timestamp, secondTimestamp: b.timestamp, epoch, counted: false,
        cut: this.#detector.detect(a, b, epoch).then(cut => {
          if (!this.#closed && this.#epoch === epoch) {
            this.#samples.push(this.#now() - started)
            if (this.#samples.length > 240) this.#samples.shift()
            this.#sampledPairs++
          }
          return cut
        }),
      }
      this.#decision = decision
    }
    return decision
  }
  async synthesizeForCalibration(a: PipelineFrame, b: PipelineFrame, phase: number, epoch: number): Promise<PipelineFrame> {
    this.#prepareSynthesis(phase, epoch)
    if (phase === 0) return a
    if (phase === 1) return b
    return (this.#inner.synthesizeForCalibration ?? this.#inner.synthesize).call(this.#inner, a, b, phase, epoch)
  }
  #prepareSynthesis(phase: number, epoch: number): void {
    if (this.#closed) throw new Error('Scene-cut stage is closed')
    if (!Number.isFinite(phase) || phase < 0 || phase > 1 || !Number.isSafeInteger(epoch) || epoch < 0) throw new Error('Invalid scene-cut request')
    if (epoch < this.#epoch) throw new Error('Scene detection belongs to an old epoch')
    if (epoch > this.#epoch) this.reset(epoch)
  }
  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.#decision = null
    this.#inner.close()
    this.#detector.close()
  }
}

/** Metrics for a fixed sparse grid; inference still uses the full source size. */
export interface SceneCutStructure {
  /** Pearson correlation over a central 24x14 grid, maximized over +/-4x2 shifts. */
  readonly maximumLuminanceCorrelation: number | null
  /** Mean half-range of signed RGB deltas; achromatic brightness changes approach zero. */
  readonly chromaticDelta: number
  /** A flat achromatic endpoint is ambiguous with a flash/fade or a cut to blank. */
  readonly flatAchromaticEndpoint: boolean
}

export interface SceneCutMetrics {
  readonly meanAbsoluteRgb: number
  readonly changedFraction: number
  readonly chromaHistogramDistance: number
  readonly structure: SceneCutStructure
  readonly cut: boolean
}

export const SCENE_SAMPLE_WIDTH = 32
export const SCENE_SAMPLE_HEIGHT = 18
export const SCENE_SAMPLE_COUNT = SCENE_SAMPLE_WIDTH * SCENE_SAMPLE_HEIGHT

export function classifySceneCut(meanAbsoluteRgb: number, changedFraction: number, chromaHistogramDistance: number, structure?: SceneCutStructure): boolean {
  for (const metric of [meanAbsoluteRgb, changedFraction, chromaHistogramDistance]) {
    if (!Number.isFinite(metric) || metric < 0 || metric > 1) throw new Error('Invalid scene-cut metric')
  }
  if (structure) {
    const correlation = structure.maximumLuminanceCorrelation
    if ((correlation !== null && (!Number.isFinite(correlation) || correlation < -1 || correlation > 1))
        || !Number.isFinite(structure.chromaticDelta) || structure.chromaticDelta < 0 || structure.chromaticDelta > 1
        || typeof structure.flatAchromaticEndpoint !== 'boolean') throw new Error('Invalid scene-cut structural metric')
    if (structure.flatAchromaticEndpoint || (correlation !== null && correlation >= .95 && structure.chromaticDelta <= .05)) return false
  }
  // Keep the original broad-change/chroma thresholds. A second route recovers
  // textured grayscale cuts only when even translated luminance is unrelated.
  return meanAbsoluteRgb >= 0.06 && changedFraction >= 0.7
    && (chromaHistogramDistance >= 0.45 || (structure?.maximumLuminanceCorrelation !== undefined
      && structure.maximumLuminanceCorrelation !== null && structure.maximumLuminanceCorrelation < .35))
}

export function measureSceneCut(a: readonly number[], b: readonly number[]): SceneCutMetrics {
  if (a.length !== SCENE_SAMPLE_COUNT * 3 || b.length !== a.length) throw new Error('Scene samples must contain a 32x18 RGB grid')
  const first = new Uint32Array(64), second = new Uint32Array(64)
  let difference = 0, changed = 0, chromaticDelta = 0
  const luminanceA: number[] = [], luminanceB: number[] = []
  for (let i = 0; i < SCENE_SAMPLE_COUNT; i++) {
    let maxDelta = 0
    const read = (values: readonly number[], channel: number): number => {
      const value = values[i * 3 + channel]
      if (value === undefined || !Number.isFinite(value) || value < 0 || value > 1) throw new Error('Scene RGB samples must be finite and normalized')
      return value
    }
    const signed = [0, 1, 2].map(c => read(b, c) - read(a, c))
    chromaticDelta += (Math.max(...signed) - Math.min(...signed)) / 2
    luminanceA.push((read(a, 0) + read(a, 1) + read(a, 2)) / 3)
    luminanceB.push((read(b, 0) + read(b, 1) + read(b, 2)) / 3)
    for (let c = 0; c < 3; c++) {
      const delta = Math.abs(read(a, c) - read(b, c))
      difference += delta / 3
      maxDelta = Math.max(maxDelta, delta)
    }
    if (maxDelta >= 0.09) changed++
    const bin = (values: readonly number[]): number => {
      const redGreen = Math.min(7, Math.max(0, Math.floor((read(values, 0) - read(values, 1) + 1) * 4)))
      const blueGreen = Math.min(7, Math.max(0, Math.floor((read(values, 2) - read(values, 1) + 1) * 4)))
      return redGreen + blueGreen * 8
    }
    const ai = bin(a), bi = bin(b)
    first[ai] = (first[ai] ?? 0) + 1
    second[bi] = (second[bi] ?? 0) + 1
  }
  let histogramDistance = 0
  for (let i = 0; i < first.length; i++) histogramDistance += Math.abs((first[i] ?? 0) - (second[i] ?? 0))
  const meanAbsoluteRgb = difference / SCENE_SAMPLE_COUNT
  const changedFraction = changed / SCENE_SAMPLE_COUNT
  const chromaHistogramDistance = histogramDistance / (2 * SCENE_SAMPLE_COUNT)
  let maximumLuminanceCorrelation: number | null = null
  for (let dy = -2; dy <= 2; dy++) for (let dx = -4; dx <= 4; dx++) {
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0
    const count = 24 * 14
    for (let y = 2; y < 16; y++) for (let x = 4; x < 28; x++) {
      const av = luminanceA[y * 32 + x] ?? 0, bv = luminanceB[(y + dy) * 32 + x + dx] ?? 0
      sa += av; sb += bv; saa += av * av; sbb += bv * bv; sab += av * bv
    }
    const va = saa - sa * sa / count, vb = sbb - sb * sb / count
    if (va / count > 1e-6 && vb / count > 1e-6) {
      const correlation = Math.max(-1, Math.min(1, (sab - sa * sb / count) / Math.sqrt(va * vb)))
      maximumLuminanceCorrelation = Math.max(maximumLuminanceCorrelation ?? -1, correlation)
    }
  }
  const flatAchromatic = (values: readonly number[], rgb: readonly number[]): boolean => {
    const mean = values.reduce((sum, value) => sum + value, 0) / SCENE_SAMPLE_COUNT
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / SCENE_SAMPLE_COUNT
    let saturation = 0
    for (let i = 0; i < SCENE_SAMPLE_COUNT; i++) {
      const channels = rgb.slice(i * 3, i * 3 + 3)
      saturation += Math.max(...channels) - Math.min(...channels)
    }
    return variance <= 1e-6 && saturation / SCENE_SAMPLE_COUNT <= .02
  }
  const structure = { maximumLuminanceCorrelation, chromaticDelta: chromaticDelta / SCENE_SAMPLE_COUNT, flatAchromaticEndpoint: flatAchromatic(luminanceA, a) || flatAchromatic(luminanceB, b) }
  return { meanAbsoluteRgb, changedFraction, chromaHistogramDistance, structure, cut: classifySceneCut(meanAbsoluteRgb, changedFraction, chromaHistogramDistance, structure) }
}
