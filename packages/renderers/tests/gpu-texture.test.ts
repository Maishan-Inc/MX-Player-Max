import { expect, it, vi } from 'vitest'
import type { GpuVideoFrame } from '@mx-player-max/types'
import { ErrorCodes } from '@mx-player-max/types'
import { WebGPURenderer } from '../src/index'

async function fixture(shaderError = false): Promise<{ renderer: WebGPURenderer; writes: DataView[]; submit: ReturnType<typeof vi.fn> }> {
  const writes: DataView[] = []
  const submit = vi.fn()
  const texture = { createView: (): object => ({}), destroy: (): void => {} }
  const device = {
    limits: { maxTextureDimension2D: 4096 }, lost: new Promise<GPUDeviceLostInfo>(() => {}), destroy: (): void => {},
    queue: { submit, writeBuffer: (_buffer: GPUBuffer, _offset: number, data: ArrayBuffer): void => { writes.push(new DataView(data.slice(0))) } },
    pushErrorScope: (): void => {}, popErrorScope: async (): Promise<null> => null,
    createShaderModule: (): object => ({ getCompilationInfo: async (): Promise<object> => ({ messages: shaderError ? [{ type: 'error', message: 'fixture compile failure' }] : [] }) }),
    createRenderPipeline: (): object => ({ getBindGroupLayout: (): object => ({}) }),
    createRenderPipelineAsync: async (): Promise<object> => ({ getBindGroupLayout: (): object => ({}) }),
    createSampler: (): object => ({}), createTexture: (): object => texture, createBuffer: (): object => ({ destroy: (): void => {} }), createBindGroup: (): object => ({}),
    createCommandEncoder: (): object => ({ copyTextureToTexture: (): void => {}, beginRenderPass: (): object => ({ setPipeline: (): void => {}, setBindGroup: (): void => {}, draw: (): void => {}, end: (): void => {} }), finish: (): object => ({}) }),
  } as unknown as GPUDevice
  const gpu = { requestAdapter: async (): Promise<object> => ({ requestDevice: async (): Promise<GPUDevice> => device }), getPreferredCanvasFormat: (): string => 'bgra8unorm' } as unknown as GPU
  const context = { configure: (): void => {}, unconfigure: (): void => {}, getCurrentTexture: (): object => texture }
  const canvas = { width: 320, height: 180, clientWidth: 320, clientHeight: 180, style: {}, getContext: (): object => context } as unknown as HTMLCanvasElement
  const renderer = new WebGPURenderer({ runtime: { gpu, getDevicePixelRatio: (): number => 1 } })
  await renderer.attach(canvas)
  return { renderer, writes, submit }
}

function frame(width = 640, height = 360): GpuVideoFrame {
  return { texture: { width, height, format: 'rgba8unorm' } as GPUTexture, width, height, timestamp: 0, release: vi.fn() }
}

it('presents a first GPU frame with full crop and nonzero geometry without a prior VideoFrame', async () => {
  const { renderer, writes } = await fixture(), value = frame()
  renderer.renderTexture(value)
  const params = writes.at(-1)
  expect(params).toBeDefined()
  expect(params?.getFloat32(8, true)).toBe(1)
  expect(params?.getFloat32(12, true)).toBe(1)
  expect(params?.getFloat32(32, true)).toBe(1)
  expect(params?.getFloat32(36, true)).toBe(1)
  expect(value.release).toHaveBeenCalledOnce()
  expect(renderer.stats.presentedFrames).toBe(1)
  renderer.close()
})

it('refreshes GPU crop, rotation and filter parameters after source size and controls change', async () => {
  const { renderer, writes } = await fixture()
  renderer.renderTexture(frame())
  renderer.setTransform({ crop: { x: 128, y: 72, width: 640, height: 360 }, rotation: 90, fit: 'fill' })
  renderer.setFilter({ kind: 'grayscale', amount: 0.5 })
  renderer.renderTexture(frame(1280, 720))
  const params = writes.at(-1)
  expect(writes).toHaveLength(2)
  expect(params?.getFloat32(0, true)).toBeCloseTo(0.1)
  expect(params?.getFloat32(4, true)).toBeCloseTo(0.1)
  expect(params?.getFloat32(8, true)).toBe(0.5)
  expect(params?.getFloat32(12, true)).toBe(0.5)
  expect(params?.getUint32(16, true)).toBe(1)
  expect(params?.getFloat32(20, true)).toBe(0.5)
  expect(params?.getUint32(24, true)).toBe(1)
  expect(params?.getFloat32(32, true)).toBe(1)
  expect(params?.getFloat32(36, true)).toBe(1)
  renderer.close()
})

it('rejects a GPU crop beyond frame bounds before submission and releases ownership once', async () => {
  const { renderer, submit } = await fixture(), value = frame()
  renderer.setTransform({ crop: { x: 639, y: 0, width: 2, height: 360 } })
  expect(() => renderer.renderTexture(value)).toThrowError(expect.objectContaining({ code: ErrorCodes.RENDERER_RESIZE_INVALID }))
  expect(submit).not.toHaveBeenCalled()
  expect(renderer.stats.presentedFrames).toBe(0)
  expect(value.release).toHaveBeenCalledOnce()
  renderer.close()
})

it('fails initialization with a stable shader error instead of accepting an invalid render pipeline', async () => {
  await expect(fixture(true)).rejects.toMatchObject({ code: ErrorCodes.RENDERER_SHADER_FAILED })
})
