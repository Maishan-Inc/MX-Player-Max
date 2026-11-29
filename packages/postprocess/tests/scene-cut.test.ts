import assert from 'node:assert/strict'
import { AiPipeline } from '../src/chain'
import type { PipelineFrame, TemporalStage } from '../src/types'
import { SceneCutProtectedStage } from '../src/scene-cut'
import { it } from 'vitest'

let releases = 0
const frame = (timestamp: number): PipelineFrame => ({ location: 'gpu', texture: {} as GPUTexture, width: 640, height: 360, timestamp, release: () => { releases++ } })
const closeOutput = (value: PipelineFrame | null): void => { if (value?.location === 'gpu') value.release() }
const check = it
function inner(onSynthesize: () => void): TemporalStage {
  return { id: 'rife-mock-for-contract', synthesize: async (a, b, phase) => { onSynthesize(); return frame(a.timestamp + Math.round((b.timestamp - a.timestamp) * phase)) }, close: () => {} }
}
function pipeline(stage: TemporalStage, a: PipelineFrame, b: PipelineFrame, spatial = false): AiPipeline {
  return new AiPipeline({ upstream: { epoch: 0, endOfStream: true, peekAt: () => a, peekNext: () => b }, interpolation: stage, allowDegradation: false,
    ...(spatial ? { superResolution: { id: 'sr-mock-for-contract', process: async (input: PipelineFrame) => frame(input.timestamp), outputSize: (width: number, height: number) => ({ width, height }), close: () => {} } } : {}),
  })
}
check('ordinary motion still invokes interpolation, with one cached decision per pair', async () => {
  let calls = 0, detections = 0
  const stage = new SceneCutProtectedStage(inner(() => { calls++ }), { detect: async () => { detections++; return false }, close: () => {} })
  const player = pipeline(stage, frame(0), frame(40_000))
  closeOutput(await player.frameAt(20_000, 0)); closeOutput(await player.frameAt(30_000, 0))
  assert.equal(calls, 2); assert.equal(detections, 1)
  assert.equal(player.diagnostics.interpolatedFrames, 2); assert.equal(player.diagnostics.enhancedFrames, 2)
  assert.equal(stage.sceneCutDiagnostics.detectedPairs, 0); assert.equal(stage.sceneCutDiagnostics.heldSynthesisRequests, 0)
  player.close()
})
check('hard-cut holds are borrowed endpoints and do not count as real RIFE generation', async () => {
  let calls = 0
  const stage = new SceneCutProtectedStage(inner(() => { calls++ }), { detect: async () => true, close: () => {} })
  const a = frame(0), player = pipeline(stage, a, frame(40_000)), before = releases
  assert.equal(await player.frameAt(20_000, 0), a); assert.equal(await player.frameAt(30_000, 0), a)
  assert.equal(calls, 0); assert.equal(player.diagnostics.interpolatedFrames, 0); assert.equal(player.diagnostics.enhancedFrames, 0)
  assert.equal(stage.sceneCutDiagnostics.detectedPairs, 1); assert.equal(stage.sceneCutDiagnostics.heldSynthesisRequests, 2); assert.equal(releases, before)
  assert.equal(player.interpolationEnabled, true)
  player.close(); assert.equal(releases, before)
})
check('a hard-cut endpoint can still receive real SR without counting as an intermediate', async () => {
  const stage = new SceneCutProtectedStage(inner(() => { throw new Error('Must not interpolate across this cut') }), { detect: async () => true, close: () => {} })
  const a = frame(0), player = pipeline(stage, a, frame(40_000), true), before = releases
  const output = await player.frameAt(20_000, 0)
  assert.notEqual(output, a); assert.equal(output?.timestamp, 0)
  assert.equal(player.diagnostics.enhancedFrames, 1); assert.equal(player.diagnostics.interpolatedFrames, 0)
  closeOutput(output); assert.equal(releases, before + 1)
  player.close()
})
check('closing during detection prevents late model work and leaves borrowed input ownership intact', async () => {
  let complete!: (cut: boolean) => void, calls = 0, closed = 0
  const stage = new SceneCutProtectedStage(inner(() => { calls++ }), { detect: () => new Promise(resolve => { complete = resolve }), close: () => { closed++ } })
  const player = pipeline(stage, frame(0), frame(40_000)), before = releases
  const pending = player.frameAt(20_000, 0)
  player.close(); complete(false)
  assert.equal(await pending, null); assert.equal(calls, 0); assert.equal(closed, 1); assert.equal(releases, before)
})
check('seek invalidates the pending detection and prevents old-epoch model work', async () => {
  let complete!: (cut: boolean) => void, detections = 0, calls = 0
  const stage = new SceneCutProtectedStage(inner(() => { calls++ }), { detect: () => ++detections === 1 ? new Promise(resolve => { complete = resolve }) : Promise.resolve(false), close: () => {} })
  const a = frame(0), b = frame(40_000), player = pipeline(stage, a, b)
  const pending = player.frameAt(20_000, 0)
  player.reset(1)
  const current = player.frameAt(20_000, 1)
  complete(false)
  assert.equal(await pending, null)
  closeOutput(await current)
  assert.equal(calls, 1); assert.equal(detections, 2); assert.equal(player.diagnostics.interpolatedFrames, 1)
  player.close()
})
check('a late old-epoch request cannot reset the detector cache or begin model work', async () => {
  let detections = 0, calls = 0
  const stage = new SceneCutProtectedStage(inner(() => { calls++ }), { detect: async () => { detections++; return false }, close: () => {} })
  const a = frame(0), b = frame(40_000)
  closeOutput(await stage.synthesize(a, b, .5, 1))
  await assert.rejects(stage.synthesize(a, b, .5, 0), /old epoch/)
  assert.equal(detections, 1); assert.equal(calls, 1)
  closeOutput(await stage.synthesize(a, b, .75, 1))
  assert.equal(detections, 1); assert.equal(calls, 2)
  stage.close()
})

