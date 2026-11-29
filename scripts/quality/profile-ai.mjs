import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withWebGpuPage } from './webgpu-harness.mjs'
import { sourceFingerprint } from './source-fingerprint.mjs'
import { assertWorkspaceDataPath } from './windows-chrome-paths.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const output = assertWorkspaceDataPath(root, process.env.MXP_AI_PROFILE_OUTPUT ?? '.release-tmp/chrome-windows/ai/profile.json')
const fingerprint = await sourceFingerprint(root)
const sizes = (process.env.MXP_AI_SIZES ?? '320x180,640x360,1280x720,1920x1080').split(',').map((size) => size.split('x').map(Number))
const modes = (process.env.MXP_AI_MODES ?? 'sr,rife,both').split(',')
const samples = Number(process.env.MXP_AI_SAMPLES ?? 5)
const report = await withWebGpuPage(async (page) => {
  return page.evaluate(async ({ sizes, modes, samples }) => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter || adapter.info.isFallbackAdapter) throw new Error('A physical WebGPU adapter is required')
    const device = await adapter.requestDevice()
    const errors = []
    device.addEventListener('uncapturederror', (event) => errors.push(event.error.message))
    const { parseMxai } = await import('/postprocess/assets/mxai')
    const { WebGpuInterpolationStage, WebGpuSuperResolutionStage } = await import('/postprocess/gpu/stages')
    const load = async (path) => parseMxai(new Uint8Array(await (await fetch(path)).arrayBuffer()))
    const loadingStart = performance.now()
    const srModel = await load('/weights/rt4ksr/rt4ksr_x2.mxai')
    const rifeModel = await load('/weights/rife/rife_v4.25.mxai')
    const modelLoadMs = performance.now() - loadingStart
    const results = []
    for (const mode of modes) {
      for (const [width, height] of sizes) {
        const initializationStart = performance.now()
        const sr = mode !== 'rife' ? new WebGpuSuperResolutionStage({ device, model: srModel }) : null
        const rife = mode !== 'sr' ? new WebGpuInterpolationStage({ device, model: rifeModel }) : null
        const initializationMs = performance.now() - initializationStart
        const texture = device.createTexture({ size: { width, height }, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
        const pixels = new Uint8Array(width * height * 4)
        for (let i = 0; i < pixels.length; i += 4) { pixels[i] = (i / 4) % 255; pixels[i + 1] = 96; pixels[i + 2] = 160; pixels[i + 3] = 255 }
        device.queue.writeTexture({ texture }, pixels, { bytesPerRow: width * 4 }, { width, height })
        const input = { location: 'gpu', texture, width, height, timestamp: 0, release() {} }
        const secondTexture = device.createTexture({ size: { width, height }, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
        const nextPixels = pixels.map((v,i)=>i%4===3?255:i%4===0?(v+23)%255:v)
        device.queue.writeTexture({ texture: secondTexture }, nextPixels, { bytesPerRow: width * 4 }, { width, height })
        const next = { ...input, texture: secondTexture, timestamp: 41667 }
        const times = []
        const warmups = []
        let firstMs = 0
        try {
          for (let i = 0; i < samples + 4; i++) {
            const start = performance.now()
            let temporal = null
            let frame = input
            try {
              if (rife) { temporal = await rife.synthesize(input, next, 0.5, 0); frame = temporal }
              if (sr) frame = await sr.process(frame, 0)
              if (frame !== input && frame !== temporal) frame.release()
            } finally { temporal?.release() }
            const ms = performance.now() - start
            if (i === 0) firstMs = ms
            else if (i < 4) warmups.push(ms)
            else times.push(ms)
          }
          const sorted = [...times].sort((a, b) => a - b)
          const meanMs=times.reduce((a,b)=>a+b,0)/times.length
          results.push({ mode, width, height, initializationMs, firstMs, warmups, samples: times.length, meanMs, stdDevMs:Math.sqrt(times.reduce((a,b)=>a+(b-meanMs)**2,0)/times.length), resourceBytes:(sr?.resourceBytes??0)+(rife?.resourceBytes??0),resourceStats:{sr:sr?.resourceStats??null,rife:rife?.resourceStats??null}, medianMs: sorted[Math.floor(sorted.length / 2)] ?? firstMs, p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? firstMs, errors: [...errors] })
        } finally { sr?.close(); rife?.close(); texture.destroy(); secondTexture.destroy() }
      }
    }
    device.destroy()
    return { adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture, isFallbackAdapter:adapter.info.isFallbackAdapter }, modelLoadMs, results }
  }, { sizes, modes, samples })
}, { routes: { '/postprocess/': resolve(root, 'packages/postprocess/dist'), '/weights/': resolve(root, 'packages/postprocess/assets/weights') } })
await mkdir(dirname(output), { recursive: true })
await writeFile(output, JSON.stringify({ recordedAt: new Date().toISOString(), sourceFingerprint: fingerprint, samplesRequested: samples, timing: 'wall time including GPU completion, excluding decode and presentation', ...report }, null, 2) + '\n')
for (const result of report.results) console.log(`${result.mode} ${result.width}x${result.height}: median ${result.medianMs.toFixed(2)} ms, p95 ${result.p95Ms.toFixed(2)} ms, first ${result.firstMs.toFixed(2)} ms, errors ${result.errors.length}`)
console.log(`Report: ${output}`)
if (report.results.some((result) => result.errors.length > 0)) process.exitCode = 1
