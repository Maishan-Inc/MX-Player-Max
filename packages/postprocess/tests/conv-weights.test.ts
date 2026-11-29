import { describe, expect, it } from 'vitest'
import type { MxaiTensor } from '../src/assets/mxai'
import { uploadTransposedConvolutionWeights } from '../src/gpu/conv-weights'

describe('contiguous transposed-convolution weights', () => {
  it('preserves f32 values and padded lanes with input channels inside each kernel tap', () => {
    const inputs = 5, outputs = 7, kernel = 4
    const values = Float32Array.from({ length: inputs * outputs * kernel * kernel }, (_, i) => Math.sin(i * .23))
    const tensor: MxaiTensor = { name: 'test', shape: [inputs, outputs, kernel, kernel], elementType: 'f32', data: new Uint8Array(values.buffer) }
    let uploaded = new Float32Array()
    const buffer = { size: Math.ceil(outputs / 4) * inputs * kernel * kernel * 16 } as GPUBuffer
    const device = { createBuffer: () => buffer, queue: { writeBuffer: (_target: GPUBuffer, _offset: number, data: Float32Array): void => { uploaded = data.slice() } } } as unknown as GPUDevice
    expect(uploadTransposedConvolutionWeights(device, tensor)).toBe(buffer)
    for (let out = 0; out < 8; out++) for (let input = 0; input < inputs; input++) for (let tap = 0; tap < kernel * kernel; tap++) {
      const actual = uploaded[((Math.floor(out / 4) * kernel * kernel + tap) * inputs + input) * 4 + out % 4]
      expect(actual).toBe(out < outputs ? values[(input * outputs + out) * kernel * kernel + tap] : 0)
    }
  })
  it('rejects truncated, non-f32 and invalid-shaped tensors before GPU allocation', () => {
    const tensor: MxaiTensor = { name: 'test', shape: [2, 3, 4, 4], elementType: 'f32', data: new Uint8Array(2 * 3 * 4 * 4 * 4) }
    const device = { createBuffer: (): never => { throw new Error('GPU allocation must not be reached') } } as unknown as GPUDevice
    for (const bad of [{ ...tensor, data: tensor.data.slice(4) }, { ...tensor, elementType: 'f16' as const }, { ...tensor, shape: [2, 0, 4, 4] }, { ...tensor, shape: [2, 3, 4] }]) {
      expect(() => uploadTransposedConvolutionWeights(device, bad)).toThrow(/f32|shape|size/)
    }
  })
})
