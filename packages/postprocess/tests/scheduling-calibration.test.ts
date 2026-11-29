import { describe, expect, it, vi } from 'vitest'
import { AiPipeline, createFrameBudgetGovernor, type PipelineFrame, type TemporalStage } from '../src/index'
const gpu = (timestamp: number): PipelineFrame => ({ location: 'gpu', texture: {} as GPUTexture, width: 640, height: 360, timestamp, release: vi.fn() })
describe('AI cadence and calibration', () => {
  it('reports sustained over-budget work without changing stages when degradation is disabled',async()=>{
    let now=0,cost=30
    const pipeline=new AiPipeline({upstream:{epoch:0,endOfStream:false,peekAt:t=>gpu(t),peekNext:()=>null},superResolution:{id:'sr',outputSize:(width,height)=>({width,height}),process:async frame=>{now+=cost;return frame},close:vi.fn()},now:()=>now,targetFps:30,maxTier:'high',frameBudgetRatio:.6,allowDegradation:false})
    for(let i=0;i<30;i++)await pipeline.frameAt(i*33_333,0)
    expect(pipeline.diagnostics.degradationReason).toBe('frame-budget-exceeded-degradation-disabled')
    expect(pipeline.superResolutionEnabled).toBe(true)
    expect(pipeline.tier).toBe('high')
    cost=1
    for(let i=30;i<60;i++)await pipeline.frameAt(i*33_333,0)
    expect(pipeline.diagnostics.degradationReason).toBeNull()
    expect(pipeline.superResolutionEnabled).toBe(true)
    pipeline.close()
  })
  it('keeps every next output slot after startup and counts only actual GPU generation',async()=>{
    const native={displayWidth:640,displayHeight:360} as VideoFrame
    const pipeline=new AiPipeline({upstream:{epoch:0,endOfStream:false,peekAt:()=>({location:'cpu',frame:native,timestamp:0}),peekNext:()=>null},targetFps:60,allowDegradation:false})
    expect(pipeline.nextRequestTime(0,1)).toBeCloseTo(1_000_000/60)
    await pipeline.frameAt(0,0)
    expect(pipeline.diagnostics.enhancedFrames).toBe(0)
    pipeline.close()
    const a=gpu(0),b=gpu(100_000)
    const temporal=new AiPipeline({upstream:{epoch:0,endOfStream:false,peekAt:()=>a,peekNext:()=>b},interpolation:{id:'rife',synthesize:async(_a,_b,p)=>gpu(100_000*p),close:vi.fn()},targetFps:60,allowDegradation:false})
    await temporal.frameAt(33_334,0)
    expect(temporal.nextRequestTime(30_000,1)).toBeCloseTo(50_001)
    temporal.close()
  })
  it('retires old inputs when the successor is missing so a full decoder queue can refill', async () => {
    const a = gpu(33_333)
    const stage: TemporalStage = { id:'rife', synthesize:vi.fn(),close:vi.fn() }
    const pipeline = new AiPipeline({upstream:{epoch:0,endOfStream:false,peekAt:()=>a,peekNext:()=>null},interpolation:stage,targetFps:60})
    expect(await pipeline.frameAt(500_000,0)).toBeNull()
    expect(pipeline.consumedThrough).toBe(33_332)
    expect(stage.synthesize).not.toHaveBeenCalled()
    pipeline.close()
  })
  it('generates each target clock slot once at an actual non-endpoint phase', async () => {
    const a = gpu(0), b = gpu(41_667)
    const synthesize = vi.fn(async (_a: PipelineFrame, _b: PipelineFrame, phase: number) => gpu(phase * 41_667))
    const stage: TemporalStage = { id: 'rife', synthesize, close: vi.fn() }
    const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: false, peekAt: () => a, peekNext: () => b }, interpolation: stage, targetFps: 60, allowDegradation: false })
    const first = await pipeline.frameAt(16_700,0)
    expect(first?.timestamp).toBeCloseTo(1_000_000/60)
    expect(await pipeline.frameAt(16_800,0)).toBeNull()
    expect(synthesize).toHaveBeenCalledOnce()
    await pipeline.frameAt(33_400,0)
    expect(synthesize).toHaveBeenCalledTimes(2)
    pipeline.reset(1)
    expect(await pipeline.frameAt(33_400,0)).toBeNull()
    pipeline.close()
  })
  it('applies playback rate to the output media interval', async () => {
    const a = gpu(0), b = gpu(100_000)
    const pipeline = new AiPipeline({ upstream: { epoch: 0,endOfStream: true,peekAt: () => a,peekNext: () => b }, interpolation: { id:'rife',synthesize: async (_a,_b,p) => gpu(p*100_000),close:vi.fn() },targetFps:60 })
    expect((await pipeline.frameAt(34_000,0,2))?.timestamp).toBeCloseTo(1_000_000/30)
    pipeline.close()
  })
  it('requests work ahead of the clock when real inference exceeds an output slot', async () => {
    let now=0
    const pipeline=new AiPipeline({
      upstream:{epoch:0,endOfStream:false,peekAt:t=>gpu(Math.floor(t/33_333)*33_333),peekNext:t=>gpu(t+33_333)},
      interpolation:{id:'rife',synthesize:async(a,b,p)=>{now+=30;return gpu(a.timestamp+(b.timestamp-a.timestamp)*p)},close:vi.fn()},
      sourceFps:30,targetFps:60,now:()=>now,allowDegradation:false,
    })
    for(let i=0;i<40;i++)await pipeline.frameAt(50_000+i*20_834,0,1.25)
    // A stale request plus another full inference would exceed the scheduler's
    // late-drop limit. Skip missed slots while keeping actual model execution.
    expect(pipeline.nextRequestTime(1_000_000,1.25)).toBeGreaterThan(1_000_000)
    expect(pipeline.interpolationEnabled).toBe(true)
    pipeline.close()
  })
  it('calibrates ten real completions with warmups excluded from the median', async () => {
    const benchmark = vi.fn().mockResolvedValueOnce(1000).mockResolvedValueOnce(1000).mockResolvedValueOnce(1000).mockResolvedValue(2)
    const queue = { onSubmittedWorkDone: vi.fn(async () => {}) }
    const governor = createFrameBudgetGovernor({ maxTier:'high' })
    expect(await governor.calibrate({queue} as unknown as GPUDevice,1280,720,benchmark,10)).toBe('high')
    expect(benchmark).toHaveBeenCalledTimes(10)
    await expect(governor.calibrate({queue} as unknown as GPUDevice,1280,720)).rejects.toThrow('actual model')
  })
  it('changes actual stages and restores only the user request on recovery', () => {
    let now=0
    const governor=createFrameBudgetGovernor({initialTier:'high',maxTier:'high',stageWorkloadPolicy:true,windowSize:3,recoveryMs:10,recoveryCooldownMs:10,now:()=>now})
    const pipeline=new AiPipeline({upstream:{epoch:0,endOfStream:true,peekAt:()=>null,peekNext:()=>null}, governor,interpolation:{id:'rife',synthesize:async()=>gpu(0),close:vi.fn()},superResolution:{id:'sr',process:async f=>f,outputSize:(width,height)=>({width,height}),close:vi.fn()},superResolutionEnabled:false})
    for(let i=0;i<3;i++)governor.record(100,10)
    expect(pipeline.interpolationEnabled).toBe(false)
    expect(pipeline.superResolutionEnabled).toBe(false)
    governor.recordRecovery(1,10)
    now=20
    governor.recordRecovery(1,10)
    expect(pipeline.interpolationEnabled).toBe(true)
    expect(pipeline.superResolutionEnabled).toBe(false)
    pipeline.close()
  })
  it('calibrates a real lower workload and only recovers after probes of the requested workload', async()=>{
    let now=0
    const governor=createFrameBudgetGovernor({maxTier:'high',stageWorkloadPolicy:true,now:()=>now,recoveryMs:10,recoveryCooldownMs:30})
    const benchmark=vi.fn(async(tier:string)=>tier==='high'?40:3)
    expect(await governor.calibrate({queue:{onSubmittedWorkDone:async()=>{}}} as unknown as GPUDevice,640,360,benchmark,10)).toBe('low')
    expect(benchmark.mock.calls.filter(c=>c[0]==='low')).toHaveLength(10)
    for(let i=0;i<100;i++)governor.record(0,10)
    expect(governor.tier).toBe('low')
    governor.recordRecovery(8,10);now=40;governor.recordRecovery(8,10)
    expect(governor.tier).toBe('low')
    governor.recordRecovery(3,10);now=60;governor.recordRecovery(3,10)
    expect(governor.tier).toBe('high')
    governor.freeze();expect(governor.recoveryTier).toBeNull()
  })
})
