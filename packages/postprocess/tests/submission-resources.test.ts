import { readFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { createRifeGraph, parseMxai, RifeGraphExecutor, uploadTensorStore,
  type GpuNodeGraph, type PipelineFrame, type RifeExecutionProfile, type RifeSynthesisRequest } from '../src/index'

const modelPromise = readFile(new URL('../assets/weights/rife/rife_v4.25.mxai', import.meta.url)).then(bytes => parseMxai(new Uint8Array(bytes)))
type BoundGroup = { readonly entries: readonly GPUBindGroupEntry[] }
type TestView = GPUTextureView & { readonly owner: GPUTexture; readonly layers: number }
type Submission = { readonly parameters: Uint8Array; readonly groups: readonly BoundGroup[] }

function recordingDevice(alignment: number) {
  const dispatches: number[][] = []
  const submissions: Submission[] = [], stagingBuffers: ArrayBufferLike[] = [], views: TestView[] = []
  let uniform: GPUBuffer | undefined, parameters = new Uint8Array(0)
  const queue = {
    writeBuffer: vi.fn((buffer: GPUBuffer, _offset: number, data: ArrayBuffer | ArrayBufferView) => {
      if (buffer !== uniform) return
      const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data)
      stagingBuffers.push(bytes.buffer)
      // WebGPU copies writeBuffer data on the content timeline, before a later
      // submission may overwrite the caller's CPU staging memory.
      parameters = bytes.slice()
    }),
    submit: vi.fn((commands: readonly GPUCommandBuffer[]) => {
      const command = commands[0] as unknown as { readonly groups: readonly BoundGroup[] }
      submissions.push({ parameters: parameters.slice(), groups: command.groups })
    }),
    onSubmittedWorkDone: vi.fn(async () => undefined),
  }
  const createTexture = vi.fn(() => {
    const texture = {
      createView: vi.fn((descriptor?: GPUTextureViewDescriptor) => {
        const view = { owner: texture, layers: descriptor?.arrayLayerCount ?? 1 } as unknown as TestView
        views.push(view)
        return view
      }),
      destroy: vi.fn(),
    } as unknown as GPUTexture
    return texture
  })
  const createBindGroup = vi.fn((descriptor: GPUBindGroupDescriptor) => ({ entries: Array.from(descriptor.entries) } as unknown as GPUBindGroup))
  const device = {
    queue, limits: { minUniformBufferOffsetAlignment: alignment }, createTexture, createBindGroup,
    createShaderModule: vi.fn(() => ({})),
    createComputePipeline: vi.fn(() => ({ getBindGroupLayout: vi.fn(() => ({})) })),
    createBuffer: vi.fn((descriptor: GPUBufferDescriptor) => {
      const buffer = { size: descriptor.size, destroy: vi.fn() } as unknown as GPUBuffer
      if ((descriptor.usage & 0x40) !== 0) uniform = buffer
      return buffer
    }),
    createCommandEncoder: vi.fn(() => {
      const groups: BoundGroup[] = []
      return {
        beginComputePass: vi.fn(() => ({
          setPipeline: vi.fn(), setBindGroup: vi.fn((_index: number, group: GPUBindGroup) => groups.push(group as unknown as BoundGroup)),
          dispatchWorkgroups: (x: number, y: number, z: number) => { dispatches.push([x, y, z]) }, end: vi.fn(),
        })),
        finish: vi.fn(() => ({ groups })),
      }
    }),
  } as unknown as GPUDevice
  return { device, queue, createBindGroup, createTexture, submissions, stagingBuffers, views, dispatches, uniform: () => uniform }
}

async function setup(reuseSubmissionResources = true, alignment = 256, profiles?: RifeExecutionProfile[], residualConvolution?: 'reference' | 'spatial-pair') {
  const model = await modelPromise, graph = createRifeGraph(model), recorder = recordingDevice(alignment)
  const store = uploadTensorStore(recorder.device, model, new Set(graph.tensorNames), graph.derivedTensors)
  const executor = RifeGraphExecutor.create({ device: recorder.device, model, graph, tensorStore: store, reuseSubmissionResources, ...(residualConvolution ? { residualConvolution } : {}),
    ...(profiles ? { onExecutionProfile: profile => profiles.push(profile) } : {}) })
  const source0 = recorder.createTexture(), source1 = recorder.createTexture()
  const request = (patch: Partial<RifeSynthesisRequest> = {}): RifeSynthesisRequest => ({ source0, source1, width: 65, height: 67, timestep: .125, timestamp: 0, ...patch })
  const run = async (patch: Partial<RifeSynthesisRequest> = {}): Promise<void> => release((await executor.processQueued(request(patch))).frame)
  const close = (): void => { executor.close(); store.close() }
  return { ...recorder, executor, graph, request, run, close }
}

