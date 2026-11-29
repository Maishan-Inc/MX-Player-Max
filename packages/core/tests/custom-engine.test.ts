import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  AudioClockSnapshot,
  CapabilitySnapshot,
  CustomAudioStats,
  CustomVideoStats,
  DecodedVideoFrame,
  MediaCapabilityReport,
  PlaybackIntent,
  PlaybackSelection,
} from '@mx-player-max/types'
import { ErrorCodes } from '@mx-player-max/types'
import type { ManagedVideoRenderer, RendererEventHandler } from '@mx-player-max/renderers'
import type { CustomMediaPipeline, CustomMediaPipelineOptions } from '../src/index'
import { FakeDocument, FakeVideo } from './fake-video'
import { createMedia, createReport, createSnapshot, fakeFrame } from './custom-fakes'

const mocks = vi.hoisted(() => {
  const closeReader = vi.fn()
  const closeDemuxer = vi.fn()
  const createRangeLoader = vi.fn(() => ({ close: closeReader, read: vi.fn() }))
  let includeAudio = false
  const probeContainer = vi.fn(async () => {
    const media = createMedia(includeAudio)
    return { adapter: {}, metadata: { container: media.container, media, tracks: media.tracks, duration: media.duration, size: media.size, hasSeekIndex: true }, demuxer: { close: closeDemuxer } }
  })
  const detectCapabilities = vi.fn(async (): Promise<CapabilitySnapshot> => createSnapshot())
  const probeMediaCapabilities = vi.fn(async (): Promise<MediaCapabilityReport> => createReport())
  let backendKind: 'html-video' | 'webcodecs' = 'webcodecs'
  const createStrategyEngine = vi.fn(() => ({
    select: vi.fn((_media, intent: PlaybackIntent): PlaybackSelection => {
      const report = createReport()
      return {
        backend: backendKind === 'webcodecs'
          ? { id: 'webcodecs-custom', kind: 'webcodecs', videoCodec: 'vp8', audioCodec: 'opus', renderer: 'canvas2d', score: 120, reasons: [], requires: ['VideoDecoder'] }
          : { id: 'native-html-video', kind: 'html-video', videoCodec: 'vp8', audioCodec: 'opus', renderer: 'native', score: 100, reasons: [], requires: ['HTMLVideoElement'] },
        intent,
        capabilities: createSnapshot(),
        mediaCapabilities: report,
      }
    }),
  }))
  return {
    closeReader, closeDemuxer, createRangeLoader, probeContainer, detectCapabilities, probeMediaCapabilities,
    createStrategyEngine,
    setBackend(value: 'html-video' | 'webcodecs') { backendKind = value },
    setAudio(value: boolean) { includeAudio = value },
  }
})

vi.mock('@mx-player-max/demux', () => ({ createRangeLoader: mocks.createRangeLoader, probeContainer: mocks.probeContainer }))
vi.mock('@mx-player-max/capabilities', () => ({
  createCapabilityContext: (snapshot: CapabilitySnapshot, media: MediaCapabilityReport) => ({ snapshot, media }),
  detectCapabilities: mocks.detectCapabilities,
  detectWasmCapabilities: async (snapshot: CapabilitySnapshot) => snapshot,
  probeMediaCapabilities: mocks.probeMediaCapabilities,
}))
vi.mock('@mx-player-max/platform', () => ({ createPlatformPolicy: () => ({ adjustScores: () => [] }) }))
vi.mock('@mx-player-max/strategy', () => ({ createStrategyEngine: mocks.createStrategyEngine }))

import { createMediaEngine } from '../src/index'

const stats: CustomVideoStats = {
  decodedFrames: 1, deliveredFrames: 0, droppedFrames: 0, droppedStaleFrames: 0,
  droppedPreSeekFrames: 0, queuedFrames: 1, decodeQueueSize: 0, bufferedDuration: 33_333, endOfStream: false,
}

