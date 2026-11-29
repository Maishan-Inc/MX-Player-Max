import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, mkdir, stat } from 'node:fs/promises'
import { resolve, relative, dirname } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { assertWorkspaceDataPath } from './windows-chrome-paths.mjs'

export async function reserveVideoDirectory(root, directory) {
  const target = assertWorkspaceDataPath(root, directory)
  await mkdir(dirname(target), { recursive: true })
  await mkdir(target) // EEXIST is deliberate: retain every completed/failed report.
  return target
}
export async function fileIdentity(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return { bytes: (await stat(file)).size, sha256: hash.digest('hex') }
}
export async function buildIdentity(directory) {
  const files = []
  const walk = async current => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const file = resolve(current, entry.name)
      if (entry.isSymbolicLink()) throw new Error('Build identity cannot follow a symlink')
      if (entry.isDirectory()) await walk(file)
      else files.push({ file: relative(directory, file).replaceAll('\\', '/'), ...await fileIdentity(file) })
    }
  }
  await walk(directory); files.sort((a, b) => a.file.localeCompare(b.file, 'en'))
  const sha256 = createHash('sha256').update(JSON.stringify(files)).digest('hex')
  return { sha256, files }
}
export async function probeVideo(root, file, environment, options = {}) {
  // The project-local ffmpeg is already a tracked test tool; its input probe
  // reads demux metadata only, launches no GPU decoder and creates no output.
  const ffmpeg = assertWorkspaceDataPath(root, options.ffmpegPath ?? resolve(root, '.release-tmp/chrome-windows/tools/ffmpeg.exe'))
  const result = await promisify(execFile)(ffmpeg, ['-hide_banner', '-i', file], { windowsHide: true, env: environment, maxBuffer: 2 * 1024 * 1024 })
    .catch(error => { if (typeof error.stderr !== 'string' || !error.stderr.includes('At least one output file must be specified')) throw error; return { stderr: error.stderr } })
  return { ...await fileIdentity(file), ...parseVideoProbe(result.stderr), probe: result.stderr, tool: await fileIdentity(ffmpeg), toolPath: ffmpeg }
}
/** Read the first actual video stream, independently of its filename. */
export function parseVideoProbe(probe) {
  const duration = /Duration:\s+(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(probe)
  const durationSeconds = duration ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]) : null
  const stream = probe.split(/\r?\n/).find(line => /Stream .*Video:/.test(line)) ?? ''
  const description = stream.slice(stream.indexOf('Video:') + 'Video:'.length)
  // Frame dimensions are a separate comma-delimited field; 0x1 stream IDs
  // and size-like text inside codec descriptions are not image dimensions.
  const size = /(?:^|,)\s*(\d{1,5})x(\d{1,5})(?=\s|,|$)/.exec(description)
  const width = size ? Number(size[1]) : null, height = size ? Number(size[2]) : null
  if (!width || !height || width > 8192 || height > 8192) throw new Error('Actual video input dimensions are missing or out of range')
  return { durationSeconds, width, height }
}
export function requireSustainedMedia(durationSeconds, wallSeconds, rate, controls, loop) {
  if (wallSeconds >= 1800 && (controls || loop)) throw new Error('Formal long runs require no controls or loop seek')
  if (!loop && (!Number.isFinite(durationSeconds) || durationSeconds < wallSeconds * rate + 10)) throw new Error('Media is too short for sustained playback plus startup margin')
}

/** Observe asynchronous GPU validation failures during actual SDK acceptance. */
export function installGpuValidationObserver() {
  const state = { count: 0, errors: [] }
  const original = GPUAdapter.prototype.requestDevice
  GPUAdapter.prototype.requestDevice = async function (descriptor) {
    const device = await original.call(this, descriptor)
    device.addEventListener('uncapturederror', event => {
      state.count++; if (state.errors.length < 32) state.errors.push(String(event.error.message).slice(0, 1000))
    })
    return device
  }
  globalThis.__aiGpuValidation = () => JSON.parse(JSON.stringify(state))
}

/** Acceptance-only CPU API instrumentation; no new GPU fences, queries, or fake audio. */
export function installGpuMethodProfile() {
  const stats = {}, record = (name, milliseconds) => {
    const entry = stats[name] ??= { count: 0, sumMs: 0, minMs: Infinity, maxMs: 0, recentMs: [] }
    entry.count++; entry.sumMs += milliseconds; entry.minMs = Math.min(entry.minMs, milliseconds); entry.maxMs = Math.max(entry.maxMs, milliseconds)
    entry.recentMs.push(milliseconds); if (entry.recentMs.length > 1024) entry.recentMs.shift()
  }
  for (const [constructor, names] of [[globalThis.GPUDevice, ['createBindGroup', 'createCommandEncoder']], [globalThis.GPUQueue, ['writeBuffer', 'submit']], [globalThis.GPUBuffer, ['mapAsync']]]) {
    if (!constructor) continue
    for (const name of names) {
      const original = constructor.prototype[name]
      constructor.prototype[name] = function (...args) {
        const start = performance.now(), result = original.apply(this, args)
        record(constructor.name + '.' + name + '.cpu', performance.now() - start)
        if (name === 'mapAsync') result.then(() => record('GPUBuffer.mapAsync.wait', performance.now() - start), () => record('GPUBuffer.mapAsync.failedWait', performance.now() - start))
        return result
      }
    }
  }
  globalThis.__aiGpuMethodProfile = () => JSON.parse(JSON.stringify(stats))
}
