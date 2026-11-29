import { describe, expect, it, vi } from 'vitest'
import { VideoFrameUploads } from '../src/gpu/uploads'
import { WebGpuSuperResolutionStage } from '../src/gpu/stages'
import type { PipelineFrame } from '../src/types'
const frame = (timestamp: number, width = 16): PipelineFrame => ({location:'cpu',timestamp,frame:{displayWidth:width,displayHeight:8,close:vi.fn()} as unknown as VideoFrame})
function runtime() {
  const textures: Array<{ destroy: ReturnType<typeof vi.fn> }> = []
  const copy = vi.fn()
  const device = {queue:{copyExternalImageToTexture:copy},createTexture:vi.fn(()=>{const texture={destroy:vi.fn()};textures.push(texture);return texture})} as unknown as GPUDevice
  return {device,textures,copy}
}
describe('VideoFrame upload cache',()=>{
  it('requires a real super-resolution model',()=>expect(()=>new WebGpuSuperResolutionStage({device:{} as GPUDevice})).toThrow('verified MXAI'))
  it('reuses two inputs, bounds allocations and never closes borrowed frames',()=>{
    const {device,textures,copy}=runtime(), uploads=new VideoFrameUploads(device)
    const a=frame(0),b=frame(33_333)
    uploads.get(a,0);uploads.get(b,0);uploads.get(a,0);uploads.get(b,0)
    expect(copy).toHaveBeenCalledTimes(2)
    for(let i=2;i<100;i++)uploads.get(frame(i*33_333),0)
    expect(textures).toHaveLength(2)
    uploads.get(frame(0,17),1)
    expect(textures.slice(0,2).every(t=>t.destroy.mock.calls.length===1)).toBe(true)
    uploads.close()
    if(a.location==='cpu')expect(a.frame.close).not.toHaveBeenCalled()
    expect(textures.every(t=>t.destroy.mock.calls.length===1)).toBe(true)
  })
  it('returns a failed copy lease for reuse',()=>{
    const {device,textures,copy}=runtime(), uploads=new VideoFrameUploads(device)
    copy.mockImplementationOnce(()=>{throw new Error('bad-upload')})
    expect(()=>uploads.get(frame(0),0)).toThrow('bad-upload')
    uploads.get(frame(1),0)
    expect(textures).toHaveLength(1)
    uploads.close()
  })
})
