import type { MxaiModel } from '../assets/mxai'
import type { AiGpuResourceStats, AiSceneCutDiagnostics, AiSceneCutProtection } from '@mx-player-max/types'
import type { PipelineFrame, SpatialStage, TemporalStage } from '../types'
import { createRifeGraph, createRt4kSrGraph, graphTensorNames, uploadTensorStore, type GpuModelGraph, type GpuNodeGraph, type GpuTensorStore } from './graph'
import { RifeGraphExecutor } from './rife'
import { Rt4kSrGraphExecutor } from './rt4ksr'
import { compileRt4kSrModel } from './deploy'
import { VideoFrameUploads } from './uploads'
import { GpuSceneCutDetector } from './scene-cut'
import { SceneCutProtectedStage } from '../scene-cut'
import { PlanarSceneCutDetector, canSamplePlanarFrame } from '../scene-planar'

export interface WebGpuStageOptions {
  readonly device: GPUDevice
  readonly queue?: GPUQueue
  readonly inputWidth?: number
  readonly inputHeight?: number
  readonly texturePoolCapacity?: number
  readonly model?: MxaiModel
  readonly onEpochStale?: () => void
}

export interface WebGpuInterpolationStageOptions extends WebGpuStageOptions {
  readonly sceneCutProtection?: AiSceneCutProtection
  readonly sceneCutDetection?: 'gpu' | 'planar-preferred'
  /** Disable only equivalent encoder reuse; the complete model stays active. */
  readonly cacheSourceFeatures?: boolean
}

