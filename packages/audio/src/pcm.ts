import type { Micros } from '@mx-player-max/types'
import { ErrorCodes } from '@mx-player-max/types'
import { audioError } from './errors'
import { StreamingLinearResampler } from './resampler'

export interface AudioDataLike {
  readonly numberOfFrames: number
  readonly numberOfChannels: number
  readonly sampleRate: number
  readonly timestamp: number
  readonly duration: number | null
  copyTo(destination: AllowSharedBufferSource, options: AudioDataCopyToOptions): void
  close(): void
}

export interface PcmBlock {
  data: Float32Array
  frames: number
  channels: number
  sampleRate: number
  timestamp: Micros
  duration: Micros
  epoch: number
}

export interface PcmBatch { block: PcmBlock; blockCount: number }

/** Combine only PCM already held by a producer; never wait for additional blocks. */
export function coalescePcmBlocks(blocks: readonly PcmBlock[], maximumFrames: number): PcmBatch | null {
  if (!positive(maximumFrames)) throw invalidData('The PCM batch frame limit is invalid')
  const first = blocks[0]
  if (!first) return null
  validateBatchBlock(first)
  let frames = first.frames
  let blockCount = 1
  for (let index = 1; index < blocks.length; index += 1) {
    const next = blocks[index]!
    const expectedTimestamp = first.timestamp + Math.round(frames * 1_000_000 / first.sampleRate)
    if (next.epoch !== first.epoch || next.channels !== first.channels || next.sampleRate !== first.sampleRate
      || Math.abs(next.timestamp - expectedTimestamp) > 1 || frames + next.frames > maximumFrames) break
    validateBatchBlock(next)
    frames += next.frames
    blockCount += 1
  }
  if (blockCount === 1) return { block: first, blockCount }
  const data = new Float32Array(frames * first.channels)
  let offset = 0
  for (let index = 0; index < blockCount; index += 1) {
    const next = blocks[index]!
    data.set(next.data, offset)
    offset += next.data.length
  }
  return { block: { ...first, frames, data, duration: Math.round(frames * 1_000_000 / first.sampleRate) }, blockCount }
}

function validateBatchBlock(block: PcmBlock): void {
  if (!positive(block.frames) || !positive(block.channels) || block.channels > 2 || !positive(block.sampleRate)
    || !safeMicros(block.timestamp) || !safeMicros(block.duration) || !safeMicros(block.epoch)
    || !Number.isSafeInteger(block.frames * block.channels) || block.data.length !== block.frames * block.channels
    || Math.abs(block.duration - Math.round(block.frames * 1_000_000 / block.sampleRate)) > 1
    || !Number.isSafeInteger(block.timestamp + block.duration)) throw invalidData('The held PCM block is invalid')
}

export function normalizeAudioData(data: AudioDataLike, epoch: number, sourceTimestamp: Micros | null = null): PcmBlock {
  try {
    const frames = data.numberOfFrames
    const channels = data.numberOfChannels
    const sampleRate = data.sampleRate
    const timestamp = sourceTimestamp ?? data.timestamp
    const duration = data.duration
    if (!positive(frames) || !positive(sampleRate) || !safeMicros(timestamp) || !Number.isSafeInteger(epoch) || epoch < 0) {
      throw invalidData('AudioData timing or dimensions are invalid')
    }
    if (!positive(channels) || channels > 2) throw audioError(ErrorCodes.AUDIO_CHANNEL_LAYOUT_UNSUPPORTED, 'Only mono and stereo AudioData are supported', false)
    const expectedDuration = Math.round(frames * 1_000_000 / sampleRate)
    if (duration !== null && (!safeMicros(duration) || Math.abs(duration - expectedDuration) > 2)) {
      throw invalidData('AudioData duration is inconsistent with its frame count')
    }
    const planar = Array.from({ length: channels }, () => new Float32Array(frames))
    for (let channel = 0; channel < channels; channel += 1) {
      data.copyTo(planar[channel] as Float32Array, { planeIndex: channel, format: 'f32-planar' })
    }
    const interleaved = new Float32Array(frames * channels)
    for (let frame = 0; frame < frames; frame += 1) {
      for (let channel = 0; channel < channels; channel += 1) interleaved[frame * channels + channel] = planar[channel]?.[frame] ?? 0
    }
    return { data: interleaved, frames, channels, sampleRate, timestamp, duration: expectedDuration, epoch }
  } catch (cause) {
    if (typeof cause === 'object' && cause !== null && 'code' in cause) throw cause
    throw invalidData('AudioData could not be converted to Float32 PCM', cause)
  } finally {
    try { data.close() } catch { /* ownership is still released */ }
  }
}

