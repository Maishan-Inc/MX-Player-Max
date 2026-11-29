import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { createRequire } from 'node:module'
import { sourceFingerprint } from './source-fingerprint.mjs'
import { withWebGpuPage } from './webgpu-harness.mjs'
const root = resolve('.'), stamp = Date.now()
const output = resolve(process.argv.find(a => a.startsWith('--output='))?.slice(9) ?? `docs/development/evidence/rife-vp9-av1-2026-11-15/renderer-pixels-${stamp}.json`)
if (!output.startsWith(root + '\\') && !output.startsWith(root + '/')) throw new Error('Evidence output must remain in workspace')
await mkdir(dirname(output), { recursive: true })
await writeFile(output, JSON.stringify({ state: 'running' }) + '\n', { flag: 'wx' })
const bundlePath = resolve(`.release-tmp/chrome-windows/renderer-pixels-${stamp}.mjs`)
const { build } = createRequire(import.meta.url)(resolve('node_modules/.pnpm/esbuild@0.28.1/node_modules/esbuild'))
const built = await build({ entryPoints: ['packages/renderers/src/index.ts'], bundle: true, platform: 'browser', format: 'esm', write: false })
await writeFile(bundlePath, built.outputFiles[0].contents, { flag: 'wx' })
const source = await sourceFingerprint(root)
let report, failure = null
try {
  report = await withWebGpuPage(page => page.evaluate(async bundleUrl => {
    const { WebGPURenderer } = await import(bundleUrl)
    const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 48; document.body.append(canvas)
    const context = canvas.getContext('webgpu'), originalConfigure = context.configure.bind(context)
    context.configure = descriptor => originalConfigure({ ...descriptor, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC })
    const renderer = new WebGPURenderer({ transform: { fit: 'fill', outputWidth: 64, outputHeight: 48, devicePixelRatio: 1 } })
    await renderer.attach(canvas)
    const device = renderer.device, errors = [], results = []
    device.addEventListener('uncapturederror', event => errors.push(event.error.message))
    const coordinates = [[16,12],[48,12],[16,36],[48,36]], colors = [[255,0,0,255],[0,255,0,255],[0,0,255,255],[255,255,0,255]]
    function bytes(width, height) {
      const data = new Uint8Array(width * height * 4)
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(colors[(y >= height / 2 ? 2 : 0) + (x >= width / 2 ? 1 : 0)], (y * width + x) * 4)
      return data
    }
    async function capture(name, kind, expected, width = 64, height = 48) {
      let releaseCount = 0, texture
      const data = bytes(width, height)
      if (kind === 'gpu') {
        texture = device.createTexture({ size: [width,height], format: 'rgba8unorm', usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC })
        device.queue.writeTexture({ texture }, data, { bytesPerRow: width * 4 }, [width,height])
        renderer.renderTexture({ location: 'gpu', texture, width, height, timestamp: 0, release: () => { releaseCount++ } })
      } else renderer.render(new VideoFrame(data, { format: 'RGBA', codedWidth: width, codedHeight: height, timestamp: 0 }))
      const target = context.getCurrentTexture(), buffer = device.createBuffer({ size: 256 * 48, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
      try {
        const command = device.createCommandEncoder(); command.copyTextureToBuffer({ texture: target }, { buffer, bytesPerRow: 256 }, [64,48]); device.queue.submit([command.finish()])
        await buffer.mapAsync(GPUMapMode.READ)
        const raw = new Uint8Array(buffer.getMappedRange())
        const actual = coordinates.map(([x,y]) => { const offset = y * 256 + x * 4, c = Array.from(raw.subarray(offset, offset + 4)); return target.format.startsWith('bgra') ? [c[2],c[1],c[0],c[3]] : c })
        buffer.unmap()
        const maxError = Math.max(...actual.flatMap((c,index) => c.map((v,channel) => Math.abs(v - expected[index][channel]))))
        const pass = maxError <= 1 && (kind !== 'gpu' || releaseCount === 1)
        results.push({ name, kind, input: [width,height], output: [64,48], coordinates, actual, expected, maxError, releaseCount, pass })
      } finally { buffer.destroy(); texture?.destroy() }
    }
    try {
      await capture('gpu-first-frame', 'gpu', colors)
      await capture('gpu-odd-source-resize', 'gpu', colors, 65, 49)
      renderer.setTransform({ fit: 'fill', rotation: 90, outputWidth: 64, outputHeight: 48, devicePixelRatio: 1 })
      await capture('gpu-clockwise90', 'gpu', [colors[2],colors[0],colors[3],colors[1]])
      renderer.setTransform({ fit: 'fill', outputWidth: 64, outputHeight: 48, devicePixelRatio: 1 })
      await capture('videoframe-orientation', 'video', colors)
      await capture('gpu-after-videoframe', 'gpu', colors)
      renderer.setTransform({ crop: { x: 32, y: 0, width: 32, height: 24 }, fit: 'fill', outputWidth: 64, outputHeight: 48, devicePixelRatio: 1 })
      renderer.setFilter({ kind: 'brightness', amount: 0.5 })
      await capture('gpu-crop-brightness', 'gpu', Array.from({ length: 4 }, () => [0,128,0,255]))
      return { results, errors, passed: errors.length === 0 && results.every(r => r.pass), renderer: renderer.stats, adapter: 'Actual renderer requested device; see harness adapter/CDP environment', method: 'Read actual canvas render attachment via COPY_SRC enabled only by this test.1LSB fixed tolerance. No production readback, no inverse FPS or physical scanout claim.' }
    } finally { renderer.close() }
  }, '/renderer/' + bundlePath.split(/[\\/]/).at(-1)), { routes: { '/renderer/': dirname(bundlePath) } })
} catch (error) { failure = String(error) }
const sourceAtEnd = await sourceFingerprint(root)
await writeFile(output, JSON.stringify({ source, sourceAtEnd, tool: import.meta.filename, bundlePath, state: 'completed', failure, report }, null, 2) + '\n')
console.log(JSON.stringify({ output, failure, passed: report?.passed, results: report?.results }))
if (failure || !report?.passed || source !== sourceAtEnd) process.exitCode = 1
