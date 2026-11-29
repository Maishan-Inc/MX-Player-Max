import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiPipeline, RifeGraphExecutor, WebGpuInterpolationStage, parseMxai,
  type AiPipelineEvent, type PackedTexture, type PipelineFrame, type SpatialStage, type TemporalStage } from '../src/index'

type GpuFrame = Extract<PipelineFrame, { location: 'gpu' }>
function deferred(): { promise: Promise<void>; resolve(): void; reject(cause: Error): void } {
  let resolve!: () => void, reject!: (cause: Error) => void
  const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail })
  void promise.catch(() => {})
  return { promise, resolve, reject }
}
async function flush(): Promise<void> { for (let index = 0; index < 12; index++) await Promise.resolve() }
const gpu = (timestamp: number, completion?: Promise<void>): GpuFrame => ({
  location: 'gpu', texture: {} as GPUTexture, width: 1280, height: 720, timestamp, release: vi.fn(),
  ...(completion ? { completion } : {}),
})
afterEach(() => { vi.restoreAllMocks() })

function composition() {
  const temporalDone = deferred(), spatialDone = deferred(), a = gpu(0), b = gpu(33333)
  const intermediate = gpu(16667, temporalDone.promise), output = { ...gpu(16667, spatialDone.promise), width: 2560, height: 1440 }
  const temporal: TemporalStage = { id: 'complete-rife', synthesize: async () => { await temporalDone.promise; return intermediate },
    synthesizeQueued: async () => intermediate, reset: vi.fn(), close: vi.fn() }
  const spatial: SpatialStage = { id: 'complete-sr', process: async () => { await spatialDone.promise; return output }, processQueued: async () => output,
    outputSize: (width, height) => ({ width: width * 2, height: height * 2 }), reset: vi.fn(), close: vi.fn() }
  const events = vi.fn<(event: AiPipelineEvent) => void>()
  const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: false, peekAt: () => a, peekNext: () => b },
    interpolation: temporal, superResolution: spatial, allowDegradation: false, onEvent: events })
  return { pipeline, a, b, intermediate, output, temporalDone, spatialDone, temporal, spatial, events }
}