function release(frame: PipelineFrame): void { if (frame.location === 'gpu') frame.release() }
function fence(): { promise: Promise<void>; resolve(): void } {
  let resolve!: () => void
  return { promise: new Promise<void>(done => { resolve = done }), resolve: () => resolve() }
}
function words(submission: Submission): DataView { return new DataView(submission.parameters.buffer, submission.parameters.byteOffset, submission.parameters.byteLength) }
function phaseOffset(graph: GpuNodeGraph, alignment: number): number {
  const index = graph.nodes.findIndex(node => node.kind === 'fill' && node.value === 'timestep')
  if (index < 0) throw new Error('Missing timestep node')
  return index * alignment + 16
}

describe('RIFE submission resources', () => {
  it('pairs spatial dispatch only for the 40 residual convolutions, retaining the full tensor and the reference schedule', async () => {
    const actual = await setup(), reference = await setup(true, 256, undefined, 'reference')
    try {
      const shape = { width: 641, height: 359 }
      await actual.run(shape); await reference.run(shape)
      expect(actual.dispatches).toHaveLength(actual.graph.nodes.length)
      expect(actual.submissions[0]!.parameters).toEqual(reference.submissions[0]!.parameters)
      const paired = actual.graph.nodes.flatMap((node, index) => {
        const work = actual.dispatches[index]!, ref = reference.dispatches[index]!
        if (node.kind !== 'conv' || !node.residual) { expect(work).toEqual(ref); return [] }
        const byte = index * 256, fullWidth = words(actual.submissions[0]!).getUint32(byte + 8, true)
        expect(work).toEqual([Math.ceil(fullWidth / 16), ref[1], ref[2]])
        expect(ref[0]).toBe(Math.ceil(fullWidth / 8))
        expect(actual.submissions[0]!.groups[index]!.entries.map(e => e.binding)).toEqual([0, 1, 2, 3, 4, 5])
        expect(reference.submissions[0]!.groups[index]!.entries.map(e => e.binding)).toContain(6)
        return [node.id]
      })
      expect(paired).toHaveLength(40)
    } finally { actual.close(); reference.close() }
  })
  it('reuses one CPU parameter block while two queued outputs keep different phases and dimensions', async () => {
    const s = await setup(true, 512), firstFence = fence(), secondFence = fence()
    s.queue.onSubmittedWorkDone.mockReturnValueOnce(firstFence.promise).mockReturnValueOnce(secondFence.promise)
    const first = await s.executor.processQueued(s.request()), second = await s.executor.processQueued(s.request({ width: 127, height: 129, timestep: .875, timestamp: 33_333 }))
    try {
      expect(s.submissions).toHaveLength(2)
      expect(s.stagingBuffers[1] === s.stagingBuffers[0]).toBe(true)
      const a = words(s.submissions[0]!), b = words(s.submissions[1]!)
      expect(a.getFloat32(phaseOffset(s.graph, 512), true)).toBe(.125)
      expect(b.getFloat32(phaseOffset(s.graph, 512), true)).toBe(.875)
      expect([a.getUint32(8, true), a.getUint32(12, true)]).toEqual([65, 67])
      expect([b.getUint32(8, true), b.getUint32(12, true)]).toEqual([127, 129])
      expect(first.frame.completion).toBe(firstFence.promise)
      expect(second.frame.completion).toBe(secondFence.promise)
      expect(s.executor.submissionStats.parameterStagingAllocations).toBe(1)
      expect(s.executor.submissionStats.parameterStagingBytes).toBe(s.graph.nodes.length * 512)
    } finally {
      firstFence.resolve(); secondFence.resolve()
      await Promise.all([first.frame.completion, second.frame.completion])
      release(first.frame); release(second.frame); s.close()
    }
    expect(s.executor.submissionStats.parameterStagingBytes).toBe(0)
    expect(s.executor.submissionStats.bindGroupCacheEntries).toBe(0)
  })

  it('matches every reference uniform byte across cached node omissions, epoch changes and resizing', async () => {
    const actualProfiles: RifeExecutionProfile[] = [], referenceProfiles: RifeExecutionProfile[] = []
    const actual = await setup(true, 256, actualProfiles), reference = await setup(false, 256, referenceProfiles)
    const a = {} as VideoFrame, b = {} as VideoFrame, c = {} as VideoFrame
    const patches: Partial<RifeSynthesisRequest>[] = [
      { sourceFrames: [a, b], epoch: 0 }, { sourceFrames: [a, b], epoch: 0, timestep: .875 },
      { sourceFrames: [b, c], epoch: 0, timestep: .25 }, { sourceFrames: [b, c], epoch: 1, timestep: .625 },
      { sourceFrames: [b, c], epoch: 1, timestep: .5, width: 100, height: 50 },
    ]
    try {
      for (const patch of patches) { await actual.run(patch); await reference.run(patch) }
      expect(actualProfiles.map(profile => profile.passes)).toEqual([155, 147, 151, 155, 155])
      for (let index = 0; index < patches.length; index++) {
        expect(actual.submissions[index]!.parameters).toEqual(reference.submissions[index]!.parameters)
        expect(actualProfiles[index]!.passes + actualProfiles[index]!.cachedNodes).toBe(actual.graph.nodes.length)
        expect(actualProfiles[index]!.bindGroups + actualProfiles[index]!.bindGroupCacheHits).toBe(actualProfiles[index]!.passes)
        expect(referenceProfiles[index]!.bindGroups).toBe(referenceProfiles[index]!.passes)
        expect(referenceProfiles[index]!.bindGroupCacheHits).toBe(0)
        expect(actualProfiles[index]!.parameterBytes).toBe(actual.graph.nodes.length * 256)
      }
      expect(new Set(actual.stagingBuffers).size).toBe(1)
      expect(new Set(reference.stagingBuffers).size).toBe(patches.length)
      expect(reference.executor.submissionStats.parameterStagingBytes).toBe(0)
      expect(reference.executor.submissionStats.bindGroupCacheEntries).toBe(0)
    } finally { actual.close(); reference.close() }
  })

  it('caches exact bindings and layer ranges with bounded entries, and replaces changed sources', async () => {
    const s = await setup()
    try {
      await s.run(); await s.run()
      const created = s.createBindGroup.mock.calls.length, viewCount = s.views.length
      await s.run()
      expect(s.createBindGroup.mock.calls.length - created).toBeLessThan(s.graph.nodes.length / 2)
      expect(s.views.length).toBe(viewCount)
      expect(s.executor.submissionStats.bindGroupCacheEntries).toBeLessThanOrEqual(s.graph.nodes.length * 2)
      const first = s.submissions[0]!, data = words(first)
      s.graph.nodes.forEach((node, index) => {
        if (node.kind !== 'conv' && node.kind !== 'transposed-conv') return
        const target = first.groups[index]!.entries.find(entry => entry.binding === 1)!.resource as TestView
        expect(target.layers).toBe(data.getUint32(index * 256 + 36, true))
      })
      // The packed pool can serve a narrow tensor with a texture allocated for
      // more layers. View caching must include the requested layer count.
      const layers = new Map<GPUTexture, Set<number>>()
      for (const view of s.views) { const counts = layers.get(view.owner) ?? new Set<number>(); counts.add(view.layers); layers.set(view.owner, counts) }
      expect([...layers.values()].some(counts => counts.size > 1)).toBe(true)
      const changed = s.createTexture()
      await s.run({ source0: changed, timestep: .75 })
      expect((s.submissions.at(-1)!.groups[0]!.entries[0]!.resource as TestView).owner).toBe(changed)
      expect(s.executor.submissionStats.bindGroupCacheEntries).toBeLessThanOrEqual(s.graph.nodes.length * 2)
      await s.run({ width: 193, height: 97 })
      expect(s.executor.submissionStats.bindGroupCacheEntries).toBeLessThanOrEqual(s.graph.nodes.length)
    } finally { s.close() }
    expect(s.executor.submissionStats.parameterStagingBytes).toBe(0)
    expect(s.executor.submissionStats.bindGroupCacheEntries).toBe(0)
  })

  it('clears stale uniform slots and bindings after recording or submission failure', async () => {
    const actual = await setup(), reference = await setup(false)
    try {
      await actual.run()
      actual.createBindGroup.mockImplementationOnce(() => { throw new Error('binding failed') })
      await expect(actual.run({ source0: actual.createTexture(), timestep: .375 })).rejects.toThrow('binding failed')
      expect(actual.executor.submissionStats.bindGroupCacheEntries).toBe(0)
      await actual.run({ timestep: .625 }); await reference.run({ timestep: .625 })
      expect(actual.submissions.at(-1)!.parameters).toEqual(reference.submissions.at(-1)!.parameters)
      actual.queue.submit.mockImplementationOnce(() => { throw new Error('submit failed') })
      await expect(actual.run({ timestep: .25, width: 127, height: 129 })).rejects.toThrow('submit failed')
      expect(actual.executor.submissionStats.bindGroupCacheEntries).toBe(0)
      await actual.run({ timestep: .875, width: 100, height: 50 }); await reference.run({ timestep: .875, width: 100, height: 50 })
      expect(actual.submissions.at(-1)!.parameters).toEqual(reference.submissions.at(-1)!.parameters)
      expect(new Set(actual.stagingBuffers).size).toBe(1)
    } finally { actual.close(); reference.close() }
  })
})
