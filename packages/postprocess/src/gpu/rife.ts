import type { AiGpuResourceStats, Micros } from '@mx-player-max/types'
import type { MxaiModel } from '../assets/mxai'
import type { PipelineFrame } from '../types'
import { createRifeGraph, nodeGraphInputs, type GpuActivation, type GpuBlendNode, type GpuGraphNode, type GpuNodeGraph, type GpuTensorStore } from './graph'
import { spatialResidualShader, supportsSpatialPair } from './spatial-residual'
import { PackedTexturePool, type PackedTexture } from './packed'
import { TexturePool, type PooledTexture } from './texture-pool'
import { RIFE_ENCODER_IDS, rifeEncoderSource, sharedRifeEncoder, SourceFeatureOwners, borrowFeature, type RifeEncoderSource } from './source-features'
import { uploadConvolutionWeights, uploadTransposedConvolutionWeights } from './conv-weights'
import { SubmissionResourceCache, UniformStaging, type UniformSlot } from './submission-resources'
import {
  PACKED_ADD_WGSL,
  PACKED_CONVOLUTION_WGSL,
  PACKED_FILL_WGSL,
  PACKED_GATHER_WGSL,
  PACKED_INPUT_WGSL,
  PACKED_MASK_BLEND_WGSL,
  PACKED_PIXEL_SHUFFLE_2_WGSL,
  PACKED_RESIZE_WGSL,
  PACKED_TRANSPOSED_CONVOLUTION_WGSL,
  PACKED_WARP_WGSL,
  withPackedActivationFormat,
  specializePackedConvolution,
  specializePackedTransposedConvolution,
  type PackedActivationFormat,
} from './wgsl'

const ACTIVATION_CODE: Record<GpuActivation, number> = { none: 0, relu: 1, 'leaky-relu': 2, gelu: 3 }
/** The gather kernel declares eight source bindings; inactive ones are ignored. */
const GATHER_SLOTS = 8

/** CPU submission storage is separate from the allocated GPU byte counters. */
export interface RifeSubmissionStats {
  readonly parameterStagingBytes: number
  readonly parameterStagingAllocations: number
  readonly bindGroupsCreated: number
  readonly bindGroupCacheEntries: number
  readonly textureViewsCreated: number
}

/** Wall durations include driver/CPU scheduling; only query fields measure GPU time. */
export interface RifeExecutionProfile {
  readonly cpuRecordMs: number
  readonly bindGroupMs: number
  readonly parameterWriteMs: number
  readonly submitMs: number
  readonly fenceWaitMs: number
  readonly queryMapWaitMs: number
  readonly gpuPassSumMs: number | null
  readonly gpuSpanMs: number | null
  readonly passes: number
  /** Source encoder nodes reused from the same immutable frames, without dispatch. */
  readonly cachedNodes: number
  readonly graphNodes: number
  /** Native bind groups created for this output, excluding cache hits. */
  readonly bindGroups: number
  readonly bindGroupCacheHits: number
  /** Bytes copied to the GPU uniform buffer, not CPU allocation bytes. */
  readonly parameterBytes: number
  readonly submission: RifeSubmissionStats
}

export interface RifeExecutorOptions {
  readonly device: GPUDevice
  readonly queue?: GPUQueue
  readonly model: MxaiModel
  readonly tensorStore: GpuTensorStore
  /**
   * A pre-built graph. Defaults to `createRifeGraph(model)`. The tensor store must
   * bind the same names, including the beta-folded ones.
   */
  readonly graph?: GpuNodeGraph
  readonly texturePoolCapacity?: number
  /**
   * Storage format for intermediate activations. Defaults to `rgba32float`: IFNet's
   * flow is a pixel displacement that five blocks feed back into each other's warps,
   * and a half-float ulp at |5| is 4e-3 of a pixel, which the network amplifies into
   * a visible blend error. `rgba16float` halves the memory and is measurably worse —
   * `pnpm quality:webgpu:rife` reports both.
   */
  readonly activationFormat?: PackedActivationFormat
  /** Spatial-pair computes adjacent pixels independently with shared reads. Reference computes one per invocation. */
  readonly residualConvolution?: 'reference' | 'spatial-pair'
  /** Both paths use f32; reference retains the original packed layout and traversal. */
  readonly transposedConvolution?: 'reference' | 'contiguous'
  /** Reuse the shared source encoder only when sourceFrames and epoch are supplied. */
  readonly cacheSourceFeatures?: boolean
  /** Default true. Disable only to compare identical math with transient submission resources. */
  readonly reuseSubmissionResources?: boolean
  readonly onProfile?: (nodes: readonly { kind: string; microseconds: number }[]) => void
  /** Optional instrumentation; absent in ordinary SDK playback. */
  readonly onExecutionProfile?: (profile: RifeExecutionProfile) => void
}

