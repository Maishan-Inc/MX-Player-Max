import { VideoFrameScheduler } from '@mx-player-max/audio'
import type { AudioClockSnapshot, DecodedVideoFrame, EngineError, GpuVideoFrame, VideoPresentationSample } from '@mx-player-max/types'
import type { ManagedVideoRenderer } from '@mx-player-max/renderers'

export type CustomRenderableFrame =
  | { readonly kind: 'video'; readonly frame: DecodedVideoFrame; readonly completion?: Promise<void> }
  | { readonly kind: 'gpu'; readonly frame: GpuVideoFrame; readonly completion?: Promise<void> }

export interface CustomRenderLoopDependencies {
  readVideoFrame(): Promise<DecodedVideoFrame | null>
  readRenderableFrame?(): Promise<CustomRenderableFrame | null>
  getClock(): AudioClockSnapshot
  renderer: ManagedVideoRenderer
  onError(error: EngineError): void
  onPresented?(sample: VideoPresentationSample, enhanced: boolean): void
  isActive(): boolean
  requestAnimationFrame?(callback: (time: number) => void): number
  cancelAnimationFrame?(id: number): void
  /** Optional media-clock wakeup, raced with rAF; no additional read/frame slot. */
  getClockWakeupIntervalMs?(): number | null
  requestTimeout?(callback: () => void, milliseconds: number): number
  cancelTimeout?(id: number): void
  scheduler?: VideoFrameScheduler
  /** AI may be waiting for its next clock slot, rather than at end of stream. */
  keepAliveWhenEmpty?: boolean
  prefetch?: boolean
}

/**
 * Bounded presentation loop. It never has more than one read promise and one
 * retained frame. A retained frame belongs to this loop until presented,
 * dropped, made stale by a generation change, or closed.
 */
export class CustomRenderLoop {
  readonly #dependencies: CustomRenderLoopDependencies
  readonly #scheduler: VideoFrameScheduler
  #running = false
  #closed = false
  #generation = 0
  #raf: number | null = null
  #wakeTimer: number | null = null
  #scheduleVersion = 0
  #read: Promise<CustomRenderableFrame | null> | null = null
  #readGeneration = -1
  #frame: CustomRenderableFrame | null = null
  #awaitingRead = false
  #completion: Promise<void> | null = null
  #discardingRead: Promise<void> | null = null

  constructor(dependencies: CustomRenderLoopDependencies) {
    this.#dependencies = dependencies
    this.#scheduler = dependencies.scheduler ?? new VideoFrameScheduler()
  }

