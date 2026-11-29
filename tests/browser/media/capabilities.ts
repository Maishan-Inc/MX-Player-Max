import { createHash } from 'node:crypto'
import type { Page } from '@playwright/test'

/**
 * Browser capability probes for the media acceptance cases.
 *
 * Every case in this directory drives the real engine against a real fixture, so a browser that
 * cannot decode the fixture at all has to skip rather than fail. The trap is picking the wrong
 * question to ask. Two shapes have already burned this suite, and a third was waiting to:
 *
 * - Skipping on the acceptance harness's own `status === 'unsupported'` forgives whatever the
 *   engine happened to report, and a regression reports exactly those codes. The VP9 derivation
 *   and the broken AudioWorklet asset both first presented as tests skipping instead of turning
 *   red, which is why these probes ask the browser instead of the result.
 * - Asking `canPlayType` is not asking the browser. Playwright's WebKit answers `probably` for
 *   every type put to it -- `video/x-matroska`, HEVC, even a bare `vp09` -- and its media element
 *   then refuses or stalls on most of those files. A native-route probe therefore has to decode:
 *   load the very fixture the case plays into a bare media element and require decoded video out
 *   of the other side.
 * - A probe that decodes has to be sure the browser received something to decode. A fixture the
 *   corpus no longer serves fails to load for a reason that has nothing to do with the browser, and
 *   answering `false` to that would hand the same green-by-skipping outcome back through the front
 *   door. A probe may only answer `false` for a browser gap; anything else has to throw.
 */

/**
 * A browser that is merely slow must never be read as one that cannot decode, so this sits far
 * above the slowest real load measured here (Firefox, Matroska VP8/Opus, 631 ms). The browsers
 * that cannot play a fixture answer with an `error` event inside 1.5 s; the one case that neither
 * loads nor errors is Playwright WebKit on Matroska, and no timeout would rescue it.
 */
const NATIVE_PROBE_TIMEOUT_MS = 15_000
/** An audio context with no output device neither resolves nor rejects `resume()`, so bound it. */
const AUDIO_PROBE_TIMEOUT_MS = 2_000

export interface WebCodecsRequirement {
  /** RFC 6381 codec string, as the demuxer would publish it for the fixture. */
  readonly video: string
  /** Omitted for the video-only fixtures, whose cases never touch `AudioDecoder`. */
  readonly audio?: string
}

/**
 * Whether the media element can actually produce decoded video for a corpus fixture.
 *
 * The bytes are fetched before they are decoded, because a browser that never received them cannot
 * have an opinion about them. `/quality-media/` is an explicit allowlist in the demo's Vite config,
 * so a renamed fixture or a moved route answers 404 -- and both Chromium and Firefox surface that
 * 404 through the media element as an `error` event carrying `MEDIA_ERR_SRC_NOT_SUPPORTED`, the
 * very code a browser that genuinely refuses the codec reports. Reading it as a browser gap would
 * turn every native case green by skipping it the moment the corpus stopped being served, which is
 * the shape this file exists to prevent, so a serving break throws instead.
 *
 * `videoWidth` is part of the answer, not decoration: Chromium reaches `readyState 4` on the HEVC
 * sample while silently dropping the video track, and reports a zero width when it does.
 */
export async function playsNatively(page: Page, sample: string, { verifyPlayback = false } = {}): Promise<boolean> {
  const url = `/quality-media/${sample}`
  if (page.url() === 'about:blank') await page.goto('/', { waitUntil: 'domcontentloaded' })
  const outcome = await page.evaluate(async ([target, timeoutMs, verifyPlayback]) => {
    // The range keeps the transfer to a byte where the browser forwards the header, but the answer
    // only has to say that bytes exist -- the Range contract itself has a case of its own.
    const response = await fetch(target, { headers: { Range: 'bytes=0-0' } })
    const bytes = (await response.arrayBuffer()).byteLength
    const served = response.ok && bytes > 0
    if (!served) return { status: response.status, bytes, served, decoded: false }
    const element = document.createElement('video')
    element.muted = true
    element.preload = 'auto'
    element.crossOrigin = 'anonymous'
    element.src = target
    try {
      const loaded = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), timeoutMs)
        const settle = (value: boolean): void => { clearTimeout(timer); resolve(value) }
        element.addEventListener('loadeddata', () => settle(true), { once: true })
        element.addEventListener('error', () => settle(false), { once: true })
        element.load()
      })
      let decoded = loaded && element.error === null && element.videoWidth > 0 && element.videoHeight > 0
      // Some decoders expose AV1 dimensions, then error on the next frame. Exercise
      // playback independently before using the native AV1 fixture as evidence.
      if (decoded && verifyPlayback) {
        element.playsInline = true
        document.body.append(element)
        decoded = await new Promise<boolean>((resolve, reject) => {
          const timer = setTimeout(() => settle(false), timeoutMs)
          const settle = (value: boolean): void => { clearTimeout(timer); resolve(value) }
          element.ontimeupdate = () => {
            if (!element.paused && element.currentTime >= 0.2) settle(!element.error && element.videoWidth > 0 && element.videoHeight > 0)
          }
          element.onerror = () => settle(false)
          void element.play().catch((cause: unknown) => {
            if (element.error || (cause instanceof DOMException && cause.name === 'NotSupportedError')) settle(false)
            else { clearTimeout(timer); reject(cause) }
          })
        })
      }
      return { status: response.status, bytes, served, decoded }
    } finally {
      element.ontimeupdate = null
      element.onerror = null
      element.removeAttribute('src')
      element.load()
      element.remove()
    }
  }, [url, NATIVE_PROBE_TIMEOUT_MS, verifyPlayback] as const)
  if (!outcome.served) {
    throw new Error(`Corpus fixture is not served: GET ${url} answered ${outcome.status} with ${outcome.bytes} bytes`)
  }
  return outcome.decoded
}

