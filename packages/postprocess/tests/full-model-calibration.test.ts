import { describe, expect, it, vi } from 'vitest'
import { AiPipeline, createFrameBudgetGovernor, type PipelineFrame, type SpatialStage, type TemporalStage } from '../src/index'
import { SceneCutProtectedStage } from '../src/scene-cut'

const frame = (timestamp: number): Extract<PipelineFrame, { location: 'gpu' }> => ({
  location: 'gpu', texture: {} as GPUTexture, width: 640, height: 360, timestamp, release: vi.fn(),
})
const device = { queue: { onSubmittedWorkDone: async () => {} } } as unknown as GPUDevice

function setup(allowDegradation: boolean, combined = false, initiallyLow = false) {
  let now = 0
  const a = frame(0), b = frame(33_333), generated: Extract<PipelineFrame, { location: 'gpu' }>[] = []
  const output = (timestamp: number): PipelineFrame => { const value = frame(timestamp); generated.push(value); return value }
  const model = vi.fn(async (first: PipelineFrame, second: PipelineFrame, phase: number) => {
    now += 30
    return output(first.timestamp + Math.round((second.timestamp - first.timestamp) * phase))
  })
  const detect = vi.fn(async () => true)
  const stage = new SceneCutProtectedStage({ id: 'full-rife-contract', synthesize: model, close: vi.fn() }, { detect, close: vi.fn() }, () => now)
  const process = vi.fn(async (input: PipelineFrame) => { now += 3; return output(input.timestamp) })
  const spatial: SpatialStage = { id: 'sr-contract', process, outputSize: (width, height) => ({ width: width * 2, height: height * 2 }), close: vi.fn() }
  const governor = createFrameBudgetGovernor({ maxTier: 'high', initialTier: initiallyLow ? 'low' : 'high', stageWorkloadPolicy: true, now: () => now })
  const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: true, peekAt: () => a, peekNext: () => b },
    interpolation: stage, ...(combined ? { superResolution: spatial } : {}), governor,
    sourceFps: 30, targetFps: 60, frameBudgetRatio: .8, maxTier: 'high', allowDegradation, now: () => now })
  return { a, b, model, detect, process, stage, pipeline, governor, generated }
}

