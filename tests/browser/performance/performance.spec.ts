import { expect, test, type Page } from '@playwright/test'
import { decodesWithWebCodecs, rendersAudio } from '../media/capabilities'

for (const isolated of [false, true]) {
  test(`collects Custom AudioWorklet diagnostics (${isolated ? 'isolated' : 'non-isolated'})`, async ({ page }) => {
    test.skip(!await decodesWithWebCodecs(page, { video: 'vp8', audio: 'opus' }), 'VP8/Opus WebCodecs is unavailable')
    test.skip(!await rendersAudio(page), 'AudioContext cannot run on this host')
    const result = await collect(page, isolated, 'custom')
    expect(result).toMatchObject({ status: 'passed', backend: 'webcodecs', requestedBackend: 'custom', errorCode: null })
    expect(result.environment.crossOriginIsolated).toBe(isolated)
    expect(result.diagnostics.submissionSamples).toBeGreaterThan(0)
    expect(result.diagnostics.firstPcmConsumedMs).toBeGreaterThan(0)
    expect(result.diagnostics.maxSubmissionDriftMicros).toBeGreaterThanOrEqual(0)
    expect(result.diagnostics.audioTransport).toBe(isolated ? 'shared-array-buffer' : 'message-port')
    expect(result.diagnostics.videoQueuePeak).toBeLessThanOrEqual(8)
    expect(result.metrics.runDurationMs.value).toBeGreaterThanOrEqual(1000)
    expect(result.metrics.firstAudioMs.value).toBeNull()
    expect(result.metrics.avDriftMicros.value).toBeNull()
    expect(result.startup.backendReadyMs).toBeGreaterThanOrEqual(0)
    expect(result.startup.playToFirstFrameMs).toBeGreaterThanOrEqual(0)
  })
  test(`collects native performance despite healthy network progress (${isolated ? 'isolated' : 'non-isolated'})`, async ({ page }) => {
    const result = await collect(page, isolated)
    expect(result).toMatchObject({ schemaVersion: 1, status: 'passed', evidenceLevel: 'playwright-automation', scenario: 'smoke', backend: 'html-video', errorCode: null })
    expect(result.environment.crossOriginIsolated).toBe(isolated)
    expect(result.sample.sha256).toBe('e9e8baf10f81588a257bffe147648c31f5a0c5e5a52b57888e935917749d13b8')
    expect(result.metrics.firstFrameMs.value).toBeGreaterThan(0)
    expect(result.metrics.firstFrameMs.value ?? Infinity).toBeLessThanOrEqual(2_000)
    expect(result.metrics.firstSubtitleMs.value ?? Infinity).toBeLessThanOrEqual(2_500)
    expect(result.metrics.seekLatencyMs.value ?? Infinity).toBeLessThanOrEqual(1_000)
    expect(result.metrics.bufferedAheadMicros.value ?? 0).toBeGreaterThan(0)
    expect(result.metrics.runDurationMs.value ?? 0).toBeGreaterThanOrEqual(1_000)
    expect(result.metrics.firstAudioMs).toMatchObject({ value: null })
    expect(result.metrics.avDriftMicros).toMatchObject({ value: null })
    if (result.metrics.powerProxyDroppedFrameRatio.value !== null) expect(result.metrics.powerProxyDroppedFrameRatio.value).toBeLessThanOrEqual(0.1)
  })
}

async function collect(page: Page, isolated: boolean, backend = 'native'): Promise<PerformanceResult> {
  await page.goto(`/?performanceAcceptance=smoke&isolated=${String(isolated)}&backend=${backend}`, { waitUntil: 'domcontentloaded' })
  if (backend === 'native') await page.evaluate(() => {
    // Exercise the real SDK/video integration: data-loading notifications can arrive while media
    // already has future frames, and must not freeze active playback accounting or show buffering.
    setInterval(() => {
      const video = document.querySelector('#performance-host video')
      if (!(video instanceof HTMLVideoElement) || video.paused || video.seeking || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return
      video.dispatchEvent(new Event('progress'))
      video.dispatchEvent(new Event('stalled'))
    }, 200)
  })
  await page.locator('#performance-start').click({ noWaitAfter: true })
  await page.waitForFunction(() => /^(passed|failed)$/.test(document.body.dataset.status ?? ''), undefined, { timeout: 30_000 })
  const result = await page.evaluate(() => (window as typeof window & { __performanceAcceptance?: PerformanceResult }).__performanceAcceptance)
  if (result === undefined) throw new Error('Performance acceptance did not publish a result')
  return result
}

interface Metric { readonly value: number | null; readonly reason: string | null }
interface PerformanceResult {
  readonly schemaVersion: number
  readonly status: string
  readonly evidenceLevel: string
  readonly scenario: string
  readonly backend: string | null
  readonly startup: { readonly backendReadyMs: number | null; readonly playToFirstFrameMs: number | null }
  readonly diagnostics: { readonly submissionSamples: number; readonly firstPcmConsumedMs: number | null; readonly maxSubmissionDriftMicros: number | null; readonly audioTransport: string | null; readonly videoQueuePeak: number }
  readonly environment: { readonly crossOriginIsolated: boolean }
  readonly sample: { readonly sha256: string }
  readonly metrics: Record<string, Metric> & { readonly firstFrameMs: Metric; readonly firstAudioMs: Metric; readonly firstSubtitleMs: Metric; readonly seekLatencyMs: Metric; readonly bufferedAheadMicros: Metric; readonly avDriftMicros: Metric; readonly powerProxyDroppedFrameRatio: Metric; readonly runDurationMs: Metric }
  readonly errorCode: string | null
}
