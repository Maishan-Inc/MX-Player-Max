export interface UniformSlot {
  readonly view: DataView
  readonly binding: GPUBufferBinding
}

/** One CPU block, with a stable aligned GPU uniform slot for every graph node. */
export class UniformStaging {
  #bytes: Uint8Array<ArrayBuffer>
  #slots: UniformSlot[]

  constructor(buffer: GPUBuffer, count: number, stride: number) {
    this.#bytes = new Uint8Array(Math.max(1, count) * stride)
    this.#slots = Array.from({ length: count }, (_, index) => ({
      view: new DataView(this.#bytes.buffer, index * stride, stride),
      binding: { buffer, offset: index * stride, size: stride },
    }))
  }

  get bytes(): Uint8Array<ArrayBuffer> { return this.#bytes }

  slot(index: number): UniformSlot {
    const slot = this.#slots[index]
    if (!slot) throw new Error('Invalid RIFE uniform slot')
    return slot
  }

  /** Includes inactive gather lanes and nodes omitted by source feature reuse. */
  clear(): void { this.#bytes.fill(0) }

  close(): void { this.#slots = []; this.#bytes = new Uint8Array(0) }
}

interface BindingRecord {
  readonly pipeline: GPUComputePipeline
  readonly entries: readonly GPUBindGroupEntry[]
  readonly group: GPUBindGroup
}

function sameResource(left: GPUBindingResource, right: GPUBindingResource): boolean {
  if (left === right) return true
  if (!('buffer' in left) || !('buffer' in right)) return false
  return left.buffer === right.buffer && (left.offset ?? 0) === (right.offset ?? 0) && left.size === right.size
}

function sameBindings(record: BindingRecord, pipeline: GPUComputePipeline, entries: readonly GPUBindGroupEntry[]): boolean {
  if (record.pipeline !== pipeline || record.entries.length !== entries.length) return false
  for (let index = 0; index < entries.length; index++) {
    const left = record.entries[index], right = entries[index]
    if (!left || !right || left.binding !== right.binding || !sameResource(left.resource, right.resource)) return false
  }
  return true
}

/** Weak texture keys and at most two binding sets per node bound retained owners. */
export class SubmissionResourceCache {
  readonly #device: GPUDevice
  readonly #enabled: boolean
  #views = new WeakMap<GPUTexture, Map<number, GPUTextureView>>()
  readonly #groups = new Map<number, BindingRecord[]>()
  #bindGroupsCreated = 0
  #textureViewsCreated = 0

  constructor(device: GPUDevice, enabled: boolean) { this.#device = device; this.#enabled = enabled }

  get bindGroupsCreated(): number { return this.#bindGroupsCreated }
  get textureViewsCreated(): number { return this.#textureViewsCreated }
  get bindGroupCacheEntries(): number {
    let entries = 0
    for (const records of this.#groups.values()) entries += records.length
    return entries
  }

  view(texture: GPUTexture, layers = 0): GPUTextureView {
    let views = this.#enabled ? this.#views.get(texture) : undefined
    const cached = views?.get(layers)
    if (cached) return cached
    const view = layers === 0 ? texture.createView() : texture.createView({ dimension: '2d-array', arrayLayerCount: layers })
    this.#textureViewsCreated++
    if (this.#enabled) {
      if (!views) { views = new Map(); this.#views.set(texture, views) }
      views.set(layers, view)
    }
    return view
  }

  group(nodeIndex: number, pipeline: GPUComputePipeline, entries: readonly GPUBindGroupEntry[]): GPUBindGroup {
    const records = this.#enabled ? this.#groups.get(nodeIndex) : undefined
    if (records) for (let index = 0; index < records.length; index++) {
      const record = records[index]
      if (!record || !sameBindings(record, pipeline, entries)) continue
      if (index !== 0) { records[index] = records[0]!; records[0] = record }
      return record.group
    }
    const group = this.#device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries })
    this.#bindGroupsCreated++
    if (this.#enabled) {
      const record = { pipeline, entries, group }
      if (records) { records.unshift(record); if (records.length > 2) records.pop() }
      else this.#groups.set(nodeIndex, [record])
    }
    return group
  }

  clear(): void { this.#groups.clear(); this.#views = new WeakMap() }
}
