import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withWebGpuPage } from './webgpu-harness.mjs'
import { sourceFingerprint } from './source-fingerprint.mjs'
import { createWindowsChromePaths } from './windows-chrome-paths.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const runId = new Date().toISOString().replaceAll(':', '-')
const output = resolve(root, `docs/development/evidence/ai-usability-2026-11-14/scene-cut-quality-${runId}`)
const frames = resolve(root, `.release-tmp/chrome-windows/ai/scene-quality-${runId}`)
const paths = createWindowsChromePaths(root)
await mkdir(output, { recursive: true }); await mkdir(frames, { recursive: true })
for (const [name, index] of [['motion', 90], ['hard-cut', 149]]) {
  await promisify(execFile)(resolve(root, '.release-tmp/chrome-windows/tools/ffmpeg.exe'), ['-hide_banner', '-loglevel', 'error', '-n', '-ss', String(index / 30), '-i', resolve(root, 'tests/media/generated/ai/motion-640x360-30.webm'), '-vsync', '0', '-frames:v', '2', '-threads', '2', resolve(frames, `${name}-%d.png`)], { env: paths.environment, windowsHide: true })
}
const before = await sourceFingerprint(root)
const modelNames = ['rife/rife_v4.25.mxai', 'rt4ksr/rt4ksr_x2.mxai']
const models = Object.fromEntries(await Promise.all(modelNames.map(async name => [name, createHash('sha256').update(await readFile(resolve(root, 'packages/postprocess/assets/weights', name))).digest('hex')])))
const reference = JSON.parse(await readFile(resolve(root, 'packages/postprocess/tests/fixtures/scene-cut-reference.json'), 'utf8'))
const report = await withWebGpuPage(page => page.evaluate(async reference => {
  const adapter = await navigator.gpu.requestAdapter()
  if (!adapter || adapter.info.isFallbackAdapter) throw new Error('Real GPU required')
  const device = await adapter.requestDevice(), errors = []
  device.addEventListener('uncapturederror', event => errors.push(event.error.message))
  const { parseMxai } = await import('/postprocess/assets/mxai')
  const { WebGpuInterpolationStage, WebGpuSuperResolutionStage } = await import('/postprocess/gpu/stages')
  const { AiPipeline } = await import('/postprocess/chain')
  const { GpuSceneCutDetector } = await import('/postprocess/gpu/scene-cut')
  const { measureSceneCut } = await import('/postprocess/scene-cut')
  const load = async name => parseMxai(new Uint8Array(await (await fetch('/weights/' + name)).arrayBuffer()))
  const model = await load('rife/rife_v4.25.mxai')
  const rawStage = new WebGpuInterpolationStage({ device, model, sceneCutProtection: 'off' })
  const protectedStage = new WebGpuInterpolationStage({ device, model })
  const sr = new WebGpuSuperResolutionStage({ device, model: await load('rt4ksr/rt4ksr_x2.mxai') })
  let first = null, second = null
  const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: true, peekAt: () => first, peekNext: () => second }, interpolation: protectedStage, allowDegradation: false })
  const capture = async (name, timestamp) => {
    const bitmap = await createImageBitmap(await (await fetch('/frames/' + name)).blob())
    const frame = new VideoFrame(bitmap, { timestamp }); bitmap.close()
    return { location: 'cpu', frame, timestamp }
  }
  const canvas = (width, height) => { const value = document.createElement('canvas'); value.width = width; value.height = height; return value }
  const draw = async frame => {
    const width = frame.location === 'cpu' ? frame.frame.displayWidth : frame.width
    const height = frame.location === 'cpu' ? frame.frame.displayHeight : frame.height
    const result = canvas(width, height), context = result.getContext('2d')
    if (frame.location === 'cpu') { context.drawImage(frame.frame, 0, 0); return result }
    const stride = Math.ceil(width * 4 / 256) * 256
    const read = device.createBuffer({ size: stride * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
    try {
      const encoder = device.createCommandEncoder()
      encoder.copyTextureToBuffer({ texture: frame.texture }, { buffer: read, bytesPerRow: stride }, [width, height])
      device.queue.submit([encoder.finish()]); await read.mapAsync(GPUMapMode.READ)
      const bytes = new Uint8Array(read.getMappedRange()), pixels = context.createImageData(width, height)
      for (let y = 0; y < height; y++) pixels.data.set(bytes.subarray(y * stride, y * stride + width * 4), y * width * 4)
      context.putImageData(pixels, 0, 0); read.unmap()
    } finally { read.destroy() }
    return result
  }
  const distance = (a, b, backgroundOnly = false) => {
    const av = a.getContext('2d').getImageData(0, 0, a.width, a.height).data, bv = b.getContext('2d').getImageData(0, 0, b.width, b.height).data
    let sum = 0, count = 0
    for (let y = backgroundOnly ? 8 : 0; y < (backgroundOnly ? 54 : a.height); y++) for (let x = backgroundOnly ? 10 : 0; x < (backgroundOnly ? 630 : a.width); x++) for (let channel = 0; channel < 3; channel++) {
      const i = (y * a.width + x) * 4 + channel; sum += Math.abs(av[i] - bv[i]); count++
    }
    return sum / count
  }
  const images = [], cases = [], metrics = [], latency = []
  try {
    const detector = new GpuSceneCutDetector(device)
    try {
      for (const fixture of reference.fixtures) {
        const texture = values => {
          const data = new Uint8Array(32 * 18 * 4)
          for (let i = 0; i < 32 * 18; i++) { for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(values[i * 3 + c] * 255); data[i * 4 + 3] = 255 }
          const value = device.createTexture({ size: [32, 18], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
          device.queue.writeTexture({ texture: value }, data, { bytesPerRow: 128 }, [32, 18])
          return { texture: value, width: 32, height: 18 }
        }
        const a = texture(fixture.a), b = texture(fixture.b)
        try {
          const expected = measureSceneCut(fixture.a, fixture.b), observed = await detector.detect(a, b, 0)
          const maximumError = Math.max(...['meanAbsoluteRgb', 'changedFraction', 'chromaHistogramDistance'].map(key => Math.abs(expected[key] - observed[key])))
          metrics.push({ name: fixture.name, maximumError, cut: observed.cut, passed: maximumError < 2e-6 && expected.cut === observed.cut })
          if (fixture.name === 'decoded-occlusion-rotation') for (let i = 0; i < 110; i++) { const started = performance.now(); await detector.detect(a, b, 0); if (i >= 10) latency.push(performance.now() - started) }
        } finally { a.texture.destroy(); b.texture.destroy() }
      }
    } finally { detector.close() }
    let epoch = 0
    for (const [name, index] of [['motion', 90], ['hard-cut', 149]]) {
      first = await capture(`${name}-1.png`, Math.round(index * 1e6 / 30)); second = await capture(`${name}-2.png`, Math.round((index + 1) * 1e6 / 30))
      pipeline.reset(epoch); rawStage.reset(epoch)
      const before = pipeline.diagnostics
      const raw = await rawStage.synthesize(first, second, .5, epoch)
      const guarded = await pipeline.frameAt((first.timestamp + second.timestamp) / 2, epoch)
      if (!guarded) throw new Error('Missing guarded output')
      try {
        const ca = await draw(first), cb = await draw(second), cr = await draw(raw), cg = await draw(guarded)
        const addedIntermediates = pipeline.diagnostics.interpolatedFrames - before.interpolatedFrames
        const backgroundErrorBefore = distance(cr, ca, true), backgroundErrorAfter = distance(cg, ca, true)
        const rawDifference = distance(cr, cg)
        const sheet = canvas(1280, 780), context = sheet.getContext('2d')
        for (const [i, [label, cell]] of [['Decoded A', ca], ['Decoded B', cb], ['Full RIFE, protection off', cr], ['Conservative protection', cg]].entries()) { const x = i % 2 * 640, y = Math.floor(i / 2) * 390; context.fillStyle = '#111'; context.fillRect(x, y, 640, 390); context.fillStyle = 'white'; context.font = '18px sans-serif'; context.fillText(label, x + 8, y + 22); context.drawImage(cell, x, y + 30) }
        images.push({ name: name + '.png', data: sheet.toDataURL('image/png') })
        cases.push({ name, addedIntermediates, guardedTimestamp: guarded.timestamp, rawTimestamp: raw.timestamp, rawDifference, backgroundErrorBefore, backgroundErrorAfter, sceneCut: pipeline.diagnostics.sceneCut,
          passed: name === 'hard-cut' ? addedIntermediates === 0 && guarded === first && backgroundErrorBefore > 5 && backgroundErrorAfter === 0 : addedIntermediates === 1 && rawDifference === 0 })
        if (name === 'hard-cut') {
          pipeline.attachStages({ superResolution: sr }); pipeline.setStages({ superResolution: true, interpolation: true }); pipeline.reset(++epoch)
          const prior = pipeline.diagnostics, combined = await pipeline.frameAt((first.timestamp + second.timestamp) / 2, epoch), srOnly = await sr.process(first, epoch)
          if (!combined) throw new Error('Missing combined output')
          try {
            const cc = await draw(combined), cs = await draw(srOnly), error = distance(cc, cs)
            images.push({ name: 'hard-cut-combined.png', data: cc.toDataURL('image/png') })
            cases.push({ name: 'hard-cut-combined', srFrames: pipeline.diagnostics.enhancedFrames - prior.enhancedFrames, addedIntermediates: pipeline.diagnostics.interpolatedFrames - prior.interpolatedFrames,
              maximumReferenceMeanError8bit: error, outputSize: [cc.width, cc.height], passed: error === 0 && pipeline.diagnostics.enhancedFrames - prior.enhancedFrames === 1 && pipeline.diagnostics.interpolatedFrames === prior.interpolatedFrames })
          } finally { if (combined.location === 'gpu') combined.release(); if (srOnly.location === 'gpu') srOnly.release() }
        }
      } finally { if (raw.location === 'gpu') raw.release(); if (guarded.location === 'gpu') guarded.release(); first.frame.close(); second.frame.close(); first = null; second = null }
      epoch++
    }
    await device.queue.onSubmittedWorkDone()
    return { cases, metrics, latency, errors, images, detectorScope: '32x18 sampled RGB reference grids; quality cases use actual native 640x360 decoded source images with full RIFE and RT4KSR models', qualityScope: 'Known hard-cut static background before t=5s; hold A is explicitly excluded from genuine interpolation. Ordinary motion remains full-model interpolation.' }
  } finally { pipeline.close(); rawStage.close(); sr.close(); device.destroy() }
}, reference), { routes: { '/postprocess/': resolve(root, 'packages/postprocess/dist'), '/weights/': resolve(root, 'packages/postprocess/assets/weights'), '/frames/': frames } })
for (const item of report.images) await writeFile(resolve(output, item.name), Buffer.from(item.data.split(',')[1], 'base64'), { flag: 'wx' })
delete report.images
const after = await sourceFingerprint(root)
const latency = [...report.latency].sort((a, b) => a - b)
const passed = before === after && report.cases.every(item => item.passed) && report.metrics.every(item => item.passed) && report.errors.length === 0
await writeFile(resolve(output, 'report.json'), JSON.stringify({ sourceFingerprint: before, sourceFingerprintAtEnd: after, models, ...report, detectorP50Ms: latency[Math.floor(latency.length * .5)], detectorP95Ms: latency[Math.floor(latency.length * .95)], passed }, null, 2) + '\n', { flag: 'wx' })
console.log(JSON.stringify({ output, passed, cases: report.cases, metricFailures: report.metrics.filter(item => !item.passed), errors: report.errors }, null, 2))
if (!passed) process.exitCode = 1
