import { describe, expect, it, vi } from 'vitest'
import { AiPipeline, type PipelineFrame, type TemporalStage } from '../src/index'

type CpuFrame = Extract<PipelineFrame, { location: 'cpu' }>
type GpuFrame = Extract<PipelineFrame, { location: 'gpu' }>
interface SimulatedWork {
  readonly output: GpuFrame
  readonly finish: () => void
  readonly returned: ReturnType<typeof vi.fn>
}

describe('queued completion latency and the next presentation slot', () => {
  // These are CPU contract fixtures, with explicit simulated GPU handles.
  // Actual full-model, PCM and FPS evidence is collected separately.
  it.each([1, 1.25])('keeps the next still-renderable grid slot at %sx while two outputs are queued', async rate => {
    const period = 1_000_000 / 30, step = 1_000_000 / 60 * rate
    const frames = new Map<number, CpuFrame>(), work: SimulatedWork[] = []
    const closeInput = vi.fn(), closeStage = vi.fn()
    let now = 0
    const source = (index: number): CpuFrame => {
      let result = frames.get(index)
      if (!result) {
        result = { location: 'cpu', timestamp: Math.round(index * period),
          frame: { displayWidth: 1280, displayHeight: 720, close: closeInput } as unknown as VideoFrame }
        frames.set(index, result)
      }
      return result
    }
    const submit = (a: PipelineFrame, b: PipelineFrame, phase: number): GpuFrame => {
      let finish!: () => void
      const completion = new Promise<void>(resolve => { finish = resolve })
      const returned = vi.fn()
      const output: GpuFrame = { location: 'gpu', texture: {} as GPUTexture, width: 1280, height: 720,
        timestamp: Math.round(a.timestamp + (b.timestamp - a.timestamp) * phase), completion, release: returned }
      work.push({ output, finish, returned })
      return output
    }
    const stage: TemporalStage = { id: 'simulated-queued-cadence', close: closeStage,
      synthesize: async (a, b, phase) => { const output = submit(a, b, phase); await output.completion; return output },
      synthesizeQueued: async (a, b, phase) => submit(a, b, phase) }
    const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: false,
      peekAt: time => source(Math.max(0, Math.floor(time / period))), peekNext: timestamp => source(Math.round(timestamp / period) + 1) },
      interpolation: stage, sourceFps: 30, targetFps: 60, frameBudgetRatio: .6, allowDegradation: false, now: () => now })
    let lastTimestamp = -1
    try {
      for (let pair = 0; pair < 20; pair++) {
        const first = await pipeline.submitFrameAt(Math.ceil((pair * 8 + 1) * step) + 1, 0, rate)
        now += 15
        const second = await pipeline.submitFrameAt(Math.ceil((pair * 8 + (rate === 1 ? 3 : 2)) * step) + 1, 0, rate)
        expect(first?.location).toBe('gpu'); expect(second?.location).toBe('gpu')
        const firstWork = work.at(-2)!, secondWork = work.at(-1)!
        now += 15; firstWork.finish(); await first?.completion
        if (first?.location === 'gpu') first.release()
        now += 15; secondWork.finish(); await second?.completion
        if (second?.location === 'gpu') second.release()
        lastTimestamp = second!.timestamp
      }
      expect(pipeline.diagnostics.inferenceP50Ms).toBe(30)
      expect(pipeline.diagnostics.inferenceP95Ms).toBe(30)
      expect(pipeline.diagnostics.gpuCompletions).toMatchObject({ maximumInFlightGpuOutputs: 2, inFlightGpuOutputs: 0 })
      const mediaTime = lastTimestamp + Math.round(step / 2), expectedTimestamp = Math.round(lastTimestamp + step)
      const next = await pipeline.submitFrameAt(pipeline.nextRequestTime(mediaTime, rate), 0, rate)
      expect(next).not.toBeNull()
      // Integer source PTS and target-grid rounding can differ by one microsecond.
      expect(Math.abs(next!.timestamp - expectedTimestamp)).toBeLessThanOrEqual(1)
      if (next?.location === 'gpu') { now += 30; work.at(-1)!.finish(); await next.completion; next.release() }
      expect(expectedTimestamp - (mediaTime + 30_000 * rate)).toBeGreaterThanOrEqual(-50_000)
      expect(pipeline.nextRequestTime(next!.timestamp + 500_000, rate)).toBeGreaterThan(next!.timestamp + 500_000)
      expect(pipeline.diagnostics.frameBudgetMs).toBe(10)
      expect(closeInput).not.toHaveBeenCalled()
      for (const item of work) expect(item.returned).toHaveBeenCalledOnce()
    } finally {
      for (const item of work) item.finish()
      await Promise.all(work.map(item => item.output.completion))
      for (const item of work) if (item.returned.mock.calls.length === 0) item.output.release()
      pipeline.close()
    }
    expect(closeStage).toHaveBeenCalledOnce()
    expect(closeInput).not.toHaveBeenCalled()
  })
})