const audioStats: CustomAudioStats = {
  decodedBlocks: 1, decodedFrames: 480, renderedFrames: 240, droppedStaleBlocks: 0,
  droppedPreSeekFrames: 0, underruns: 0, overflows: 0, decodeQueueSize: 0,
  bufferedFrames: 240, bufferedDuration: 5_000, inputSampleRate: 48_000,
  outputSampleRate: 48_000, channels: 2, pendingMessageBlocks: 1,
  transport: 'message-port', outputState: 'running', endOfStream: false,
}

const audioClock: AudioClockSnapshot = {
  source: 'audio-context', mediaTime: 5_000, contextTime: 1_000_000, renderedFrames: 240,
  sampleRate: 48_000, playbackRate: 1, running: true, underrun: false, epoch: 0,
}

function createFakeRenderer(): ManagedVideoRenderer {
  const renderer: ManagedVideoRenderer = {
    kind: 'canvas2d', state: 'ready',
    stats: {
      kind: 'canvas2d', state: 'ready', presentedFrames: 0, droppedFrames: 0, waitFrames: 0,
      invalidFrames: 0, fallbackCount: 0, width: 320, height: 180, devicePixelRatio: 1,
      colorMode: 'unknown', colorRange: 'unknown', hdrPreserved: false, hdrReason: 'hdr-not-confirmed', filter: 'none',
    },
    capabilities: {
      kind: 'canvas2d', available: true, filters: ['none', 'grayscale', 'brightness', 'contrast', 'saturate'],
      maxTextureDimension2d: 16_384, externalTexture: false, hdr: false, lossRecovery: false,
    },
    attach: vi.fn(async () => {}), render: vi.fn(), resize: vi.fn(), setFilter: vi.fn(), setTransform: vi.fn(),
    noteSchedule: vi.fn(), close: vi.fn(),
  }
  return renderer
}

class FakeCustomPipeline {
  readonly stats = stats
  get audioStats(): CustomAudioStats | null { return this.options.media.tracks.some((track) => track.kind === 'audio') ? audioStats : null }
  readonly audioClock = audioClock
  readonly close = vi.fn()
  readonly initialize = vi.fn(async () => { this.options.callbacks.onEvent({ type: 'ready' }) })
  readonly play = vi.fn(async () => { this.options.callbacks.onEvent({ type: 'playing' }) })
  readonly pause = vi.fn(() => { this.options.callbacks.onEvent({ type: 'paused' }) })
  readonly seek = vi.fn(async (_time: number) => {
    this.options.callbacks.onEvent({ type: 'seeking' })
    this.options.callbacks.onEvent({ type: 'seeked', resume: 'ready' })
  })
  readonly setPlaybackRate = vi.fn()
  readonly setVolume = vi.fn()
  readonly setMuted = vi.fn()
  readonly readVideoFrame = vi.fn(async (): Promise<DecodedVideoFrame | null> => {
    const frame = fakeFrame(0)
    return { frame: frame.frame, timestamp: 0, duration: 33_333, epoch: 0 }
  })

  constructor(readonly options: CustomMediaPipelineOptions) {}
}

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  mocks.setBackend('webcodecs')
  mocks.setAudio(false)
})

