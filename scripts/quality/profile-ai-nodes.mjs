import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withWebGpuPage } from './webgpu-harness.mjs'
import { sourceFingerprint } from './source-fingerprint.mjs'
import { parseProfileOptions, reserveProfileOutput, cadenceSlots } from './ai-profile-support.mjs'
const root = fileURLToPath(new URL('../..', import.meta.url))
const options = parseProfileOptions(root, process.argv.slice(2))
const reservation = await reserveProfileOutput(root, options.output)
const hashFile = async path => createHash('sha256').update(await readFile(path)).digest('hex')
let identity
try {
  const frames = (await readdir(options.frames)).filter(name => /^frame-\d+\.png$/.test(name)).sort()
  if (frames.length < 16) throw new Error('At least 16 actual decoded motion frames are required')
  const media = JSON.parse(await readFile(resolve(options.frames, 'provenance.json'), 'utf8'))
  const models = Object.fromEntries(await Promise.all(['rt4ksr/rt4ksr_x2.mxai', 'rife/rife_v4.25.mxai'].map(async name => [name, await hashFile(resolve(root, 'packages/postprocess/assets/weights', name))])))
  identity = { sourceFingerprint: await sourceFingerprint(root), models, media, tooling: {
    runner: await hashFile(fileURLToPath(import.meta.url)), page: await hashFile(resolve(root, 'scripts/quality/profile-ai-page.mjs')) },
    frames: await Promise.all(frames.map(async file => ({ file, sha256: await hashFile(resolve(options.frames, file)) }))) }
  process.env.MXP_CHROME_BACKGROUND = '1'
  const report = await withWebGpuPage(async page => {
    const cdp = await page.context().browser().newBrowserCDPSession()
    const hardware = await cdp.send('SystemInfo.getInfo'), browser = await cdp.send('Browser.getVersion')
    await cdp.detach()
    const measurements = await page.evaluate(async config => {
      const { profileAiPage } = await import('/profile/profile-ai-page.mjs')
      return profileAiPage(config)
    }, { frames, samples: options.samples, rate: options.rate, instrumented: options.instrumented, cacheSourceFeatures: options.cacheSourceFeatures, reuseSubmissionResources: options.reuseSubmissionResources, slots: cadenceSlots(options.samples, options.rate) })
    return { browser, gpuDriver: hardware.gpu, measurements }
  }, { isolated: options.isolated, routes: { '/profile/': resolve(root, 'scripts/quality'), '/postprocess/': resolve(root, 'packages/postprocess/dist'), '/weights/': resolve(root, 'packages/postprocess/assets/weights'), '/frames/': options.frames } })
  const atEnd = await sourceFingerprint(root)
  await reservation.finish({ schemaVersion: 2, recordedAt: new Date().toISOString(), identity, sourceFingerprintAtEnd: atEnd, configuration: options, ...report,
    validation: { passed: atEnd === identity.sourceFingerprint && report.measurements.errors.length === 0 && report.measurements.submissionResources.closed, notPlaybackFps: true },
    limits: ['Serial inference fences exclude decoder, AudioWorklet and renderer scheduling; never invert these costs into playback FPS.',
      'GPU pass timestamps measure dispatch duration, not hardware memory traffic. Logical tensor sizes are allocations, not bandwidth measurements.',
      'Fence/map wall waits include GPU work, driver and CPU wake-up; subtracting GPU span is an unattributed wall residual, not pure CPU time.'] })
  console.log(JSON.stringify({ output: options.output, source: identity.sourceFingerprint, timing: report.measurements.timing, paths: report.measurements.paths.map(path => ({ name: path.name, wallMs: path.steady.wallMs, gpuMs: path.steady.gpuPassSumMs, hot: path.hotspots.slice(0, 8) })) }, null, 2))
  if (atEnd !== identity.sourceFingerprint || report.measurements.errors.length || !report.measurements.submissionResources.closed) process.exitCode = 1
} catch (error) {
  await reservation.finish({ schemaVersion: 2, recordedAt: new Date().toISOString(), identity, configuration: options, validation: { passed: false, reason: error instanceof Error ? error.message : String(error) } })
  throw error
}