  get running(): boolean { return this.#running }
  get inFlightRead(): boolean { return this.#read !== null }
  get retainedFrame(): CustomRenderableFrame | null { return this.#frame }
  get scheduler(): VideoFrameScheduler { return this.#scheduler }

  /** Let already submitted GPU work settle before calibration or stage mutation. */
  async settlePending(): Promise<void> {
    // A read can deliver its submitted handle after pause invalidates the tick.
    // Waiting for the read alone would allow stage mutation before its GPU work.
    const readCompletion = this.#read?.then(value => value?.completion)
    await Promise.allSettled([this.#discardingRead, readCompletion, this.#completion ?? this.#frame?.completion])
  }

  start(): void {
    if (this.#closed || this.#running) return
    this.#running = true
    this.schedule()
  }

  pause(): void {
    if (this.#closed) return
    this.#running = false
    this.#generation += 1
    this.cancelFrame()
    this.discardPendingRead()
    if (this.#completion !== null) this.discardRetained()
  }

  stop(discardRetainedFrame = true): void {
    if (this.#closed) return
    this.#running = false
    this.#generation += 1
    this.cancelFrame()
    this.discardPendingRead()
    if (discardRetainedFrame) this.discardRetained()
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.#running = false
    this.#generation += 1
    this.cancelFrame()
    this.discardRetained()
    this.discardPendingRead()
  }

  private schedule(): void {
    if (this.#closed || !this.#running || this.#completion !== null || this.#raf !== null || this.#wakeTimer !== null) return
    const version = ++this.#scheduleVersion
    const fire = (time: number): void => {
      if (version !== this.#scheduleVersion || this.#closed || !this.#running) return
      this.cancelFrame()
      void this.tick(time)
    }
    const callback = this.#dependencies.requestAnimationFrame ?? defaultRequestAnimationFrame
    this.#raf = callback(fire)
    const milliseconds = this.#dependencies.getClockWakeupIntervalMs?.()
    if (milliseconds !== undefined && milliseconds !== null && Number.isFinite(milliseconds) && milliseconds > 0 && milliseconds <= 1000) {
      const request = this.#dependencies.requestTimeout ?? ((wake: () => void, delay: number): number => Number(setTimeout(wake, delay)))
      this.#wakeTimer = request(() => fire(0), milliseconds)
    }
  }

  private async tick(_time: number): Promise<void> {
    if (this.#closed || !this.#running || this.#completion !== null || !this.#dependencies.isActive()) return
    const generation = this.#generation
    try {
      if (this.#frame === null) {
        if (this.#read === null) {
          this.#read = this.readRenderableFrame()
          this.#readGeneration = generation
        } else if (this.#readGeneration !== generation) {
          return
        }
        this.#awaitingRead = true
        const value = await this.#read
        this.#awaitingRead = false
        this.#read = null
        this.#readGeneration = -1
        if (this.#closed || generation !== this.#generation || !this.#running || !this.#dependencies.isActive()) {
          if (value) safeCloseRenderable(value)
          return
        }
        if (value === null) {
          if (!this.#dependencies.keepAliveWhenEmpty) this.#running = false
          return
        }
        this.#frame = value
      }
      const frame = this.#frame
      if (frame === null) return
      if (frame.completion) {
        if (this.#dependencies.prefetch && this.#read === null) this.prefetch(generation)
        this.#completion = frame.completion
        try { await frame.completion } finally { this.#completion = null }
        if (this.#closed || generation !== this.#generation || !this.#running || !this.#dependencies.isActive()) {
          if (this.#frame === frame) { this.#frame = null; safeCloseRenderable(frame) }
          return
        }
      }
      const timestamp = frame.kind === 'video' ? frame.frame.timestamp : frame.frame.timestamp
      const frameEpoch = frame.kind === 'video' ? frame.frame.epoch : (frame.frame.epoch ?? this.#dependencies.getClock().epoch)
      if (frameEpoch !== this.#dependencies.getClock().epoch) {
        this.#frame = null
        safeCloseRenderable(frame)
        this.#dependencies.renderer.noteSchedule('drop')
        this.schedule()
        return
      }
      const clock = this.#dependencies.getClock()
      const decision = this.#scheduler.decide(timestamp, clock)
      if (decision.action === 'wait') {
        this.#dependencies.renderer.noteSchedule('wait')
      } else {
        this.#frame = null
        if (decision.action === 'drop') {
          safeCloseRenderable(frame)
          this.#dependencies.renderer.noteSchedule('drop')
        } else {
          try {
            const presentedBefore = this.#dependencies.renderer.stats.presentedFrames
            if (frame.kind === 'gpu') {
              if (!this.#dependencies.renderer.renderTexture) throw toError(new Error('The active renderer does not accept GPU frames'))
              this.#dependencies.renderer.renderTexture(frame.frame)
            } else {
              this.#dependencies.renderer.render(frame.frame.frame)
            }
            if (this.#dependencies.renderer.stats.presentedFrames > presentedBefore
              && !this.#closed && generation === this.#generation && this.#dependencies.isActive()
              && clock.epoch === this.#dependencies.getClock().epoch) {
              this.#dependencies.onPresented?.({
                epoch: clock.epoch, timestamp, mediaTime: clock.mediaTime,
                driftMicros: timestamp - clock.mediaTime, clockSource: clock.source,
              }, frame.kind === 'gpu')
            }
          } catch (cause) { this.#dependencies.onError(toError(cause)) }
        }
      }
    } catch (cause) {
      this.#awaitingRead = false
      this.discardRetained()
      this.discardPendingRead()
      if (generation === this.#generation && !this.#closed) this.#dependencies.onError(toError(cause))
    } finally {
      if (this.#read !== null && this.#readGeneration !== this.#generation) return
      if (this.#dependencies.prefetch && this.#running && !this.#closed && this.#read === null && generation === this.#generation) {
        this.prefetch(generation)
      }
      this.schedule()
    }
  }

  private prefetch(generation: number): void {
        this.#read = this.readRenderableFrame()
        this.#readGeneration = generation
        const pending = this.#read
        void pending.then(value => {
          // An empty clock slot is valid only when it was requested. Let the next
          // wake read its current slot instead of consuming an old empty result.
          if (value === null && this.#dependencies.keepAliveWhenEmpty && this.#read === pending
            && this.#readGeneration === generation && generation === this.#generation && !this.#awaitingRead) {
            this.#read = null
            this.#readGeneration = -1
          }
        }, () => { /* Keep the rejection for the active tick's error handler. */ })
  }

  private cancelFrame(): void {
    this.#scheduleVersion += 1
    if (this.#raf !== null) {
      const cancel = this.#dependencies.cancelAnimationFrame ?? defaultCancelAnimationFrame
      cancel(this.#raf)
      this.#raf = null
    }
    if (this.#wakeTimer !== null) {
      const cancel = this.#dependencies.cancelTimeout ?? ((id: number): void => clearTimeout(id))
      cancel(this.#wakeTimer)
      this.#wakeTimer = null
    }
  }

  private discardPendingRead(): void {
    if (!this.#read || this.#awaitingRead || this.#discardingRead) return
    const pending = this.#read
    this.#discardingRead = pending.then(async value => { if(value) { await value.completion?.catch(() => {}); safeCloseRenderable(value) } }).catch(() => {}).then(() => {
      if(this.#read===pending) { this.#read=null; this.#readGeneration=-1 }
      this.#discardingRead=null
      this.schedule()
    })
  }

  private discardRetained(): void {
    if (this.#frame === null) return
    safeCloseRenderable(this.#frame)
    this.#frame = null
  }

  private readRenderableFrame(): Promise<CustomRenderableFrame | null> {
    if (this.#dependencies.readRenderableFrame) return this.#dependencies.readRenderableFrame()
    return this.#dependencies.readVideoFrame().then((frame) => frame === null ? null : { kind: 'video', frame })
  }
}

function defaultRequestAnimationFrame(callback: (time: number) => void): number {
  if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback)
  return Number(setTimeout(() => callback(typeof performance === 'undefined' ? 0 : performance.now()), 16))
}

function defaultCancelAnimationFrame(id: number): void {
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id)
  else clearTimeout(id)
}

function safeClose(frame: VideoFrame): void { try { frame.close() } catch { /* best effort */ } }

const discarded = new WeakSet<CustomRenderableFrame>()
function safeCloseRenderable(value: CustomRenderableFrame): void {
  if (discarded.has(value)) return
  discarded.add(value)
  const release = (): void => { if (value.kind === 'video') safeClose(value.frame.frame); else { try { value.frame.release() } catch {} } }
  if (value.completion) void value.completion.then(release, release)
  else release()
}


function toError(cause: unknown): EngineError {
  if (typeof cause === 'object' && cause !== null && 'code' in cause && 'message' in cause && 'recoverable' in cause) return cause as EngineError
  return { code: 'RENDERER_OPERATION_FAILED', message: 'The render loop operation failed', recoverable: true, cause }
}
