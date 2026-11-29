import { describe, expect, it, vi } from 'vitest'
import type { AudioClockSnapshot, GpuVideoFrame } from '@mx-player-max/types'
import type { ManagedVideoRenderer } from '@mx-player-max/renderers'
import { CustomRenderLoop, type CustomRenderableFrame } from '../src/custom/render-loop'

function deferred(): { promise: Promise<void>; resolve(): void; reject(error: Error): void } {
  let resolve!: () => void, reject!: (error: Error) => void
  const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail })
  void promise.catch(() => {})
  return { promise, resolve, reject }
}
async function flush(): Promise<void> { for (let index = 0; index < 16; index++) await Promise.resolve() }
function setup(handleDelivery?: Promise<void>) {
  let mediaTime = 0, epoch = 3
  const callbacks: Array<(time: number) => void> = [], errors = vi.fn(), presented = vi.fn(), schedule = vi.fn()
  const stats = { presentedFrames: 0 } as ManagedVideoRenderer['stats']
  const renderTexture = vi.fn(() => { stats.presentedFrames++ })
  const renderer = { stats, renderTexture, noteSchedule: schedule } as unknown as ManagedVideoRenderer
  const getClock = (): AudioClockSnapshot => ({ source: 'audio-context', mediaTime, contextTime: mediaTime / 1e6,
    renderedFrames: 0, sampleRate: 48000, playbackRate: 1, running: true, underrun: false, epoch })
  const pending: Array<CustomRenderableFrame & { completion: Promise<void> }> = []
  const read = vi.fn(async () => { await handleDelivery; return pending.shift() ?? null })
  const loop = new CustomRenderLoop({ readVideoFrame: async () => null, readRenderableFrame: read,
    getClock, renderer, onError: errors, onPresented: presented, isActive: () => true, prefetch: true, keepAliveWhenEmpty: true,
    requestAnimationFrame: callback => { callbacks.push(callback); return callbacks.length }, cancelAnimationFrame: vi.fn() })
  const make = (timestamp: number, completion = deferred()) => {
    const release = vi.fn(), frame = { texture: {} as GPUTexture, width: 1280, height: 720, timestamp, epoch, release } satisfies GpuVideoFrame
    const value = { kind: 'gpu' as const, frame, completion: completion.promise }
    pending.push(value)
    return { value, completion, release }
  }
  return { loop, read, make, errors, renderTexture, presented, schedule,
    tick: (): void => { callbacks.shift()?.(0) }, time: (value: number): void => { mediaTime = value }, epoch: (value: number): void => { epoch = value } }
}
describe('bounded submitted GPU frames', () => {
  it('waits for a late handle and its GPU fence before stage mutation after pause', async () => {
    const delivery = deferred(), s = setup(delivery.promise), first = s.make(0)
    s.loop.start(); s.tick(); await flush()
    expect(s.read).toHaveBeenCalledOnce()
    s.loop.pause()
    let settled = false
    const settling = s.loop.settlePending().then(() => { settled = true })
    delivery.resolve(); await flush()
    expect(settled).toBe(false)
    expect(first.release).not.toHaveBeenCalled()
    first.completion.resolve(); await settling; await flush()
    expect(first.release).toHaveBeenCalledOnce()
    expect(s.renderTexture).not.toHaveBeenCalled()
    expect(s.errors).not.toHaveBeenCalled()
    s.loop.close()
  })
  it('records the second frame while the first completes and presents only completed work', async () => {
    const s = setup(), first = s.make(0), second = s.make(16667)
    s.loop.start(); s.tick(); await flush()
    expect(s.read).toHaveBeenCalledTimes(2)
    expect(s.renderTexture).not.toHaveBeenCalled(); expect(s.presented).not.toHaveBeenCalled()
    expect(s.loop.retainedFrame).toBe(first.value)
    first.completion.resolve(); await flush()
    expect(s.renderTexture).toHaveBeenCalledExactlyOnceWith(first.value.frame)
    s.time(16667); s.tick(); await flush(); expect(s.renderTexture).toHaveBeenCalledOnce()
    second.completion.resolve(); await flush()
    expect(s.renderTexture).toHaveBeenCalledTimes(2); expect(s.errors).not.toHaveBeenCalled()
    s.loop.close(); await s.loop.settlePending()
  })
  it('bounds submissions across repeated wakes and settles both outputs before cleanup completes', async () => {
    const s = setup(), first = s.make(0), second = s.make(16667)
    s.make(33333); s.loop.start(); s.tick(); await flush()
    for (let index = 0; index < 4; index++) { s.tick(); await flush() }
    expect(s.read).toHaveBeenCalledTimes(2)
    s.loop.close(); await flush()
    expect(first.release).not.toHaveBeenCalled(); expect(second.release).not.toHaveBeenCalled()
    let settled = false
    const settling = s.loop.settlePending().then(() => { settled = true })
    first.completion.resolve(); await flush(); expect(settled).toBe(false)
    second.completion.resolve(); await settling; await flush()
    expect(first.release).toHaveBeenCalledOnce(); expect(second.release).toHaveBeenCalledOnce()
    expect(s.renderTexture).not.toHaveBeenCalled()
  })
  it('checks the audio clock, epoch and original 50ms late limit again after GPU completion', async () => {
    for (const stale of [false, true]) {
      const s = setup(), first = s.make(0), next = s.make(16667)
      s.loop.start(); s.tick(); await flush(); s.time(51000); if (stale) s.epoch(4)
      first.completion.resolve(); await flush()
      expect(s.renderTexture).not.toHaveBeenCalled(); expect(s.presented).not.toHaveBeenCalled()
      expect(first.release).toHaveBeenCalledOnce(); expect(s.schedule).toHaveBeenCalledWith('drop')
      s.loop.close(); next.completion.resolve(); await s.loop.settlePending(); await flush()
      expect(next.release).toHaveBeenCalledOnce()
    }
  })
  it('releases and reports a rejected completion once without presenting it', async () => {
    const s = setup(), first = s.make(0), next = s.make(16667)
    s.loop.start(); s.tick(); await flush(); first.completion.reject(new Error('GPU work failed')); await flush()
    expect(s.errors).toHaveBeenCalledOnce(); expect(s.renderTexture).not.toHaveBeenCalled()
    expect(first.release).toHaveBeenCalledOnce()
    s.loop.close(); next.completion.resolve(); await s.loop.settlePending(); await flush()
    expect(next.release).toHaveBeenCalledOnce()
  })
})
