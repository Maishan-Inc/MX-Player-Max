import assert from 'node:assert/strict'
import test from 'node:test'
import { ChromeProcessCpuAccumulator, observeChromeProcessCpu } from '../chrome-process-cpu.mjs'

test('Chrome CPU excludes pre-run work and counts new processes and counter resets', () => {
  const counter = new ChromeProcessCpuAccumulator()
  counter.observe([{ id: 1, cpuTime: 5 }, { id: 2, cpuTime: 2 }])
  counter.observe([{ id: 1, cpuTime: 5.5 }, { id: 2, cpuTime: 2.25 }, { id: 3, cpuTime: 0.1 }])
  counter.observe([{ id: 1, cpuTime: 0.05 }, { id: 3, cpuTime: 0.2 }])
  assert.ok(Math.abs(counter.milliseconds - 1000) < 1e-6)
  assert.equal(counter.samples, 3)
})

test('Chrome CPU rejects corrupt or negative counters', () => {
  const counter = new ChromeProcessCpuAccumulator()
  for (const cpuTime of [-1, NaN, Infinity]) assert.throws(() => counter.observe([{ id: 1, cpuTime }]), /Invalid/)
})

test('Chrome CPU reports an unsupported CDP method without manufacturing a measurement', async () => {
  const observer = await observeChromeProcessCpu({ async newBrowserCDPSession() { throw new Error('Unavailable') } })
  const result = await observer.stop()
  assert.equal(result.metric.value, null)
  assert.match(result.metric.reason, /unavailable/)
  assert.equal(result.samples, 0)
})
