import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import { RifeGraphExecutor, createRifeGraph, parseMxai, uploadTensorStore,
  type RifeSynthesisRequest, type RifeExecutionProfile } from '../src/index'

type Identity = VideoFrame
function identity(timestamp = 1): Identity { return { timestamp } as unknown as VideoFrame }
function fence() {
  let resolve!: () => void, reject!: (error: Error) => void
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
function fakeDevice() {
  let passes = 0
  const textures: Array<{ destroy: ReturnType<typeof vi.fn> }> = []
  const device = {
    queue: { writeBuffer: vi.fn(), submit: vi.fn(), onSubmittedWorkDone: vi.fn(async () => undefined) },
    createShaderModule: vi.fn(() => ({})),
    createComputePipeline: vi.fn(() => ({ getBindGroupLayout: () => ({}) })),
    createBindGroup: vi.fn(() => ({})),
    createBuffer: vi.fn((descriptor: GPUBufferDescriptor) => ({ size: descriptor.size, destroy: vi.fn() })),
    createTexture: vi.fn(() => { const value = { createView: () => ({}), destroy: vi.fn() }; textures.push(value); return value }),
    createCommandEncoder: vi.fn(() => ({
      beginComputePass: () => { passes++; return { setPipeline: () => {}, setBindGroup: () => {}, dispatchWorkgroups: () => {}, end: () => {} } },
      finish: () => ({}),
    })),
  }
  return { device: device as unknown as GPUDevice, queue: device.queue, bind: device.createBindGroup, passes: () => passes, textures }
}
const cleanups: Array<() => void> = []
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup() })
async function setup(differentHead = false, cacheSourceFeatures = true, onExecutionProfile?: (profile: RifeExecutionProfile) => void) {
  const model = parseMxai(new Uint8Array(await readFile(new URL('../assets/weights/rife/rife_v4.25.mxai', import.meta.url))))
  const original = createRifeGraph(model)
  const graph = differentHead ? { ...original, nodes: original.nodes.map(node => node.id === 'encode1.cnn1' && node.kind === 'conv' ? { ...node, weight: 'module.encode.cnn2.weight' } : node) } : original
  const fake = fakeDevice(), store = uploadTensorStore(fake.device, model, new Set(graph.tensorNames), graph.derivedTensors)
  const executor = RifeGraphExecutor.create({ device: fake.device, model, tensorStore: store, graph, cacheSourceFeatures,
    ...(onExecutionProfile ? { onExecutionProfile } : {}) })
  cleanups.push(() => { executor.close(); store.close() })
  const source = { createView: () => ({}) } as unknown as GPUTexture
  const request = (a: Identity, b: Identity, epoch = 0, width = 65, height = 67) => ({ source0: source, source1: source, sourceFrames: [a, b] as const, epoch, width, height, timestep: .25, timestamp: 8_333 })
  const run = async (value: RifeSynthesisRequest) => {
    const before = fake.passes(), result = await executor.processQueued(value)
    if (result.frame.location !== 'gpu') throw new Error('GPU output required')
    result.frame.release()
    for (const texture of result.retained.values()) texture.release()
    return fake.passes() - before
  }
  return { ...fake, executor, store, request, run }
}

