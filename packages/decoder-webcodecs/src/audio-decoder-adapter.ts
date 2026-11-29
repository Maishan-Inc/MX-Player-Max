import type { DemuxPacket } from '@mx-player-max/types'
import { ErrorCodes } from '@mx-player-max/types'
import type { AudioDecoderAdapterLike, AudioDecoderAdapterOptions, AudioDecoderRuntime } from './contracts'
import { createEncodedAudioChunk } from './encoded-audio-chunk'
import { createWebCodecsError, WebCodecsError } from './errors'
import { browserEncodedAudioChunkFactory, createBrowserAudioDecoderRuntime } from './runtime-adapter'

export class AudioDecoderAdapter implements AudioDecoderAdapterLike {
  readonly #callbacks: AudioDecoderAdapterOptions['callbacks']
  readonly #chunkFactory: NonNullable<AudioDecoderAdapterOptions['chunkFactory']>
  readonly #runtimeFactory: NonNullable<AudioDecoderAdapterOptions['runtimeFactory']>
  #runtime: AudioDecoderRuntime
  #generation = 0
  #epoch = 0
  #configured = false
  #closed = false
  #opus = false
  #opusPreSkip = 0
  readonly #opusTimings: Array<{ timestamp: number; frames: number }> = []

  constructor(options: AudioDecoderAdapterOptions) {
    this.#callbacks = options.callbacks
    this.#chunkFactory = options.chunkFactory ?? browserEncodedAudioChunkFactory
    this.#runtimeFactory = options.runtimeFactory ?? createBrowserAudioDecoderRuntime
    this.#runtime = this.#createRuntime(0)
  }