describe('completed GPU output composition', () => {
  it('settles a second submitted output after failure without counting it as active enhancement', async () => {
    const firstDone = deferred(), secondDone = deferred(), a = gpu(0), b = gpu(33333)
    const first = gpu(16667, firstDone.promise), second = gpu(20000, secondDone.promise)
    const events = vi.fn<(event: AiPipelineEvent) => void>()
    let request = 0
    const stage: TemporalStage = { id: 'two-outputs', synthesize: async () => first,
      synthesizeQueued: async () => request++ === 0 ? first : second, close: vi.fn() }
    const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: false, peekAt: () => a, peekNext: () => b },
      interpolation: stage, allowDegradation: false, onEvent: events })
    const firstHandle = await pipeline.submitFrameAt(16667, 0), secondHandle = await pipeline.submitFrameAt(20000, 0)
    firstDone.reject(new Error('first queued output failed'))
    await expect(firstHandle?.completion).rejects.toThrow('first queued output failed')
    secondDone.resolve(); await secondHandle?.completion; await flush()
    expect(pipeline.diagnostics.enhancedFrames).toBe(0)
    expect(pipeline.diagnostics.interpolatedFrames).toBe(0)
    expect(pipeline.diagnostics.gpuCompletions).toMatchObject({ submittedGpuOutputs: 2, completedGpuOutputs: 1, rejectedGpuOutputs: 1, inFlightGpuOutputs: 0 })
    expect(events.mock.calls.filter(([event]) => event.type === 'fallback')).toHaveLength(1)
    for (const handle of [firstHandle, secondHandle]) if (handle?.location === 'gpu') handle.release()
    pipeline.close()
  })
  it('counts complete-model enhancement and interpolation after final SR consumption, while the caller owns the final output', async () => {
    const s = composition(), output = await s.pipeline.submitFrameAt(16667, 0)
    expect(output?.location).toBe('gpu')
    expect(s.pipeline.diagnostics.enhancedFrames).toBe(0)
    expect(s.pipeline.diagnostics.interpolatedFrames).toBe(0)
    expect(s.pipeline.diagnostics.gpuCompletions?.inFlightGpuOutputs).toBe(1)
    s.temporalDone.resolve(); await flush()
    expect(s.intermediate.release).not.toHaveBeenCalled()
    expect(s.pipeline.diagnostics.enhancedFrames).toBe(0)
    s.spatialDone.resolve(); await output?.completion; await flush()
    expect(s.intermediate.release).toHaveBeenCalledOnce()
    expect(s.pipeline.diagnostics.enhancedFrames).toBe(1)
    expect(s.pipeline.diagnostics.interpolatedFrames).toBe(1)
    expect(s.pipeline.diagnostics.gpuCompletions?.completedGpuOutputs).toBe(1)
    expect(s.output.release).not.toHaveBeenCalled()
    if (output?.location === 'gpu') output.release()
    expect(s.output.release).toHaveBeenCalledOnce()
    expect(s.a.release).not.toHaveBeenCalled(); expect(s.b.release).not.toHaveBeenCalled()
    s.pipeline.close()
  })
  it('settles stale GPU accounting after reset without counting the old epoch as enhancement', async () => {
    const s = composition(), output = await s.pipeline.submitFrameAt(16667, 0)
    s.pipeline.reset(1); s.temporalDone.resolve(); s.spatialDone.resolve()
    await output?.completion; await flush()
    expect(s.pipeline.diagnostics.enhancedFrames).toBe(0)
    expect(s.pipeline.diagnostics.interpolatedFrames).toBe(0)
    expect(s.pipeline.diagnostics.gpuCompletions?.inFlightGpuOutputs).toBe(0)
    expect(s.pipeline.diagnostics.gpuCompletions?.completedGpuOutputs).toBe(1)
    expect(s.intermediate.release).toHaveBeenCalledOnce()
    if (output?.location === 'gpu') output.release()
    s.pipeline.close()
  })
  it('fails active AI once on a rejected final completion, preserves its error and makes the next borrowed frame available', async () => {
    const s = composition(), output = await s.pipeline.submitFrameAt(16667, 0)
    s.temporalDone.resolve(); s.spatialDone.reject(new Error('GPU work failed'))
    await expect(output?.completion).rejects.toThrow('GPU work failed'); await flush()
    expect(s.pipeline.diagnostics.state).toBe('failed')
    expect(s.pipeline.diagnostics.enhancedFrames).toBe(0)
    expect(s.pipeline.diagnostics.interpolatedFrames).toBe(0)
    expect(s.pipeline.diagnostics.gpuCompletions?.rejectedGpuOutputs).toBe(1)
    expect(s.events.mock.calls.filter(([event]) => event.type === 'fallback')).toHaveLength(1)
    expect(s.events.mock.calls.find(([event]) => event.type === 'fallback')?.[0].error).toMatchObject({ code: 'RENDERER_AI_PIPELINE_FAILED' })
    expect(s.intermediate.release).toHaveBeenCalledOnce()
    expect(await s.pipeline.frameAt(33334, 0)).toBe(s.a)
    if (output?.location === 'gpu') output.release()
    expect(s.a.release).not.toHaveBeenCalled(); expect(s.b.release).not.toHaveBeenCalled()
    s.pipeline.close()
  })
  it('does not report a stale completion rejection as an active pipeline failure', async () => {
    const s = composition(), output = await s.pipeline.submitFrameAt(16667, 0)
    s.pipeline.reset(1); s.temporalDone.resolve(); s.spatialDone.reject(new Error('old device work'))
    await expect(output?.completion).rejects.toThrow('old device work'); await flush()
    expect(s.events).not.toHaveBeenCalled()
    expect(s.pipeline.diagnostics.enhancedFrames).toBe(0)
    expect(s.pipeline.diagnostics.gpuCompletions?.inFlightGpuOutputs).toBe(0)
    if (output?.location === 'gpu') output.release()
    s.pipeline.close()
  })
  it('keeps the normal frameAt interface waiting when a plugin returns a submitted handle', async () => {
    const fence = deferred(), a = gpu(0), b = gpu(33333), result = gpu(16667, fence.promise)
    const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: false, peekAt: () => a, peekNext: () => b },
      interpolation: { id: 'legacy-hook', synthesize: async () => result, close: vi.fn() }, allowDegradation: false })
    let returned = false
    const waiting = pipeline.frameAt(16667, 0).then(frame => { returned = true; return frame })
    await flush(); expect(returned).toBe(false); expect(pipeline.diagnostics.enhancedFrames).toBe(0)
    fence.resolve(); expect(await waiting).toBe(result)
    expect(pipeline.diagnostics.enhancedFrames).toBe(1)
    result.release(); pipeline.close()
  })
  it('preserves legacy ready plugins without submission hooks or completion promises', async () => {
    const a = gpu(0), b = gpu(33333), result = gpu(16667)
    const synthesize = vi.fn(async () => result)
    const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: false, peekAt: () => a, peekNext: () => b },
      interpolation: { id: 'ready-plugin', synthesize, close: vi.fn() }, allowDegradation: false })
    expect(await pipeline.submitFrameAt(16667, 0)).toBe(result)
    expect(synthesize).toHaveBeenCalledOnce()
    expect(pipeline.diagnostics.enhancedFrames).toBe(1)
    expect(pipeline.diagnostics.gpuCompletions?.submittedGpuOutputs).toBe(0)
    result.release(); pipeline.close()
  })
})

