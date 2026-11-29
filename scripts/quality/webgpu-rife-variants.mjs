import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withWebGpuPage } from './webgpu-harness.mjs'
import { sourceFingerprint } from './source-fingerprint.mjs'
import { reserveProfileOutput } from './ai-profile-support.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const output = resolve(root, process.argv.find(value => value.startsWith('--output='))?.slice(9) ?? `docs/development/evidence/rife-vp9-av1-2026-11-15/rife-variants-${Date.now()}.json`)
const reservation = await reserveProfileOutput(root, output)
const source = await sourceFingerprint(root)
const sha = async path => createHash('sha256').update(await readFile(path)).digest('hex')
const frames = resolve(root, 'tests/media/generated/ai/profile-motion-720p-round2')
const identity = { source, model: await sha(resolve(root, 'packages/postprocess/assets/weights/rife/rife_v4.25.mxai')),
  inputs: await Promise.all(['frame-015.png', 'frame-016.png'].map(async file => ({ file, sha256: await sha(resolve(frames, file)) }))), tooling: await sha(fileURLToPath(import.meta.url)) }
try {
  const measurements = await withWebGpuPage(page => page.evaluate(async () => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter || adapter.info.isFallbackAdapter) throw new Error('Physical GPU required')
    const device = await adapter.requestDevice(), errors = []
    device.addEventListener('uncapturederror', event => errors.push(event.error.message))
    const { parseMxai } = await import('/postprocess/assets/mxai')
    const { RifeGraphExecutor } = await import('/postprocess/gpu/rife')
    const { createRifeGraph, uploadTensorStore } = await import('/postprocess/gpu/graph')
    const { createGpuHelpers } = await import('/helpers.js')
    const { readArray, readRgba8 } = createGpuHelpers(device)
    const model = parseMxai(new Uint8Array(await (await fetch('/weights/rife/rife_v4.25.mxai')).arrayBuffer()))
    const graph = createRifeGraph(model), store = uploadTensorStore(device, model, new Set(graph.tensorNames), graph.derivedTensors)
    const limits = { 'encode.f0': 5e-5, 'block4.flow': 3e-4, 'block4.mask': 3e-3, 'block4.feat': 3e-4, output: 4e-3 }
    const results = []
    try {
      for (const [width, height] of [[65, 67], [641, 359], [1280, 720]]) {
        const textures = []
        const executors = ['reference', 'contiguous'].map(transposedConvolution => RifeGraphExecutor.create({ device, model, tensorStore: store, graph, transposedConvolution }))
        try {
          for (const name of ['frame-015.png', 'frame-016.png']) {
            const bitmap = await createImageBitmap(await (await fetch('/frames/' + name)).blob(), 0, 0, width, height)
            const texture = device.createTexture({ size: [width, height], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT })
            device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, [width, height]); bitmap.close(); textures.push(texture)
          }
          for (const phase of [.125, .5, .875]) {
            const outputs = []
            try {
              for (const executor of executors) outputs.push(await executor.process({ source0: textures[0], source1: textures[1], width, height, timestep: phase, timestamp: Math.round(phase * 33333), retain: ['encode.f0', 'block4.flow', 'block4.mask', 'block4.feat'] }))
              const comparisons = []
              for (const name of ['encode.f0', 'block4.flow', 'block4.mask', 'block4.feat', 'output']) {
                const a = name === 'output' ? outputs[0].frame : outputs[0].retained.get(name), b = name === 'output' ? outputs[1].frame : outputs[1].retained.get(name)
                const readA = name === 'output' ? await readRgba8(a.texture, a.width, a.height) : await readArray(a)
                const readB = name === 'output' ? await readRgba8(b.texture, b.width, b.height) : await readArray(b)
                const channels = name === 'output' ? 3 : a.channels
                let maxAbsolute = 0, squared = 0, samples = 0, invalid = 0
                for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) for (let c = 0; c < channels; c++) {
                  const first = readA(x, y, c), second = readB(x, y, c)
                  if (!Number.isFinite(first) || !Number.isFinite(second)) { invalid++; continue }
                  const delta = Math.abs(first - second); maxAbsolute = Math.max(maxAbsolute, delta); squared += delta * delta; samples++
                }
                comparisons.push({ name, width: a.width, height: a.height, channels, samples, invalid, maxAbsolute, rms: Math.sqrt(squared / samples), tolerance: limits[name], passed: invalid === 0 && maxAbsolute <= limits[name] })
              }
              results.push({ width, height, phase, actualOutputSize: [outputs[1].frame.width, outputs[1].frame.height], comparisons })
            } finally { for (const output of outputs) { output.frame.release(); for (const texture of output.retained.values()) texture.release() } }
          }
        } finally { for (const executor of executors) executor.close(); for (const texture of textures) texture.destroy() }
      }
      return { adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture }, results, errors,
        method: 'Full pixel comparisons of f32 reference and contiguous transposed kernels in the complete RIFE graph; odd inputs are exact top-left crops of actual decoded motion, never resized. Retained full-resolution flow/mask/features include model padding. Tolerances inherited unchanged from upstream oracle.' }
    } finally { store.close(); device.destroy() }
  }), { routes: { '/postprocess/': resolve(root, 'packages/postprocess/dist'), '/weights/': resolve(root, 'packages/postprocess/assets/weights'), '/frames/': frames } })
  const sourceAtEnd = await sourceFingerprint(root)
  const passed = source === sourceAtEnd && measurements.errors.length === 0 && measurements.results.every(value => value.comparisons.every(comparison => comparison.passed))
  await reservation.finish({ identity, sourceAtEnd, measurements, validation: { passed } })
  console.log(JSON.stringify({ output, passed, results: measurements.results.map(value => ({ width: value.width, height: value.height, phase: value.phase, errors: value.comparisons.map(comparison => [comparison.name, comparison.maxAbsolute, comparison.samples]) })) }, null, 2))
  if (!passed) process.exitCode = 1
} catch (error) { await reservation.finish({ identity, validation: { passed: false, reason: String(error) } }); throw error }
