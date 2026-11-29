import type { MxaiModel } from '../assets/mxai'
import type { PipelineFrame } from '../types'
import type { AiGpuResourceStats } from '@mx-player-max/types'
import { createRt4kSrGraph, type GpuGraphLayer, type GpuGraphSlot, type GpuModelGraph, type GpuTensorStore } from './graph'
import { PackedTexturePool, type PackedTexture } from './packed'
import { TexturePool, type PooledTexture } from './texture-pool'
import { spatialDeployShader, supportsSpatialDeploy } from './spatial-deploy'
import { uploadConvolutionWeights } from './conv-weights'
import { PACKED_CONVOLUTION_WGSL, PACKED_INPUT_WGSL, PACKED_LAYER_NORM_WGSL, PACKED_PIXEL_SHUFFLE_X4_WGSL, PACKED_PIXEL_UNSHUFFLE_WGSL, specializePackedConvolution } from './wgsl'

const ACTIVATION_CODE: Record<GpuGraphLayer['activation'], number> = { none: 0, relu: 1, 'leaky-relu': 2, gelu: 3 }
const PAD_CODE = { zero: 0, clamp: 1, constant: 2 } as const

/** Writes one pass's uniform block into the shared buffer and returns its binding. */
type ParamsWriter = (values: ArrayBufferView) => GPUBufferBinding

function arrayView(texture: PackedTexture): GPUTextureView {
  return texture.texture.createView({ dimension: '2d-array', arrayLayerCount: texture.groups })
}

export interface Rt4kSrExecutorOptions {
  device: GPUDevice
  queue?: GPUQueue
  model: MxaiModel
  tensorStore: GpuTensorStore
  texturePoolCapacity?: number
  /** Use the original single-pixel implementation for numerical and timing comparisons. */
  deployConvolution?: 'spatial-pair' | 'reference'
}

/**
 * Fixed RT4KSR deploy graph. Activations stay in rgba16float array textures;
 * four lanes per layer carry one NCHW channel group. No tensor is read back to
 * the CPU and all intermediate allocations come from bounded pools.
 */