check('reset alone cancels pending detection without a subsequent new-epoch request', async () => {
  let complete!: (cut: boolean) => void, calls = 0
  const stage = new SceneCutProtectedStage(inner(() => { calls++ }), { detect: () => new Promise(resolve => { complete = resolve }), close: () => {} })
  const player = pipeline(stage, frame(0), frame(40_000))
  const pending = player.frameAt(20_000, 0)
  player.reset(1); complete(false)
  assert.equal(await pending, null); assert.equal(calls, 0)
  player.close()
})
check('reports protected synthesis requests separately from generated frames', async () => {
  const stage = new SceneCutProtectedStage(inner(() => { throw new Error('Do not run RIFE at a cut') }), { detect: async () => true, close: () => {} })
  const a = frame(0), b = frame(40_000), player = pipeline(stage, a, b)
  assert.equal(await stage.synthesize(a, b, .5, 0), a)
  assert.equal(player.diagnostics.enhancedFrames, 0)
  assert.equal(player.diagnostics.interpolatedFrames, 0)
  assert.equal(player.diagnostics.sceneCut?.heldSynthesisRequests, 1)
  await player.frameAt(20_000, 0)
  assert.equal(player.diagnostics.sceneCut?.heldSynthesisRequests, 2)
  assert.equal(player.diagnostics.interpolatedFrames, 0)
  player.close()
})

check('endpoint preparation overlaps pending detection and reuses it without generating an output', async () => {
  let complete!: (cut: boolean) => void, calls = 0, detections = 0
  const stage = new SceneCutProtectedStage(inner(() => { calls++ }), { detect: () => { detections++; return new Promise(resolve => { complete = resolve }) }, close: () => {} })
  const a = frame(0), b = frame(40_000), player = pipeline(stage, a, b), before = releases
  assert.equal(await player.frameAt(0, 0), a)
  assert.equal(detections, 1); assert.equal(calls, 0)
  assert.equal(player.diagnostics.enhancedFrames, 0); assert.equal(stage.sceneCutDiagnostics.sampledPairs, 0)
  const pending = player.frameAt(20_000, 0)
  assert.equal(detections, 1); complete(false)
  closeOutput(await pending)
  assert.equal(calls, 1); assert.equal(stage.sceneCutDiagnostics.sampledPairs, 1)
  assert.equal(releases, before + 1)
  player.close()
})
check('prepared cuts are counted only when protection serves a synthesis request', async () => {
  const stage = new SceneCutProtectedStage(inner(() => { throw new Error('Cut must hold') }), { detect: async () => true, close: () => {} })
  const a = frame(0), b = frame(40_000)
  stage.preparePair(a, b, 0); await Promise.resolve()
  assert.equal(stage.sceneCutDiagnostics.detectedPairs, 0)
  assert.equal(stage.sceneCutDiagnostics.heldSynthesisRequests, 0)
  assert.equal(await stage.synthesize(a, b, .5, 0), a)
  assert.equal(stage.sceneCutDiagnostics.detectedPairs, 1)
  stage.close()
})
check('reset cancels prepared old results and repeated timestamps cannot alias a different pair', async () => {
  const completions: ((cut: boolean) => void)[] = []
  let calls = 0
  const stage = new SceneCutProtectedStage(inner(() => { calls++ }), { detect: () => new Promise(resolve => { completions.push(resolve) }), close: () => {} })
  const a = frame(0), b = frame(40_000)
  stage.preparePair(a, b, 0); stage.reset(1)
  completions[0]!(true); await Promise.resolve()
  assert.equal(stage.sceneCutDiagnostics.sampledPairs, 0)
  const otherA = frame(0), otherB = frame(40_000)
  stage.preparePair(otherA, otherB, 1)
  const output = stage.synthesize(otherA, otherB, .5, 1)
  assert.equal(completions.length, 2); completions[1]!(false)
  closeOutput(await output); assert.equal(calls, 1)
  assert.equal(stage.sceneCutDiagnostics.detectedPairs, 0)
  stage.close()
})
check('failed preparation stays observable at synthesis and close suppresses delayed model work', async () => {
  let reject!: (cause: Error) => void
  const stage = new SceneCutProtectedStage(inner(() => { throw new Error('No late synthesis') }), { detect: () => new Promise((_resolve, failure) => { reject = failure }), close: () => {} })
  const a = frame(0), b = frame(40_000)
  stage.preparePair(a, b, 0); reject(new Error('Readback failed'))
  await assert.rejects(stage.synthesize(a, b, .5, 0), /Readback failed/)
  stage.close()
  assert.throws(() => stage.preparePair(a, b, 0), /closed/)
})