/** Practical-RIFE 4.25. No model-free interpolation approximation. */
export class WebGpuInterpolationStage implements TemporalStage {
  readonly id = 'rife-v4.25'
  readonly lookaheadFrames = 1
  readonly graph: GpuNodeGraph
  readonly #tensorStore: GpuTensorStore
  readonly #executor: RifeGraphExecutor
  readonly #uploads: VideoFrameUploads
  #sceneDetector: GpuSceneCutDetector | null = null
  #protectedStage: SceneCutProtectedStage | null = null
  #planarDetector: PlanarSceneCutDetector | null = null
  #epoch = -1
  #closed = false
  get sceneCutDiagnostics(): AiSceneCutDiagnostics | undefined { return this.#protectedStage?.sceneCutDiagnostics }
  get resourceBytes(): number { return this.#executor.resourceBytes + this.#uploads.resourceBytes + tensorBytes(this.#tensorStore) + (this.#sceneDetector?.resourceBytes ?? 0) }
  get resourceStats(): AiGpuResourceStats { return { ...this.#executor.resourceStats,weightsBytes:this.#executor.resourceStats.weightsBytes+tensorBytes(this.#tensorStore),uploadsBytes:this.#uploads.resourceBytes,parametersBytes:this.#executor.resourceStats.parametersBytes+(this.#sceneDetector?.resourceBytes??0) } }
  constructor(options: WebGpuInterpolationStageOptions) {
    const model = options.model
    if (!model) throw new Error('The RIFE interpolation stage requires a verified MXAI model')
    if (options.sceneCutProtection !== undefined && options.sceneCutProtection !== 'off' && options.sceneCutProtection !== 'conservative') throw new Error('Invalid scene-cut protection mode')
    if (options.sceneCutDetection !== undefined && options.sceneCutDetection !== 'gpu' && options.sceneCutDetection !== 'planar-preferred') throw new Error('Invalid scene-cut detection mode')
    this.graph = createRifeGraph(model)
    this.#uploads = new VideoFrameUploads(options.device, options.queue)
    this.#tensorStore = uploadTensorStore(options.device, model, new Set(this.graph.tensorNames), this.graph.derivedTensors)
    try {
      this.#executor = RifeGraphExecutor.create({ device: options.device, queue: options.queue ?? options.device.queue, model, tensorStore: this.#tensorStore, graph: this.graph, ...(options.texturePoolCapacity === undefined ? {} : { texturePoolCapacity: options.texturePoolCapacity }), ...(options.cacheSourceFeatures === undefined ? {} : { cacheSourceFeatures: options.cacheSourceFeatures }) })
    } catch (error) { this.#uploads.close(); this.#tensorStore.close(); throw error }
    try {
      if (options.sceneCutProtection !== 'off') {
        const detector = new GpuSceneCutDetector(options.device, options.queue)
        this.#sceneDetector = detector
        const planar = options.sceneCutDetection !== 'gpu' ? new PlanarSceneCutDetector() : null
        this.#planarDetector = planar
        let usedPlanar = false, usedGpu = false, planarFailed = false, planarFallbacks = 0
        this.#protectedStage = new SceneCutProtectedStage({ id: this.id, lookaheadFrames: this.lookaheadFrames,
          synthesize: (a, b, phase, epoch) => this.#synthesizeModel(a, b, phase, epoch, true), close: () => {},
        }, { detect: async (a, b, epoch) => {
            if (planar && !planarFailed && a.location === 'cpu' && b.location === 'cpu' && canSamplePlanarFrame(a.frame) && canSamplePlanarFrame(b.frame)) {
              try { const result = await planar.detect(a, b, epoch);usedPlanar = true;return result.cut }
              catch (error) {
                if (this.#closed || epoch !== this.#epoch) throw error
                planarFailed = true;planarFallbacks++
              }
            }
            const result = await detector.detect(this.#uploads.get(a, epoch), this.#uploads.get(b, epoch), epoch)
            usedGpu = true;return result.cut
          },
          get samplingBackend() { return usedPlanar && usedGpu ? 'mixed' : usedPlanar ? 'planar' : 'gpu' },
          get cpuReadbackBytes() { return planar?.cpuBufferBytes ?? 0 },
          get planarFallbacks() { return planarFallbacks },
          reset: epoch => { detector.reset(epoch);planar?.reset(epoch) }, close: () => { detector.close();planar?.close() },
        })
      }
    } catch (error) { this.#sceneDetector?.close(); this.#planarDetector?.close(); this.#executor.close(); this.#uploads.close(); this.#tensorStore.close(); throw error }
  }
  async synthesize(a: PipelineFrame, b: PipelineFrame, phase: number, epoch: number): Promise<PipelineFrame> {
    const frame = await this.#synthesize(a, b, phase, epoch, false)
    try {
      await frame.completion
      if (this.#closed || epoch !== this.#epoch) throw new Error('RIFE synthesis belongs to a closed stage or old epoch')
      return frame
    } catch (cause) {
      if (frame !== a && frame !== b) releaseUnreturnedOutput(frame)
      throw cause
    }
  }
  synthesizeQueued(a: PipelineFrame, b: PipelineFrame, phase: number, epoch: number): Promise<PipelineFrame> {
    return this.#synthesize(a, b, phase, epoch, false)
  }
  synthesizeForCalibration(a: PipelineFrame, b: PipelineFrame, phase: number, epoch: number): Promise<PipelineFrame> {
    return this.#synthesize(a, b, phase, epoch, true)
  }
  preparePair(a: PipelineFrame, b: PipelineFrame, epoch: number): void {
    if (this.#closed) throw new Error('RIFE stage is closed')
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) throw new Error('Invalid RIFE preparation epoch')
    if (epoch > this.#epoch) this.reset(epoch)
    this.#protectedStage?.preparePair(a, b, epoch)
  }
  async #synthesize(a: PipelineFrame, b: PipelineFrame, phase: number, epoch: number, calibration: boolean): Promise<PipelineFrame> {
    if (this.#closed) throw new Error('RIFE stage is closed')
    if (!Number.isFinite(phase) || phase < 0 || phase > 1) throw new Error('Interpolation phase must be in [0, 1]')
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) throw new Error('RIFE synthesis belongs to an invalid or old epoch')
    if (epoch > this.#epoch) this.reset(epoch)
    if (phase === 0) return a
    if (phase === 1) return b
    return this.#protectedStage && !calibration ? this.#protectedStage.synthesize(a, b, phase, epoch) : this.#synthesizeModel(a, b, phase, epoch, !calibration)
  }
  reset(epoch: number): void {
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) throw new Error('Invalid RIFE reset epoch')
    this.#epoch = epoch
    this.#executor.resetFeatureCache(epoch)
    this.#protectedStage?.reset(epoch)
  }
  async #synthesizeModel(a: PipelineFrame, b: PipelineFrame, phase: number, epoch: number, queued: boolean): Promise<PipelineFrame> {
    if (this.#closed || epoch !== this.#epoch) throw new Error('RIFE synthesis belongs to an old epoch')
    const inputA = this.#uploads.get(a, epoch), inputB = this.#uploads.get(b, epoch)
    if (inputA.width !== inputB.width || inputA.height !== inputB.height) throw new Error('RIFE requires both frames at the same resolution')
    const request = { source0: inputA.texture, source1: inputB.texture, width: inputA.width, height: inputA.height, timestep: phase, timestamp: a.timestamp + Math.round((b.timestamp - a.timestamp) * phase),
      ...(queued && a.location === 'cpu' && b.location === 'cpu' ? { sourceFrames: [a.frame, b.frame] as const, epoch } : {}) }
    const result = await (queued ? this.#executor.processQueued(request) : this.#executor.process(request))
    if (this.#closed || epoch !== this.#epoch) { releaseUnreturnedOutput(result.frame); throw new Error('RIFE synthesis belongs to a closed stage or old epoch') }
    return result.frame
  }
  close(): void { if (this.#closed) return; this.#closed = true; this.#protectedStage?.close(); this.#executor.close(); this.#tensorStore.close(); this.#uploads.close() }
}

/** RT4KSR x2, using the verified model and its folded deployment graph. */
export class WebGpuSuperResolutionStage implements SpatialStage {
  readonly id: string
  readonly graph: GpuModelGraph
  readonly #tensorStore: GpuTensorStore
  readonly #executor: Rt4kSrGraphExecutor
  readonly #uploads: VideoFrameUploads
  #epoch = -1
  #closed = false
  get resourceBytes(): number { return this.#executor.resourceBytes + this.#uploads.resourceBytes + tensorBytes(this.#tensorStore) }
  get resourceStats(): AiGpuResourceStats { return { ...this.#executor.resourceStats,weightsBytes:this.#executor.resourceStats.weightsBytes+tensorBytes(this.#tensorStore),uploadsBytes:this.#uploads.resourceBytes } }
  constructor(options: WebGpuStageOptions & { readonly id?: string }) {
    if (!options.model) throw new Error('The RT4KSR super-resolution stage requires a verified MXAI model')
    this.id = options.id ?? 'rt4ksr-x2'
    const model = compileRt4kSrModel(options.model)
    this.graph = createRt4kSrGraph(model)
    this.#uploads = new VideoFrameUploads(options.device, options.queue)
    this.#tensorStore = uploadTensorStore(options.device, model, graphTensorNames(this.graph))
    try {
      this.#executor = Rt4kSrGraphExecutor.create({ device: options.device, queue: options.queue ?? options.device.queue, model, tensorStore: this.#tensorStore })
    } catch (error) { this.#uploads.close(); this.#tensorStore.close(); throw error }
  }
  outputSize(width: number, height: number): { width: number; height: number } {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || width > 8192 || height > 8192) throw new Error('Invalid super-resolution input size')
    return { width: width * 2, height: height * 2 }
  }
  process(input: PipelineFrame, epoch: number): Promise<PipelineFrame> {
    return this.#process(input, epoch, false)
  }
  processQueued(input: PipelineFrame, epoch: number): Promise<PipelineFrame> {
    return this.#process(input, epoch, true)
  }
  async #process(input: PipelineFrame, epoch: number, queued: boolean): Promise<PipelineFrame> {
    if (this.#closed) throw new Error('Super-resolution stage is closed')
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) throw new Error('Super-resolution belongs to an invalid or old epoch')
    if (epoch > this.#epoch) this.reset(epoch)
    const source = this.#uploads.get(input, epoch)
    this.outputSize(source.width, source.height)
    const result = await (queued ? this.#executor.processQueued(source.texture, source.width, source.height, epoch, input.timestamp)
      : this.#executor.process(source.texture, source.width, source.height, epoch, input.timestamp))
    if (this.#closed || epoch !== this.#epoch) { releaseUnreturnedOutput(result); throw new Error('Super-resolution belongs to a closed stage or old epoch') }
    return result
  }
  reset(epoch: number): void {
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) throw new Error('Invalid super-resolution reset epoch')
    this.#epoch = epoch
  }
  close(): void { if (this.#closed) return; this.#closed = true; this.#executor.close(); this.#tensorStore.close(); this.#uploads.close() }
}
function tensorBytes(store: GpuTensorStore): number { return [...store.tensors.values()].reduce((sum, tensor) => sum + tensor.buffer.size, 0) }

function releaseUnreturnedOutput(frame: PipelineFrame): void {
  if (frame.location !== 'gpu') return
  const release = (): void => { try { frame.release() } catch { /* best effort during cleanup */ } }
  if (frame.completion) void frame.completion.then(release, release)
  else release()
}
