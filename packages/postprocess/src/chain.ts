import { ErrorCodes, type AiPostProcessDiagnostics, type AiQualityTier, type EngineError, type Micros } from '@mx-player-max/types'
import { createPassthroughSource } from './passthrough'
import { createFrameBudgetGovernor, type FrameBudgetGovernor, type FrameBudgetGovernorOptions } from './governor/index'
import type { DecodedFrameSource, FrameSource, PipelineFrame, SpatialStage, TemporalStage } from './types'

export interface AiPipelineEvent {
  readonly type: 'qualitychange' | 'fallback' | 'error'
  readonly previous?: AiQualityTier
  readonly current?: AiQualityTier
  readonly reason: string
  /** A fallback error handed to the completion consumer for a single error report. */
  readonly error?: unknown
}

export interface AiPipelineOptions {
  readonly upstream: DecodedFrameSource
  readonly interpolation?: TemporalStage
  readonly superResolution?: SpatialStage
  readonly governor?: FrameBudgetGovernor
  readonly governorOptions?: FrameBudgetGovernorOptions
  readonly initialTier?: AiQualityTier
  readonly maxTier?: AiQualityTier
  readonly interpolationEnabled?: boolean
  readonly superResolutionEnabled?: boolean
  readonly onEvent?: (event: AiPipelineEvent) => void
  readonly now?: () => number
  readonly frameBudgetMs?: number
  readonly targetFps?: number
  readonly allowDegradation?: boolean
  readonly frameBudgetRatio?: number
  readonly sourceFps?: number
}

/** Pull-based composition of temporal and spatial stages with atomic fallback. */
export class AiPipeline implements FrameSource {
  readonly #upstream: DecodedFrameSource
  readonly #passthrough: FrameSource
  #interpolation: TemporalStage | null
  #superResolution: SpatialStage | null
  readonly #governor: FrameBudgetGovernor
  readonly #onEvent: (event: AiPipelineEvent) => void
  #frameBudgetMs: number
  readonly #now: () => number
  readonly #allowDegradation: boolean
  #requestedInterpolation: boolean
  #requestedSuperResolution: boolean
  #targetFps: number
  readonly #scheduled: boolean
  readonly #budgetRatio: number
  readonly #sourceFps: number
  #frozen = false
  #nextRecoveryAt = 0
  #lastTimestamp = -1
  #scheduleOrigin: number | null = null
  #lastSourceTimestamp = -1
  #enhancedFrames = 0
  #interpolatedFrames = 0
  #submittedGpuOutputs = 0
  #completedGpuOutputs = 0
  #rejectedGpuOutputs = 0
  #inFlightGpuOutputs = 0
  #maximumInFlightGpuOutputs = 0
  #samples: number[] = []
  #state: AiPostProcessDiagnostics['state'] = 'ready'
  #reason: string | null = null
  #presentations: number[] = []
  #presentedEnhancedFrames = 0
  #inputWidth = 0
  #inputHeight = 0
  #outputWidth = 0
  #outputHeight = 0
  readonly #maximumTier: AiQualityTier
  #currentEpoch: number
  #tier: AiQualityTier
  #interpolationEnabled: boolean
  #superResolutionEnabled: boolean
  #consumedThrough: Micros = -1
  #closed = false
  #deviceLost = false
  #observedDevice: GPUDevice | null = null
  #unsubGovernor: (() => void) | null = null

