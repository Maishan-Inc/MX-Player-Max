import { createMediaEngine } from '@mx-player-max/core'
import { MXPlayer } from '@mx-player-max/sdk'
import { createDav1dAv1Registration } from '@mx-player-max/decoder-wasm-dav1d'
import type { MediaEngine, MXPlayerOptions } from '@mx-player-max/types'

export interface Av1SdkRequest {
  readonly container: 'mp4' | 'webm' | 'odd'
  readonly audio: boolean
  readonly backend: 'native' | 'webcodecs' | 'fallback' | 'production-gate'
  readonly continuous?: boolean
}

declare global {
  interface Window { __av1SdkAcceptance: { run(request: Av1SdkRequest): Promise<unknown> } }
}

window.__av1SdkAcceptance = { run }

async function run(request: Av1SdkRequest): Promise<unknown> {
  const fixture = request.continuous ? '/fixture/av1-continuous.webm' : `/fixture/av1-${request.container}${request.audio ? '-audio' : ''}.${request.container === 'mp4' ? 'mp4' : 'webm'}`
  const response = await fetch(fixture)
  if (!response.ok) throw new Error(`AV1 fixture HTTP ${response.status}`)
  const bytes = await response.arrayBuffer()
  const fixtureSha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('')
  const originalDecoder = globalThis.VideoDecoder
  let failedConfigurations = 0
  if (request.backend === 'fallback' || request.backend === 'production-gate') {
    // The inherited real isConfigSupported still probes this codec. Only initialization fails.
    globalThis.VideoDecoder = class extends originalDecoder {
      override configure(_config: VideoDecoderConfig): void {
        failedConfigurations++
        throw new DOMException('Internal AV1 candidate initialization fault', 'NotSupportedError')
      }
    }
  }
  const target = document.createElement('div')
  target.style.cssText = 'width:641px;height:359px'
  document.body.append(target)
  const registration = createDav1dAv1Registration({
    transportFactory: () => new Worker(new URL('./worker-entry.ts', import.meta.url), { type: 'module', name: 'mxp-internal-av1-sdk' }),
  })
  const options: MXPlayerOptions = {
    target,
    source: { kind: 'file', file: new File([bytes], fixture, { type: request.container === 'mp4' ? 'video/mp4' : 'video/webm' }) },
    intent: request.backend === 'native' ? 'normal' : 'frame-access',
    wasmBaseUrl: new URL('/wasm/', location.href).href,
    wasmVideoDecoders: [registration],
    customVideo: { renderer: 'canvas2d' },
  }
  const sdk = request.backend === 'fallback' ? null : new MXPlayer(options)
  const engine: MediaEngine = sdk?.engine ?? createMediaEngine({ wasmReviewGate: value => value.review === 'restricted' })
  const errors: string[] = [], frames: { timestamp: number; epoch: number }[] = [], epochs: number[] = []
  engine.on('error', event => errors.push(event.error.code))
  engine.on('videopresentation', event => { frames.push({ timestamp: event.sample.timestamp, epoch: event.sample.epoch }) })
  try {
    let loadError: string | null = null
    try { await (sdk?.ready ?? engine.load(options)) } catch (cause) {
      loadError = typeof cause === 'object' && cause !== null && 'code' in cause ? String(cause.code) : String(cause)
    } finally { globalThis.VideoDecoder = originalDecoder }
    if (request.backend === 'production-gate') return {
      request, fixtureSha256, review: registration.review, loadError, failedConfigurations,
      trace: engine.decisionTrace, selection: engine.selection, errors,
    }
    if (loadError) return { request, fixtureSha256, review: registration.review, loadError, failedConfigurations, trace: engine.decisionTrace, errors }
    let output: unknown = null
    if (request.backend !== 'native') {
      const reading = engine.readVideoFrame()
      await engine.play()
      const decoded = await reading
      engine.pause()
      if (!decoded) throw new Error('AV1 SDK produced no frame')
      try {
        const copy = new Uint8Array(decoded.frame.allocationSize())
        const layout = await decoded.frame.copyTo(copy)
        output = { format: decoded.frame.format, codedWidth: decoded.frame.codedWidth, codedHeight: decoded.frame.codedHeight,
          visible: decoded.frame.visibleRect?.toJSON(), timestamp: decoded.timestamp, epoch: decoded.epoch,
          layout, bytes: copy.byteLength, nonzeroBytes: copy.reduce((count, value) => count + Number(value !== 0), 0),
          sha256: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', copy)), value => value.toString(16).padStart(2, '0')).join('') }
      } finally { decoded.frame.close() }
    }
    for (const time of [100_000, 500_000, 200_000]) {
      await engine.seek(time)
      epochs.push(engine.audioClock?.epoch ?? engine.playback.sessionEpoch)
    }
    await engine.seek(0)
    const startedFrames = frames.length, startedPcm = engine.customAudioStats?.renderedFrames ?? 0, startedAt = performance.now()
    await engine.play()
    await waitFor(() => request.backend === 'native' ? (engine.playback.currentTime ?? 0) > 100_000 : frames.length >= 2, 15_000)
    const canvas = target.querySelector('canvas')
    const pixels = canvas?.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data
    const nonBlackCanvasPixels = pixels ? Array.from({ length: pixels.length / 4 }, (_, index) => Number((pixels[index * 4] ?? 0) + (pixels[index * 4 + 1] ?? 0) + (pixels[index * 4 + 2] ?? 0) > 9)).reduce((total, value) => total + value, 0) : null
    const snapshots: unknown[] = []
    let sampledAt = startedAt
    await waitFor(() => {
      if (request.continuous && performance.now() - sampledAt >= 1000) {
        sampledAt = performance.now()
        snapshots.push({ wallMs: sampledAt - startedAt, frames: frames.length - startedFrames, video: engine.customVideoStats, audio: engine.customAudioStats, clock: engine.audioClock, renderer: engine.rendererStats })
      }
      return engine.state === 'ended'
    }, request.continuous ? 50_000 : 20_000)
    const seconds = (performance.now() - startedAt) / 1000
    const submittedFps = (frames.length - startedFrames) / seconds
    const audioStats = engine.customAudioStats
    const pcmRealtimeRate = audioStats?.outputSampleRate ? (audioStats.renderedFrames - startedPcm) / audioStats.outputSampleRate / seconds : null
    const result = { request, fixtureSha256, review: registration.review, failedConfigurations, loadError,
      media: engine.media, selection: engine.selection, trace: engine.decisionTrace, output, epochs,
      frames, nonBlackCanvasPixels, canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
      video: engine.customVideoStats, renderer: engine.rendererStats, audio: engine.customAudioStats, clock: engine.audioClock,
      state: engine.state, errors, continuous: { seconds, submittedFps, pcmRealtimeRate, snapshots } }
    await engine.load({ ...options, source: { kind: 'file', file: new File([bytes], 'av1-replacement.webm') } })
    const replacement = { epoch: engine.playback.sessionEpoch, state: engine.state, track: engine.media?.tracks[0], selection: engine.selection?.backend.kind }
    return { ...result, replacement }
  } finally {
    globalThis.VideoDecoder = originalDecoder
    engine.close()
    target.remove()
  }
}

async function waitFor(predicate: () => boolean, timeoutMs: number): Promise<void> {
  const deadline = performance.now() + timeoutMs
  while (!predicate()) {
    if (performance.now() > deadline) throw new Error('AV1 SDK acceptance timed out')
    await new Promise<void>(resolve => setTimeout(resolve, 15))
  }
}
