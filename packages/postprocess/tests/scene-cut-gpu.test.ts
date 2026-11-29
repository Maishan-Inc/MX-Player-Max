import { it } from 'vitest'
import assert from 'node:assert/strict'
import { GpuSceneCutDetector, type SceneDetectionProfile } from '../src/gpu/scene-cut'

function runtime() {
  let submissions = 0, mapped = false, mapping = false, unmapped = 0, maximumMaps = 0, activeMaps = 0
  const mappings: { resolve(): void; reject(cause: Error): void }[] = []
  const buffers: { destroyed: number }[] = []
  const values = new Float32Array([.1, 1, 1, 1, .5, .2, 0, 1])
  const device = {
    queue: { submit: () => { submissions++ } },
    createBindGroupLayout: () => ({}), createPipelineLayout: () => ({}), createShaderModule: () => ({}),
    createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }), createBindGroup: () => ({}),
    createCommandEncoder: () => ({ beginComputePass: () => ({ setPipeline: () => {}, setBindGroup: () => {}, dispatchWorkgroups: () => {}, end: () => {} }), copyBufferToBuffer: () => {}, finish: () => ({}) }),
    createBuffer: () => {
      const state = { destroyed: 0 }; buffers.push(state)
      return {
        get mapState() { return mapped ? 'mapped' : mapping ? 'pending' : 'unmapped' },
        mapAsync: () => {
          assert.equal(mapped || mapping, false, 'Map/readback buffers cannot overlap')
          mapping = true; activeMaps++; maximumMaps = Math.max(maximumMaps, activeMaps)
          return new Promise<void>((resolve, reject) => { mappings.push({ resolve: () => { mapping = false; mapped = true; activeMaps--; resolve() }, reject: cause => { mapping = false; activeMaps--; reject(cause) } }) })
        },
        getMappedRange: () => { assert.equal(mapped, true); return values.buffer },
        unmap: () => { assert.equal(mapped, true); mapped = false; unmapped++ },
        destroy: () => { assert.equal(mapped || mapping, false, 'Do not destroy pending/mapped readback'); state.destroyed++ },
      }
    },
  } as unknown as GPUDevice
  const texture = { texture: { width: 640, height: 360, createView: () => ({}) } as unknown as GPUTexture, width: 640, height: 360 }
  const flushUntil = async (predicate: () => boolean): Promise<void> => {
    for (let i = 0; i < 50 && !predicate(); i++) await Promise.resolve()
    assert.ok(predicate(), 'Expected pending GPU map')
  }
  return { device, texture, mappings, buffers, flushUntil, stats: () => ({ submissions, maximumMaps, unmapped }) }
}

const check = it
check('profiling separates recording from mapping without changing buffer cleanup', async () => {
  const r = runtime(), profiles: SceneDetectionProfile[] = []
  const detector = new GpuSceneCutDetector(r.device, r.device.queue, value => profiles.push(value))
  const work = detector.detect(r.texture, r.texture, 0)
  await r.flushUntil(() => r.mappings.length === 1)
  assert.equal(profiles.length, 0)
  r.mappings[0]!.resolve(); assert.equal((await work).cut, true)
  assert.equal(profiles.length, 1)
  assert.ok(profiles[0]!.cpuRecordSubmitMs >= 0 && profiles[0]!.mapWaitMs >= 0)
  detector.close(); assert.ok(r.buffers.every(buffer => buffer.destroyed === 1))
})
check('serializes concurrent detections and releases fixed buffers exactly once', async () => {
  const r = runtime(), detector = new GpuSceneCutDetector(r.device)
  const pending = Array.from({ length: 3 }, () => detector.detect(r.texture, r.texture, 0))
  for (let i = 0; i < 3; i++) { await r.flushUntil(() => r.mappings.length === i + 1); assert.equal(r.stats().submissions, i + 1); r.mappings[i]!.resolve() }
  assert.ok((await Promise.all(pending)).every(result => result.cut))
  assert.equal(r.stats().maximumMaps, 1); assert.equal(r.stats().unmapped, 3)
  detector.close(); detector.close()
  assert.equal(detector.resourceBytes, 0); assert.ok(r.buffers.every(buffer => buffer.destroyed === 1))
})
check('reset before dispatch cancels an old-epoch request without GPU submission', async () => {
  const r = runtime(), detector = new GpuSceneCutDetector(r.device)
  const old = assert.rejects(detector.detect(r.texture, r.texture, 0), /old epoch/)
  detector.reset(1)
  await old
  assert.equal(r.stats().submissions, 0)
  detector.close()
})
check('reset during map discards old metrics and keeps buffers reusable for the new epoch', async () => {
  const r = runtime(), detector = new GpuSceneCutDetector(r.device)
  const old = assert.rejects(detector.detect(r.texture, r.texture, 0), /old epoch/)
  await r.flushUntil(() => r.mappings.length === 1)
  detector.reset(1)
  const next = detector.detect(r.texture, r.texture, 1)
  r.mappings[0]!.resolve(); await old
  await r.flushUntil(() => r.mappings.length === 2)
  r.mappings[1]!.resolve(); assert.equal((await next).cut, true)
  assert.equal(r.stats().unmapped, 2)
  detector.close(); assert.ok(r.buffers.every(buffer => buffer.destroyed === 1))
})
check('close during map drains submitted work and suppresses queued work before destruction', async () => {
  const r = runtime(), detector = new GpuSceneCutDetector(r.device)
  const first = assert.rejects(detector.detect(r.texture, r.texture, 0), /closed/)
  const second = assert.rejects(detector.detect(r.texture, r.texture, 0), /closed/)
  await r.flushUntil(() => r.mappings.length === 1)
  detector.close()
  assert.ok(r.buffers.every(buffer => buffer.destroyed === 0))
  r.mappings[0]!.resolve(); await Promise.all([first, second])
  assert.equal(r.stats().submissions, 1); assert.ok(r.buffers.every(buffer => buffer.destroyed === 1))
})
check('mapping failure does not block a subsequent valid detection', async () => {
  const r = runtime(), detector = new GpuSceneCutDetector(r.device)
  const failed = assert.rejects(detector.detect(r.texture, r.texture, 0), /device map failure/)
  await r.flushUntil(() => r.mappings.length === 1)
  r.mappings[0]!.reject(new Error('device map failure')); await failed
  const next = detector.detect(r.texture, r.texture, 0)
  await r.flushUntil(() => r.mappings.length === 2); r.mappings[1]!.resolve()
  assert.equal((await next).cut, true); detector.close()
})
check('rejects invalid dimensions and stale requests before submitting GPU work', async () => {
  const r = runtime(), detector = new GpuSceneCutDetector(r.device)
  await assert.rejects(detector.detect({ ...r.texture, width: 639 }, r.texture, 0), /dimensions/)
  await assert.rejects(detector.detect(r.texture, r.texture, NaN), /epoch/)
  detector.reset(2)
  await assert.rejects(detector.detect(r.texture, r.texture, 1), /old epoch/)
  assert.equal(r.stats().submissions, 0); detector.close()
})
