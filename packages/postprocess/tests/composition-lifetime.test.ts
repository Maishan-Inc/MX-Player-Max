import { describe, expect, it, vi } from 'vitest'
import { AiPipeline, type DecodedFrameSource, type PipelineFrame, type SpatialStage, type TemporalStage } from '../src/index'

function frame(timestamp: number): Extract<PipelineFrame, { location: 'gpu' }> {
  return { location: 'gpu', texture: {} as GPUTexture, width: 640, height: 360, timestamp, release: vi.fn() }
}
function setup(process: SpatialStage['process']) {
  const a = frame(0), b = frame(40_000), intermediate = frame(20_000)
  const upstream: DecodedFrameSource = { epoch: 0, endOfStream: true, peekAt: () => a, peekNext: () => b }
  const temporal: TemporalStage = { id: 'rife', synthesize: async () => intermediate, close: vi.fn() }
  const spatial: SpatialStage = { id: 'sr', process, outputSize: (w, h) => ({ width: w * 2, height: h * 2 }), close: vi.fn() }
  return { a, b, intermediate, pipeline: new AiPipeline({ upstream, interpolation: temporal, superResolution: spatial, initialTier: 'high' }) }
}
describe('AI composition ownership', () => {
  it('propagates reset to an attached spatial stage', () => {
    const reset = vi.fn(), input = frame(0)
    const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: true, peekAt: () => input, peekNext: () => null },
      superResolution: { id: 'sr', reset, process: async value => value, outputSize: (width, height) => ({ width, height }), close: vi.fn() } })
    pipeline.reset(1)
    expect(reset).toHaveBeenCalledExactlyOnceWith(1)
    pipeline.close()
  })
  it('invalidates in-flight GPU work on device loss and resumes borrowed original frames without counting enhancement', async () => {
    const a = frame(0), b = frame(40_000), output = frame(20_000)
    let lose: ((value: GPUDeviceLostInfo) => void) | undefined
    let complete: ((value: PipelineFrame) => void) | undefined
    const device = { lost: new Promise<GPUDeviceLostInfo>(resolve => { lose = resolve }), queue: {} } as GPUDevice
    const process = vi.fn(async (input: PipelineFrame) => input)
    const event = vi.fn()
    const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: true, peekAt: t => t < 40_000 ? a : b, peekNext: () => b }, superResolution: { id: 'sr', process, outputSize: (width,height) => ({width,height}), close: vi.fn() }, allowDegradation: false, targetFps: 60, onEvent: event })
    await pipeline.calibrate(device, 640, 360)
    process.mockImplementation(() => new Promise(resolve => { complete = resolve }))
    const pending = pipeline.frameAt(20_000,0)
    await Promise.resolve()
    lose?.({ reason: 'destroyed', message: 'test loss' } as GPUDeviceLostInfo)
    await Promise.resolve()
    complete?.(output)
    expect(await pending).toBeNull()
    expect(output.release).toHaveBeenCalledOnce()
    expect(pipeline.diagnostics.state).toBe('failed')
    expect(pipeline.diagnostics.enhancedFrames).toBe(0)
    expect(event).toHaveBeenCalledWith(expect.objectContaining({ type: 'fallback', reason: 'ai-device-lost' }))
    expect(await pipeline.frameAt(40_000,0)).toBe(b)
    expect(await pipeline.frameAt(40_100,0)).toBeNull()
    expect(b.release).not.toHaveBeenCalled()
    expect(() => pipeline.setStages({superResolution:true})).toThrow('reload')
    pipeline.close()
  })
  it('returns the interpolated intermediate after its replacement, leaving the final output owned by the caller', async () => {
    const output = frame(20_000)
    const { pipeline, a, b, intermediate } = setup(async () => output)
    expect(await pipeline.frameAt(20_000, 0)).toBe(output)
    expect(intermediate.release).toHaveBeenCalledOnce()
    expect(output.release).not.toHaveBeenCalled()
    expect(a.release).not.toHaveBeenCalled()
    expect(b.release).not.toHaveBeenCalled()
    output.release()
    pipeline.close()
  })
  it('returns the intermediate on a spatial failure without releasing borrowed upstream frames', async () => {
    const { pipeline, a, b, intermediate } = setup(async () => { throw new Error('device lost') })
    expect(await pipeline.frameAt(20_000, 0)).toBe(a)
    expect(intermediate.release).toHaveBeenCalledOnce()
    expect(a.release).not.toHaveBeenCalled()
    expect(b.release).not.toHaveBeenCalled()
    pipeline.close()
  })
  it('does not release an intermediate passed through unchanged', async () => {
    const { pipeline, intermediate } = setup(async (input) => input)
    expect(await pipeline.frameAt(20_000, 0)).toBe(intermediate)
    expect(intermediate.release).not.toHaveBeenCalled()
    intermediate.release()
    pipeline.close()
  })
  it('does not close a borrowed CPU frame when a seek expires spatial work', async () => {
    const close = vi.fn()
    const borrowed: PipelineFrame = { location: 'cpu', frame: { close } as unknown as VideoFrame, timestamp: 0 }
    let resolve: ((frame: PipelineFrame) => void) | undefined
    const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: true, peekAt: () => borrowed, peekNext: () => null }, superResolution: { id: 'sr', outputSize: (width, height) => ({ width, height }), process: () => new Promise(r => { resolve = r }), close: vi.fn() } })
    const pending = pipeline.frameAt(0, 0)
    await Promise.resolve()
    pipeline.reset(1)
    resolve?.(borrowed)
    expect(await pending).toBeNull()
    expect(close).not.toHaveBeenCalled()
    pipeline.close()
  })
})
