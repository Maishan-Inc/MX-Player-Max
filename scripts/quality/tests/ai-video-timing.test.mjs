import { test } from 'node:test'
import assert from 'node:assert/strict'
import { snapshotElapsedMs, observedSubmissionTiming } from '../ai-video-timing.mjs'

test('a120ms delayed snapshot reply is not120ms of playback without submissions', () => {
  assert.equal(snapshotElapsedMs({ elapsedMs: 1000 }, { elapsedMs: 2000 }, 1120), 1000)
})
test('a real60FPS source does not acquire a low window from changing reply latency', () => {
  const points = [{ elapsedMs: 1000, presentedFrames: 200, receivedMs: 0 }, { elapsedMs: 2000, presentedFrames: 260, receivedMs: 1000 }, { elapsedMs: 3000, presentedFrames: 320, receivedMs: 2117 }]
  const times = points.map(point => snapshotElapsedMs(points[0], point, point.receivedMs))
  const rates = points.slice(1).map((point, index) => (point.presentedFrames - points[index].presentedFrames) * 1000 / (times[index + 1] - times[index]))
  assert.deepEqual(rates, [60, 60])
})
test('the final cumulative counters use their own later observation boundary', () => {
  const initial = { elapsedMs: 1000, presentedFrames: 200 }, final = { elapsedMs: 3150, presentedFrames: 329 }
  assert.deepEqual(observedSubmissionTiming(initial, final, 2000), { wallSeconds: 2.15, fps: 60, completedDrawFps: null })
})
test('missing or nonfinite page clocks fail instead of falling back to host receipt', () => {
  for (const elapsedMs of [undefined, NaN, Infinity]) assert.throws(() => snapshotElapsedMs({ elapsedMs: 1000 }, { elapsedMs }, 1000), /clock|timing|elapsed/i)
})
test('a reset page clock and zero-duration throughput are invalid observations', () => {
  assert.throws(() => snapshotElapsedMs({ elapsedMs: 1000 }, { elapsedMs: 999 }, 1000), /clock|timing|elapsed/i)
  assert.throws(() => observedSubmissionTiming({ elapsedMs: 1000, presentedFrames: 0 }, { elapsedMs: 1000, presentedFrames: 60 }, 1000), /duration|timing/i)
})
test('actual50FPS on the page remains a performance failure', () => {
  const timing = observedSubmissionTiming({ elapsedMs: 1000, presentedFrames: 0 }, { elapsedMs: 61000, presentedFrames: 3000 }, 60000)
  assert.equal(timing.fps, 50); assert.ok(timing.fps < 57)
})
test('GPU completed draws have the same boundary and can fail independently', () => {
  const timing = observedSubmissionTiming({ elapsedMs: 1000, presentedFrames: 0, drawCompletions: { completedDraws: 0 } },
    { elapsedMs: 3000, presentedFrames: 120, drawCompletions: { completedDraws: 110 } }, 2000)
  assert.equal(timing.fps, 60); assert.equal(timing.completedDrawFps, 55); assert.ok(timing.completedDrawFps < 57)
})
