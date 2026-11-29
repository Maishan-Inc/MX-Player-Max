import type { AudioWorkletInputMessage, AudioWorkletOutputMessage, WorkletPcmMessage } from './worklet-protocol'

/**
 * The shared-header slot indices, duplicated from `ring-buffer.ts` on purpose.
 *
 * This file ships as a standalone asset: the browser fetches it through
 * `audioWorklet.addModule()`, and an AudioWorklet module cannot resolve a sibling
 * module, so any runtime `import` here would 404 at load time. Bundlers copy the
 * emitted file verbatim without pulling its imports along, which made the failure
 * build-only and invisible in dev. `shared-header-layout.test.ts` asserts these
 * stay equal to the exported constants.
 */
const SHARED_READ_FRAME = 0
const SHARED_AVAILABLE_FRAMES = 2
const SHARED_EPOCH = 3
const SHARED_RENDERED_FRAMES = 4
const SHARED_UNDERRUNS = 5
const SHARED_PAUSED = 6
const SHARED_CLOSED = 7

interface WorkletPortLike {
  onmessage: ((event: MessageEvent<AudioWorkletInputMessage>) => void) | null
  postMessage(message: AudioWorkletOutputMessage): void
}

declare class AudioWorkletProcessor {
  readonly port: WorkletPortLike
}

declare function registerProcessor(name: string, constructor: new() => AudioWorkletProcessor): void

interface QueuedBlock {
  sequence: number
  epoch: number
  frames: number
  channels: number
  data: Float32Array
  offset: number
}

class PcmWorkletProcessor extends AudioWorkletProcessor {
  readonly #queue: QueuedBlock[] = []
  #epoch = 0
  #channels = 0
  #paused = true
  #rate = 1
  #phase = 0
  #underrunning = false
  #endOfStream = false
  #drained = false
  #sharedHeader: Int32Array | null = null
  #sharedSamples: Float32Array | null = null
  #sharedCapacity = 0
  #progressInterval = 0
  #messageRenderedFrames = 0
  #publishedFrames = 0

