import type { MxaiModel, MxaiTensor } from '../assets/mxai'

/** Fold the upstream linear expand/fea/identity/reduce block in float64 on CPU.
 * Constant expand-bias padding is exactly what makes zero padding of the folded
 * input equivalent, including borders. LayerNorm and GELU remain separate.
 */
export function compileRt4kSrModel(model: MxaiModel): MxaiModel {
  const tensors = new Map(model.tensors)
  for (const prefix of ['body.0.conv1', 'body.1.conv1', 'body.2.conv1', 'body.3.conv1', 'tail.1']) {
    const read = (suffix: string): { tensor: MxaiTensor; values: Float32Array } => {
      const tensor = model.tensors.get(`module.${prefix}.${suffix}`)
      if (!tensor || tensor.elementType !== 'f32') throw new Error('RT4KSR deployment requires verified f32 tensors')
      const bytes = tensor.data.slice()
      return { tensor, values: new Float32Array(bytes.buffer) }
    }
    const e = read('expand_conv.weight'), eb = read('expand_conv.bias')
    const f = read('fea_conv.weight'), fb = read('fea_conv.bias')
    const r = read('reduce_conv.weight'), rb = read('reduce_conv.bias')
    const n = e.tensor.shape[1] ?? 0, m = e.tensor.shape[0] ?? 0
    if (n <= 0 || m <= 0 || r.tensor.shape[0] !== n || f.tensor.shape[0] !== m || f.tensor.shape[1] !== m) throw new Error('Invalid RT4KSR rep block')
    const rf = new Float64Array(n * m * 9)
    for (let o = 0; o < n; o++) for (let j = 0; j < m; j++) for (let k = 0; k < 9; k++) {
      let sum = 0
      for (let c = 0; c < m; c++) sum += (r.values[o * m + c] ?? 0) * (f.values[(c * m + j) * 9 + k] ?? 0)
      rf[(o * m + j) * 9 + k] = sum + (k === 4 ? r.values[o * m + j] ?? 0 : 0)
    }
    const weights = new Float32Array(n * n * 9), bias = new Float32Array(n)
    for (let o = 0; o < n; o++) {
      let b = rb.values[o] ?? 0
      for (let c = 0; c < m; c++) b += (r.values[o * m + c] ?? 0) * (fb.values[c] ?? 0)
      for (let j = 0; j < m; j++) for (let k = 0; k < 9; k++) b += (rf[(o * m + j) * 9 + k] ?? 0) * (eb.values[j] ?? 0)
      bias[o] = b
      for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) {
        let sum = o === i && k === 4 ? 1 : 0
        for (let j = 0; j < m; j++) sum += (rf[(o * m + j) * 9 + k] ?? 0) * (e.values[j * n + i] ?? 0)
        weights[(o * n + i) * 9 + k] = sum
      }
    }
    const add = (suffix: string, shape: readonly number[], values: Float32Array): void => {
      const name = `module.${prefix}.deploy.${suffix}`
      tensors.set(name, { name, shape, elementType: 'f32', data: new Uint8Array(values.buffer) })
    }
    add('weight', [n, n, 3, 3], weights)
    add('bias', [n], bias)
  }
  return { ...model, tensors }
}
