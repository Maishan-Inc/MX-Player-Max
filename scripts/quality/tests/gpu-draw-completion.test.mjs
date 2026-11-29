import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { installGpuDrawCompletionObserver } from '../gpu-draw-completion.mjs'

const names = ['GPUCommandEncoder', 'GPURenderPassEncoder', 'GPUQueue', '__aiDrawCompletion']
const originals = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
afterEach(() => {
  for (const name of names) {
    const original = originals.get(name)
    if (original) Object.defineProperty(globalThis, name, original)
    else delete globalThis[name]
  }
})
function fixture() {
  const fences = [], calls = []
  class RenderPass { draw() {} drawIndexed() {} end() {} }
  class Encoder {
    beginRenderPass() { return new RenderPass() }
    beginComputePass() { return { dispatchWorkgroups() {}, end() {} } }
    finish() { return {} }
  }
  class Queue {
    submit(commands) { calls.push(commands) }
    onSubmittedWorkDone() {
      let resolve, reject
      const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
      fences.push({ resolve, reject })
      return promise
    }
  }
  Object.assign(globalThis, { GPUCommandEncoder: Encoder, GPURenderPassEncoder: RenderPass, GPUQueue: Queue })
  installGpuDrawCompletionObserver()
  return { queue: new Queue(), fences, calls, snapshot: globalThis.__aiDrawCompletion,
    render: (draws = 1) => { const encoder = new Encoder(), pass = encoder.beginRenderPass(); for (let index = 0; index < draws; index++) pass.draw(3); pass.end(); return encoder.finish() },
    compute: () => { const encoder = new Encoder(), pass = encoder.beginComputePass(); pass.dispatchWorkgroups(10); pass.end(); return encoder.finish() },
  }
}
async function flush() { for (let index = 0; index < 4; index++) await Promise.resolve() }

test('a render submission counts only after its actual fence, independently from compute and draw calls', async () => {
  const s = fixture()
  s.queue.submit([s.compute()])
  assert.equal(s.fences.length, 0)
  s.queue.submit([s.render(2), s.compute()])
  s.queue.submit([s.render()])
  assert.equal(s.calls.length, 3)
  assert.equal(s.snapshot().submittedDraws, 2)
  assert.equal(s.snapshot().drawCalls, 3)
  assert.equal(s.snapshot().completedDraws, 0)
  assert.equal(s.snapshot().maximumInFlightDraws, 2)
  s.fences[0].resolve(); await flush()
  assert.equal(s.snapshot().completedDraws, 1)
  assert.equal(s.snapshot().inFlightDraws, 1)
  s.fences[1].resolve(); await flush()
  assert.equal(s.snapshot().completedDraws, 2)
  assert.equal(s.snapshot().inFlightDraws, 0)
})
test('empty render passes and zero-sized draws cannot become completed video frames', () => {
  const s = fixture(), encoder = new GPUCommandEncoder(), pass = encoder.beginRenderPass()
  pass.draw(0); pass.draw(3, 0); pass.end()
  s.queue.submit([encoder.finish(), s.render(0), s.compute()])
  assert.equal(s.snapshot().submittedDraws, 0)
  assert.equal(s.fences.length, 0)
})
test('a rejected drawing fence is preserved as failure and never counted as a completed frame', async () => {
  const s = fixture()
  s.queue.submit([s.render()])
  s.fences[0].reject(new Error('GPU draw failed')); await flush()
  assert.equal(s.snapshot().completedDraws, 0)
  assert.equal(s.snapshot().rejectedDraws, 1)
  assert.equal(s.snapshot().inFlightDraws, 0)
  assert.match(s.snapshot().errors[0], /GPU draw failed/)
})
test('unavailable GPU observation is explicit and cannot invent render completion', () => {
  for (const name of ['GPUCommandEncoder', 'GPURenderPassEncoder', 'GPUQueue']) delete globalThis[name]
  installGpuDrawCompletionObserver()
  assert.equal(globalThis.__aiDrawCompletion().available, false)
  assert.equal(globalThis.__aiDrawCompletion().completedDraws, 0)
})
