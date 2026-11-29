import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Vp9SdkRequest } from './sdk-harness'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'

test.beforeEach(async ({ page }) => {
  page.on('console', message => { if (message.type() === 'error') console.log(`VP9 page error: ${message.text()}`) })
  const cdp = await page.context().browser()?.newBrowserCDPSession()
  if (cdp) {
    const ids = (await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(value => value.id).filter(Number.isSafeInteger)
    await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `& '${resolve('scripts/quality/configure-chrome-processes.ps1').replaceAll("'", "''")}' -ProcessIds @(${ids.join(',')})`], { windowsHide: true, env: process.env })
    await cdp.detach()
  }
})

for (const isolated of [false, true]) {
  test(`VP9 WASM and actual Opus continuous 40-second playback isolated=${isolated}`, async ({ page }) => {
    await page.goto(isolated ? '/?isolated=1' : '/')
    const result = await page.evaluate(request => window.__vp9SdkAcceptance.run(request), { profile: 0, audio: true, backend: 'fallback', continuous: true } satisfies Vp9SdkRequest)
    await writeFile(test.info().outputPath('vp9-continuous-evidence.json'), `${JSON.stringify({ browser: page.context().browser()?.version(), isolated, result }, null, 2)}\n`)
    expect(result).toMatchObject({ state: 'ended', errors: [], audio: { underruns: 0, overflows: 0 }, renderer: { invalidFrames: 0, fallbackCount: 0 } })
    const metrics = (result as { continuous: { seconds: number; submittedFps: number; pcmRealtimeRate: number } }).continuous
    expect(metrics.seconds).toBeGreaterThan(39)
    expect(metrics.submittedFps).toBeGreaterThanOrEqual(28.5)
    expect(metrics.pcmRealtimeRate).toBeGreaterThanOrEqual(0.97)
  })
  for (const profile of [0, 2] as const) for (const audio of [false, true]) {
    test(`VP9 public codec factory and Core fallback p${profile} audio=${audio} isolated=${isolated}`, async ({ page }) => {
      const pageErrors: string[] = [], wasmRequests: string[] = []
      page.on('pageerror', error => pageErrors.push(error.message))
      page.on('request', request => { if (request.url().endsWith('.wasm')) wasmRequests.push(request.url()) })
      await page.goto(isolated ? '/?isolated=1' : '/')
      const result = await page.evaluate(request => window.__vp9SdkAcceptance.run(request), { profile, audio, backend: 'fallback' } satisfies Vp9SdkRequest)
      await writeFile(test.info().outputPath('vp9-sdk-evidence.json'), `${JSON.stringify({ browser: page.context().browser()?.version(), isolated, result, pageErrors, wasmRequests }, null, 2)}\n`)
      expect(pageErrors).toEqual([])
      expect(result).toMatchObject({ review: 'restricted', loadError: null, failedConfigurations: 1, state: 'ended', errors: [],
        selection: { backend: { kind: 'wasm', ...(audio ? { audioBackend: 'webcodecs' } : {}) } },
        output: { format: profile === 2 ? 'I420P10' : 'I420' }, renderer: { invalidFrames: 0, fallbackCount: 0 } })
      expect((result as { nonBlackCanvasPixels: number }).nonBlackCanvasPixels).toBeGreaterThan(500)
      expect((result as { epochs: number[] }).epochs).toEqual([1, 2, 3])
      if (audio) expect(result).toMatchObject({ audio: { underruns: 0, overflows: 0, endOfStream: true }, clock: { source: 'audio-context' } })
      expect(wasmRequests.some(url => /libvpx-vp9-(single|simd)\.wasm$/.test(url))).toBe(true)
      expect(wasmRequests.some(url => url.endsWith('libvpx-vp9-threaded.wasm'))).toBe(isolated)
      expect(wasmRequests.some(url => url.includes('vp8'))).toBe(false)
    })
  }
  for (const backend of ['native', 'webcodecs', 'production-gate'] as const) test(`VP9 SDK ${backend} preserves production review isolated=${isolated}`, async ({ page }) => {
    const wasmRequests: string[] = []
    page.on('request', request => { if (request.url().endsWith('.wasm')) wasmRequests.push(request.url()) })
    await page.goto(isolated ? '/?isolated=1' : '/')
    const result = await page.evaluate(request => window.__vp9SdkAcceptance.run(request), { profile: 0, audio: true, backend } satisfies Vp9SdkRequest)
    await writeFile(test.info().outputPath('vp9-sdk-production-evidence.json'), `${JSON.stringify({ browser: page.context().browser()?.version(), isolated, result, wasmRequests }, null, 2)}\n`)
    expect(wasmRequests).toEqual([])
    if (backend === 'production-gate') expect(result).toMatchObject({ review: 'restricted', loadError: 'STRATEGY_ALL_CANDIDATES_FAILED' })
    else expect(result).toMatchObject({ state: 'ended', errors: [], selection: { backend: { kind: backend === 'native' ? 'html-video' : 'webcodecs' } } })
  })
}
