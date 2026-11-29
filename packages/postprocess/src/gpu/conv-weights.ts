import type { MxaiTensor } from '../assets/mxai'

/** Output lanes contiguous: [outputGroup, inputChannel, ky, kx, vec4]. */
export function uploadConvolutionWeights(device: GPUDevice, tensor: MxaiTensor, transposed = false): GPUBuffer {
  if (tensor.elementType !== 'f32' || tensor.shape.length !== 4) throw new Error('Packed convolution requires f32 OIHW')
  const outputs = tensor.shape[transposed ? 1 : 0] ?? 0, inputs = tensor.shape[transposed ? 0 : 1] ?? 0
  const h = tensor.shape[2] ?? 0, w = tensor.shape[3] ?? 0
  const bytes = tensor.data.slice()
  const original = new Float32Array(bytes.buffer)
  const packed = new Float32Array(Math.ceil(outputs / 4) * inputs * h * w * 4)
  for (let o = 0; o < outputs; o++) for (let i = 0; i < inputs; i++) for (let k = 0; k < h * w; k++) {
    packed[((Math.floor(o / 4) * inputs + i) * h * w + k) * 4 + o % 4] = original[((transposed ? i * outputs + o : o * inputs + i) * h * w) + k] ?? 0
  }
  const buffer = device.createBuffer({ label: `conv-packed:${tensor.name}`, size: packed.byteLength, usage: 0x80 | 0x08 })
  device.queue.writeBuffer(buffer, 0, packed)
  return buffer
}

/** [outputGroup, ky, kx, inputChannel, vec4], preserving every f32 checkpoint value. */
export function uploadTransposedConvolutionWeights(device: GPUDevice, tensor: MxaiTensor): GPUBuffer {
  if (tensor.elementType !== 'f32') throw new Error('Transposed convolution requires f32 weights')
  if (tensor.shape.length !== 4 || tensor.shape.some(value => !Number.isSafeInteger(value) || value < 1)) throw new Error('Invalid transposed weight shape')
  const [inputs = 0, outputs = 0, height = 0, width = 0] = tensor.shape
  const count = inputs * outputs * height * width
  if (!Number.isSafeInteger(count) || count * 4 !== tensor.data.byteLength) throw new Error('Invalid transposed weight size')
  const original = new Float32Array(tensor.data.slice().buffer)
  const taps = height * width
  const packed = new Float32Array(Math.ceil(outputs / 4) * inputs * taps * 4)
  for (let output = 0; output < outputs; output++) for (let tap = 0; tap < taps; tap++) for (let input = 0; input < inputs; input++) {
    packed[((Math.floor(output / 4) * taps + tap) * inputs + input) * 4 + output % 4] = original[(input * outputs + output) * taps + tap] ?? 0
  }
  const buffer = device.createBuffer({ label: `transposed-tap-packed:${tensor.name}`, size: packed.byteLength, usage: 0x80 | 0x08 })
  device.queue.writeBuffer(buffer, 0, packed)
  return buffer
}