  constructor(options: AiPipelineOptions) {
    this.#upstream = options.upstream
    this.#passthrough = createPassthroughSource(options.upstream)
    this.#interpolation = options.interpolation ?? null
    this.#superResolution = options.superResolution ?? null
    this.#governor = options.governor ?? createFrameBudgetGovernor({
      stageWorkloadPolicy: true,
      ...options.governorOptions,
      ...(options.initialTier === undefined ? {} : { initialTier: options.initialTier }),
      ...(options.maxTier === undefined ? {} : { maxTier: options.maxTier }),
      ...(options.now === undefined ? {} : { now: options.now }),
    })
    this.#onEvent = options.onEvent ?? (() => {})
    this.#now = options.now ?? nowMs
    this.#allowDegradation = options.allowDegradation !== false
    this.#targetFps = options.targetFps ?? 60
    this.#sourceFps = options.sourceFps ?? 30
    this.#scheduled = options.targetFps !== undefined
    if (!Number.isFinite(this.#targetFps) || this.#targetFps <= 0 || this.#targetFps > 240) throw new Error('Invalid target FPS')
    const ratio = options.frameBudgetRatio ?? 0.6
    this.#budgetRatio = ratio
    if (!Number.isFinite(ratio) || ratio <= 0 || ratio > 1) throw new Error('frameBudgetRatio must be in (0, 1]')
    this.#frameBudgetMs = options.frameBudgetMs ?? 1000 / this.#targetFps * ratio
    this.#currentEpoch = options.upstream.epoch
    this.#tier = this.#governor.tier
    this.#maximumTier = options.maxTier ?? 'ultra'
    if (!this.#allowDegradation) this.#tier = this.#maximumTier
    this.#interpolationEnabled = options.interpolationEnabled ?? this.#interpolation !== null
    this.#superResolutionEnabled = options.superResolutionEnabled ?? this.#superResolution !== null
    this.#requestedInterpolation = this.#interpolationEnabled
    this.#requestedSuperResolution = this.#superResolutionEnabled
    this.#governor.setLowTierAvailable?.(this.#requestedSuperResolution)
    this.#applyTier()
    this.#unsubGovernor = this.#governor.onTierChange((tier) => {
      const previous = this.#tier
      this.#tier = tier
      if (this.#allowDegradation) this.#applyTier()
      this.#onEvent({ type: 'qualitychange', previous, current: tier, reason: 'governor-tier-change' })
    })
  }

  get lookaheadFrames(): number { return this.#interpolationEnabled && this.#interpolation ? this.#interpolation.lookaheadFrames ?? 1 : 0 }
  get tier(): AiQualityTier { return this.#tier }
  get governor(): FrameBudgetGovernor { return this.#governor }
  get interpolationEnabled(): boolean { return this.#interpolationEnabled }
  get superResolutionEnabled(): boolean { return this.#superResolutionEnabled }
  /** True when a stage instance is attached and can therefore be switched on. */
  get hasInterpolation(): boolean { return this.#interpolation !== null }
  get hasSuperResolution(): boolean { return this.#superResolution !== null }
  notePresented(enhanced: boolean): void {
    if (enhanced) this.#presentedEnhancedFrames++
    const now = this.#now()
    this.#presentations.push(now)
    this.#presentations = this.#presentations.filter(t => t >= now - 2000)
  }
  configureCadence(targetFps: number): void {
    if (!Number.isFinite(targetFps) || targetFps <= 0 || targetFps > 240) throw new Error('Invalid target FPS')
    this.#targetFps = targetFps
    this.#frameBudgetMs = 1000 / targetFps * this.#budgetRatio
    this.#lastTimestamp = -1
  }
  /** A bounded presentation consumer can prepare the next slot while one waits. */
  nextRequestTime(mediaTime: Micros, playbackRate: number): Micros {
    const step = 1_000_000 / this.#targetFps * playbackRate
    // Start with two slots of lookahead, then advance every slot. Reapplying the
    // lookahead on every pull skips endpoints whenever a synthesis crosses a
    // display tick, even when average GPU throughput fits the target cadence.
    if (!this.#interpolationEnabled) {
      if (this.#lastSourceTimestamp < 0) return mediaTime + step
      const next = this.#upstream.peekNext(this.#lastSourceTimestamp)
      // Keep the next decoded source across display jitter. Catch up only when
      // it falls more than one slot behind; ceil preserves rounded source PTS.
      return next ? Math.max(Math.ceil(mediaTime - step), next.timestamp, this.#lastTimestamp + 1) : mediaTime + step
    }
    if (this.#lastTimestamp < 0) return mediaTime + step * 2
    const recent = this.#samples.slice(-30)
    const workMs = recent.reduce((sum,value)=>sum+value,0) / Math.max(1,recent.length)
    const nextSlot = this.#lastTimestamp + step + 1
    // Queued completion latency includes earlier submissions. Preserve a
    // next slot that is still ahead of the media clock; use the existing
    // completion prediction to catch up only after that slot falls behind.
    const earliest = recent.length === 30 && workMs > 1000 / this.#targetFps && nextSlot < mediaTime
      ? mediaTime + workMs * 1000 * playbackRate
      : mediaTime - step
    return Math.max(earliest, nextSlot)
  }
  get diagnostics(): AiPostProcessDiagnostics {
    const sorted = [...this.#samples].sort((a, b) => a - b)
    const resources = [this.#interpolation?.resourceStats, this.#superResolution?.resourceStats]
    const sceneCut = this.#interpolation?.sceneCutDiagnostics
    return {
      ...(sceneCut === undefined ? {} : { sceneCut }),
      gpuCompletions: {
        submittedGpuOutputs: this.#submittedGpuOutputs, completedGpuOutputs: this.#completedGpuOutputs,
        rejectedGpuOutputs: this.#rejectedGpuOutputs, inFlightGpuOutputs: this.#inFlightGpuOutputs,
        maximumInFlightGpuOutputs: this.#maximumInFlightGpuOutputs,
      },
      gpuResources: { weightsBytes:resources.reduce((sum,value)=>sum+(value?.weightsBytes??0),0),activationsBytes:resources.reduce((sum,value)=>sum+(value?.activationsBytes??0),0),outputsBytes:resources.reduce((sum,value)=>sum+(value?.outputsBytes??0),0),uploadsBytes:resources.reduce((sum,value)=>sum+(value?.uploadsBytes??0),0),parametersBytes:resources.reduce((sum,value)=>sum+(value?.parametersBytes??0),0) },
      state: this.#state, targetFps: this.#targetFps,
      measuredFps: this.#presentations.length < 2 || this.#now() - (this.#presentations.at(-1) ?? 0) > 2000 ? 0 : (this.#presentations.length - 1) / Math.max(0.001, ((this.#presentations.at(-1) ?? 0) - (this.#presentations[0] ?? 0)) / 1000),
      presentedEnhancedFrames: this.#presentedEnhancedFrames,
      inputWidth: this.#inputWidth, inputHeight: this.#inputHeight, outputWidth: this.#outputWidth, outputHeight: this.#outputHeight,
      gpuResourceBytes: (this.#interpolation?.resourceBytes ?? 0) + (this.#superResolution?.resourceBytes ?? 0),
      enhancedFrames: this.#enhancedFrames, interpolatedFrames: this.#interpolatedFrames,
      inferenceP50Ms: sorted[Math.floor(sorted.length / 2)] ?? 0,
      inferenceP95Ms: sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? 0,
      frameBudgetMs: this.#frameBudgetMs, degradationReason: this.#reason,
      requestedInterpolation: this.#requestedInterpolation, requestedSuperResolution: this.#requestedSuperResolution,
    }
  }

  /** Actual requested-model work; download/compilation and three warmups are excluded. */
  async calibrate(device: GPUDevice, width: number, height: number): Promise<AiQualityTier> {
    if (this.#deviceLost) throw new Error('AI device lost; reload the media session to initialize a new device')
    if (this.#observedDevice !== device) {
      this.#observedDevice = device
      void device.lost?.then(() => {
        if (this.#closed || this.#observedDevice !== device) return
        this.#deviceLost = true
        this.#governor.setDeviceLost?.()
        this.#disableWithFallback('ai-device-lost')
      })
    }
    this.#state = 'calibrating'
    const epoch = this.#currentEpoch
    let first = this.#upstream.peekAt(0) ?? this.#upstream.peekAt(Number.MAX_SAFE_INTEGER)
    let second = first ? this.#upstream.peekNext(first.timestamp) ?? first : null
    const calibrationInputs: GPUTexture[] = []
    if (!first) {
      if (width > 8192 || height > 8192 || width < 1 || height < 1) throw new Error('Invalid calibration input dimensions')
      for (let index = 0; index < 2; index++) {
        const texture = device.createTexture({ size: { width, height }, format: 'rgba8unorm', usage: 0x04 | 0x02 })
        calibrationInputs.push(texture)
        const pixels = new Uint8Array(width * height * 4)
        for (let p = 0; p < width * height; p++) { pixels[p*4] = (p + index * 9) % 255; pixels[p*4+1] = (Math.floor(p / width) + index * 5) % 255; pixels[p*4+2] = 96; pixels[p*4+3] = 255 }
        device.queue.writeTexture({ texture }, pixels, { bytesPerRow: width * 4 }, { width, height })
      }
      first = { location: 'gpu', texture: calibrationInputs[0] as GPUTexture, width, height, timestamp: 0, release: () => {} }
      second = { ...first, texture: calibrationInputs[1] as GPUTexture, timestamp: 40_000 }
    }
    const benchmark = (tier: AiQualityTier): Promise<number> => this.#benchmarkFrames(first, second ?? first, epoch, tier)
    try {
      let tier = this.#tier
      if (this.#allowDegradation) tier = await this.#governor.calibrate(device, width, height, benchmark, this.#frameBudgetMs, candidate => this.#budgetFor(candidate))
      else {
        for (let i = 0; i < 3; i++) await benchmark(this.#tier)
        const samples: number[] = []
        for (let i = 0; i < 7; i++) samples.push(await benchmark(this.#tier))
        if ((samples.sort((a,b)=>a-b)[3] ?? Infinity) > this.#frameBudgetMs * 0.85) this.#reason = 'frame-budget-exceeded-degradation-disabled'
      }
      if (!this.#isActiveEpoch(epoch)) return this.#tier
      this.#tier = tier
      if (this.#allowDegradation) this.#applyTier()
      else this.#state = 'ready'
      return tier
    } catch (error) {
      if (this.#isActiveEpoch(epoch)) this.#disableWithFallback('ai-calibration-failed')
      throw error
    } finally {
      for (const texture of calibrationInputs) texture.destroy()
    }
  }

  /**
   * Upstream frames at or below this timestamp are no longer needed.
   *
   * A consumer cannot simply release through the timestamp it just presented:
   * interpolation reads two decoded frames per output frame and keeps reading the
   * earlier one for every phase between them. That one-frame debt is exactly what
   * {@link lookaheadFrames} reports, and this is where it has to be honoured.
   * `-1` means nothing has been consumed yet.
   */
  get consumedThrough(): Micros { return this.#consumedThrough }

  /**
   * Attach a stage the pipeline was not constructed with.
   *
   * Stages are built lazily — the first time a toggle is switched on — so the
   * pipeline usually already exists by the time the second one is requested, and
   * rebuilding it would drop the governor's history and the current epoch.
   */
  attachStages(stages: { readonly interpolation?: TemporalStage; readonly superResolution?: SpatialStage }): void {
    if (this.#closed) throw new Error('AI pipeline is closed')
    if (stages.interpolation) {
      if (this.#interpolation && this.#interpolation !== stages.interpolation) throw new Error('An interpolation stage is already attached')
      this.#interpolation = stages.interpolation
    }
    if (stages.superResolution) {
      if (this.#superResolution && this.#superResolution !== stages.superResolution) throw new Error('A super-resolution stage is already attached')
      this.#superResolution = stages.superResolution
    }
  }

  /**
   * Switch stages on or off at runtime. The governor still owns degradation, so a
   * stage enabled here can be switched off again by the next tier change.
   */
  setStages(request: { readonly interpolation?: boolean; readonly superResolution?: boolean }): void {
    if (this.#closed) throw new Error('AI pipeline is closed')
    if (this.#deviceLost && (request.interpolation === true || request.superResolution === true)) throw new Error('AI device lost; reload the media session to initialize a new device')
    if (request.interpolation !== undefined) {
      if (request.interpolation && !this.#interpolation) throw new Error('No interpolation stage is attached')
      this.#requestedInterpolation = request.interpolation
    }
    if (request.superResolution !== undefined) {
      if (request.superResolution && !this.#superResolution) throw new Error('No super-resolution stage is attached')
      this.#requestedSuperResolution = request.superResolution
    }
    this.#interpolationEnabled = this.#requestedInterpolation && this.#tier !== 'off'
    this.#superResolutionEnabled = this.#requestedSuperResolution && this.#tier !== 'off'
    this.#governor.setLowTierAvailable?.(this.#requestedSuperResolution)
    if (this.#allowDegradation) this.#applyTier()
    else { this.#tier = this.#maximumTier; this.#applyTier() }
    this.#lastTimestamp = -1
    this.#lastSourceTimestamp = -1
  }

  frameAt(t: Micros, epoch: number, playbackRate = 1): Promise<PipelineFrame | null> {
    return this.#frameAt(t, epoch, playbackRate, false)
  }

  /** Submit one output for a consumer that bounds and waits for GPU completion. */
  submitFrameAt(t: Micros, epoch: number, playbackRate = 1): Promise<PipelineFrame | null> {
    return this.#frameAt(t, epoch, playbackRate, true)
  }

  async #frameAt(t: Micros, epoch: number, playbackRate: number, queued: boolean): Promise<PipelineFrame | null> {
    if (this.#closed || epoch !== this.#currentEpoch) return null
    if (this.#deviceLost) {
      const fallback = await this.#passthrough.frameAt(t, epoch)
      if (!fallback || fallback.timestamp === this.#lastSourceTimestamp) return null
      this.#lastSourceTimestamp = fallback.timestamp
      this.#consumedThrough = fallback.timestamp
      return fallback
    }
    const step = 1_000_000 / this.#targetFps * playbackRate
    if (this.#scheduled && this.#interpolationEnabled) {
      this.#scheduleOrigin ??= this.#upstream.peekAt(0)?.timestamp ?? this.#upstream.peekNext(-1)?.timestamp ?? null
      const origin = this.#scheduleOrigin ?? 0
      t = Math.max(origin, origin + Math.floor((t - origin) / step) * step)
    }
    if (this.#scheduled && t <= this.#lastTimestamp) return null
    if (this.#allowDegradation && this.#state === 'degraded' && !this.#frozen && this.#now() >= this.#nextRecoveryAt) {
      this.#nextRecoveryAt = this.#now() + 5000
      const candidate = this.#governor.recoveryTier
      const a = this.#upstream.peekAt(t), b = a ? this.#upstream.peekNext(a.timestamp) : null
      if (candidate && a && b) {
        try { this.#governor.recordRecovery?.(await this.#benchmarkFrames(a, b, epoch, candidate), this.#budgetFor(candidate)) }
        catch { /* A failed recovery probe leaves the working tier unchanged. */ }
      }
    }
    const started = this.#now()
    let owned: PipelineFrame | null = null
    try {
      const first = this.#upstream.peekAt(t)
      const second = first ? this.#upstream.peekNext(first.timestamp) : null
      if (first) {
        this.#inputWidth = first.location === 'gpu' ? first.width : first.frame.displayWidth
        this.#inputHeight = first.location === 'gpu' ? first.height : first.frame.displayHeight
      }
      if (this.#scheduled && !this.#interpolationEnabled && first && first.timestamp === this.#lastSourceTimestamp) return null
      let frame = await this.#readFrame(t, epoch, queued)
      if (frame?.location === 'gpu' && !sameFrame(frame, first) && !sameFrame(frame, second)) owned = frame
      if (!this.#isActiveEpoch(epoch)) {
        releasePipelineFrame(owned)
        owned = null
        return null
      }
      if (!frame) return null
      if (this.#superResolutionEnabled && this.#superResolution) {
        const intermediate = frame
        const process = queued && this.#superResolution.processQueued ? this.#superResolution.processQueued : this.#superResolution.process
        frame = await process.call(this.#superResolution, intermediate, epoch)
        if (frame !== intermediate) {
          releasePipelineFrame(owned, queued ? frame.completion : undefined)
          owned = frame.location === 'gpu' && !sameFrame(frame, first) && !sameFrame(frame, second) ? frame : null
        }
      }
      if (!queued) await frame.completion
      if (!this.#isActiveEpoch(epoch)) {
        releasePipelineFrame(owned)
        owned = null
        return null
      }
      this.#lastTimestamp = t
      this.#lastSourceTimestamp = first?.timestamp ?? frame.timestamp
      const completedFrame = frame
      const countEnhanced = owned !== null
      const countInterpolated = this.#interpolationEnabled && frame.timestamp !== first?.timestamp && frame.timestamp !== second?.timestamp
      const countCompletion = (): void => {
        if (!this.#isActiveEpoch(epoch) || this.#state === 'failed') return
        const elapsed = this.#now() - started
        this.#outputWidth = completedFrame.location === 'gpu' ? completedFrame.width : completedFrame.frame.displayWidth
        this.#outputHeight = completedFrame.location === 'gpu' ? completedFrame.height : completedFrame.frame.displayHeight
        this.#samples.push(elapsed)
        if (this.#samples.length > 240) this.#samples.shift()
        if (countEnhanced) this.#enhancedFrames += 1
        if (countInterpolated) this.#interpolatedFrames += 1
        if (this.#allowDegradation && (this.#interpolationEnabled || this.#superResolutionEnabled)) this.#governor.record(elapsed, this.#frameBudgetMs)
        if (!this.#allowDegradation && (this.#interpolationEnabled || this.#superResolutionEnabled) && this.#samples.length >= 30) {
          const recent = this.#samples.slice(-30)
          this.#reason = recent.reduce((sum, value) => sum + value, 0) / recent.length > this.#frameBudgetMs * 0.85 ? 'frame-budget-exceeded-degradation-disabled' : null
        }
      }
      if (queued && frame.completion) {
        this.#submittedGpuOutputs++
        this.#inFlightGpuOutputs++
        this.#maximumInFlightGpuOutputs = Math.max(this.#maximumInFlightGpuOutputs, this.#inFlightGpuOutputs)
        const completion = frame.completion.then(() => {
          this.#inFlightGpuOutputs--
          this.#completedGpuOutputs++
          countCompletion()
        }, (cause: unknown) => {
          this.#inFlightGpuOutputs--
          this.#rejectedGpuOutputs++
          if (!this.#isActiveEpoch(epoch)) throw cause
          const error = queuedGpuError(cause)
          // The completion consumer reports this error. The fallback event still
          // updates stage state and decoder lookahead without duplicating it.
          this.#disableWithFallback('ai-pipeline-failed', error)
          throw error
        })
        void completion.catch(() => {})
        frame = { ...frame, completion }
      } else {
        countCompletion()
      }
      owned = null
      return frame
    } catch (error) {
      releasePipelineFrame(owned)
      if (!this.#isActiveEpoch(epoch)) return null
      const failure = queuedGpuError(error)
      this.#onEvent({ type: 'error', reason: 'ai-pipeline-failed', error: failure })
      this.#disableWithFallback('ai-pipeline-failed', failure)
      const fallback = await this.#passthrough.frameAt(t, epoch)
      if (fallback) this.#consumedThrough = fallback.timestamp
      return fallback
    }
  }

  reset(epoch: number): void {
    this.#currentEpoch = epoch
    this.#interpolation?.reset?.(epoch)
    this.#superResolution?.reset?.(epoch)
    this.#consumedThrough = -1
    this.#lastTimestamp = -1
    this.#lastSourceTimestamp = -1
    this.#presentations = []
    this.#scheduleOrigin = null
    this.#frozen = true
    this.#passthrough.reset(epoch)
    this.#governor.freeze?.()
  }
  resume(): void { this.#frozen = false; this.#nextRecoveryAt = this.#now() + 5000; this.#governor.resume?.() }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.#unsubGovernor?.()
    this.#unsubGovernor = null
    this.#interpolation?.close()
    this.#superResolution?.close()
    this.#governor.close?.()
    this.#passthrough.close()
  }

  async #readFrame(t: Micros, epoch: number, queued: boolean): Promise<PipelineFrame | null> {
    const first = this.#upstream.peekAt(t)
    if (!first) {
      const frame = await this.#passthrough.frameAt(t, epoch)
      if (frame) this.#consumedThrough = frame.timestamp
      return frame
    }
    if (!this.#interpolationEnabled || !this.#interpolation) {
      this.#consumedThrough = first.timestamp
      return first
    }
    const second = this.#upstream.peekNext(first.timestamp)
    // Even when the successor is missing, retire older inputs so the decoder can
    // refill its bounded queue. Holding the whole queue here deadlocks audio too.
    this.#consumedThrough = first.timestamp - 1
    if (!second) {
      // No successor yet. At end of stream there will never be one, so present the
      // last decoded frame; otherwise the queue is still filling and the caller
      // must wait rather than synthesise against a frame that does not exist.
      if (!this.#upstream.endOfStream) return null
      this.#consumedThrough = first.timestamp
      return first
    }
    const duration = second.timestamp - first.timestamp
    const phase = duration > 0 ? Math.min(1, Math.max(0, (t - first.timestamp) / duration)) : 0
    // `first` is still needed for every later phase in [first, second), so the
    // consumer may only release up to the frame before it.
    this.#consumedThrough = first.timestamp - 1
    // Container time bases round timestamps (e.g. WebM milliseconds). Treat
    // sub-millisecond endpoint differences as the decoded endpoint, not another
    // expensive IFNet invocation generating the same picture.
    if (t - first.timestamp < 1000) {
      this.#interpolation.preparePair?.(first, second, epoch)
      return first
    }
    if (second.timestamp - t < 1000) return second
    const synthesize = queued && this.#interpolation.synthesizeQueued ? this.#interpolation.synthesizeQueued : this.#interpolation.synthesize
    return synthesize.call(this.#interpolation, first, second, phase, epoch)
  }

  #applyTier(): void {
    this.#interpolationEnabled = this.#requestedInterpolation && this.#tier !== 'off' && this.#tier !== 'low'
    this.#superResolutionEnabled = this.#requestedSuperResolution && this.#tier !== 'off'
    this.#frameBudgetMs = this.#budgetFor(this.#tier)
    const degraded = this.#requestedInterpolation !== this.#interpolationEnabled || this.#requestedSuperResolution !== this.#superResolutionEnabled
    this.#state = degraded ? 'degraded' : 'ready'
    this.#reason = degraded ? 'frame-budget-exceeded' : null
  }

  #disableWithFallback(reason: string, error?: EngineError): void {
    if (this.#state === 'failed' && this.#reason === reason) return
    const previous = this.#tier
    this.#tier = 'off'
    this.#interpolationEnabled = false
    this.#superResolutionEnabled = false
    this.#state = 'failed'
    this.#reason = reason
    this.#onEvent({ type: 'fallback', previous, current: 'off', reason, ...(error === undefined ? {} : { error }) })
  }

  #isActiveEpoch(epoch: number): boolean {
    return !this.#closed && !this.#deviceLost && epoch === this.#currentEpoch
  }
  #budgetFor(tier: AiQualityTier): number {
    return 1000 / (this.#requestedInterpolation && tier !== 'low' && tier !== 'off' ? this.#targetFps : this.#sourceFps) * this.#budgetRatio
  }
  async #benchmarkFrames(first: PipelineFrame, second: PipelineFrame, epoch: number, tier: AiQualityTier): Promise<number> {
    const temporal = this.#requestedInterpolation && tier !== 'low' && tier !== 'off' && this.#interpolation !== null
    const spatial = this.#requestedSuperResolution && tier !== 'off' && this.#superResolution !== null
    if (!temporal && !spatial) return Infinity
    const source = Math.round(this.#sourceFps), target = Math.round(this.#targetFps)
    const cycle = temporal ? Math.min(120, target / gcd(source, target)) : 1
    let total = 0
    for (let i = 0; i < cycle; i++) {
      if (!this.#isActiveEpoch(epoch)) throw new Error('AI calibration belongs to a closed pipeline or old epoch')
      let intermediate: PipelineFrame | null = null, output: PipelineFrame | null = null
      const start = this.#now()
      try {
        const phase = i * source / target % 1
        intermediate = temporal && phase > 0 && this.#interpolation
          ? await (this.#interpolation.synthesizeForCalibration ?? this.#interpolation.synthesize).call(this.#interpolation, first, second, phase, epoch)
          : first
        if (!this.#isActiveEpoch(epoch)) throw new Error('AI calibration belongs to a closed pipeline or old epoch')
        output = spatial && this.#superResolution ? await this.#superResolution.process(intermediate, epoch) : intermediate
        if (!this.#isActiveEpoch(epoch)) throw new Error('AI calibration belongs to a closed pipeline or old epoch')
        total += this.#now() - start
      } finally {
        if (output && output !== intermediate && output !== first && output !== second) releasePipelineFrame(output)
        if (intermediate && intermediate !== first && intermediate !== second) releasePipelineFrame(intermediate)
      }
    }
    return total / cycle
  }
}

export function createAiPipeline(options: AiPipelineOptions): AiPipeline {
  return new AiPipeline(options)
}

function nowMs(): number { return typeof performance === 'undefined' ? Date.now() : performance.now() }
function gcd(a: number, b: number): number { while (b) { const remainder = a % b; a = b; b = remainder } return a || 1 }
function sameFrame(a: PipelineFrame, b: PipelineFrame | null): boolean {
  if (!b || a.location !== b.location) return false
  return a.location === 'gpu' && b.location === 'gpu' ? a.texture === b.texture : a.location === 'cpu' && b.location === 'cpu' && a.frame === b.frame
}

function releasePipelineFrame(frame: PipelineFrame | null, lastConsumerCompletion?: Promise<void>): void {
  if (frame?.location !== 'gpu') return
  const completion = lastConsumerCompletion ?? frame.completion
  const release = (): void => { try { frame.release() } catch { /* best effort during cleanup */ } }
  if (completion) void completion.then(release, release)
  else release()
}

function queuedGpuError(cause: unknown): EngineError & Error {
  const message = cause instanceof Error ? cause.message : 'Queued AI GPU work failed'
  return Object.assign(new Error(message), { code: ErrorCodes.RENDERER_AI_PIPELINE_FAILED, recoverable: true, cause })
}
