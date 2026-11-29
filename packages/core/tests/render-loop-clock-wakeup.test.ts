import { describe, expect, it, vi } from 'vitest'
import type { AudioClockSnapshot, GpuVideoFrame } from '@mx-player-max/types'
import type { ManagedVideoRenderer } from '@mx-player-max/renderers'
import { CustomRenderLoop } from '../src/custom/render-loop'

function setup(options: { epoch?: number; mediaTime?: number; interval?: number | null } = {}) {
  let serial = 0
  let mediaTime = options.mediaTime ?? 0
  let epoch = options.epoch ?? 0
  let interval: number | null = options.interval ?? 4
  const raf = new Map<number, (time: number) => void>()
  const timers = new Map<number, () => void>()
  const outputStats = { presentedFrames: 0 } as ManagedVideoRenderer['stats']
  const output = {
    get stats() { return outputStats },
    renderTexture: vi.fn((frame: GpuVideoFrame): void => { outputStats.presentedFrames++; frame.release() }),
    noteSchedule: vi.fn(),
  } as unknown as ManagedVideoRenderer
  const read = vi.fn<() => Promise<{ kind: 'gpu'; frame: GpuVideoFrame } | null>>()
  const error = vi.fn()
  const frame = (timestamp = 0, frameEpoch = epoch): { kind: 'gpu'; frame: GpuVideoFrame } => ({ kind: 'gpu', frame: {
    texture: {} as GPUTexture, width: 1280, height: 720, timestamp, epoch: frameEpoch, release: vi.fn(),
  } })
  const requestTimeout = vi.fn((callback: () => void, delay: number): number => {
    const id = ++serial; timers.set(id, callback); return id
  })
  const cancelTimeout = vi.fn((id: number): void => { timers.delete(id) })
  const cancelRaf = vi.fn((id: number): void => { raf.delete(id) })
  const loop = new CustomRenderLoop({
    readVideoFrame: async () => null, readRenderableFrame: read, renderer: output, isActive: () => true, onError: error,
    keepAliveWhenEmpty: true, prefetch: false,
    getClock: (): AudioClockSnapshot => ({ source: 'audio-context', mediaTime, epoch, contextTime: 0,
      renderedFrames: 0, sampleRate: 48000, playbackRate: 1, running: true, underrun: false }),
    requestAnimationFrame: callback => { const id = ++serial; raf.set(id, callback); return id }, cancelAnimationFrame: cancelRaf,
    getClockWakeupIntervalMs: () => interval, requestTimeout, cancelTimeout,
  })
  const wake = (): void => { const next = timers.entries().next().value as [number, () => void] | undefined; if (next) { timers.delete(next[0]); next[1]() } }
  return { loop, read, error, frame, raf, timers, output, requestTimeout, cancelTimeout, cancelRaf, wake,
    setClock(time: number, nextEpoch = epoch): void { mediaTime = time; epoch = nextEpoch },
    setInterval(value: number | null): void { interval = value },
  }
}
async function settle(): Promise<void> { for (let index = 0; index < 8; index++) await Promise.resolve() }

describe('CustomRenderLoop optional clock wakeup', () => {
  it('can present a ready frame when rAF has not fired and releases it exactly once', async () => {
    const f = setup(), value = f.frame(); f.read.mockResolvedValueOnce(value).mockResolvedValue(null)
    f.loop.start(); expect(f.raf.size).toBe(1); expect(f.timers.size).toBe(1)
    f.wake(); await settle()
    expect(f.output.renderTexture).toHaveBeenCalledOnce(); expect(value.frame.release).toHaveBeenCalledOnce()
    expect(f.cancelRaf).toHaveBeenCalledOnce(); expect(f.requestTimeout).toHaveBeenCalledWith(expect.any(Function), 4)
    f.loop.close(); expect(f.raf.size).toBe(0); expect(f.timers.size).toBe(0)
  })

  it('races rAF and timeout once even when the losing callback was already queued', async () => {
    const f = setup(); f.read.mockResolvedValue(f.frame())
    f.loop.start(); const losing = [...f.timers.values()][0]; const winning = [...f.raf.values()][0]
    winning?.(0); losing?.(); await settle()
    expect(f.read).toHaveBeenCalledOnce(); expect(f.output.renderTexture).toHaveBeenCalledOnce()
    f.loop.close()
  })

  it('never starts a second read while a canceled generation is still resolving', async () => {
    const f = setup(); let resolve!: (value: ReturnType<typeof f.frame>) => void
    f.read.mockImplementationOnce(() => new Promise(done => { resolve = done })).mockResolvedValue(null)
    f.loop.start(); f.wake(); f.loop.pause(); f.setClock(0, 1); f.loop.start(); f.wake(); await settle()
    expect(f.read).toHaveBeenCalledOnce()
    const old = f.frame(0, 0); resolve(old); await f.loop.settlePending(); await settle()
    expect(old.frame.release).toHaveBeenCalledOnce(); expect(f.output.renderTexture).not.toHaveBeenCalled()
    f.loop.close()
  })

  it('retains an early frame without reading another and still follows the audio clock', async () => {
    const f = setup(), value = f.frame(100000); f.read.mockResolvedValue(value)
    f.loop.start(); f.wake(); await settle(); f.wake(); await settle()
    expect(f.read).toHaveBeenCalledOnce(); expect(f.output.renderTexture).not.toHaveBeenCalled()
    f.setClock(100000); f.wake(); await settle()
    expect(f.output.renderTexture).toHaveBeenCalledOnce(); expect(value.frame.release).toHaveBeenCalledOnce()
    f.loop.close()
  })

  it('keeps the existing 50ms late threshold and drops old epochs', async () => {
    for (const { time, epoch, frameEpoch, drop } of [
      { time: 50000, epoch: 0, frameEpoch: 0, drop: false },
      { time: 50001, epoch: 0, frameEpoch: 0, drop: true },
      { time: 0, epoch: 1, frameEpoch: 0, drop: true },
    ]) {
      const f = setup({ mediaTime: time, epoch }), value = f.frame(0, frameEpoch); f.read.mockResolvedValue(value)
      f.loop.start(); f.wake(); await settle()
      expect(f.output.renderTexture).toHaveBeenCalledTimes(drop ? 0 : 1); expect(value.frame.release).toHaveBeenCalledOnce()
      f.loop.close()
    }
  })

  it('canceling or closing invalidates callbacks even after playback resumes', async () => {
    const f = setup(); f.read.mockResolvedValue(null); f.loop.start()
    const oldRaf = [...f.raf.values()][0], oldWake = [...f.timers.values()][0]
    f.loop.pause(); f.loop.start(); oldRaf?.(0); oldWake?.(); await settle()
    expect(f.read).not.toHaveBeenCalled()
    f.loop.close(); for (const wake of f.timers.values()) wake(); await settle()
    expect(f.read).not.toHaveBeenCalled(); expect(f.raf.size).toBe(0); expect(f.timers.size).toBe(0)
  })

  it('does not poll when disabled or given an invalid interval', () => {
    for (const interval of [null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1001]) {
      const f = setup(); f.setInterval(interval); f.loop.start()
      expect(f.requestTimeout).not.toHaveBeenCalled(); expect(f.raf.size).toBe(1)
      f.loop.close()
    }
  })
})
