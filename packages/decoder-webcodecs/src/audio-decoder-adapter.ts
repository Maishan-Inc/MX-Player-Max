import type { DemuxPacket } from '@mx-player-max/types'
import { ErrorCodes } from '@mx-player-max/types'
import type { AudioDecoderAdapterLike, AudioDecoderAdapterOptions, AudioDecoderRuntime } from './contracts'
import { createEncodedAudioChunk } from './encoded-audio-chunk'
import { createWebCodecsError, WebCodecsError } from './errors'
import { browserEncodedAudioChunkFactory, createBrowserAudioDecoderRuntime } from './runtime-adapter'

interface OpusTiming { timestamp: number; frames: number; skip: number }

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
  readonly #opusTimings: OpusTiming[] = []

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
    const header = this.#opus ? opusHeader(config.description) : null
    this.#opusPreSkip = header ? (header[10]! | (header[11]! << 8)) : 0
    try {
      // Apply pre-skip ourselves. Some runtimes discard these samples, others deliver
      // the full Opus packet. Never ask both layers to discard them.
      if (header && this.#opusPreSkip > 0) {
        const copy = header.slice()
        copy.fill(0, 10, 12)
        this.#runtime.configure({ ...config, description: copy.buffer })
      } else this.#runtime.configure(config)
      this.#configured = true
    } catch (cause) {
      throw createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_CONFIGURE_FAILED, 'AudioDecoder configuration failed', true, cause)
    }
  }

  decode(packet: DemuxPacket, epoch: number): void {
    this.#ensureActive(epoch, 'decode')
    const chunk = createEncodedAudioChunk(packet, this.#chunkFactory)
    const previousSkip = this.#opusPreSkip
    let timing: OpusTiming | null = null
    if (this.#opus) {
      if (this.#opusTimings.length >= 1024) throw opusTimingError('Opus timing reservations exceeded their bounded capacity')
      const frames = opusPacketFrames(packet.data)
      const skip = Math.min(frames, this.#opusPreSkip)
      this.#opusPreSkip -= skip
      timing = { timestamp: packet.timestamp, frames, skip }
      this.#opusTimings.push(timing)
    }
    try {
      this.#runtime.decode(chunk)
      if (timing && timing.frames === timing.skip) this.#callbacks.onSkippedPacket?.(epoch)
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
          // Validate the full packet, even when all its samples are preroll.
          if (!timing || data.numberOfFrames * 48_000 / data.sampleRate !== timing.frames) {
            safeClose(data)
            this.#callbacks.onError(createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_DATA_INVALID, 'Opus output sample count does not match its source packet', false), this.#epoch)
          } else if (timing.skip === timing.frames) safeClose(data)
          else if (timing.skip === 0) this.#callbacks.onData(data, this.#epoch, timing.timestamp)
          else {
            let trimmed: AudioData | null
            try { trimmed = trimOpusPreroll(data, timing) }
            catch (cause) {
              this.#callbacks.onError(createWebCodecsError(ErrorCodes.WEBCODECS_AUDIO_DATA_INVALID, 'Invalid Opus preroll output', false, cause), this.#epoch)
              return
            } finally { safeClose(data) }
            if (trimmed) this.#callbacks.onData(trimmed, this.#epoch, timing.timestamp)
            else this.#callbacks.onSkippedPacket?.(this.#epoch)
          }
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

function opusHeader(description: AudioDecoderConfig['description']): Uint8Array | null {
  if (description === undefined) return null
  const bytes = ArrayBuffer.isView(description)
    ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
    : new Uint8Array(description)
  const signature = [79, 112, 117, 115, 72, 101, 97, 100]
  return bytes.length >= 19 && signature.every((value, index) => bytes[index] === value) ? bytes : null
}

/** Only the single packet straddling the pre-skip boundary needs a copy. */
function trimOpusPreroll(data: AudioData, timing: OpusTiming): AudioData | null {
  const channels = data.numberOfChannels
  const offset = Math.ceil(timing.skip * data.sampleRate / 48_000)
  const frames = data.numberOfFrames - offset
  if (frames === 0) return null // Remaining preroll rounds up to the entire packet at this sample rate.
  if (!positiveInteger(frames) || !positiveInteger(channels) || channels > 2 || data.sampleRate > 48_000) throw new RangeError('Invalid Opus PCM dimensions')
  const pcm = new Float32Array(channels * frames)
  for (let planeIndex = 0; planeIndex < channels; planeIndex++) {
    data.copyTo(pcm.subarray(planeIndex * frames, (planeIndex + 1) * frames), { planeIndex, frameOffset: offset, frameCount: frames, format: 'f32-planar' })
  }
  return new AudioData({ format: 'f32-planar', data: pcm, sampleRate: data.sampleRate, numberOfChannels: channels, numberOfFrames: frames, timestamp: timing.timestamp })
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
