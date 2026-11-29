import { classifySceneCut, type SceneCutMetrics } from '../scene-cut'

export interface SceneTexture { readonly texture: GPUTexture; readonly width: number; readonly height: number }
export interface SceneDetectionProfile {
  readonly cpuRecordSubmitMs: number
  /** Includes GPU compute/copy, driver completion and CPU wake-up; not GPU time. */
  readonly mapWaitMs: number
}

/** Sparse metrics only; full-resolution model inputs remain untouched. */
export const SCENE_CUT_WGSL = /* wgsl */ `
@group(0) @binding(0) var first: texture_2d<f32>;
@group(0) @binding(1) var second: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> result: array<vec4<f32>, 2>;
var<workgroup> firstHistogram: array<atomic<u32>, 64>;
var<workgroup> secondHistogram: array<atomic<u32>, 64>;
var<workgroup> sums: array<vec4<f32>, 256>;
var<workgroup> brightness: array<vec4<f32>, 256>;
var<workgroup> saturationB: array<f32, 256>;
var<workgroup> luminanceA: array<f32, 576>;
var<workgroup> luminanceB: array<f32, 576>;
var<workgroup> correlations: array<f32, 45>;

fn chromaBin(rgb: vec3<f32>) -> u32 {
  let chroma = clamp(vec2<i32>(floor((rgb.rb - vec2<f32>(rgb.g) + 1.0) * 4.0)), vec2<i32>(0), vec2<i32>(7));
  return u32(chroma.x + chroma.y * 8);
}

@compute @workgroup_size(256)
fn main(@builtin(local_invocation_index) thread: u32) {
  if (thread < 64u) {
    atomicStore(&firstHistogram[thread], 0u);
    atomicStore(&secondHistogram[thread], 0u);
  }
  sums[thread] = vec4<f32>(0.0);
  brightness[thread] = vec4<f32>(0.0);
  saturationB[thread] = 0.0;
  workgroupBarrier();
  let sizeA = textureDimensions(first);
  let sizeB = textureDimensions(second);
  for (var i = thread; i < 576u; i = i + 256u) {
    let uv = (vec2<f32>(f32(i % 32u), f32(i / 32u)) + 0.5) / vec2<f32>(32.0, 18.0);
    let pointA = min(vec2<u32>(uv * vec2<f32>(sizeA)), sizeA - 1u);
    let pointB = min(vec2<u32>(uv * vec2<f32>(sizeB)), sizeB - 1u);
    let a = clamp(textureLoad(first, vec2<i32>(pointA), 0).rgb, vec3<f32>(0.0), vec3<f32>(1.0));
    let b = clamp(textureLoad(second, vec2<i32>(pointB), 0).rgb, vec3<f32>(0.0), vec3<f32>(1.0));
    let delta = abs(a - b);
    let signed = b - a;
    let chromatic = (max(max(signed.r, signed.g), signed.b) - min(min(signed.r, signed.g), signed.b)) * .5;
    sums[thread] = sums[thread] + vec4<f32>((delta.r + delta.g + delta.b) / 3.0, select(0.0, 1.0, max(max(delta.r, delta.g), delta.b) >= 0.09), chromatic, max(max(a.r, a.g), a.b) - min(min(a.r, a.g), a.b));
    saturationB[thread] = saturationB[thread] + max(max(b.r, b.g), b.b) - min(min(b.r, b.g), b.b);
    let la = (a.r + a.g + a.b) / 3.0;
    let lb = (b.r + b.g + b.b) / 3.0;
    luminanceA[i] = la; luminanceB[i] = lb;
    brightness[thread] = brightness[thread] + vec4<f32>(la, lb, la * la, lb * lb);
    atomicAdd(&firstHistogram[chromaBin(a)], 1u);
    atomicAdd(&secondHistogram[chromaBin(b)], 1u);
  }
  workgroupBarrier();
  if (thread < 45u) {
    let dx = i32(thread % 9u) - 4;
    let dy = i32(thread / 9u) - 2;
    var sumsAB = vec4<f32>(0.0);
    var cross = 0.0;
    for (var y = 2; y < 16; y++) { for (var x = 4; x < 28; x++) {
      let av = luminanceA[u32(y * 32 + x)];
      let bv = luminanceB[u32((y + dy) * 32 + x + dx)];
      sumsAB = sumsAB + vec4<f32>(av, bv, av * av, bv * bv);
      cross = cross + av * bv;
    } }
    let means = sumsAB.xy / 336.0;
    var centered = vec3<f32>(0.0);
    for (var y = 2; y < 16; y++) { for (var x = 4; x < 28; x++) {
      let av = luminanceA[u32(y * 32 + x)] - means.x;
      let bv = luminanceB[u32((y + dy) * 32 + x + dx)] - means.y;
      centered = centered + vec3<f32>(av * av, bv * bv, av * bv);
    } }
    let va = centered.x;
    let vb = centered.y;
    correlations[thread] = -2.0;
    if (va / 336.0 > 0.000001 && vb / 336.0 > 0.000001) {
      correlations[thread] = clamp(centered.z / sqrt(va * vb), -1.0, 1.0);
    }
  }
  workgroupBarrier();
  if (thread == 0u) {
    var total = vec4<f32>(0.0);
    var light = vec4<f32>(0.0);
    var saturation = 0.0;
    for (var i = 0u; i < 256u; i = i + 1u) { total = total + sums[i]; light = light + brightness[i]; saturation = saturation + saturationB[i]; }
    var histogram = 0u;
    for (var i = 0u; i < 64u; i = i + 1u) {
      histogram = histogram + u32(abs(i32(atomicLoad(&firstHistogram[i])) - i32(atomicLoad(&secondHistogram[i]))));
    }
    var correlation = -2.0;
    for (var i = 0u; i < 45u; i++) { correlation = max(correlation, correlations[i]); }
    let mean = light.xy / 576.0;
    let variance = max(vec2<f32>(0.0), light.zw / 576.0 - mean * mean);
    let flat = any((variance <= vec2<f32>(0.000001)) & (vec2<f32>(total.w, saturation) / 576.0 <= vec2<f32>(.02)));
    result[0] = vec4<f32>(total.x / 576.0, total.y / 576.0, f32(histogram) / 1152.0, 1.0);
    result[1] = vec4<f32>(correlation, total.z / 576.0, select(0.0, 1.0, flat), 1.0);
  }
}`