  constructor() {
    super()
    this.port.onmessage = (event) => this.#handle(event.data)
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0]
    const firstChannel = output?.[0]
    if (!output || !firstChannel) return true
    const frames = firstChannel.length
    for (let channel = 0; channel < output.length; channel += 1) output[channel]?.fill(0)
    if (this.#paused) return true
    if (this.#sharedHeader && this.#sharedSamples) this.#renderShared(output, frames)
    else this.#renderMessages(output, frames)
    return true
  }

  #renderShared(output: Float32Array[], frames: number): void {
    const header = this.#sharedHeader
    const samples = this.#sharedSamples
    if (!header || !samples || Atomics.load(header, SHARED_CLOSED) !== 0 || Atomics.load(header, SHARED_PAUSED) !== 0
      || Atomics.load(header, SHARED_EPOCH) !== this.#epoch) return
    const epoch = this.#epoch
    let readFrame = Atomics.load(header, SHARED_READ_FRAME)
    let available = Atomics.load(header, SHARED_AVAILABLE_FRAMES)
    let consumed = 0
    let exhausted = false
    const wasUnderrunning = this.#underrunning
    for (let outFrame = 0; outFrame < frames; outFrame += 1) {
      if (available <= 0) {
        // Consumption is published once per quantum, so the shared count still
        // includes this quantum's consumed frames. A producer may have added more.
        available = Atomics.load(header, SHARED_AVAILABLE_FRAMES) - consumed
        if (available <= 0) { exhausted = true; break }
      }
      for (let channel = 0; channel < output.length; channel += 1) output[channel]![outFrame] = samples[readFrame * this.#channels + Math.min(channel, this.#channels - 1)] ?? 0
      this.#phase += this.#rate
      const requestedAdvance = Math.floor(this.#phase)
      if (requestedAdvance > available) available = Math.max(available, Atomics.load(header, SHARED_AVAILABLE_FRAMES) - consumed)
      const advance = Math.min(available, requestedAdvance)
      this.#phase -= requestedAdvance
      if (advance > 0) {
        readFrame = (readFrame + advance) % this.#sharedCapacity
        available -= advance
        consumed += advance
      }
      this.#underrunning = false
    }
    if (this.#sharedRetired(header, epoch)) { for (const channel of output) channel.fill(0); return }
    if (consumed > 0) {
      // The consumer owns its read cursor. Free capacity only after publishing it;
      // subtracting actual consumption preserves concurrent producer additions.
      Atomics.store(header, SHARED_READ_FRAME, readFrame)
      if (this.#sharedRetired(header, epoch)) { for (const channel of output) channel.fill(0); return }
      available = Atomics.sub(header, SHARED_AVAILABLE_FRAMES, consumed) - consumed
      if (this.#sharedRetired(header, epoch)) { for (const channel of output) channel.fill(0); return }
      Atomics.add(header, SHARED_RENDERED_FRAMES, consumed)
    }
    if (this.#sharedRetired(header, epoch)) { for (const channel of output) channel.fill(0); return }
    if (exhausted) this.#notifyUnderrun()
    if (consumed > 0) {
      this.#publishProgress(available === 0, Atomics.load(header, SHARED_RENDERED_FRAMES))
      // Counters must be published before recovery; one message per transition, not per sample.
      if (wasUnderrunning && !this.#underrunning) this.port.postMessage({ type: 'state', epoch: this.#epoch, state: 'running' })
      if (available === 0) {
        if (this.#endOfStream) this.#notifyDrained()
        else this.port.postMessage({ type: 'state', epoch: this.#epoch, state: 'drained' })
      }
    }
  }

  #sharedRetired(header: Int32Array, epoch: number): boolean {
    return this.#sharedHeader !== header || this.#epoch !== epoch
      || Atomics.load(header, SHARED_CLOSED) !== 0 || Atomics.load(header, SHARED_EPOCH) !== epoch
  }

  #renderMessages(output: Float32Array[], frames: number): void {
    for (let outFrame = 0; outFrame < frames; outFrame += 1) {
      const block = this.#queue[0]
      if (!block) { this.#publishProgress(true); this.#notifyUnderrun(); break }
      for (let channel = 0; channel < output.length; channel += 1) output[channel]![outFrame] = block.data[block.offset * block.channels + Math.min(channel, block.channels - 1)] ?? 0
      this.#phase += this.#rate
      const advance = Math.floor(this.#phase)
      if (advance > 0) {
        this.#phase -= advance
        this.#advanceMessageFrames(advance)
      }
      this.#underrunning = false
    }
    this.#publishProgress(this.#queue.length === 0)
  }

  #advanceMessageFrames(requested: number): void {
    let remaining = requested
    while (remaining > 0) {
      const block = this.#queue[0]
      if (!block) return
      const available = block.frames - block.offset
      const advance = Math.min(remaining, available)
      block.offset += advance
      this.#messageRenderedFrames += advance
      remaining -= advance
      if (block.offset < block.frames) return
      this.#queue.shift()
      this.#publishProgress(true)
      this.port.postMessage({ type: 'consumed', sequence: block.sequence, epoch: block.epoch, frames: block.frames })
    }
  }

  #notifyUnderrun(): void {
    if (this.#endOfStream) { this.#notifyDrained(); return }
    if (this.#underrunning) return
    this.#underrunning = true
    if (this.#sharedHeader) Atomics.add(this.#sharedHeader, SHARED_UNDERRUNS, 1)
    this.port.postMessage({ type: 'underrun', epoch: this.#epoch })
  }

  #publishProgress(force: boolean, total = this.#messageRenderedFrames): void {
    if (this.#progressInterval === 0 || total === this.#publishedFrames) return
    if (!force && total - this.#publishedFrames < this.#progressInterval) return
    this.#publishedFrames = total
    this.port.postMessage({ type: 'progress', epoch: this.#epoch, renderedFrames: total })
  }

  #notifyDrained(): void {
    if (this.#drained) return
    this.#drained = true
    this.port.postMessage({ type: 'state', epoch: this.#epoch, state: 'drained' })
  }

  #handle(message: AudioWorkletInputMessage): void {
    if (message.type === 'shared-init') {
      this.#epoch = message.epoch
      this.#channels = message.channels
      this.#sharedCapacity = message.capacityFrames
      this.#sharedHeader = new Int32Array(message.header)
      this.#sharedSamples = new Float32Array(message.samples)
      this.#paused = true
      this.#phase = 0
      this.#underrunning = false
      this.#endOfStream = false
      this.#drained = false
      return
    }
    if (message.type === 'reset') {
      this.#epoch = message.epoch
      this.#paused = true
      this.#queue.length = 0
      this.#phase = 0
      this.#underrunning = false
      this.#endOfStream = false
      this.#drained = false
      this.#messageRenderedFrames = 0
      this.#publishedFrames = 0
      const interval = message.progressIntervalFrames
      this.#progressInterval = interval !== undefined && Number.isSafeInteger(interval) && interval >= 128 && interval <= 2048 ? interval : 0
      if (this.#progressInterval > 0) this.port.postMessage({ type: 'progress-ready', epoch: this.#epoch, intervalFrames: this.#progressInterval })
      return
    }
    if (message.type === 'end-of-stream') {
      if (message.epoch === this.#epoch) this.#endOfStream = true
      return
    }
    if (message.type === 'playback') {
      if (message.epoch !== this.#epoch) return
      this.#paused = message.paused
      this.#rate = message.rate
      return
    }
    this.#enqueue(message)
  }

  #enqueue(message: WorkletPcmMessage): void {
    if (message.epoch !== this.#epoch || this.#endOfStream || message.channels < 1 || message.channels > 2 || message.frames <= 0 || this.#queue.length >= 64) return
    this.#channels = message.channels
    this.#queue.push({ sequence: message.sequence, epoch: message.epoch, frames: message.frames, channels: message.channels, data: new Float32Array(message.data), offset: 0 })
  }
}

registerProcessor('mx-player-max-pcm', PcmWorkletProcessor)