export function trimPcmBefore(block: PcmBlock, target: Micros): PcmBlock | null {
  if (!safeMicros(target)) throw invalidData('The PCM trim target is invalid')
  const end = block.timestamp + block.duration
  if (!Number.isSafeInteger(end)) throw invalidData('The PCM block end time overflowed')
  if (end <= target) return null
  if (block.timestamp >= target) return block
  const trimFrames = Math.min(block.frames, Math.ceil((target - block.timestamp) * block.sampleRate / 1_000_000))
  if (trimFrames >= block.frames) return null
  const data = block.data.slice(trimFrames * block.channels)
  const frames = block.frames - trimFrames
  const timestamp = block.timestamp + Math.round(trimFrames * 1_000_000 / block.sampleRate)
  return { ...block, data, frames, timestamp, duration: Math.round(frames * 1_000_000 / block.sampleRate) }
}

export class PcmStreamProcessor {
  readonly #outputSampleRate: number
  #resampler: StreamingLinearResampler | null = null
  #inputSampleRate: number | null = null
  #channels: number | null = null
  #timelineEpoch: number | null = null
  #timelineAnchor: Micros | null = null
  #timelineFrames = 0

  constructor(outputSampleRate: number) {
    if (!positive(outputSampleRate)) throw audioError(ErrorCodes.AUDIO_RESAMPLE_FAILED, 'The output sample rate is invalid', false)
    this.#outputSampleRate = outputSampleRate
  }

  /** Align PCM to source timestamps; epoch changes start a new sample timeline. */
  process(data: AudioDataLike, epoch: number, trimBefore: Micros | null = null, sourceTimestamp: Micros | null = null): PcmBlock | null {
    let block = normalizeAudioData(data, epoch, sourceTimestamp)
    if (this.#timelineEpoch !== epoch) {
      this.reset()
      this.#timelineEpoch = epoch
    }
    if (trimBefore !== null) {
      const trimmed = trimPcmBefore(block, trimBefore)
      if (!trimmed) return null
      block = trimmed
    }
    if (this.#inputSampleRate !== block.sampleRate || this.#channels !== block.channels || this.#resampler === null) {
      this.#inputSampleRate = block.sampleRate
      this.#channels = block.channels
      this.#resampler = new StreamingLinearResampler(block.sampleRate, this.#outputSampleRate, block.channels)
    }
    let output = this.#resampler.process(block.data)
    this.#timelineAnchor ??= block.timestamp
    const timestamp = this.#timelineAnchor + Math.round(this.#timelineFrames * 1_000_000 / this.#outputSampleRate)
    const delta = block.timestamp - timestamp
    // Container time bases often round each block to a millisecond. Compare to
    // the cumulative sample timeline, tolerating that rounding without adding
    // the error again for every block. Real overlaps must not advance the clock.
    if (delta < -1000) {
      const cropFrames = Math.min(output.length / block.channels, Math.round(-delta * this.#outputSampleRate / 1_000_000))
      output = output.slice(cropFrames * block.channels)
    } else if (delta > 1000) {
      // Bound allocation for untrusted timestamps. A large discontinuity needs
      // an epoch reset rather than an unbounded silent PCM allocation.
      if (delta > 1_000_000) throw invalidData('The PCM timestamp gap exceeds one second; reset the stream epoch')
      const gapFrames = Math.round(delta * this.#outputSampleRate / 1_000_000)
      const padded = new Float32Array(gapFrames * block.channels + output.length)
      padded.set(output, gapFrames * block.channels)
      output = padded
    }
    const frames = output.length / block.channels
    if (frames === 0) return null
    this.#timelineFrames += frames
    return { ...block, timestamp, data: output, frames, sampleRate: this.#outputSampleRate, duration: Math.round(frames * 1_000_000 / this.#outputSampleRate) }
  }

  reset(): void {
    this.#resampler?.reset()
    this.#resampler = null
    this.#inputSampleRate = null
    this.#channels = null
    this.#timelineEpoch = null
    this.#timelineAnchor = null
    this.#timelineFrames = 0
  }
}

function positive(value: number): boolean { return Number.isSafeInteger(value) && value > 0 }
function safeMicros(value: number): boolean { return Number.isSafeInteger(value) && value >= 0 }
function invalidData(message: string, cause?: unknown) { return audioError(ErrorCodes.WEBCODECS_AUDIO_DATA_INVALID, message, false, cause) }