describe('MediaEngine custom video integration', () => {
  it.each([false, true])('discards a retained frame on renderer loss and respects pause during recovery (%s)', async (pauseDuringRecovery) => {
    const callbacks = new Map<number, FrameRequestCallback>()
    let id = 0
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callbacks.set(++id, callback); return id })
    vi.stubGlobal('cancelAnimationFrame', (key: number) => { callbacks.delete(key) })
    const output = createFakeRenderer(), stale = fakeFrame(100_000), fresh = fakeFrame(5_000)
    let notify!: RendererEventHandler
    const engine = createMediaEngine({
      createCustomPipeline: (options) => {
        const pipeline = new FakeCustomPipeline(options)
        pipeline.readVideoFrame.mockResolvedValueOnce({ frame: stale.frame, timestamp: 100_000, duration: 33_333, epoch: 0 })
          .mockResolvedValueOnce({ frame: fresh.frame, timestamp: 5_000, duration: 33_333, epoch: 0 })
        return pipeline as unknown as CustomMediaPipeline
      },
      createRenderer: (options) => { notify = options.onEvent!; return output },
    })
    const tick = async (): Promise<void> => {
      const entries = [...callbacks]
      if (!entries.length) throw new Error('Expected presentation callback')
      for (const [key, callback] of entries) { callbacks.delete(key); callback(0) }
      for (let micro = 0; micro < 6; micro++) await Promise.resolve()
    }
    try {
      await engine.load({ target: { tagName: 'CANVAS', style: {} } as unknown as HTMLElement,
        source: { kind: 'file', file: new Blob(['x']) as File }, intent: 'frame-access', autoplay: true })
      await tick()
      expect(output.render).not.toHaveBeenCalled()
      const scheduledBeforeLoss = callbacks.size
      notify({ type: 'state', kind: 'canvas2d', previous: 'ready', current: 'lost', reason: 'device-lost' })
      expect(stale.close).toHaveBeenCalledOnce()
      expect(callbacks.size).toBe(scheduledBeforeLoss - 1)
      if (pauseDuringRecovery) engine.pause()
      const otherCallbacks = callbacks.size
      notify({ type: 'state', kind: 'canvas2d', previous: 'rebuilding', current: 'ready', reason: 'device-rebuilt' })
      if (pauseDuringRecovery) {
        expect(callbacks.size).toBe(otherCallbacks)
        await engine.play()
      }
      await tick()
      expect(output.render).toHaveBeenCalledExactlyOnceWith(fresh.frame)
      expect(stale.close).toHaveBeenCalledOnce()
    } finally { engine.close() }
  })

  it('clears the playback buffering snapshot on audio recovery without a user play request', async () => {
    mocks.setAudio(true)
    let custom!: FakeCustomPipeline
    const engine = createMediaEngine({ createCustomPipeline: (options) => {
      custom = new FakeCustomPipeline(options)
      return custom as unknown as CustomMediaPipeline
    } })
    try {
      await engine.load({ target: new FakeVideo() as unknown as HTMLElement,
        source: { kind: 'file', file: new Blob(['x']) as File }, intent: 'frame-access', autoplay: true })
      custom.options.callbacks.onEvent({ type: 'buffering', bufferedAhead: 0 })
      expect(engine.playback).toMatchObject({ state: 'playing', paused: false, buffering: true })
      custom.options.callbacks.onEvent({ type: 'playing' })
      expect(engine.playback).toMatchObject({ state: 'playing', paused: false, buffering: false })
      expect(custom.play).toHaveBeenCalledOnce()
    } finally { engine.close() }
  })

  it('reports custom preview capability only when a provider is configured', async () => {
    const createCustomPipeline = (options: CustomMediaPipelineOptions): CustomMediaPipeline => (
      new FakeCustomPipeline(options) as unknown as CustomMediaPipeline
    )
    const withoutProvider = createMediaEngine({ createCustomPipeline })
    await withoutProvider.load({
      target: new FakeVideo() as unknown as HTMLElement,
      source: { kind: 'file', file: new Blob(['x']) as File },
      intent: 'frame-access',
    })
    expect(withoutProvider.playback.capabilities.preview).toBe(false)
    withoutProvider.close()

    const withProvider = createMediaEngine({ createCustomPipeline })
    await withProvider.load({
      target: new FakeVideo() as unknown as HTMLElement,
      source: { kind: 'file', file: new Blob(['x']) as File },
      intent: 'frame-access',
      preview: {
        provider: async (request) => ({
          blob: new Blob(['preview'], { type: 'image/webp' }),
          time: request.time,
          width: request.width,
          height: request.height,
        }),
      },
    })
    expect(withProvider.playback.capabilities.preview).toBe(true)
    await expect(withProvider.requestPreview({ time: 0 })).resolves.toMatchObject({
      width: 160,
      height: 90,
    })
    withProvider.close()
  })

  it.each<PlaybackIntent>(['frame-access', 'filters', 'editing', 'ai-enhance'])('initializes WebCodecs for %s intent', async (intent) => {
    let custom!: FakeCustomPipeline
    const engine = createMediaEngine({ createCustomPipeline: (options) => {
      custom = new FakeCustomPipeline(options)
      return custom as unknown as CustomMediaPipeline
    } })
    const backendchange = vi.fn()
    engine.on('backendchange', backendchange)
    await engine.load({ target: new FakeVideo() as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File }, intent })
    expect(engine.state).toBe('ready')
    expect(engine.selection?.backend.kind).toBe('webcodecs')
    expect(engine.nativeFeatures).toBeNull()
    expect(engine.nativeStats).toBeNull()
    expect(engine.customVideoStats).toEqual(stats)
    expect(custom.initialize).toHaveBeenCalledOnce()
    expect(backendchange).toHaveBeenCalledOnce()
    engine.close()
  })

  it('proxies frame reads and custom controls without creating audio or renderer state', async () => {
    let custom!: FakeCustomPipeline
    const engine = createMediaEngine({ createCustomPipeline: (options) => {
      custom = new FakeCustomPipeline(options)
      return custom as unknown as CustomMediaPipeline
    } })
    await engine.load({ target: new FakeVideo() as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File }, intent: 'frame-access', autoplay: true })
    const frame = await engine.readVideoFrame()
    engine.pause()
    await engine.seek(100)
    engine.setPlaybackRate(2)
    engine.setVolume(0.5)
    engine.setMuted(true)
    expect(custom.play).toHaveBeenCalledOnce()
    expect(custom.pause).toHaveBeenCalledOnce()
    expect(custom.seek).toHaveBeenCalledWith(100)
    expect(frame?.timestamp).toBe(0)
    frame?.frame.close()
    await expect(engine.requestFullscreen()).rejects.toMatchObject({ code: ErrorCodes.NATIVE_FULLSCREEN_UNSUPPORTED })
    await expect(engine.requestPictureInPicture()).rejects.toMatchObject({ code: ErrorCodes.NATIVE_PIP_UNSUPPORTED })
    engine.close()
  })

  it('exposes custom audio statistics, clock and safe event payloads', async () => {
    mocks.setAudio(true)
    let custom!: FakeCustomPipeline
    const engine = createMediaEngine({ createCustomPipeline: (options) => {
      custom = new FakeCustomPipeline(options)
      return custom as unknown as CustomMediaPipeline
    } })
    const state = vi.fn()
    const underrun = vi.fn()
    const clock = vi.fn()
    engine.on('audiostatechange', state)
    engine.on('audiounderrun', underrun)
    engine.on('clockupdate', clock)
    await engine.load({ target: new FakeVideo() as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File }, intent: 'frame-access' })
    expect(engine.customAudioStats).toEqual(audioStats)
    expect(engine.audioClock).toEqual(audioClock)
    custom.options.callbacks.onEvent({ type: 'audiostatechange', stats: audioStats })
    custom.options.callbacks.onEvent({ type: 'audiounderrun', stats: { ...audioStats, underruns: 1 } })
    custom.options.callbacks.onEvent({ type: 'clockupdate', clock: audioClock })
    expect(state).toHaveBeenCalledWith({ state: 'running', stats: audioStats })
    expect(underrun).toHaveBeenCalledWith({ count: 1, bufferedDuration: 5_000 })
    expect(clock).toHaveBeenCalledWith({ clock: audioClock })
    engine.close()
  })

  it('rejects a concrete audio track when its AudioDecoder capability is unavailable', async () => {
    mocks.setAudio(true)
    const snapshot = createSnapshot()
    snapshot.webCodecsAudio = false
    mocks.detectCapabilities.mockResolvedValueOnce(snapshot)
    const createCustomPipeline = vi.fn()
    const engine = createMediaEngine({ createCustomPipeline })
    await expect(engine.load({ target: new FakeVideo() as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File }, intent: 'frame-access' }))
      .rejects.toMatchObject({
        code: ErrorCodes.STRATEGY_ALL_CANDIDATES_FAILED,
        failures: [{ candidateId: 'webcodecs-custom', errorCode: ErrorCodes.CUSTOM_AUDIO_BACKEND_UNAVAILABLE }],
      })
    expect(createCustomPipeline).not.toHaveBeenCalled()
    engine.close()
  })

  it('keeps the initialized custom pipeline ready when AudioContext resume is autoplay-blocked', async () => {
    let custom!: FakeCustomPipeline
    const blocked = { code: ErrorCodes.AUDIO_AUTOPLAY_BLOCKED, message: 'AudioContext resume was blocked', recoverable: true, cause: new Error('private') }
    const engine = createMediaEngine({ createCustomPipeline: (options) => {
      custom = new FakeCustomPipeline(options)
      custom.play.mockRejectedValueOnce(blocked)
      return custom as unknown as CustomMediaPipeline
    } })
    const error = vi.fn()
    engine.on('error', error)
    await expect(engine.load({ target: new FakeVideo() as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File }, intent: 'frame-access', autoplay: true }))
      .rejects.toMatchObject({ code: ErrorCodes.AUDIO_AUTOPLAY_BLOCKED })
    expect(engine.state).toBe('ready')
    expect(custom.close).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledWith({ error: { code: blocked.code, message: blocked.message, recoverable: true } })
    engine.close()
  })

  it('redacts URLs, paths and raw platform causes from public error events', async () => {
    let custom!: FakeCustomPipeline
    const internal = {
      code: ErrorCodes.WEBCODECS_DECODE_FAILED,
      message: 'Video decode failed',
      recoverable: false,
      cause: new Error('https://media.example/video.webm?token=secret C:\\Users\\private\\video.webm'),
    }
    const engine = createMediaEngine({ createCustomPipeline: (options) => {
      custom = new FakeCustomPipeline(options)
      return custom as unknown as CustomMediaPipeline
    } })
    const error = vi.fn()
    engine.on('error', error)
    await engine.load({ target: new FakeVideo() as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File }, intent: 'frame-access' })

    custom.options.callbacks.onEvent({ type: 'error', error: internal })

    expect(error).toHaveBeenCalledWith({ error: { code: internal.code, message: internal.message, recoverable: false } })
    expect(JSON.stringify(error.mock.calls)).not.toContain('token=secret')
    expect(JSON.stringify(error.mock.calls)).not.toContain('C:\\\\Users')
    engine.close()
  })

  it('removes only the unused engine-owned video when custom is selected', async () => {
    const document = new FakeDocument()
    const retained = { marker: 'caller-child' }
    const children: unknown[] = [retained]
    const removeChild = vi.fn((node: unknown) => {
      const index = children.indexOf(node)
      if (index >= 0) children.splice(index, 1)
    })
    const container = {
      ownerDocument: document,
      tagName: 'DIV',
      appendChild(node: unknown) {
        children.push(node)
        ;(node as { parentNode?: unknown }).parentNode = { removeChild }
        return node
      },
    }
    const engine = createMediaEngine({ createCustomPipeline: (options) => new FakeCustomPipeline(options) as unknown as CustomMediaPipeline })
    await engine.load({ target: container as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File }, intent: 'frame-access' })
    expect(children).toEqual([retained])
    expect(removeChild).toHaveBeenCalledOnce()
    engine.close()
  })

  it('reuses a caller canvas for the custom renderer', async () => {
    const canvas = { tagName: 'CANVAS', width: 320, height: 180, clientWidth: 320, clientHeight: 180, style: {}, getContext: vi.fn() }
    const renderer = createFakeRenderer()
    const engine = createMediaEngine({
      createCustomPipeline: (options) => new FakeCustomPipeline(options) as unknown as CustomMediaPipeline,
      createRenderer: () => renderer,
    })
    await engine.load({ target: canvas as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File }, intent: 'frame-access' })
    expect(renderer.attach).toHaveBeenCalledWith(canvas)
    expect(engine.rendererKind).toBe('canvas2d')
    engine.close()
    expect(renderer.close).toHaveBeenCalledOnce()
  })

  it('adds and removes only its owned canvas in a container', async () => {
    const retained = { marker: 'caller-child' }
    const children: unknown[] = [retained]
    const removeChild = vi.fn((node: unknown) => {
      const index = children.indexOf(node)
      if (index >= 0) children.splice(index, 1)
    })
    const document = {
      createElement(tag: string): object {
        return tag === 'canvas'
          ? { tagName: 'CANVAS', ownerDocument: document, parentNode: null, width: 320, height: 180, clientWidth: 320, clientHeight: 180, style: {}, getContext: vi.fn() }
          : { tagName: 'VIDEO', ownerDocument: document, parentNode: null, appendChild: vi.fn() }
      },
    }
    const container = {
      ownerDocument: document, tagName: 'DIV',
      appendChild(node: object) {
        children.push(node)
        ;(node as { parentNode: unknown }).parentNode = { removeChild }
        return node
      },
    }
    const renderer = createFakeRenderer()
    const engine = createMediaEngine({
      createCustomPipeline: (options) => new FakeCustomPipeline(options) as unknown as CustomMediaPipeline,
      createRenderer: () => renderer,
    })
    await engine.load({ target: container as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File }, intent: 'frame-access' })
    expect(children[0]).toBe(retained)
    expect(children).toHaveLength(2)
    expect((children[1] as { tagName: string }).tagName).toBe('CANVAS')
    expect((children[1] as { style: Record<string, string> }).style).toMatchObject({ display: 'block', width: '100%', height: '100%' })
    engine.close()
    expect(children).toEqual([retained])
  })

  it('restores a caller video after custom canvas teardown', async () => {
    const document = {
      createElement: vi.fn(() => ({ tagName: 'CANVAS', ownerDocument: document, parentNode: null, width: 320, height: 180, clientWidth: 320, clientHeight: 180, style: {}, getContext: vi.fn() })),
    }
    const video = new FakeVideo()
    video.ownerDocument = document as unknown as FakeDocument
    const children: unknown[] = [video]
    const parent = {
      replaceChild(next: object, previous: object): object {
        const index = children.indexOf(previous)
        if (index >= 0) children[index] = next
        ;(next as { parentNode: unknown }).parentNode = parent
        return previous
      },
      removeChild(node: unknown): void {
        const index = children.indexOf(node)
        if (index >= 0) children.splice(index, 1)
      },
    }
    video.parentNode = parent
    const renderer = createFakeRenderer()
    const engine = createMediaEngine({
      createCustomPipeline: (options) => new FakeCustomPipeline(options) as unknown as CustomMediaPipeline,
      createRenderer: () => renderer,
    })
    await engine.load({ target: video as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File }, intent: 'frame-access' })
    expect((children[0] as { tagName: string }).tagName).toBe('CANVAS')
    engine.close()
    expect(children).toEqual([video])
  })

  it('does not claim full playback when normal or low-power selects WebCodecs', async () => {
    const createCustomPipeline = vi.fn()
    for (const intent of ['normal', 'low-power'] as const) {
      const engine = createMediaEngine({ createCustomPipeline })
      await expect(engine.load({ target: new FakeVideo() as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File }, intent })).rejects.toMatchObject({
        code: ErrorCodes.STRATEGY_ALL_CANDIDATES_FAILED,
        failures: [{ candidateId: 'webcodecs-custom', errorCode: ErrorCodes.CUSTOM_BACKEND_UNAVAILABLE }],
      })
      expect(createCustomPipeline).not.toHaveBeenCalled()
      engine.close()
    }
  })

  it('keeps custom HTTP headers inside the Phase 2 Range path', async () => {
    const engine = createMediaEngine({ createCustomPipeline: (options) => new FakeCustomPipeline(options) as unknown as CustomMediaPipeline })
    const source = { kind: 'url' as const, url: 'https://media.example.test/object', headers: { Authorization: 'private' } }
    await engine.load({ target: new FakeVideo() as unknown as HTMLElement, source, intent: 'frame-access' })
    expect(mocks.createRangeLoader).toHaveBeenCalledWith(source)
    engine.close()
  })

  it('keeps the Phase 3 native path and rejects native frame access explicitly', async () => {
    mocks.setBackend('html-video')
    const report = createReport()
    report.native.playable = 'supported'
    report.native.video = { status: 'supported', reasons: [], contentType: 'video/webm; codecs="vp8, opus"', canPlayType: 'probably' }
    report.native.audio = { ...report.native.video }
    mocks.probeMediaCapabilities.mockResolvedValueOnce(report)
    const video = new FakeVideo()
    const engine = createMediaEngine()
    await engine.load({ target: video as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['x']) as File } })
    expect(engine.nativeFeatures).not.toBeNull()
    expect(engine.customVideoStats).toBeNull()
    await expect(engine.readVideoFrame()).rejects.toMatchObject({ code: ErrorCodes.CUSTOM_FRAME_ACCESS_UNAVAILABLE })
    engine.close()
  })

  it('reports a native to WebCodecs backend change on source replacement', async () => {
    mocks.setBackend('html-video')
    const nativeReport = createReport()
    nativeReport.native.playable = 'supported'
    nativeReport.native.video = { status: 'supported', reasons: [], contentType: 'video/webm; codecs="vp8, opus"', canPlayType: 'probably' }
    nativeReport.native.audio = { ...nativeReport.native.video }
    mocks.probeMediaCapabilities.mockResolvedValueOnce(nativeReport)
    const engine = createMediaEngine({ createCustomPipeline: (options) => new FakeCustomPipeline(options) as unknown as CustomMediaPipeline })
    const changes: Array<{ previous: string | null; current: string }> = []
    engine.on('backendchange', ({ previous, current }) => changes.push({ previous: previous?.kind ?? null, current: current.kind }))
    await engine.load({ target: new FakeVideo() as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['one']) as File } })
    mocks.setBackend('webcodecs')
    await engine.load({ target: new FakeVideo() as unknown as HTMLElement, source: { kind: 'file', file: new Blob(['two']) as File }, intent: 'frame-access' })
    expect(changes).toEqual([
      { previous: null, current: 'html-video' },
      { previous: 'html-video', current: 'webcodecs' },
    ])
    engine.close()
  })

  it('closes the old custom pipeline on source replacement and emits no events after close', async () => {
    const created: FakeCustomPipeline[] = []
    const engine = createMediaEngine({ createCustomPipeline: (options) => {
      const value = new FakeCustomPipeline(options)
      created.push(value)
      return value as unknown as CustomMediaPipeline
    } })
    const statechange = vi.fn()
    engine.on('statechange', statechange)
    const loadOptions = { target: new FakeVideo() as unknown as HTMLElement, source: { kind: 'file' as const, file: new Blob(['x']) as File }, intent: 'frame-access' as const }
    await engine.load(loadOptions)
    await engine.load(loadOptions)
    expect(created[0]?.close).toHaveBeenCalledOnce()
    engine.close()
    const calls = statechange.mock.calls.length
    created[1]?.options.callbacks.onEvent({ type: 'playing' })
    expect(statechange).toHaveBeenCalledTimes(calls)
    expect(created[1]?.close).toHaveBeenCalledOnce()
  })
})