/**
 * Whether the browser's own WebCodecs implementation accepts the codecs a custom-pipeline case
 * needs. WebCodecs availability varies with both the port and the installed media plugins.
 */
export async function decodesWithWebCodecs(page: Page, requirement: WebCodecsRequirement): Promise<boolean> {
  if (page.url() === 'about:blank') await page.goto('/', { waitUntil: 'domcontentloaded' })
  const supported = await page.evaluate(async ({ video, audio }: WebCodecsRequirement) => {
    if (typeof VideoDecoder === 'undefined') return false
    try {
      if ((await VideoDecoder.isConfigSupported({ codec: video, codedWidth: 320, codedHeight: 180 })).supported !== true) return false
    } catch { return false }
    if (audio === undefined) return true
    if (typeof AudioDecoder === 'undefined') return false
    try {
      return (await AudioDecoder.isConfigSupported({ codec: audio, sampleRate: 48_000, numberOfChannels: 2 })).supported === true
    } catch { return false }
  }, requirement)
  if (!supported || requirement.video !== 'av01.0.00M.08') return supported
  return decodesCorpusAv1(page)
}

/** The MP4 and Matroska fixtures share this keyframe and following delta frame. ffprobe
 * supplies the MP4 ranges and digests independently of the demuxer under test. */
async function decodesCorpusAv1(page: Page): Promise<boolean> {
  const references = [
    { range: '4374-8517', type: 'key', timestamp: 0, hash: 'e2a6bb19646bba5a8c8a5309143b6cd6997fd203abeb54920d2c406487f8b3cb' },
    { range: '9050-18844', type: 'delta', timestamp: 33_333, hash: 'c069af7bae1d86e36c93afa07e63db74453500fa25227930e5c43fc446b768f5' },
  ] as const
  const packets = await Promise.all(references.map(async ({ range, type, timestamp, hash }) => {
    const response = await page.request.get('/quality-media/mp4-av1-main-8bit-aac.mp4', { headers: { Range: `bytes=${range}` } })
    const packet = await response.body()
    if (response.status() !== 206 || createHash('sha256').update(packet).digest('hex') !== hash) {
      throw new Error(`AV1 reference packet ${range} missing or changed`)
    }
    return { type, timestamp, bytes: [...packet] }
  }))
  return page.evaluate(async samples => {
    let frames = 0
    const decoder = new VideoDecoder({
      output(frame) { if (frame.displayWidth === 320 && frame.displayHeight === 180) frames++; frame.close() },
      error() { /* A decoder error also rejects the outstanding flush. */ },
    })
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      decoder.configure({ codec: 'av01.0.00M.08', codedWidth: 320, codedHeight: 180 })
      for (const { type, timestamp, bytes } of samples) decoder.decode(new EncodedVideoChunk({ type, timestamp, data: new Uint8Array(bytes) }))
      await Promise.race([decoder.flush(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('AV1 reference decoder did not flush')), 15_000)
      })])
      return frames === samples.length
    } catch (cause) {
      if (cause instanceof DOMException && ['DataError', 'EncodingError', 'NotSupportedError'].includes(cause.name)) return false
      throw cause
    } finally {
      clearTimeout(timer)
      if (decoder.state !== 'closed') decoder.close()
    }
  }, packets)
}

/**
 * Whether the browser implements WebCodecs at all, as opposed to accepting a particular codec.
 *
 * The WASM fallback cases need this rather than a codec probe because
 * libvpx decodes into linear memory and then wraps the planes in a `VideoFrame`, and because that
 * fallback only ranks once a WebCodecs candidate has been built and rejected -- which is the thing
 * those cases assert; that covers the `wasm-vp8` mode here and both cases in
 * `packages/ui/tests/playwright/wasm-decoder.spec.ts`.
 */
export async function hasWebCodecs(page: Page): Promise<boolean> {
  if (page.url() === 'about:blank') await page.goto('/', { waitUntil: 'domcontentloaded' })
  return page.evaluate(() => typeof VideoDecoder !== 'undefined'
    && typeof AudioDecoder !== 'undefined'
    && typeof VideoFrame !== 'undefined')
}

/**
 * Whether the browser can actually render audio. A machine with no audio output device leaves an
 * `AudioContext` permanently `suspended`, and `resume()` there neither resolves nor rejects, so the
 * bounded race below is the only way to ask. The custom pipeline gates its video pump on the audio
 * clock, so on such a box no custom session with an audio track can ever reach `playing`.
 *
 * The bound stays short on purpose. On this workspace Firefox is bimodal about it: measured over one
 * session, `resume()` resolved within 1 ms in five consecutive launches and then failed to settle
 * inside 25 s in three consecutive launches, with nothing observable changing in between. Since the
 * failing mode never settles at all, a longer bound buys no accuracy and only costs the run time.
 *
 * Some WebKit ports have no `AudioContext` constructor at all -- not even the `webkit`-prefixed
 * one -- so the construction is inside the guard. It used to sit outside, and the resulting
 * `ReferenceError` escaped the evaluate and failed four cases instead of skipping them.
 */
export async function rendersAudio(page: Page): Promise<boolean> {
  if (page.url() === 'about:blank') await page.goto('/', { waitUntil: 'domcontentloaded' })
  return page.evaluate(async (timeoutMs) => {
    if (typeof AudioContext === 'undefined') return false
    let context: AudioContext
    try { context = new AudioContext() } catch { return false }
    try {
      await Promise.race([context.resume().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, timeoutMs))])
      return context.state === 'running'
    } catch { return false } finally { void context.close().catch(() => undefined) }
  }, AUDIO_PROBE_TIMEOUT_MS)
}
