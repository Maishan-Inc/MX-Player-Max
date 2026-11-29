import { describe, expect, it } from 'vitest'
import { AiPipeline, type PipelineFrame } from '@mx-player-max/postprocess'
import type { AudioClockSnapshot, GpuVideoFrame } from '@mx-player-max/types'
import type { ManagedVideoRenderer } from '@mx-player-max/renderers'
import { CustomRenderLoop } from '../src/custom/render-loop'

describe('SR with jittered display callbacks', () => {
  it('keeps 30 FPS source cadence and releases every generated output after draining', async () => {
    let now = 0, id = 0, generated = 0, released = 0
    const events = new Map<number, { at: number; run(): void }>()
    const gaps = [8, 8, 8, 47], callbacks: number[] = []
    for (let time = 0, tick = 0; time < 6100; tick++) { time += gaps[tick % gaps.length] ?? 0; callbacks.push(time) }
    const inputs: PipelineFrame[] = Array.from({ length: 200 }, (_, index) => ({ location: 'gpu', texture: {} as GPUTexture, width: 640, height: 360, timestamp: Math.round(index * 1_000_000 / 30), release: () => { throw new Error('The SR chain borrows source frames') } }))
    const player = new AiPipeline({ upstream: { epoch: 0, endOfStream: false, peekAt: t => inputs.filter(input => input.timestamp <= t).at(-1) ?? null, peekNext: t => inputs.find(input => input.timestamp > t) ?? null },
      superResolution: { id: 'virtual-cost-sr', process: async input => {
        await new Promise<void>(resolve => { events.set(++id, { at: now + 7.7, run: resolve }) })
        generated++
        return { location: 'gpu', texture: {} as GPUTexture, width: 1280, height: 720, timestamp: input.timestamp, release: () => { released++ } }
      }, outputSize: (width, height) => ({ width: width * 2, height: height * 2 }), close: () => {} },
      sourceFps: 30, targetFps: 30, now: () => now, allowDegradation: false,
    })
    const stats = { presentedFrames: 0 } as ManagedVideoRenderer['stats'], errors: string[] = [], timestamps: number[] = []
    const renderer = { stats, renderTexture: (output: GpuVideoFrame) => { stats.presentedFrames++; output.release() }, noteSchedule: () => {} } as unknown as ManagedVideoRenderer
    const clock = (): AudioClockSnapshot => ({ source: 'audio-context', mediaTime: Math.round(Math.floor(now / (128_000 / 48_000)) * (128_000 / 48_000) * 1000), contextTime: Math.round(now * 1000), renderedFrames: 0, sampleRate: 48_000, playbackRate: 1, running: true, underrun: false, epoch: 0 })
    const loop = new CustomRenderLoop({ readVideoFrame: async () => null, readRenderableFrame: async () => {
      const output = await player.frameAt(player.nextRequestTime(clock().mediaTime, 1), 0)
      return output?.location === 'gpu' ? { kind: 'gpu', frame: output } : null
    }, getClock: clock, renderer, isActive: () => true, keepAliveWhenEmpty: true, prefetch: true, onError: error => { errors.push(error.message) }, onPresented: sample => { timestamps.push(sample.timestamp) },
      requestAnimationFrame: callback => { const key = ++id; events.set(key, { at: callbacks.find(time => time > now + 1e-7) ?? 6100, run: () => callback(now) }); return key }, cancelAnimationFrame: key => { events.delete(key) },
    })
    const nextEvent = async (): Promise<void> => {
      const entry = [...events].sort((a, b) => a[1].at - b[1].at)[0]
      if (!entry) throw new Error('Expected a scheduled read or callback')
      events.delete(entry[0]); now = entry[1].at; entry[1].run()
      for (let micro = 0; micro < 10; micro++) await Promise.resolve()
    }
    loop.start()
    while (now < 6000 && events.size > 0) await nextEvent()
    const measuredAt = now
    loop.close(); player.close()
    while (events.size > 0) await nextEvent()
    await loop.settlePending()
    expect(errors).toEqual([])
    expect(generated).toBe(released)
    expect(stats.presentedFrames / (measuredAt / 1000)).toBeGreaterThanOrEqual(28.5)
    expect(timestamps.slice(1).every((timestamp, i) => timestamp - (timestamps[i] ?? 0) <= 33_334)).toBe(true)
  })
})