export interface RifeSynthesisRequest {
  readonly source0: GPUTexture
  readonly source1: GPUTexture
  readonly width: number
  readonly height: number
  /** IFNet's `timestep` plane: 0 is frame A, 1 is frame B. */
  readonly timestep: number
  readonly timestamp: Micros
  /**
   * Immutable CPU VideoFrames whose pixels were uploaded to source0/source1.
   * GPUTexture or canvas identity must never be substituted: uploads are recycled.
   * Absent for calibration and inputs without an immutable CPU identity.
   */
  readonly sourceFrames?: readonly [VideoFrame, VideoFrame]
  /** Required with sourceFrames. Reset/source replacement must advance the epoch. */
  readonly epoch?: number
  /**
   * Node ids whose packed output is handed back instead of released, so a caller
   * can compare an intermediate IFNet stage against the upstream reference. The
   * caller owns each returned texture and must release it exactly once.
   */
  readonly retain?: readonly string[]
}

export interface RifeSynthesisResult {
  readonly frame: PipelineFrame
  readonly retained: ReadonlyMap<string, PackedTexture>
}

/**
 * Practical-RIFE 4.25 IFNet, executed as a packed-tensor DAG.
 *
 * The graph is interpreted rather than hardcoded: {@link createRifeGraph} emits the
 * five coarse-to-fine IFBlocks, the shared encoder, the concat/slice nodes and the
 * flow feedback, and this class maps each node kind onto one audited WGSL kernel.
 * Activations default to `rgba32float` array textures with four NCHW channels per
 * layer; nothing is read back to the CPU and every intermediate comes from a
 * bounded pool.
 *
 * Like the RT4KSR executor, the whole frame is one command encoder, one submission
 * and one fence, and each pass reads its uniform block from its own 256-byte
 * aligned slot of a single buffer — every `writeBuffer` lands before the single
 * submit, so a shared slot would be overwritten before the GPU ran the pass.
 */