async function fakeStage(frame: PipelineFrame, waitBeforeHandle?: Promise<void>): Promise<WebGpuInterpolationStage> {
  const model = parseMxai(new Uint8Array(await readFile(new URL('../assets/weights/rife/rife_v4.25.mxai', import.meta.url))))
  const execute = vi.fn(async () => { await waitBeforeHandle; return { frame, retained: new Map<string, PackedTexture>() } })
  vi.spyOn(RifeGraphExecutor, 'create').mockReturnValue({ process: execute, processQueued: execute, resetFeatureCache: vi.fn(), close: vi.fn() } as unknown as RifeGraphExecutor)
  const device = { queue: { writeBuffer: vi.fn(), copyExternalImageToTexture: vi.fn() }, createBuffer: (descriptor: GPUBufferDescriptor) => ({ size: descriptor.size, destroy: vi.fn() }), createTexture: () => ({ createView: () => ({}), destroy: vi.fn() }) } as unknown as GPUDevice
  return new WebGpuInterpolationStage({ device, model, sceneCutProtection: 'off' })
}

describe('unreturned stage output ownership', () => {
  it('passes immutable CPU identity for playback and bypasses feature reuse for calibration', async () => {
    const stage = await fakeStage(gpu(16667))
    const a = { location: 'cpu', frame: { displayWidth: 65, displayHeight: 67 } as VideoFrame, timestamp: 0 } as const
    const b = { location: 'cpu', frame: { displayWidth: 65, displayHeight: 67 } as VideoFrame, timestamp: 33333 } as const
    const executor = vi.mocked(RifeGraphExecutor.create).mock.results[0]!.value
    await stage.synthesizeQueued(a, b, .5, 0)
    expect(executor.processQueued).toHaveBeenLastCalledWith(expect.objectContaining({ sourceFrames: [a.frame, b.frame], epoch: 0 }))
    await stage.synthesizeForCalibration(a, b, .5, 0)
    const request = vi.mocked(executor.process).mock.calls.at(-1)![0]
    expect(request).not.toHaveProperty('sourceFrames')
    expect(request).not.toHaveProperty('epoch')
    expect(executor.resetFeatureCache).toHaveBeenCalledWith(0)
    stage.reset(1)
    expect(executor.resetFeatureCache).toHaveBeenLastCalledWith(1)
    stage.close()
  })
  it('does not use mutable upstream GPU textures as source feature identities', async () => {
    const stage = await fakeStage(gpu(16667)), executor = vi.mocked(RifeGraphExecutor.create).mock.results[0]!.value
    await stage.synthesizeQueued(gpu(0), gpu(33333), .5, 0)
    expect(vi.mocked(executor.processQueued).mock.calls.at(-1)![0]).not.toHaveProperty('sourceFrames')
    stage.close()
  })
  it('returns the owned texture when waiting synthesis rejects before handing it to the caller', async () => {
    const fence = deferred(), output = gpu(16667, fence.promise), stage = await fakeStage(output)
    const pending = stage.synthesize(gpu(0), gpu(33333), .5, 0)
    void pending.catch(() => {})
    await flush(); fence.reject(new Error('GPU work failed'))
    await expect(pending).rejects.toThrow('GPU work failed'); await flush()
    expect(output.release).toHaveBeenCalledOnce()
    stage.close()
  })
  it('waits for completion before returning a texture made stale while its submitted handle was being delivered', async () => {
    const fence = deferred(), delivered = deferred(), output = gpu(16667, fence.promise), stage = await fakeStage(output, delivered.promise)
    const pending = stage.synthesizeQueued(gpu(0), gpu(33333), .5, 0)
    void pending.catch(() => {})
    await flush(); stage.reset(1); delivered.resolve()
    await expect(pending).rejects.toThrow('old epoch'); await flush()
    expect(output.release).not.toHaveBeenCalled()
    fence.resolve(); await flush(); expect(output.release).toHaveBeenCalledOnce()
    stage.close()
  })
})