describe('full model calibration across scene cuts', () => {
  it('measures ten full models at a cut and preserves normal playback protection', async () => {
    const test = setup(false)
    await test.pipeline.calibrate(device, 640, 360)
    expect(test.model).toHaveBeenCalledTimes(10)
    expect(test.detect).not.toHaveBeenCalled()
    expect(test.pipeline.diagnostics.degradationReason).toBe('frame-budget-exceeded-degradation-disabled')
    expect(test.pipeline.diagnostics.enhancedFrames).toBe(0)
    expect(test.pipeline.diagnostics.interpolatedFrames).toBe(0)
    expect(test.generated).toHaveLength(10)
    for (const output of test.generated) expect(output.release).toHaveBeenCalledOnce()
    expect(await test.pipeline.frameAt(16_667, 0)).toBe(test.a)
    expect(test.detect).toHaveBeenCalledOnce()
    expect(test.stage.sceneCutDiagnostics.heldSynthesisRequests).toBe(1)
    expect(test.model).toHaveBeenCalledTimes(10)
    expect(test.a.release).not.toHaveBeenCalled()
    expect(test.b.release).not.toHaveBeenCalled()
    test.pipeline.close()
  })

  it('selects the actual SR-only workload when full RIFE is too expensive', async () => {
    const test = setup(true, true)
    expect(await test.pipeline.calibrate(device, 640, 360)).toBe('low')
    expect(test.model).toHaveBeenCalledTimes(10)
    expect(test.process).toHaveBeenCalledTimes(30)
    expect(test.detect).not.toHaveBeenCalled()
    expect(test.pipeline.interpolationEnabled).toBe(false)
    expect(test.pipeline.superResolutionEnabled).toBe(true)
    expect(test.generated).toHaveLength(40)
    for (const output of test.generated) expect(output.release).toHaveBeenCalledOnce()
    expect(test.a.release).not.toHaveBeenCalled()
    expect(test.b.release).not.toHaveBeenCalled()
    test.pipeline.close()
  })

  it('recovery probes measure the requested model even when current inputs cross a cut', async () => {
    const test = setup(true, true, true)
    const record = vi.spyOn(test.governor, 'recordRecovery')
    const output = await test.pipeline.frameAt(0, 0)
    if (output?.location === 'gpu') output.release()
    expect(test.model).toHaveBeenCalledOnce()
    expect(record).toHaveBeenCalledWith(18, 1000 / 60 * .8)
    expect(test.governor.tier).toBe('low')
    expect(test.detect).not.toHaveBeenCalled()
    for (const value of test.generated) expect(value.release).toHaveBeenCalledOnce()
    test.pipeline.close()
  })

  it('retains calibration support for temporal plugins without a specialized hook', async () => {
    const a = frame(0), b = frame(33_333), synthesize = vi.fn(async () => frame(16_667))
    const stage: TemporalStage = { id: 'legacy-plugin', synthesize, close: vi.fn() }
    const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: true, peekAt: () => a, peekNext: () => b },
      interpolation: stage, allowDegradation: false, sourceFps: 30, targetFps: 60 })
    await pipeline.calibrate(device, 640, 360)
    expect(synthesize).toHaveBeenCalledTimes(10)
    for (const promise of synthesize.mock.results) {
      const output = await promise.value
      expect(output.release).toHaveBeenCalledOnce()
    }
    pipeline.close()
  })

  it('reset stops a stale calibration before SR or the next benchmark cycle', async () => {
    const a = frame(0), b = frame(33_333), intermediate = frame(16_667)
    let complete!: (value: PipelineFrame) => void, started!: () => void
    const begun = new Promise<void>(resolve => { started = resolve })
    const synthesize = vi.fn(() => { started(); return new Promise<PipelineFrame>(resolve => { complete = resolve }) })
    const stage = new SceneCutProtectedStage({ id: 'deferred-model', synthesize, close: vi.fn() }, { detect: async () => true, close: vi.fn() })
    const process = vi.fn(async (input: PipelineFrame) => input), onEvent = vi.fn()
    const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: true, peekAt: () => a, peekNext: () => b }, interpolation: stage,
      superResolution: { id: 'sr', process, outputSize: (width, height) => ({ width, height }), close: vi.fn() },
      allowDegradation: false, sourceFps: 30, targetFps: 60, onEvent })
    const pending = pipeline.calibrate(device, 640, 360)
    await begun
    pipeline.reset(1); complete(intermediate)
    await expect(pending).rejects.toThrow('old epoch')
    expect(synthesize).toHaveBeenCalledOnce()
    expect(process).toHaveBeenCalledOnce()
    expect(intermediate.release).toHaveBeenCalledOnce()
    expect(onEvent).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'fallback' }))
    expect(a.release).not.toHaveBeenCalled()
    expect(b.release).not.toHaveBeenCalled()
    pipeline.close()
  })

  it('calibration retains phase, endpoint, epoch and closed-stage boundaries', async () => {
    const test = setup(false)
    for (const phase of [NaN, -.1, 1.1]) await expect(test.stage.synthesizeForCalibration(test.a, test.b, phase, 0)).rejects.toThrow('Invalid')
    for (const epoch of [-1, 1.2, Infinity]) await expect(test.stage.synthesizeForCalibration(test.a, test.b, .5, epoch)).rejects.toThrow('Invalid')
    expect(await test.stage.synthesizeForCalibration(test.a, test.b, 0, 0)).toBe(test.a)
    expect(await test.stage.synthesizeForCalibration(test.a, test.b, 1, 0)).toBe(test.b)
    expect(test.model).not.toHaveBeenCalled()
    const output = await test.stage.synthesizeForCalibration(test.a, test.b, .5, 1)
    if (output.location === 'gpu') output.release()
    await expect(test.stage.synthesizeForCalibration(test.a, test.b, .5, 0)).rejects.toThrow('old epoch')
    test.pipeline.close()
    await expect(test.stage.synthesizeForCalibration(test.a, test.b, .5, 1)).rejects.toThrow('closed')
    expect(test.detect).not.toHaveBeenCalled()
    expect(test.model).toHaveBeenCalledOnce()
  })

  it('returns benchmark intermediates on an SR failure without releasing source frames', async () => {
    const test = setup(false, true)
    const process = test.process.getMockImplementation()
    if (!process) throw new Error('SR fixture implementation missing')
    test.process.mockImplementationOnce(process).mockRejectedValueOnce(new Error('SR benchmark failure'))
    await expect(test.pipeline.calibrate(device, 640, 360)).rejects.toThrow('SR benchmark failure')
    expect(test.generated).toHaveLength(2)
    for (const output of test.generated) expect(output.release).toHaveBeenCalledOnce()
    expect(test.pipeline.diagnostics.state).toBe('failed')
    expect(test.pipeline.diagnostics.degradationReason).toBe('ai-calibration-failed')
    expect(test.a.release).not.toHaveBeenCalled()
    expect(test.b.release).not.toHaveBeenCalled()
    test.pipeline.close()
  })
})
