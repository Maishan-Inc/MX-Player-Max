import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withWebGpuPage } from './webgpu-harness.mjs'
import { sourceFingerprint } from './source-fingerprint.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const before = await sourceFingerprint(root)
const modelHash = createHash('sha256').update(await readFile(resolve(root, 'packages/postprocess/assets/weights/rife/rife_v4.25.mxai'))).digest('hex')
const result = await withWebGpuPage(page => page.evaluate(async () => {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter || adapter.info.isFallbackAdapter) throw new Error('A physical WebGPU adapter is required')
  const device = await adapter.requestDevice(), errors = []
  device.addEventListener('uncapturederror', event => errors.push(event.error.message))
  const { parseMxai } = await import('/postprocess/assets/mxai')
  const { WebGpuInterpolationStage } = await import('/postprocess/gpu/stages')
  const { AiPipeline } = await import('/postprocess/chain')
  const model = parseMxai(new Uint8Array(await (await fetch('/weights/rife/rife_v4.25.mxai')).arrayBuffer()))
  const raw = new WebGpuInterpolationStage({ device, model, sceneCutProtection: 'off' })
  const guarded = new WebGpuInterpolationStage({ device, model })
  const inputs = []
  const input = (red, blue, timestamp) => {
    const texture = device.createTexture({ size: [64, 64], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC })
    inputs.push(texture)
    const pixels = new Uint8Array(64 * 64 * 4)
    for (let i = 0; i < pixels.length; i += 4) { pixels[i] = red; pixels[i + 1] = 32; pixels[i + 2] = blue; pixels[i + 3] = 255 }
    device.queue.writeTexture({ texture }, pixels, { bytesPerRow: 256 }, [64, 64])
    return { location: 'gpu', texture, width: 64, height: 64, timestamp, release() { throw new Error('Borrowed calibration inputs must not be released') } }
  }
  const a = input(240, 16, 0), b = input(16, 240, 33_333)
  const read = async frame => {
    const buffer = device.createBuffer({ size: 64 * 64 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
    try {
      const encoder = device.createCommandEncoder()
      encoder.copyTextureToBuffer({ texture: frame.texture }, { buffer, bytesPerRow: 256 }, [64, 64])
      device.queue.submit([encoder.finish()]); await buffer.mapAsync(GPUMapMode.READ)
      const pixels = new Uint8Array(buffer.getMappedRange()).slice(); buffer.unmap(); return pixels
    } finally { buffer.destroy() }
  }
  const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: true, peekAt: () => a, peekNext: () => b },
    interpolation: guarded, sourceFps: 30, targetFps: 60, allowDegradation: false, frameBudgetRatio: .8 })
  try {
    if (await guarded.synthesize(a, b, .5, 0) !== a) throw new Error('Fixture must be a protected hard cut')
    const benchmark = await guarded.synthesizeForCalibration(a, b, .5, 0), reference = await raw.synthesize(a, b, .5, 0)
    let maximumError = 0
    try {
      if (benchmark === a || benchmark === b || benchmark.location !== 'gpu') throw new Error('Calibration did not execute the full model')
      const actual = await read(benchmark), expected = await read(reference)
      for (let i = 0; i < actual.length; i++) maximumError = Math.max(maximumError, Math.abs(actual[i] - expected[i]))
    } finally { benchmark.release(); reference.release() }
    const before = guarded.sceneCutDiagnostics, timings = []
    let modelCalls = 0, releasedOutputs = 0
    const original = guarded.synthesizeForCalibration.bind(guarded)
    guarded.synthesizeForCalibration = async (...args) => {
      const start = performance.now(), value = await original(...args)
      timings.push(performance.now() - start); modelCalls++
      if (value === a || value === b) throw new Error('Benchmark returned a protected endpoint')
      const release = value.release
      return { ...value, release() { releasedOutputs++; release() } }
    }
    await pipeline.calibrate(device, 64, 64)
    const after = guarded.sceneCutDiagnostics, diagnostics = pipeline.diagnostics
    const stillProtected = await guarded.synthesize(a, b, .5, 0) === a
    return { inputSize: [64, 64], modelCalls, releasedOutputs, maximumReferenceError8bit: maximumError, timings,
      sceneBefore: before, sceneAfterCalibration: after, sceneAfterPlayback: guarded.sceneCutDiagnostics,
      generatedDuringCalibration: diagnostics.enhancedFrames, interpolatedDuringCalibration: diagnostics.interpolatedFrames,
      stillProtected, errors,
      passed: maximumError === 0 && modelCalls === 10 && releasedOutputs === 10 && before.heldSynthesisRequests === after.heldSynthesisRequests && before.sampledPairs === after.sampledPairs && diagnostics.enhancedFrames === 0 && diagnostics.interpolatedFrames === 0 && stillProtected && errors.length === 0 }
  } finally { pipeline.close(); raw.close(); for (const texture of inputs) texture.destroy(); device.destroy() }
}), { routes: { '/postprocess/': resolve(root, 'packages/postprocess/dist'), '/weights/': resolve(root, 'packages/postprocess/assets/weights') } })
const after = await sourceFingerprint(root), recordedAt = new Date().toISOString()
const output = resolve(root, 'docs/development/evidence/ai-usability-2026-11-14', `full-model-calibration-${recordedAt.replaceAll(':', '-')}.json`)
await writeFile(output, JSON.stringify({ recordedAt, sourceFingerprint: before, sourceFingerprintAtEnd: after, modelHash,
  scope: 'Full Practical-RIFE 4.25 on a 64x64 chromatic hard cut; validates calibration/model equivalence and ownership, not real video throughput or long-run acceptance.', ...result }, null, 2) + '\n', { flag: 'wx' })
console.log(JSON.stringify({ output, ...result }, null, 2))
if (!result.passed || before !== after) throw new Error('Full model calibration gate failed')
