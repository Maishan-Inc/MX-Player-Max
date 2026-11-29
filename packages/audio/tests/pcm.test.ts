import { describe, expect, it, vi } from 'vitest'
import { ErrorCodes } from '@mx-player-max/types'
import { normalizeAudioData, PcmStreamProcessor, trimPcmBefore, type AudioDataLike } from '../src/index'

function fakeAudioData(options: { frames?: number; channels?: number; sampleRate?: number; timestamp?: number; duration?: number | null; planes?: number[][] } = {}) {
  const frames = options.frames ?? 4
  const channels = options.channels ?? 2
  const planes = options.planes ?? [[1, 2, 3, 4], [10, 20, 30, 40]]
  const close = vi.fn()
  const value: AudioDataLike = {
    numberOfFrames: frames, numberOfChannels: channels, sampleRate: options.sampleRate ?? 48_000,
    timestamp: options.timestamp ?? 0, duration: options.duration === undefined ? Math.round(frames * 1_000_000 / (options.sampleRate ?? 48_000)) : options.duration,
    copyTo(destination, copyOptions) { (destination as Float32Array).set(planes[copyOptions.planeIndex] ?? []) }, close,
  }
  return { value, close }
}

describe('AudioData PCM normalization', () => {
  it('keeps repeated overlapping Opus blocks on their timestamp timeline over two minutes', () => {
    const processor = new PcmStreamProcessor(48_000)
    let frames = 0
    // A repeated compressed stream can retain a complete 20 ms Opus tail while
    // its successor starts 13 ms earlier. PCM must not add those tails to the clock.
    for (let index = 0; index < 6040; index += 1) {
      const timestamp = index * 20_000 - Math.floor(index / 151) * 13_000
      const data = fakeAudioData({ frames: 960, channels: 1, timestamp, planes: [Array.from({ length: 960 }, () => 0.25)] })
      const block = processor.process(data.value, 0)
      if (block) {
        expect(Math.abs(block.timestamp - Math.round(frames * 1_000_000 / 48_000))).toBeLessThanOrEqual(1)
        frames += block.frames
      }
      expect(data.close).toHaveBeenCalledOnce()
    }
    const end = 6040 * 20_000 - Math.floor(6039 / 151) * 13_000
    expect(Math.abs(frames * 1_000_000 / 48_000 - end)).toBeLessThanOrEqual(1000)
  })

  it('sample-crops overlaps, drops duplicate PCM, and pads timestamp gaps with bounded silence', () => {
    const processor = new PcmStreamProcessor(8_000)
    const data = (timestamp: number, value: number) => fakeAudioData({ frames: 32, channels: 1, sampleRate: 8_000, timestamp, planes: [Array.from({ length: 32 }, () => value)] })
    expect(processor.process(data(0, 1).value, 0)?.frames).toBe(32)
    const overlap = processor.process(data(2_000, 2).value, 0)
    expect(overlap).toMatchObject({ timestamp: 4_000, frames: 16, duration: 2_000 })
    expect([...overlap!.data]).toEqual(Array.from({ length: 16 }, () => 2))
    expect(processor.process(data(2_000, 3).value, 0)).toBeNull()
    const gap = processor.process(data(8_000, 4).value, 0)
    expect(gap).toMatchObject({ timestamp: 6_000, frames: 48, duration: 6_000 })
    expect([...gap!.data]).toEqual([...Array.from({ length: 16 }, () => 0), ...Array.from({ length: 32 }, () => 4)])
    expect(() => processor.process(data(2_000_000, 5).value, 0)).toThrowError(expect.objectContaining({ code: ErrorCodes.WEBCODECS_AUDIO_DATA_INVALID }))
    processor.reset()
    expect(processor.process(data(2_000_000, 6).value, 1)).toMatchObject({ timestamp: 2_000_000, frames: 32 })
  })

  it('absorbs millisecond container rounding without progressively deleting samples', () => {
    const processor = new PcmStreamProcessor(48_000)
    let frames = 0
    for (let index = 0; index < 200; index += 1) {
      const timestamp = Math.round(index * 1024 / 48) * 1000
      const data = fakeAudioData({ frames: 1024, channels: 1, timestamp, planes: [Array.from({ length: 1024 }, () => 1)] })
      frames += processor.process(data.value, 0)?.frames ?? 0
    }
    expect(frames).toBe(200 * 1024)
  })

  it('copies planar AudioData to interleaved Float32 and closes ownership immediately', () => {
    const data = fakeAudioData()
    const block = normalizeAudioData(data.value, 3)
    expect([...block.data]).toEqual([1, 10, 2, 20, 3, 30, 4, 40])
    expect(block).toMatchObject({ frames: 4, channels: 2, sampleRate: 48_000, epoch: 3 })
    expect(data.close).toHaveBeenCalledOnce()
  })

  it('closes invalid AudioData and refuses unknown layouts or timing', () => {
    const multichannel = fakeAudioData({ channels: 6, planes: Array.from({ length: 6 }, () => [0, 0, 0, 0]) })
    expect(() => normalizeAudioData(multichannel.value, 0)).toThrowError(expect.objectContaining({ code: ErrorCodes.AUDIO_CHANNEL_LAYOUT_UNSUPPORTED }))
    expect(multichannel.close).toHaveBeenCalledOnce()
    const invalid = fakeAudioData({ timestamp: -1 })
    expect(() => normalizeAudioData(invalid.value, 0)).toThrowError(expect.objectContaining({ code: ErrorCodes.WEBCODECS_AUDIO_DATA_INVALID }))
    expect(invalid.close).toHaveBeenCalledOnce()
  })

  it('drops full preroll blocks and sample-crops a block crossing the seek target', () => {
    const data = fakeAudioData({ frames: 4, channels: 1, sampleRate: 1_000, timestamp: 10_000, duration: 4_000, planes: [[1, 2, 3, 4]] })
    const block = normalizeAudioData(data.value, 1)
    expect(trimPcmBefore(block, 14_000)).toBeNull()
    const cropped = trimPcmBefore(block, 12_000)
    expect(cropped?.timestamp).toBe(12_000)
    expect([...cropped!.data]).toEqual([3, 4])
  })

  it('keeps resampler state inside the stream processor and closes every AudioData', () => {
    const processor = new PcmStreamProcessor(24_000)
    const first = fakeAudioData({ frames: 4, channels: 1, sampleRate: 48_000, planes: [[0, 1, 2, 3]] })
    const second = fakeAudioData({ frames: 4, channels: 1, sampleRate: 48_000, timestamp: 83, planes: [[4, 5, 6, 7]] })
    expect(processor.process(first.value, 0)?.data.length).toBeGreaterThan(0)
    expect(processor.process(second.value, 0)?.data.length).toBeGreaterThan(0)
    expect(first.close).toHaveBeenCalledOnce()
    expect(second.close).toHaveBeenCalledOnce()
  })
})