export class Rt4kSrGraphExecutor {
  readonly graph: GpuModelGraph
  readonly #device: GPUDevice
  readonly #queue: GPUQueue
  readonly #store: GpuTensorStore
  readonly #packedPool: PackedTexturePool
  readonly #outputPool: TexturePool
  readonly #inputPipeline: GPUComputePipeline
  readonly #unshufflePipeline: GPUComputePipeline
  readonly #convPipeline: GPUComputePipeline
  readonly #convolutions = new Map<string, GPUComputePipeline>()
  readonly #pairedLayers = new Set<string>()
  readonly #packedWeights = new Map<string, GPUBuffer>()
  readonly #normPipeline: GPUComputePipeline
  readonly #shufflePipeline: GPUComputePipeline
  /** One uniform buffer, one aligned slot per pass, so a single submission carries every layer's params. */
  readonly #uniforms: GPUBuffer
  readonly #uniformStride: number
  readonly #zero: GPUBuffer
  #closed = false
  #resolution = ''
  get resourceStats(): AiGpuResourceStats { return { weightsBytes:[...this.#packedWeights.values()].reduce((sum,b)=>sum+(b.size??0),0),activationsBytes:this.#packedPool.allocatedBytes,outputsBytes:this.#outputPool.allocatedBytes,uploadsBytes:0,parametersBytes:(this.#uniforms.size??0)+(this.#zero.size??0) } }
  get resourceBytes(): number { return Object.values(this.resourceStats).reduce((sum,value)=>sum+value,0) }

  static create(options: Rt4kSrExecutorOptions): Rt4kSrGraphExecutor {
    return new Rt4kSrGraphExecutor(options)
  }

  private constructor(options: Rt4kSrExecutorOptions) {
    this.#device = options.device
    this.#queue = options.queue ?? options.device.queue
    this.#store = options.tensorStore
    this.graph = createRt4kSrGraph(options.model)
    this.#packedPool = new PackedTexturePool(this.#device, options.texturePoolCapacity ?? 32)
    this.#outputPool = new TexturePool({ device: this.#device, capacity: Math.max(2, Math.min(16, options.texturePoolCapacity ?? 4)) })
    this.#inputPipeline = makePipeline(this.#device, PACKED_INPUT_WGSL, 'main')
    this.#unshufflePipeline = makePipeline(this.#device, PACKED_PIXEL_UNSHUFFLE_WGSL, 'main')
    this.#convPipeline = makePipeline(this.#device, PACKED_CONVOLUTION_WGSL, 'main')
    for (const layer of this.graph.layers) if (layer.kind === 'conv') {
      if (!this.#packedWeights.has(layer.weight)) {
        const tensor = options.model.tensors.get(layer.weight)
        if (!tensor) throw new Error('Missing convolution weight')
        this.#packedWeights.set(layer.weight, uploadConvolutionWeights(this.#device, tensor))
      }
      const paired = options.deployConvolution !== 'reference' && supportsSpatialDeploy(layer)
      if (paired) this.#pairedLayers.add(layer.id)
      const key = `${paired ? layer.activation : 'reference'}/${layer.inputChannels}/${layer.outputChannels}/${layer.kernel}/${layer.stride}`
      let pipeline = this.#convolutions.get(key)
      if (!pipeline) {
        const shader = paired ? spatialDeployShader(layer.activation === 'gelu')
          : specializePackedConvolution(layer.inputChannels, layer.outputChannels, layer.kernel, layer.stride)
        pipeline = makePipeline(this.#device, shader, 'main')
        this.#convolutions.set(key, pipeline)
      }
      this.#convolutions.set(layer.id, pipeline)
    }
    this.#normPipeline = makePipeline(this.#device, PACKED_LAYER_NORM_WGSL, 'main')
    this.#shufflePipeline = makePipeline(this.#device, PACKED_PIXEL_SHUFFLE_X4_WGSL, 'main')
    // Input pack, unshuffle, one slot per layer, then the output shuffle.
    const slots = this.graph.layers.length + 3
    this.#uniformStride = Math.max(256, this.#device.limits?.minUniformBufferOffsetAlignment ?? 256)
    this.#uniforms = this.#device.createBuffer({ size: slots * this.#uniformStride, usage: uniformUsage() })
    this.#zero = this.#device.createBuffer({ size: 4, usage: storageUsage() })
    this.#queue.writeBuffer(this.#zero, 0, new Float32Array([0]))
  }

  process(source: GPUTexture, width: number, height: number, epoch: number, timestamp: number): Promise<PipelineFrame> {
    return this.#process(source, width, height, epoch, timestamp, true)
  }

  /** Return a submitted full-model output, with its real GPU completion promise. */
  processQueued(source: GPUTexture, width: number, height: number, epoch: number, timestamp: number): Promise<PipelineFrame> {
    return this.#process(source, width, height, epoch, timestamp, false)
  }

  async #process(source: GPUTexture, width: number, height: number, _epoch: number, timestamp: number, waitForCompletion: boolean): Promise<PipelineFrame> {
    if (this.#closed) throw new Error('RT4KSR graph is closed')
    const paddedWidth = Math.ceil(width / 2) * 2, paddedHeight = Math.ceil(height / 2) * 2
    const resolution = `${width}x${height}`
    if (resolution !== this.#resolution) { this.#packedPool.trimFree(); this.#outputPool.trimFree(); this.#resolution = resolution }
    const slots = new Map<GpuGraphSlot, PackedTexture>()
    const isHeld = (texture: PackedTexture): boolean => {
      for (const held of slots.values()) if (held === texture) return true
      return false
    }
    let current: PackedTexture | null = null
    let pending: PackedTexture | null = null
    let result: PooledTexture | null = null
    // Every pass goes into one encoder and one submission: dispatches are ordered
    // and separated by implicit barriers, so the only fence is the final one, which
    // the governor needs in order to measure the frame.
    const encoder = this.#device.createCommandEncoder()
    let slot = 0
    const uniformBytes = new Uint8Array((this.graph.layers.length + 3) * this.#uniformStride)
    const params = (values: ArrayBufferView): GPUBufferBinding => {
      const offset = slot * this.#uniformStride
      slot += 1
      uniformBytes.set(new Uint8Array(values.buffer, values.byteOffset, values.byteLength), offset)
      return { buffer: this.#uniforms, offset, size: this.#uniformStride }
    }
    try {
      current = this.#packedPool.acquire(paddedWidth, paddedHeight, 3)
      this.#runInput(encoder, params, source, current, width, height)
      pending = this.#packedPool.acquire(paddedWidth / 2, paddedHeight / 2, 12)
      this.#runUnshuffle(encoder, params, current, pending, paddedWidth, paddedHeight)
      current.release()
      current = pending
      pending = null

      for (const layer of this.graph.layers) {
        if (layer.saveInput) slots.set(layer.saveInput, current)
        const channels = layer.kind === 'layernorm' ? current.channels : layer.outputChannels
        pending = this.#packedPool.acquire(current.width / layer.stride, current.height / layer.stride, channels)
        const residual = layer.residualFrom === undefined ? null : slots.get(layer.residualFrom) ?? null
        if (layer.residualFrom !== undefined && !residual) throw new Error(`RT4KSR layer ${layer.id} needs an unset ${layer.residualFrom} slot`)
        if (layer.kind === 'layernorm') this.#runNorm(encoder, params, current, pending, layer)
        else this.#runConv(encoder, params, current, pending, layer, residual)
        const previous = current
        current = pending
        pending = null
        if (layer.residualFrom !== undefined) {
          slots.delete(layer.residualFrom)
          if (residual && residual !== previous && !isHeld(residual)) residual.release()
        }
        if (!isHeld(previous)) previous.release()
        if (layer.saveOutput) slots.set(layer.saveOutput, current)
      }

      result = this.#outputPool.acquire(width * 2, height * 2)
      this.#runShuffle(encoder, params, current, result, paddedWidth / 2, paddedHeight / 2)
      this.#queue.writeBuffer(this.#uniforms, 0, uniformBytes)
      this.#queue.submit([encoder.finish()])
      const completion = this.#queue.onSubmittedWorkDone()
      void completion.catch(() => {})
      if (waitForCompletion) await completion
      current.release()
      current = null
      const frame: PipelineFrame = { location: 'gpu', texture: result.texture, width: result.width, height: result.height, timestamp, release: result.release, completion }
      result = null
      return frame
    } catch (error) {
      current?.release()
      pending?.release()
      for (const held of slots.values()) if (held !== current) held.release()
      result?.release()
      throw error
    } finally {
      slots.clear()
    }
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    for (const buffer of [this.#uniforms, this.#zero]) {
      try { buffer.destroy() } catch { /* best effort */ }
    }
    this.#packedPool.close()
    this.#outputPool.close()
    for (const buffer of this.#packedWeights.values()) buffer.destroy()
  }

  #runInput(encoder: GPUCommandEncoder, params: ParamsWriter, source: GPUTexture, output: PackedTexture, width: number, height: number): void {
    this.#record(encoder, this.#inputPipeline, [
      { binding: 0, resource: source.createView() },
      { binding: 1, resource: arrayView(output) },
      { binding: 2, resource: params(new Uint32Array([output.width, output.height, width, height])) },
    ], Math.ceil(output.width / 8), Math.ceil(output.height / 8), 1)
  }

  #runUnshuffle(encoder: GPUCommandEncoder, params: ParamsWriter, input: PackedTexture, output: PackedTexture, width: number, height: number): void {
    this.#record(encoder, this.#unshufflePipeline, [
      { binding: 0, resource: arrayView(input) },
      { binding: 1, resource: arrayView(output) },
      { binding: 2, resource: params(new Uint32Array([width, height, 3, 2, output.groups])) },
    ], Math.ceil(output.width / 8), Math.ceil(output.height / 8), output.groups)
  }

  #runConv(encoder: GPUCommandEncoder, params: ParamsWriter, input: PackedTexture, output: PackedTexture, layer: GpuGraphLayer, residual: PackedTexture | null): void {
    const weights = this.#store.tensors.get(layer.weight)
    if (!weights) throw new Error(`RT4KSR graph tensor is missing: ${layer.weight}`)
    const bias = layer.bias === undefined ? null : this.#store.tensors.get(layer.bias)
    if (!bias && layer.bias !== undefined) throw new Error(`RT4KSR graph bias is missing: ${layer.bias}`)
    const padValues = layer.padValues === undefined ? null : this.#store.tensors.get(layer.padValues)
    if (!padValues && layer.padValues !== undefined) throw new Error(`RT4KSR pad tensor is missing: ${layer.padValues}`)
    const values = new ArrayBuffer(64)
    const view = new DataView(values)
    const words = [
      input.width, input.height, output.width, output.height,
      layer.inputChannels, layer.outputChannels, layer.kernel, layer.stride,
      input.groups, output.groups, ACTIVATION_CODE[layer.activation], residual ? 1 : 0,
      PAD_CODE[layer.padMode], layer.activationAfterResidual === true ? 1 : 0,
    ]
    words.forEach((word, index) => view.setUint32(index * 4, word, true))
    view.setFloat32(56, layer.leakySlope ?? 0.05, true)
    const paired = this.#pairedLayers.has(layer.id)
    const entries: GPUBindGroupEntry[] = [
      { binding: 0, resource: arrayView(input) },
      { binding: 1, resource: arrayView(output) },
      { binding: 2, resource: { buffer: this.#packedWeights.get(layer.weight) ?? weights.buffer } },
      { binding: 3, resource: { buffer: bias?.buffer ?? this.#zero } },
      { binding: 4, resource: params(new Uint8Array(values)) },
    ]
    // The paired zero-padding shader statically uses neither of these bindings.
    if (!paired) entries.push(
      { binding: 5, resource: arrayView(residual ?? input) },
      { binding: 6, resource: { buffer: padValues?.buffer ?? this.#zero } },
    )
    this.#record(encoder, this.#convolutions.get(layer.id) ?? this.#convPipeline, entries,
      Math.ceil(output.width / (paired ? 16 : 8)), Math.ceil(output.height / 8), output.groups)
  }

  #runNorm(encoder: GPUCommandEncoder, params: ParamsWriter, input: PackedTexture, output: PackedTexture, layer: GpuGraphLayer): void {
    const scale = this.#store.tensors.get(layer.weight)
    const shift = layer.bias === undefined ? null : this.#store.tensors.get(layer.bias)
    if (!scale || !shift) throw new Error(`RT4KSR layer norm tensors are missing for ${layer.weight}`)
    const values = new ArrayBuffer(32)
    const view = new DataView(values)
    view.setUint32(0, input.width, true)
    view.setUint32(4, input.height, true)
    view.setUint32(8, input.channels, true)
    view.setUint32(12, input.groups, true)
    view.setFloat32(16, 1e-6, true)
    this.#record(encoder, this.#normPipeline, [
      { binding: 0, resource: arrayView(input) },
      { binding: 1, resource: arrayView(output) },
      { binding: 2, resource: { buffer: scale.buffer } },
      { binding: 3, resource: { buffer: shift.buffer } },
      { binding: 4, resource: params(new Uint8Array(values)) },
    ], Math.ceil(output.width / 8), Math.ceil(output.height / 8), output.groups)
  }

  #runShuffle(encoder: GPUCommandEncoder, params: ParamsWriter, input: PackedTexture, output: PooledTexture, width: number, height: number): void {
    this.#record(encoder, this.#shufflePipeline, [
      { binding: 0, resource: arrayView(input) },
      { binding: 1, resource: output.texture.createView() },
      { binding: 2, resource: params(new Uint32Array([width, height, output.width, output.height, 3, 4, input.groups, 0])) },
    ], Math.ceil(output.width / 8), Math.ceil(output.height / 8), 1)
  }

  #record(encoder: GPUCommandEncoder, pipeline: GPUComputePipeline, entries: GPUBindGroupEntry[], x: number, y: number, z: number): void {
    const bindGroup = this.#device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries })
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.dispatchWorkgroups(x, y, z)
    pass.end()
  }
}

function makePipeline(device: GPUDevice, code: string, entryPoint: string): GPUComputePipeline {
  const module = device.createShaderModule({ code })
  return device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint } })
}

function uniformUsage(): GPUBufferUsageFlags {
  const usage = (globalThis as typeof globalThis & { GPUBufferUsage?: Record<string, number> }).GPUBufferUsage
  return (usage?.UNIFORM ?? 0x40) | (usage?.COPY_DST ?? 0x08)
}

function storageUsage(): GPUBufferUsageFlags {
  const usage = (globalThis as typeof globalThis & { GPUBufferUsage?: Record<string, number> }).GPUBufferUsage
  return (usage?.STORAGE ?? 0x80) | (usage?.COPY_DST ?? 0x08)
}
