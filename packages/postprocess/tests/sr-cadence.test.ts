import { describe, expect, it, vi } from 'vitest'
import { AiPipeline, type PipelineFrame } from '../src/index'

const frame = (timestamp: number): PipelineFrame => ({ location: 'gpu', texture: {} as GPUTexture, width: 640, height: 360, timestamp, release: vi.fn() })
function pipeline(fps = 30): AiPipeline {
  const frames = Array.from({ length: 80 }, (_, index) => frame(Math.round(index * 1_000_000 / fps)))
  return new AiPipeline({
    upstream: { epoch: 0, endOfStream: false, peekAt: t => frames.filter(value => value.timestamp <= t).at(-1) ?? null, peekNext: t => frames.find(value => value.timestamp > t) ?? null },
    superResolution: { id: 'sr-contract', process: async input => frame(input.timestamp), outputSize: (width, height) => ({ width, height }), close: vi.fn() },
    sourceFps: fps, targetFps: fps, allowDegradation: false,
  })
}
function release(output: PipelineFrame | null): void { if (output?.location === 'gpu') output.release() }

describe('SR source cadence', () => {
  it('preserves the next displayable source after a delayed presentation callback', async () => {
    const player = pipeline()
    release(await player.frameAt(0, 0))
    const output = await player.frameAt(player.nextRequestTime(50_000, 1), 0)
    expect(output?.timestamp).toBe(33_333)
    expect(player.diagnostics.enhancedFrames).toBe(2)
    release(output); player.close()
  })
  it('catches up to an integer-rounded source within the unchanged late-drop window', async () => {
    const player = pipeline()
    release(await player.frameAt(0, 0))
    const output = await player.frameAt(player.nextRequestTime(500_000, 1), 0)
    expect(output?.timestamp).toBe(466_667)
    expect(500_000 - (output?.timestamp ?? 0)).toBeLessThan(50_000)
    release(output); player.close()
  })
  it('applies playback rate to the bounded catch-up window', async () => {
    const player = pipeline(24)
    release(await player.frameAt(0, 0))
    const output = await player.frameAt(player.nextRequestTime(250_000, .5), 0, .5)
    expect(output?.timestamp).toBe(208_333)
    release(output); player.close()
  })
  it('resets cadence on seek and discards a late request from the old epoch', async () => {
    const player = pipeline()
    release(await player.frameAt(0, 0))
    player.reset(1)
    expect(await player.frameAt(player.nextRequestTime(0, 1), 0)).toBeNull()
    const output = await player.frameAt(player.nextRequestTime(0, 1), 1)
    expect(output?.timestamp).toBe(33_333)
    release(output); player.close()
  })
})