describe('immutable source feature reuse boundary', () => {
  it('reuses both complete encoders across different synthesis phases', async () => {
    const s = await setup(), a = identity(), b = identity()
    expect(await s.run(s.request(a, b))).toBe(155)
    expect(await s.run({ ...s.request(a, b), timestep: .875 })).toBe(147)
  })
  it('reuses the previous B as the next A while computing the new B', async () => {
    const s = await setup(), a = identity(), b = identity(), c = identity()
    await s.run(s.request(a, b))
    expect(await s.run(s.request(b, c))).toBe(151)
    expect(await s.run(s.request(b, c))).toBe(147)
  })
  it('does not confuse recycled upload textures or identical PTS with frame identity', async () => {
    const s = await setup()
    await s.run(s.request(identity(9), identity(9)))
    expect(await s.run(s.request(identity(9), identity(9)))).toBe(155)
  })
  it('clears cached sources when epoch or original dimensions change', async () => {
    const s = await setup(), a = identity(), b = identity()
    await s.run(s.request(a, b))
    expect(await s.run(s.request(a, b, 1))).toBe(155)
    expect(await s.run(s.request(a, b, 1))).toBe(147)
    expect(await s.run(s.request(a, b, 1, 66, 68))).toBe(155)
    expect(await s.run(s.request(a, b, 1, 66, 68))).toBe(147)
  })
  it('an explicit reset within the same epoch invalidates source owners', async () => {
    const s = await setup(), a = identity(), b = identity()
    await s.run(s.request(a, b))
    s.executor.resetFeatureCache(0)
    expect(await s.run(s.request(a, b))).toBe(155)
  })
  it('retained encoder outputs are freshly owned and calibration without identities stays full', async () => {
    const s = await setup(), a = identity(), b = identity()
    await s.run(s.request(a, b))
    expect(await s.run({ ...s.request(a, b), retain: ['encode.f0'] })).toBe(155)
    const { sourceFrames: ignored, epoch: ignoredEpoch, ...calibration } = s.request(a, b)
    expect(await s.run(calibration)).toBe(155)
    expect(await s.run(s.request(a, b))).toBe(147)
  })
  it('does not reuse features for a custom graph with different encoder weights', async () => {
    const s = await setup(true), a = identity(), b = identity()
    expect(await s.run(s.request(a, b))).toBe(155)
    expect(await s.run(s.request(a, b))).toBe(155)
  })
  it('a late failed completion cannot invalidate a newer epoch', async () => {
    const s = await setup(), a = identity(), b = identity(), old = fence(), current = fence()
    s.queue.onSubmittedWorkDone.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const first = await s.executor.processQueued(s.request(a, b)), second = await s.executor.processQueued(s.request(a, b, 1))
    old.reject(new Error('old GPU work')); await Promise.resolve(); await Promise.resolve()
    current.resolve()
    expect(await s.run(s.request(a, b, 1))).toBe(147)
    for (const value of [first, second]) if (value.frame.location === 'gpu') value.frame.release()
  })
  it('a current failed completion forces the next pair to recompute its encoders', async () => {
    const s = await setup(), a = identity(), b = identity(), failed = fence()
    s.queue.onSubmittedWorkDone.mockReturnValueOnce(failed.promise)
    const first = await s.executor.processQueued(s.request(a, b))
    failed.reject(new Error('current GPU work')); await Promise.resolve(); await Promise.resolve()
    expect(await s.run(s.request(a, b))).toBe(155)
    expect(await s.run(s.request(a, b))).toBe(147)
    if (first.frame.location === 'gpu') first.frame.release()
  })
  it('recording failure clears borrowed and staged source features', async () => {
    const s = await setup(), a = identity(), b = identity()
    await s.run(s.request(a, b))
    s.bind.mockImplementationOnce(() => { throw new Error('record failure') })
    await expect(s.executor.processQueued(s.request(a, identity()))).rejects.toThrow('record failure')
    expect(await s.run(s.request(a, b))).toBe(155)
  })
  it('encoder creation failure also clears an already cached pair', async () => {
    const s = await setup(), a = identity(), b = identity()
    await s.run(s.request(a, b))
    vi.mocked(s.device.createCommandEncoder).mockImplementationOnce(() => { throw new Error('encoder unavailable') })
    await expect(s.executor.processQueued(s.request(a, b))).rejects.toThrow('encoder unavailable')
    expect(await s.run(s.request(a, b))).toBe(155)
  })
  it('returns all source owners before pool close without duplicate texture destruction', async () => {
    const s = await setup(), a = identity(), b = identity()
    await s.run(s.request(a, b))
    const coldCount = s.textures.length
    for (let index = 0; index < 24; index++) await s.run(s.request(identity(), identity()))
    expect(s.textures.length).toBeLessThanOrEqual(coldCount + 2)
    s.executor.close(); s.executor.close()
    expect(s.textures.every(value => value.destroy.mock.calls.length === 1)).toBe(true)
  })
  it('can explicitly disable feature reuse for an independent complete execution', async () => {
    const s = await setup(false, false), a = identity(), b = identity()
    expect(await s.run(s.request(a, b))).toBe(155)
    expect(await s.run(s.request(a, b))).toBe(155)
  })
  it('rejects a missing or stale epoch when immutable source identity is provided', async () => {
    const s = await setup(), a = identity(), b = identity()
    const { epoch: ignored, ...missing } = s.request(a, b)
    await expect(s.executor.processQueued(missing)).rejects.toThrow('epoch')
    await s.run(s.request(a, b, 2))
    await expect(s.executor.processQueued(s.request(a, b, 1))).rejects.toThrow('epoch')
  })
  it('profiles only recorded work and separately accounts for equivalent cached nodes', async () => {
    const profiles: RifeExecutionProfile[] = [], s = await setup(false, true, profile => profiles.push(profile)), a = identity(), b = identity()
    await s.run(s.request(a, b)); await s.run(s.request(a, b))
    expect(profiles.map(value => [value.passes, value.cachedNodes, value.graphNodes])).toEqual([[155, 0, 155], [147, 8, 155]])
    expect(profiles.every(value => value.gpuPassSumMs === null)).toBe(true)
  })
})
