import { describe, expect, it, vi } from 'vitest'
import type { AudioClockSnapshot, DecodedVideoFrame } from '@mx-player-max/types'
import type { ManagedVideoRenderer } from '@mx-player-max/renderers'
import { CustomRenderLoop, type CustomRenderableFrame } from '../src/custom/render-loop'

async function settle(): Promise<void> {
  for (let index = 0; index < 12; index += 1) await Promise.resolve()
}

describe('clock-slot prefetch boundary', () => {
  it('reads the current slot on the next wake after an earlier prefetch returned empty', async () => {
    let mediaTime = 0
    const callbacks = new Map<number, (time: number) => void>()
    let nextId = 0, presentedFrames = 0
    const read = vi.fn<() => Promise<CustomRenderableFrame | null>>()
    const frame = (timestamp: number): CustomRenderableFrame => ({ kind: 'video', frame: {
      frame: { close: vi.fn() } as unknown as VideoFrame, timestamp, duration: 16_667, epoch: 0,
    } })
    read.mockResolvedValueOnce(frame(0)).mockResolvedValueOnce(null).mockResolvedValueOnce(frame(16_667)).mockResolvedValue(null)
    const clock = (): AudioClockSnapshot => ({ source: 'audio-context', mediaTime, contextTime: mediaTime,
      renderedFrames: Math.round(mediaTime * 48_000 / 1_000_000), sampleRate: 48_000,
      playbackRate: 1, running: true, underrun: false, epoch: 0 })
    const renderer = { stats: { get presentedFrames(): number { return presentedFrames } },
      render: vi.fn(() => { presentedFrames += 1 }), noteSchedule: vi.fn(),
    } as unknown as ManagedVideoRenderer
    const loop = new CustomRenderLoop({ readVideoFrame: async (): Promise<DecodedVideoFrame | null> => null,
      readRenderableFrame: read, getClock: clock, renderer, onError: vi.fn(), isActive: () => true,
      keepAliveWhenEmpty: true, prefetch: true,
      requestAnimationFrame: callback => { const id = ++nextId; callbacks.set(id, callback); return id },
      cancelAnimationFrame: id => { callbacks.delete(id) },
    })
    const wake = async (): Promise<void> => {
      const entry = callbacks.entries().next().value as [number, (time: number) => void] | undefined
      if (!entry) throw new Error('Missing scheduled wake')
      callbacks.delete(entry[0]); entry[1](mediaTime / 1000); await settle()
    }
    try {
      loop.start(); await wake()
      expect(presentedFrames).toBe(1)
      expect(read).toHaveBeenCalledTimes(2)
      mediaTime = 16_667
      await wake()
      expect(presentedFrames).toBe(2)
    } finally { loop.close(); await settle() }
  })
})
