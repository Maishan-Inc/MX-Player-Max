import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { configureAv1ChromePriority } from './chrome-priority'
import type { Av1SdkRequest } from './sdk-harness'

test.beforeEach(async ({ page }) => { await configureAv1ChromePriority(page) })
for (const isolated of [false, true]) {
  for (const container of ['mp4', 'webm', 'odd'] as const) {
    test(`AV1 ${container} full pixels equal actual Chrome reference isolated=${isolated}`, async ({ page }) => {
      await page.goto(isolated ? '/?isolated=1' : '/')
      const result = await page.evaluate(value => window.__av1PixelAcceptance.run(value), container)
      await writeFile(test.info().outputPath('av1-pixel-evidence.json'), JSON.stringify({ isolated, browser: page.context().browser()?.version(), result }, null, 2) + '\n')
      expect(result).toMatchObject({ mismatches: [], colorMismatches: [], errors: [] })
      const arrays = result as { wasm: unknown[]; native: unknown[] }
      expect(arrays.wasm.length).toBeGreaterThan(20)
      expect(arrays.wasm.length).toBe(arrays.native.length)
    })
  }
  for (const container of ['mp4', 'webm', 'odd'] as const) for (const audio of (container === 'odd' ? [false] : [false, true])) {
    test(`AV1 SDK fallback ${container} audio=${audio} isolated=${isolated}`, async ({ page }) => {
      const wasmRequests: string[] = [], pageErrors: string[] = []
      page.on('request', request => { if (request.url().endsWith('.wasm')) wasmRequests.push(request.url()) })
      page.on('pageerror', error => pageErrors.push(error.message))
      await page.goto(isolated ? '/?isolated=1' : '/')
      const result = await page.evaluate(request => window.__av1SdkAcceptance.run(request), { container, audio, backend: 'fallback' } satisfies Av1SdkRequest)
      await writeFile(test.info().outputPath('av1-sdk-evidence.json'), JSON.stringify({ isolated, browser: page.context().browser()?.version(), wasmRequests, pageErrors, result }, null, 2) + '\n')
      expect(pageErrors).toEqual([])
      expect(result).toMatchObject({ review: 'restricted', failedConfigurations: 1, loadError: null, state: 'ended', errors: [], selection: { backend: { kind: 'wasm', ...(audio ? { audioBackend: 'webcodecs' } : {}) } }, output: { format: 'I420' }, epochs: [1, 2, 3], renderer: { invalidFrames: 0, fallbackCount: 0 } })
      expect((result as { nonBlackCanvasPixels: number }).nonBlackCanvasPixels).toBeGreaterThan(500)
      if (audio) expect(result).toMatchObject({ audio: { underruns: 0, overflows: 0, endOfStream: true }, clock: { source: 'audio-context' } })
      expect(wasmRequests.some(url => /dav1d-av1-v2-(single|simd)\.wasm$/.test(url))).toBe(true)
      expect(wasmRequests.some(url => /threaded|libvpx/.test(url))).toBe(false)
    })
  }
  test(`AV1 real Opus continuous 40 seconds isolated=${isolated}`, async ({ page }) => {
    await page.goto(isolated ? '/?isolated=1' : '/')
    const result = await page.evaluate(request => window.__av1SdkAcceptance.run(request), { container: 'webm', audio: true, backend: 'fallback', continuous: true } satisfies Av1SdkRequest)
    await writeFile(test.info().outputPath('av1-continuous-evidence.json'), JSON.stringify({ isolated, browser: page.context().browser()?.version(), result }, null, 2) + '\n')
    expect(result).toMatchObject({ state: 'ended', errors: [], audio: { underruns: 0, overflows: 0 }, renderer: { invalidFrames: 0, fallbackCount: 0 } })
    const metrics = (result as { continuous: { seconds: number; submittedFps: number; pcmRealtimeRate: number } }).continuous
    expect(metrics.seconds).toBeGreaterThan(39)
    expect(metrics.submittedFps).toBeGreaterThanOrEqual(28.5)
    expect(metrics.pcmRealtimeRate).toBeGreaterThanOrEqual(0.97)
  })
  for (const backend of ['native', 'webcodecs', 'production-gate'] as const) test(`AV1 SDK ${backend} reviewed default isolated=${isolated}`, async ({ page }) => {
    const wasmRequests: string[] = []
    page.on('request', request => { if (request.url().endsWith('.wasm')) wasmRequests.push(request.url()) })
    await page.goto(isolated ? '/?isolated=1' : '/')
    const result = await page.evaluate(request => window.__av1SdkAcceptance.run(request), { container: 'mp4', audio: true, backend } satisfies Av1SdkRequest)
    await writeFile(test.info().outputPath('av1-production-evidence.json'), JSON.stringify({ isolated, wasmRequests, result }, null, 2) + '\n')
    expect(wasmRequests).toEqual([])
    if (backend === 'production-gate') expect(result).toMatchObject({ review: 'restricted', loadError: 'STRATEGY_ALL_CANDIDATES_FAILED' })
    else expect(result).toMatchObject({ state: 'ended', errors: [], selection: { backend: { kind: backend === 'native' ? 'html-video' : 'webcodecs' } } })
  })
}