/** Owns two fixed 32-byte buffers; calls are serial, resets invalidate old results. */
export class GpuSceneCutDetector {
  readonly #device: GPUDevice
  readonly #queue: GPUQueue
  readonly #pipeline: GPUComputePipeline
  readonly #result: GPUBuffer
  readonly #readback: GPUBuffer
  readonly #onProfile: ((profile: SceneDetectionProfile) => void) | undefined
  #tail: Promise<void> = Promise.resolve()
  #pending = 0
  #epoch = -1
  #closed = false
  #destroyed = false

  constructor(device: GPUDevice, queue: GPUQueue = device.queue, onProfile?: (profile: SceneDetectionProfile) => void) {
    this.#onProfile = onProfile
    this.#device = device
    this.#queue = queue
    const bindGroupLayout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: 0x04, texture: { sampleType: 'unfilterable-float' } },
      { binding: 1, visibility: 0x04, texture: { sampleType: 'unfilterable-float' } },
      { binding: 2, visibility: 0x04, buffer: { type: 'storage', minBindingSize: 32 } },
    ] })
    this.#pipeline = device.createComputePipeline({ label: 'scene-cut-sparse-chroma', layout: device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] }), compute: { module: device.createShaderModule({ label: 'scene-cut-sparse-chroma', code: SCENE_CUT_WGSL }), entryPoint: 'main' } })
    this.#result = device.createBuffer({ label: 'scene-cut-metrics', size: 32, usage: 0x80 | 0x04 })
    try { this.#readback = device.createBuffer({ label: 'scene-cut-readback', size: 32, usage: 0x01 | 0x08 }) }
    catch (cause) { this.#result.destroy(); throw cause }
  }
  get resourceBytes(): number { return this.#destroyed ? 0 : 64 }

  reset(epoch: number): void {
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) throw new Error('Invalid scene detector epoch')
    this.#epoch = epoch
  }

  detect(a: SceneTexture, b: SceneTexture, epoch: number): Promise<SceneCutMetrics> {
    if (this.#closed) return Promise.reject(new Error('Scene detector is closed'))
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) return Promise.reject(new Error('Scene detection belongs to an old epoch'))
    for (const input of [a, b]) {
      if (!Number.isSafeInteger(input.width) || !Number.isSafeInteger(input.height) || input.width < 1 || input.height < 1 || input.width > 8192 || input.height > 8192
          || input.texture.width !== input.width || input.texture.height !== input.height) return Promise.reject(new Error('Invalid scene texture dimensions'))
    }
    if (a.width !== b.width || a.height !== b.height) return Promise.reject(new Error('Scene textures require equal dimensions'))
    this.#epoch = epoch
    this.#pending++
    const work = this.#tail.then(() => this.#measure(a, b, epoch))
    this.#tail = work.then(() => {}, () => {})
    return work.finally(() => {
      this.#pending--
      if (this.#closed && this.#pending === 0) this.#destroy()
    })
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    if (this.#pending === 0) this.#destroy()
  }

  async #measure(a: SceneTexture, b: SceneTexture, epoch: number): Promise<SceneCutMetrics> {
    this.#checkActive(epoch)
    const startedAt = this.#onProfile ? performance.now() : 0
    const encoder = this.#device.createCommandEncoder({ label: 'scene-cut-metrics' })
    const pass = encoder.beginComputePass()
    pass.setPipeline(this.#pipeline)
    pass.setBindGroup(0, this.#device.createBindGroup({ layout: this.#pipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: a.texture.createView() }, { binding: 1, resource: b.texture.createView() }, { binding: 2, resource: { buffer: this.#result } },
    ] }))
    pass.dispatchWorkgroups(1)
    pass.end()
    encoder.copyBufferToBuffer(this.#result, 0, this.#readback, 0, 32)
    this.#queue.submit([encoder.finish()])
    const submittedAt = this.#onProfile ? performance.now() : 0
    try {
      await this.#readback.mapAsync(0x01)
      const mappedAt = this.#onProfile ? performance.now() : 0
      this.#checkActive(epoch)
      const values = new Float32Array(this.#readback.getMappedRange())
      const meanAbsoluteRgb = values[0], changedFraction = values[1], chromaHistogramDistance = values[2]
      const correlation = values[4], chromaticDelta = values[5]
      if (meanAbsoluteRgb === undefined || changedFraction === undefined || chromaHistogramDistance === undefined || values[3] !== 1
        || correlation === undefined || chromaticDelta === undefined || (values[6] !== 0 && values[6] !== 1) || values[7] !== 1) throw new Error('Invalid GPU scene metrics')
      const structure = { maximumLuminanceCorrelation: correlation === -2 ? null : correlation, chromaticDelta, flatAchromaticEndpoint: values[6] === 1 }
      this.#onProfile?.({ cpuRecordSubmitMs: submittedAt - startedAt, mapWaitMs: mappedAt - submittedAt })
      return { meanAbsoluteRgb, changedFraction, chromaHistogramDistance, structure, cut: classifySceneCut(meanAbsoluteRgb, changedFraction, chromaHistogramDistance, structure) }
    } finally {
      if (this.#readback.mapState === 'mapped') this.#readback.unmap()
    }
  }
  #checkActive(epoch: number): void {
    if (this.#closed) throw new Error('Scene detector is closed')
    if (epoch !== this.#epoch) throw new Error('Scene detection belongs to an old epoch')
  }
  #destroy(): void {
    if (this.#destroyed) return
    this.#destroyed = true
    this.#result.destroy()
    this.#readback.destroy()
  }
}