  get decodeQueueSize(): number { return this.#closed ? 0 : this.#runtime.decodeQueueSize }

  async configure(config: AudioDecoderConfig, supported: boolean, epoch: number): Promise<void> {
    this.#ensureOpen()
    validateEpoch(epoch)
    if (!supported) throw createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_NOT_SUPPORTED, 'The audio configuration is not supported', false)
    if (!config.codec.trim() || !positiveInteger(config.sampleRate) || !positiveInteger(config.numberOfChannels)) {
      throw createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_CONFIG_INVALID, 'The AudioDecoder configuration is incomplete', false)
    }
    this.#epoch = epoch
    this.#configured = false
    this.#opusTimings.length = 0
    this.#opus = config.codec.toLowerCase() === 'opus'
    this.#opusPreSkip = this.#opus ? opusPreSkip(config.description) : 0
    try {
      this.#runtime.configure(config)
      this.#configured = true
    } catch (cause) {
      throw createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_CONFIGURE_FAILED, 'AudioDecoder configuration failed', true, cause)
    }
  }

  decode(packet: DemuxPacket, epoch: number): void {
    this.#ensureActive(epoch, 'decode')
    const chunk = createEncodedAudioChunk(packet, this.#chunkFactory)
    const previousSkip = this.#opusPreSkip
    let timing: { timestamp: number; frames: number } | null = null
    if (this.#opus) {
      if (this.#opusTimings.length >= 1024) throw opusTimingError('Opus timing reservations exceeded their bounded capacity')
      const frames = opusPacketFrames(packet.data)
      const skip = Math.min(frames, this.#opusPreSkip)
      this.#opusPreSkip -= skip
      if (frames > skip) {
        timing = { timestamp: packet.timestamp, frames: frames - skip }
        this.#opusTimings.push(timing)
      }
    }
    try {
      this.#runtime.decode(chunk)
      if (this.#opus && timing === null) this.#callbacks.onSkippedPacket?.(epoch)
    } catch (cause) {
      if (timing) {
        const index = this.#opusTimings.indexOf(timing)
        if (index >= 0) this.#opusTimings.splice(index, 1)
      }
      this.#opusPreSkip = previousSkip
      throw createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_DECODE_FAILED, 'AudioDecoder rejected a compressed audio chunk', true, cause)
    }
  }

  async flush(epoch: number): Promise<void> {
    this.#ensureActive(epoch, 'flush')
    try {
      await this.#runtime.flush()
      if (this.#closed || epoch !== this.#epoch) throw aborted('The audio flush operation was superseded')
      if (this.#opusTimings.length > 0) throw createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_DATA_INVALID, 'Opus output did not consume its source timing reservations', false)
    } catch (cause) {
      if (cause instanceof WebCodecsError) throw cause
      throw createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_FLUSH_FAILED, 'AudioDecoder flush failed', true, cause)
    }
  }

  async reset(epoch: number): Promise<void> {
    this.#ensureOpen()
    validateEpoch(epoch)
    try {
      const previous = this.#runtime
      previous.reset()
      try { previous.close() } catch { /* reset detached queued work */ }
      this.#generation += 1
      this.#opusTimings.length = 0
      this.#opusPreSkip = 0
      this.#runtime = this.#createRuntime(this.#generation)
      this.#epoch = epoch
      this.#configured = false
    } catch (cause) {
      throw createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_RESET_FAILED, 'AudioDecoder reset failed', true, cause)
    }
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.#configured = false
    this.#opusTimings.length = 0
    try { this.#runtime.close() } catch { /* best effort */ }
  }

  #createRuntime(generation: number): AudioDecoderRuntime {
    return this.#runtimeFactory({
      output: (data) => {
        if (this.#closed || generation !== this.#generation) safeClose(data)
        else if (this.#opus) {
          const timing = this.#opusTimings.shift()
          // Opus registration maps a chunk to one packet. Validate its decoded
          // sample count, including OpusHead pre-skip, before assigning provenance.
          // Do not silently attach a different packet timestamp to unexpected output.
          if (!timing || data.numberOfFrames * 48_000 / data.sampleRate !== timing.frames) {
            safeClose(data)
            this.#callbacks.onError(createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_DATA_INVALID, 'Opus output sample count does not match its source packet', false), this.#epoch)
          } else this.#callbacks.onData(data, this.#epoch, timing.timestamp)
        } else this.#callbacks.onData(data, this.#epoch)
      },
      error: (cause) => {
        if (!this.#closed && generation === this.#generation) {
          this.#callbacks.onError(createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_DECODE_FAILED, 'AudioDecoder reported a decode failure', true, cause), this.#epoch)
        }
      },
      dequeue: () => {
        if (!this.#closed && generation === this.#generation) this.#callbacks.onDequeue(this.#epoch)
      },
    })
  }

  #ensureActive(epoch: number, operation: string): void {
    this.#ensureOpen()
    if (!this.#configured || epoch !== this.#epoch) throw aborted(`The audio ${operation} operation belongs to an inactive epoch`)
  }

  #ensureOpen(): void {
    if (this.#closed || this.#runtime.state === 'closed') throw aborted('AudioDecoder is closed')
  }
}

function opusPreSkip(description: AudioDecoderConfig['description']): number {
  if (description === undefined) return 0
  const bytes = ArrayBuffer.isView(description)
    ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
    : new Uint8Array(description)
  const signature = [79, 112, 117, 115, 72, 101, 97, 100]
  if (bytes.length < 19 || !signature.every((value, index) => bytes[index] === value)) return 0
  return (bytes[10] ?? 0) | ((bytes[11] ?? 0) << 8)
}

/** RFC 6716 section 3: Opus TOC duration and packet frame count, in 48 kHz samples. */
function opusPacketFrames(data: Uint8Array): number {
  const toc = data[0]
  if (toc === undefined) throw opusTimingError('Opus packet is empty')
  const config = toc >>> 3
  const frameSamples = config >= 16 ? 120 * (1 << (config & 3))
    : config >= 12 ? 480 * (1 << (config & 1))
    : (config & 3) === 3 ? 2880 : 480 * (1 << (config & 3))
  const code = toc & 3
  const count = code === 0 ? 1 : code < 3 ? 2 : (data[1] ?? 0) & 0x3f
  if (count < 1 || count > 48 || count * frameSamples > 5760) throw opusTimingError('Opus packet frame count or duration exceeds the codec limit')
  return count * frameSamples
}

function opusTimingError(message: string): WebCodecsError {
  return createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_CONFIG_INVALID, message, false)
}

function validateEpoch(epoch: number): void {
  if (!Number.isSafeInteger(epoch) || epoch < 0) throw createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_CONFIG_INVALID, 'The audio decoder epoch is invalid', false)
}

function positiveInteger(value: number | undefined): value is number {
  return value !== undefined && Number.isSafeInteger(value) && value > 0
}

function aborted(message: string) {
  return createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_ABORTED, message, true)
}

function safeClose(data: AudioData): void {
  try { data.close() } catch { /* invalid or already closed */ }
}