export class RifeGraphExecutor {
  readonly graph: GpuNodeGraph
  readonly #device: GPUDevice
  readonly #queue: GPUQueue
  readonly #store: GpuTensorStore
  readonly #packedPool: PackedTexturePool
  readonly #outputPool: TexturePool
  readonly #pipelines: Record<GpuGraphNode['kind'], GPUComputePipeline>
  readonly #uniforms: GPUBuffer
  readonly #uniformStride: number
  readonly #submissionResources: SubmissionResourceCache
  readonly #reuseSubmissionResources: boolean
  #parameters: UniformStaging | null = null
  #parameterStagingAllocations = 0
  #nodeIndex = 0
  readonly #zero: GPUBuffer
  /** Index of the last node that reads each node's output, for texture reuse. */
  readonly #lastUse: ReadonlyMap<string, number>
  readonly #convolutions = new Map<string, GPUComputePipeline>()
  readonly #spatialPairNodes = new Set<string>()
  readonly #packedWeights = new Map<string, GPUBuffer>()
  readonly #onProfile: RifeExecutorOptions['onProfile']
  readonly #onExecutionProfile: RifeExecutorOptions['onExecutionProfile']
  #bindGroupMs = 0
  readonly #queries: GPUQuerySet | null
  readonly #queryResolve: GPUBuffer | null
  readonly #queryRead: GPUBuffer | null
  #profilePass = 0
  #resolution = ''
  readonly #separateParity: boolean
  readonly #sourceFeatures = new SourceFeatureOwners()
  readonly #canCacheSources: boolean
  get resourceStats(): AiGpuResourceStats { return { weightsBytes:[...this.#packedWeights.values()].reduce((sum,b)=>sum+(b.size??0),0),activationsBytes:this.#packedPool.allocatedBytes,outputsBytes:this.#outputPool.allocatedBytes,uploadsBytes:0,parametersBytes:(this.#uniforms.size??0)+(this.#zero.size??0)+(this.#queryRead?.size??0)+(this.#queryResolve?.size??0) } }
  get resourceBytes(): number { return Object.values(this.resourceStats).reduce((sum,value)=>sum+value,0) }
  get submissionStats(): RifeSubmissionStats {
    return {
      parameterStagingBytes: this.#parameters?.bytes.byteLength ?? 0,
      parameterStagingAllocations: this.#parameterStagingAllocations,
      bindGroupsCreated: this.#submissionResources.bindGroupsCreated,
      bindGroupCacheEntries: this.#submissionResources.bindGroupCacheEntries,
      textureViewsCreated: this.#submissionResources.textureViewsCreated,
    }
  }
  #closed = false

  static create(options: RifeExecutorOptions): RifeGraphExecutor {
    return new RifeGraphExecutor(options)
  }

  private constructor(options: RifeExecutorOptions) {
    this.#device = options.device
    this.#queue = options.queue ?? options.device.queue
    this.#store = options.tensorStore
    this.#onProfile = options.onProfile
    this.#onExecutionProfile = options.onExecutionProfile
    this.graph = options.graph ?? createRifeGraph(options.model)
    if (options.reuseSubmissionResources !== undefined && typeof options.reuseSubmissionResources !== 'boolean') throw new Error('Invalid RIFE submission resource reuse option')
    this.#reuseSubmissionResources = options.reuseSubmissionResources !== false
    this.#submissionResources = new SubmissionResourceCache(this.#device, this.#reuseSubmissionResources)
    if (options.cacheSourceFeatures !== undefined && typeof options.cacheSourceFeatures !== 'boolean') throw new Error('Invalid RIFE source feature cache option')
    this.#canCacheSources = options.cacheSourceFeatures !== false && sharedRifeEncoder(this.graph)
    if (options.transposedConvolution !== undefined && options.transposedConvolution !== 'reference' && options.transposedConvolution !== 'contiguous') throw new Error('Invalid transposed convolution mode')
    const residualMode = options.residualConvolution ?? 'spatial-pair'
    if (residualMode !== 'reference' && residualMode !== 'spatial-pair') throw new Error('Invalid RIFE residual convolution mode')
    const contiguousTransposed = options.transposedConvolution !== 'reference'
    this.#separateParity = contiguousTransposed
    for (const name of this.graph.tensorNames) {
      if (!this.#store.tensors.has(name)) throw new Error(`RIFE tensor store is missing ${name}`)
    }
    this.#packedPool = new PackedTexturePool(this.#device, options.texturePoolCapacity ?? 128, options.activationFormat ?? 'rgba32float')
    this.#outputPool = new TexturePool({ device: this.#device, capacity: 4 })
    const kernel = (code: string): GPUComputePipeline => makePipeline(this.#device, withPackedActivationFormat(code, this.#packedPool.format))
    this.#pipelines = {
      input: kernel(PACKED_INPUT_WGSL),
      fill: kernel(PACKED_FILL_WGSL),
      conv: kernel(PACKED_CONVOLUTION_WGSL),
      'transposed-conv': kernel(PACKED_TRANSPOSED_CONVOLUTION_WGSL),
      'pixel-shuffle': kernel(PACKED_PIXEL_SHUFFLE_2_WGSL),
      resize: kernel(PACKED_RESIZE_WGSL),
      warp: kernel(PACKED_WARP_WGSL),
      gather: kernel(PACKED_GATHER_WGSL),
      add: kernel(PACKED_ADD_WGSL),
      blend: kernel(PACKED_MASK_BLEND_WGSL),
    }
    for (const node of this.graph.nodes) if (node.kind === 'conv' || node.kind === 'transposed-conv') {
      if (!this.#packedWeights.has(node.weight)) {
        const tensor = this.graph.derivedTensors.get(node.weight) ?? options.model.tensors.get(node.weight)
        if (!tensor) throw new Error('Missing convolution weight')
        this.#packedWeights.set(node.weight, node.kind === 'transposed-conv' && contiguousTransposed
          ? uploadTransposedConvolutionWeights(this.#device, tensor) : uploadConvolutionWeights(this.#device, tensor, node.kind === 'transposed-conv'))
      }
      const paired = residualMode === 'spatial-pair' && this.#packedPool.format === 'rgba32float' && node.kind === 'conv' && supportsSpatialPair(node)
      if (paired) this.#spatialPairNodes.add(node.id)
      const key = `${paired ? 'spatial-pair' : node.kind}/${node.inputChannels}/${node.channels}/${node.kernel}/${node.stride}`
      let pipeline = this.#convolutions.get(key)
      if (!pipeline) {
        const code = node.kind === 'transposed-conv'
          ? specializePackedTransposedConvolution(node.inputChannels, node.channels, node.kernel, node.stride, contiguousTransposed)
          : paired ? spatialResidualShader(node.channels) : specializePackedConvolution(node.inputChannels, node.channels, node.kernel, node.stride)
        pipeline = kernel(code)
        this.#convolutions.set(key, pipeline)
      }
      this.#convolutions.set(node.id, pipeline)
    }
    this.#uniformStride = Math.max(256, this.#device.limits?.minUniformBufferOffsetAlignment ?? 256)
    this.#uniforms = this.#device.createBuffer({ size: Math.max(1, this.graph.nodes.length) * this.#uniformStride, usage: uniformUsage() })
    if (this.#reuseSubmissionResources) {
      this.#parameters = new UniformStaging(this.#uniforms, this.graph.nodes.length, this.#uniformStride)
      this.#parameterStagingAllocations++
    }
    this.#zero = this.#device.createBuffer({ size: 4, usage: storageUsage() })
    this.#queue.writeBuffer(this.#zero, 0, new Float32Array([0]))
    const lastUse = new Map<string, number>()
    this.graph.nodes.forEach((node, index) => {
      for (const id of nodeGraphInputs(node)) lastUse.set(id, index)
    })
    this.#lastUse = lastUse
    const queryCount = this.graph.nodes.length * 2
    this.#queries = options.onProfile && this.#device.features?.has('timestamp-query') ? this.#device.createQuerySet({ type: 'timestamp', count: queryCount }) : null
    this.#queryResolve = this.#queries ? this.#device.createBuffer({ size: queryCount * 8, usage: 0x200 | 0x04 }) : null
    this.#queryRead = this.#queries ? this.#device.createBuffer({ size: queryCount * 8, usage: 0x08 | 0x01 }) : null
  }

  /** Storage format the intermediate activations use. */
  get activationFormat(): PackedActivationFormat { return this.#packedPool.format }
  /** Activation textures the pool holds, which is the peak of the frames run so far. */
  get activationTextures(): number { return this.#packedPool.allocated }
  /** Bytes those textures occupy. IFNet keeps most of its graph at full resolution. */
  get activationBytes(): number { return this.#packedPool.allocatedBytes }

  /**
   * The dimensions IFNet actually runs at: a multiple of `graph.sizeMultiple` in
   * both axes. Block 0 resizes its input to 1/16 and `conv0` halves it twice, so an
   * unpadded 1080p frame would misalign every scale. Upstream `inference` pads the
   * same way, at the right and bottom edges, and crops the result.
   */
  paddedSize(width: number, height: number): { width: number; height: number } {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || width > 8192 || height > 8192) {
      throw new Error('RIFE requires positive integer frame dimensions up to 8192')
    }
    const multiple = this.graph.sizeMultiple
    return { width: Math.ceil(width / multiple) * multiple, height: Math.ceil(height / multiple) * multiple }
  }

  process(request: RifeSynthesisRequest): Promise<RifeSynthesisResult> {
    return this.#process(request, true)
  }

  /** Profiling retains its serialized completion/query contract. */
  processQueued(request: RifeSynthesisRequest): Promise<RifeSynthesisResult> {
    return this.#process(request, this.#onProfile !== undefined || this.#onExecutionProfile !== undefined)
  }

  async #process(request: RifeSynthesisRequest, waitForCompletion: boolean): Promise<RifeSynthesisResult> {
    const clock = (): number => this.#onExecutionProfile ? performance.now() : 0
    const recordingStart = clock()
    if (this.#closed) throw new Error('RIFE graph is closed')
    if (!Number.isFinite(request.timestep) || request.timestep < 0 || request.timestep > 1) throw new Error('RIFE timestep must be in [0, 1]')
    const padded = this.paddedSize(request.width, request.height)
    const resolution = `${request.width}x${request.height}`
    if (resolution !== this.#resolution) { this.#sourceFeatures.clear(); this.#submissionResources.clear(); this.#packedPool.trimFree(); this.#outputPool.trimFree(); this.#resolution=resolution }
    const retain = new Set(request.retain ?? [])
    for (const id of retain) {
      if (!this.graph.nodes.some((node) => node.id === id)) throw new Error(`RIFE graph has no node ${id}`)
    }
    const sourceFrames = request.sourceFrames
    if (sourceFrames !== undefined && (!Array.isArray(sourceFrames) || sourceFrames.length !== 2 || sourceFrames.some(frame => frame === null || typeof frame !== 'object'))) throw new Error('Invalid immutable RIFE sources')
    let generation = this.#sourceFeatures.generation
    if (sourceFrames !== undefined) {
      if (request.epoch === undefined) throw new Error('Immutable RIFE sources require an epoch')
      generation = this.#sourceFeatures.begin(request.epoch, request.width, request.height)
    }
    const useFeatures = this.#canCacheSources && sourceFrames !== undefined && !RIFE_ENCODER_IDS.some(ids => ids.some(id => retain.has(id)))
    let cached: readonly [PackedTexture | undefined, PackedTexture | undefined] = [undefined, undefined]
    if (useFeatures && sourceFrames) {
      // Unselected owners are returned before recording. Queue ordering protects
      // earlier submitted readers when the pool reuses their storage.
      this.#sourceFeatures.keepPair(sourceFrames)
      cached = [this.#sourceFeatures.get(sourceFrames[0]), this.#sourceFeatures.get(sourceFrames[1])]
    }
    const staged = new Map<RifeEncoderSource, PackedTexture>()
    const recordedNodes: GpuGraphNode[] = []
    let cachedNodes = 0
    const live = new Map<string, PackedTexture>()
    let output: PooledTexture | null = null
    // One encoder, one submission, one fence: passes are ordered and separated by
    // implicit barriers, so a released texture can be reused by a later pass.
    let encoder: GPUCommandEncoder
    try { encoder = this.#device.createCommandEncoder() }
    catch (cause) { this.#sourceFeatures.invalidate(generation); this.#submissionResources.clear(); throw cause }
    this.#profilePass = 0
    this.#bindGroupMs = 0
    const parameters = this.#parameters ?? new UniformStaging(this.#uniforms, this.graph.nodes.length, this.#uniformStride)
    if (!this.#reuseSubmissionResources) this.#parameterStagingAllocations++
    parameters.clear()
    const initialBindGroups = this.#submissionResources.bindGroupsCreated
    const read = (id: string): PackedTexture => {
      const texture = live.get(id)
      if (!texture) throw new Error(`RIFE node ${id} was released before it was read`)
      return texture
    }
    try {
      for (let index = 0; index < this.graph.nodes.length; index += 1) {
        const node = this.graph.nodes[index]
        if (!node) throw new Error('RIFE graph node list is sparse')
        this.#nodeIndex = index
        const head = useFeatures ? rifeEncoderSource(node.id) : null
        const feature = head === null ? undefined : cached[head]
        if (head !== null && feature) {
          if (node.id === RIFE_ENCODER_IDS[head][3]) live.set(node.id, borrowFeature(feature))
          cachedNodes++
          continue
        }
        recordedNodes.push(node)
        if (node.kind === 'blend') {
          // The blend runs over the unpadded frame, which is also the crop.
          output = this.#outputPool.acquire(request.width, request.height)
          this.#recordBlend(encoder, parameters.slot(index), node, read, output)
        } else {
          // Acquire the destination before releasing any input, so a reused pool
          // slot can never alias an input of the pass being recorded.
          const target = this.#packedPool.acquire(padded.width / node.divisor, padded.height / node.divisor, node.channels)
          live.set(node.id, target)
          this.#record(encoder, parameters.slot(index), node, read, target, request)
          if (head !== null && node.id === RIFE_ENCODER_IDS[head][3]) {
            staged.set(head, target)
            live.set(node.id, borrowFeature(target))
          }
        }
        for (const id of nodeGraphInputs(node)) {
          if (retain.has(id) || this.#lastUse.get(id) !== index) continue
          live.get(id)?.release()
          live.delete(id)
        }
      }
      if (!output) throw new Error('RIFE graph recorded no output frame')
      if (this.#queries && this.#queryResolve && this.#queryRead) {
        encoder.resolveQuerySet(this.#queries, 0, this.#profilePass * 2, this.#queryResolve, 0)
        encoder.copyBufferToBuffer(this.#queryResolve, 0, this.#queryRead, 0, this.#profilePass * 16)
      }
      const recordedAt = clock()
      const parameterBytes = parameters.bytes.byteLength
      // writeBuffer copies CPU data before returning. A later queued output may
      // overwrite this staging block, while queue order protects GPU uniforms.
      this.#queue.writeBuffer(this.#uniforms, 0, parameters.bytes)
      const writtenAt = clock()
      this.#queue.submit([encoder.finish()])
      for (const [head, texture] of staged) {
        const frame = sourceFrames?.[head]
        if (!frame) throw new Error('RIFE source identity disappeared before submission')
        this.#sourceFeatures.publish(frame, texture, generation)
        staged.delete(head)
      }
      const submittedAt = clock()
      const bindGroups = this.#submissionResources.bindGroupsCreated - initialBindGroups
      const bindGroupMs = this.#bindGroupMs, passes = this.#profilePass
      const submission = this.#onExecutionProfile ? this.submissionStats : null
      const completion = this.#queue.onSubmittedWorkDone()
      void completion.catch(() => { this.#sourceFeatures.invalidate(generation); this.#submissionResources.clear() })
      if (waitForCompletion) await completion
      const completedAt = clock()
      let queryMapWaitMs = 0, gpuPassSumMs: number | null = null, gpuSpanMs: number | null = null
      if (this.#queryRead) {
        await this.#queryRead.mapAsync(1)
        queryMapWaitMs = clock() - completedAt
        const timestamps = new BigUint64Array(this.#queryRead.getMappedRange())
        try {
          const nodes = recordedNodes.map((node, i) => ({ kind: `${node.kind}:${node.id}`, microseconds: Number((timestamps[i*2+1] ?? 0n) - (timestamps[i*2] ?? 0n)) / 1000 }))
          gpuPassSumMs = nodes.reduce((sum, node) => sum + node.microseconds / 1000, 0)
          gpuSpanMs = Number((timestamps[this.#profilePass * 2 - 1] ?? 0n) - (timestamps[0] ?? 0n)) / 1_000_000
          this.#onProfile?.(nodes)
        } finally { this.#queryRead.unmap() }
      }
      if (submission) this.#onExecutionProfile?.({ cpuRecordMs: recordedAt - recordingStart, bindGroupMs, parameterWriteMs: writtenAt - recordedAt, submitMs: submittedAt - writtenAt, fenceWaitMs: completedAt - submittedAt, queryMapWaitMs, gpuPassSumMs, gpuSpanMs, passes, cachedNodes, graphNodes: this.graph.nodes.length, bindGroups, bindGroupCacheHits: passes - bindGroups, parameterBytes, submission })
      const retained = new Map<string, PackedTexture>()
      for (const [id, texture] of live) {
        if (retain.has(id)) retained.set(id, texture)
        else texture.release()
      }
      live.clear()
      const frame: PipelineFrame = { location: 'gpu', texture: output.texture, width: output.width, height: output.height, timestamp: request.timestamp, release: output.release, completion }
      output = null
      return { frame, retained }
    } catch (error) {
      this.#sourceFeatures.invalidate(generation)
      this.#submissionResources.clear()
      for (const texture of staged.values()) texture.release()
      staged.clear()
      for (const texture of live.values()) texture.release()
      live.clear()
      output?.release()
      throw error
    } finally {
      if (!this.#reuseSubmissionResources) parameters.close()
    }
  }

  /** Invalidates borrowed source features without closing upstream VideoFrames. */
  resetFeatureCache(epoch: number): void { this.#sourceFeatures.reset(epoch) }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.#sourceFeatures.clear()
    this.#submissionResources.clear()
    this.#parameters?.close()
    this.#parameters = null
    for (const buffer of [this.#uniforms, this.#zero]) {
      try { buffer.destroy() } catch { /* best effort */ }
    }
    this.#packedPool.close()
    this.#outputPool.close()
    for (const buffer of this.#packedWeights.values()) buffer.destroy()
    this.#queries?.destroy(); this.#queryResolve?.destroy(); this.#queryRead?.destroy()
  }

  #record(
    encoder: GPUCommandEncoder,
    parameters: UniformSlot,
    node: GpuGraphNode,
    read: (id: string) => PackedTexture,
    target: PackedTexture,
    request: RifeSynthesisRequest,
  ): void {
    const values = parameters.view
    switch (node.kind) {
      case 'input': {
        const source = node.source === 0 ? request.source0 : request.source1
        values.setUint32(0, target.width, true)
        values.setUint32(4, target.height, true)
        values.setUint32(8, request.width, true)
        values.setUint32(12, request.height, true)
        this.#dispatch(encoder, this.#pipelines.input, [
          { binding: 0, resource: this.#submissionResources.view(source) },
          { binding: 1, resource: this.#arrayView(target) },
          { binding: 2, resource: parameters.binding },
        ], target.width, target.height, 1)
        return
      }
      case 'fill': {
        const value = node.value === 'timestep' ? request.timestep : node.value
        values.setUint32(0, target.width, true)
        values.setUint32(4, target.height, true)
        values.setUint32(8, target.groups, true)
        for (let lane = 0; lane < 4; lane += 1) values.setFloat32(16 + lane * 4, value, true)
        this.#dispatch(encoder, this.#pipelines.fill, [
          { binding: 0, resource: this.#arrayView(target) },
          { binding: 1, resource: parameters.binding },
        ], target.width, target.height, target.groups)
        return
      }
      case 'conv': {
        const input = read(node.input)
        const paired = this.#spatialPairNodes.has(node.id)
        const residual = node.residual === undefined ? null : read(node.residual)
        // padMode 0 is zero padding: every RIFE convolution is `padding=1` on a 3x3
        // kernel, which is what the kernel's `kernel / 2` radius already applies.
        values.setUint32(0, input.width, true)
        values.setUint32(4, input.height, true)
        values.setUint32(8, target.width, true)
        values.setUint32(12, target.height, true)
        values.setUint32(16, node.inputChannels, true)
        values.setUint32(20, node.channels, true)
        values.setUint32(24, node.kernel, true)
        values.setUint32(28, node.stride, true)
        values.setUint32(32, input.groups, true)
        values.setUint32(36, target.groups, true)
        values.setUint32(40, ACTIVATION_CODE[node.activation], true)
        values.setUint32(44, residual ? 1 : 0, true)
        values.setUint32(52, residual ? 1 : 0, true)
        values.setFloat32(56, node.leakySlope ?? 0, true)
        this.#dispatch(encoder, this.#convolutions.get(node.id) ?? this.#pipelines.conv, [
          { binding: 0, resource: this.#arrayView(input) },
          { binding: 1, resource: this.#arrayView(target) },
          { binding: 2, resource: { buffer: this.#packedWeights.get(node.weight) ?? this.#tensor(node.weight) } },
          { binding: 3, resource: { buffer: this.#tensor(node.bias) } },
          { binding: 4, resource: parameters.binding },
          { binding: 5, resource: this.#arrayView(residual ?? input) },
          ...(paired ? [] : [{ binding: 6, resource: { buffer: this.#zero } }]),
        ], paired ? Math.ceil(target.width / 2) : target.width, target.height, target.groups)
        return
      }
      case 'transposed-conv': {
        const input = read(node.input)
        values.setUint32(0, input.width, true)
        values.setUint32(4, input.height, true)
        values.setUint32(8, target.width, true)
        values.setUint32(12, target.height, true)
        values.setUint32(16, node.inputChannels, true)
        values.setUint32(20, node.channels, true)
        values.setUint32(24, node.kernel, true)
        values.setUint32(28, node.stride, true)
        values.setUint32(32, input.groups, true)
        values.setUint32(36, target.groups, true)
        values.setUint32(40, ACTIVATION_CODE[node.activation], true)
        values.setUint32(44, node.pad, true)
        values.setFloat32(48, node.leakySlope ?? 0, true)
        const separateParity = this.#separateParity && node.kernel === 4 && node.stride === 2 && node.inputChannels % 4 === 0
        this.#dispatch(encoder, this.#convolutions.get(node.id) ?? this.#pipelines['transposed-conv'], [
          { binding: 0, resource: this.#arrayView(input) },
          { binding: 1, resource: this.#arrayView(target) },
          { binding: 2, resource: { buffer: this.#packedWeights.get(node.weight) ?? this.#tensor(node.weight) } },
          { binding: 3, resource: { buffer: this.#tensor(node.bias) } },
          { binding: 4, resource: parameters.binding },
        ], separateParity ? Math.ceil(target.width / 2) : target.width,
          separateParity ? Math.ceil(target.height / 2) : target.height, separateParity ? target.groups * 4 : target.groups)
        return
      }
      case 'pixel-shuffle': {
        const input = read(node.input)
        values.setUint32(0, input.width, true)
        values.setUint32(4, input.height, true)
        values.setUint32(8, target.width, true)
        values.setUint32(12, target.height, true)
        values.setUint32(16, node.channels, true)
        values.setUint32(20, node.factor, true)
        values.setUint32(24, target.groups, true)
        this.#dispatch(encoder, this.#pipelines['pixel-shuffle'], [
          { binding: 0, resource: this.#arrayView(input) },
          { binding: 1, resource: this.#arrayView(target) },
          { binding: 2, resource: parameters.binding },
        ], target.width, target.height, target.groups)
        return
      }
      case 'resize': {
        const input = read(node.input)
        values.setUint32(0, input.width, true)
        values.setUint32(4, input.height, true)
        values.setUint32(8, target.width, true)
        values.setUint32(12, target.height, true)
        values.setUint32(16, node.channels, true)
        values.setUint32(20, target.groups, true)
        values.setFloat32(24, node.valueScale, true)
        this.#dispatch(encoder, this.#pipelines.resize, [
          { binding: 0, resource: this.#arrayView(input) },
          { binding: 1, resource: this.#arrayView(target) },
          { binding: 2, resource: parameters.binding },
        ], target.width, target.height, target.groups)
        return
      }
      case 'warp': {
        const input = read(node.input)
        const flow = read(node.flow)
        values.setUint32(0, target.width, true)
        values.setUint32(4, target.height, true)
        values.setUint32(8, node.channels, true)
        values.setUint32(12, target.groups, true)
        values.setUint32(16, node.flowChannel, true)
        this.#dispatch(encoder, this.#pipelines.warp, [
          { binding: 0, resource: this.#arrayView(input) },
          { binding: 1, resource: this.#arrayView(flow) },
          { binding: 2, resource: this.#arrayView(target) },
          { binding: 3, resource: parameters.binding },
        ], target.width, target.height, target.groups)
        return
      }
      case 'gather': {
        values.setUint32(0, target.width, true)
        values.setUint32(4, target.height, true)
        values.setUint32(8, node.channels, true)
        values.setUint32(12, target.groups, true)
        const fallback = node.slots[0]
        if (!fallback) throw new Error(`RIFE gather node ${node.id} has no slots`)
        const entries: GPUBindGroupEntry[] = []
        for (let index = 0; index < GATHER_SLOTS; index += 1) {
          const entry = node.slots[index]
          const base = 16 + index * 16
          if (entry) {
            values.setUint32(base, entry.sourceOffset, true)
            values.setUint32(base + 4, entry.channels, true)
            values.setFloat32(base + 8, entry.valueScale, true)
          }
          // An inactive slot keeps a valid binding; its channel count is zero, so
          // the kernel never reads it.
          entries.push({ binding: index, resource: this.#arrayView(read((entry ?? fallback).source)) })
        }
        entries.push({ binding: GATHER_SLOTS, resource: this.#arrayView(target) })
        entries.push({ binding: GATHER_SLOTS + 1, resource: parameters.binding })
        this.#dispatch(encoder, this.#pipelines.gather, entries, target.width, target.height, target.groups)
        return
      }
      case 'add': {
        values.setUint32(0, target.width, true)
        values.setUint32(4, target.height, true)
        values.setUint32(8, target.groups, true)
        this.#dispatch(encoder, this.#pipelines.add, [
          { binding: 0, resource: this.#arrayView(read(node.left)) },
          { binding: 1, resource: this.#arrayView(read(node.right)) },
          { binding: 2, resource: this.#arrayView(target) },
          { binding: 3, resource: parameters.binding },
        ], target.width, target.height, target.groups)
        return
      }
      default:
        throw new Error(`RIFE executor cannot record a ${node.kind} node into a packed texture`)
    }
  }

  #recordBlend(encoder: GPUCommandEncoder, parameters: UniformSlot, node: GpuBlendNode, read: (id: string) => PackedTexture, output: PooledTexture): void {
    parameters.view.setUint32(0, output.width, true)
    parameters.view.setUint32(4, output.height, true)
    parameters.view.setUint32(8, node.maskChannel, true)
    this.#dispatch(encoder, this.#pipelines.blend, [
      { binding: 0, resource: this.#arrayView(read(node.first)) },
      { binding: 1, resource: this.#arrayView(read(node.second)) },
      { binding: 2, resource: this.#arrayView(read(node.mask)) },
      { binding: 3, resource: this.#submissionResources.view(output.texture) },
      { binding: 4, resource: parameters.binding },
    ], output.width, output.height, 1)
  }

  #tensor(name: string): GPUBuffer {
    const tensor = this.#store.tensors.get(name)
    if (!tensor) throw new Error(`RIFE graph tensor is missing: ${name}`)
    return tensor.buffer
  }

  #arrayView(texture: PackedTexture): GPUTextureView { return this.#submissionResources.view(texture.texture, texture.groups) }

  #dispatch(encoder: GPUCommandEncoder, pipeline: GPUComputePipeline, entries: GPUBindGroupEntry[], width: number, height: number, depth: number): void {
    const startedAt = this.#onExecutionProfile ? performance.now() : 0
    const bindGroup = this.#submissionResources.group(this.#nodeIndex, pipeline, entries)
    if (this.#onExecutionProfile) this.#bindGroupMs += performance.now() - startedAt
    const index = this.#profilePass++
    const pass = encoder.beginComputePass(this.#queries ? { timestampWrites: { querySet: this.#queries, beginningOfPassWriteIndex: index * 2, endOfPassWriteIndex: index * 2 + 1 } } : {})
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8), depth)
    pass.end()
  }
}

function makePipeline(device: GPUDevice, code: string): GPUComputePipeline {
  const module = device.createShaderModule({ code })
  return device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } })
}

function uniformUsage(): GPUBufferUsageFlags {
  const usage = (globalThis as typeof globalThis & { GPUBufferUsage?: Record<string, number> }).GPUBufferUsage
  return (usage?.UNIFORM ?? 0x40) | (usage?.COPY_DST ?? 0x08)
}

function storageUsage(): GPUBufferUsageFlags {
  const usage = (globalThis as typeof globalThis & { GPUBufferUsage?: Record<string, number> }).GPUBufferUsage
  return (usage?.STORAGE ?? 0x80) | (usage?.COPY_DST ?? 0x08)
}
