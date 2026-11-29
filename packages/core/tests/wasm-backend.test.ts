import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  AudioClockSnapshot,
  CapabilityContext,
  CapabilitySnapshot,
  CustomAudioStats,
  CustomVideoStats,
  DecodedVideoFrame,
  MediaCapabilityReport,
  MediaDescriptor,
  PlaybackSelection,
  StrategyEvaluation,
  WasmVideoDecoderRegistration,
  WasmVideoDecoderFactoryContext,
} from '@mx-player-max/types'
import type { VideoDecoderAdapterCallbacks, VideoDecoderAdapterLike } from '@mx-player-max/decoder-worker'
import { ErrorCodes } from '@mx-player-max/types'
import type { CustomMediaPipeline, CustomMediaPipelineOptions } from '../src/index'
import { FakeVideo } from './fake-video'

const mocks = vi.hoisted(() => {
  const media: MediaDescriptor = {
    container: 'webm', duration: 1_000_000, size: 100, mimeType: 'video/webm',
    tracks: [{ id: 1, kind: 'video', codecId: 'V_VP8', codec: 'vp8', width: 640, height: 360, frameRate: 30 }],
  }
  const snapshot: CapabilitySnapshot = {
    schemaVersion: 1, sdkVersion: 'test', browser: 'unknown', browserVersion: null, platform: 'unknown',
    crossOriginIsolated: false, sharedArrayBuffer: false, wasmSimd: false, wasmThreads: false,
    htmlVideo: false, mediaCapabilities: true, webCodecsVideo: true, webCodecsAudio: false,
    webGpu: false, webGl2: false, canvas2d: true, workerMediaSource: false,
    webGpuFeatures: { available: false, float32Filterable: false, shaderF16: false, maxComputeWorkgroupStorageSize: 0, maxTextureDimension2d: 0, maxBufferSize: 0, importExternalTexture: false, adapterVendor: null, adapterArchitecture: null, isFallbackAdapter: false },
    quirks: [],
  }
  const report: MediaCapabilityReport = {
    schemaVersion: 1,
    query: { container: 'webm', mimeType: 'video/webm', video: { codec: 'vp8', codedWidth: 640, codedHeight: 360, framerate: 30 }, audio: null },
    native: {
      video: { status: 'unsupported', reasons: [], contentType: null, canPlayType: '' },
      audio: { status: 'unknown', reasons: ['track-absent'], contentType: null, canPlayType: '' },
      playable: 'unsupported', reasons: [],
    },
    webCodecs: {
      video: { status: 'supported', reasons: [], configPresent: true },
      audio: { status: 'unknown', reasons: ['track-absent'], configPresent: false },
      playable: 'supported', reasons: [],
    },
  }
  const webCodecs = { id: 'webcodecs-custom', kind: 'webcodecs', videoCodec: 'vp8', audioCodec: null, renderer: 'canvas2d', score: 90, reasons: ['custom'], requires: ['VideoDecoder'] } as const
  const wasm = { id: 'wasm-custom', kind: 'wasm', videoCodec: 'vp8', audioCodec: null, renderer: 'canvas2d', score: 80, reasons: ['declared-wasm-decoder'], requires: ['declared-wasm-decoder'] } as const
  const contexts: CapabilityContext[] = []
  return {
    media,
    snapshot,
    report,
    webCodecs,
    wasm,
    contexts,
    createPlugin: vi.fn(),
    createWorker: vi.fn(),
    createRangeLoader: vi.fn(() => ({ close: vi.fn(), read: vi.fn() })),
    probeContainer: vi.fn(async () => ({
      adapter: {},
      metadata: { container: media.container, media, tracks: media.tracks, duration: media.duration, size: media.size, hasSeekIndex: true },
      demuxer: { close: vi.fn() },
    })),
    detectCapabilities: vi.fn(async () => snapshot),
    probeMediaCapabilities: vi.fn(async () => report),
  }
})

vi.mock('@mx-player-max/demux', () => ({ createRangeLoader: mocks.createRangeLoader, probeContainer: mocks.probeContainer }))
vi.mock('@mx-player-max/capabilities', () => ({
  createCapabilityContext: (snapshot: CapabilitySnapshot, media: MediaCapabilityReport, wasmDecoders?: CapabilityContext['wasmDecoders']): CapabilityContext => {
    const context = { snapshot, media, ...(wasmDecoders === undefined ? {} : { wasmDecoders }) }
    mocks.contexts.push(context)
    return context
  },
  detectCapabilities: mocks.detectCapabilities,
  detectWasmCapabilities: async (snapshot: CapabilitySnapshot) => snapshot,
  probeMediaCapabilities: mocks.probeMediaCapabilities,
}))
vi.mock('@mx-player-max/platform', () => ({ createPlatformPolicy: () => ({ adjustScores: () => [] }) }))
vi.mock('@mx-player-max/strategy', () => ({
  createStrategyEngine: () => ({
    evaluate(_media: MediaDescriptor, intent: PlaybackSelection['intent'], context: CapabilityContext): StrategyEvaluation {
      const videoCodec = context.media.query.video?.codec ?? null
      const audioCodec = context.media.query.audio?.codec ?? null
      const webCodecs = { ...mocks.webCodecs, videoCodec, audioCodec }
      const wasm = { ...mocks.wasm, videoCodec, audioCodec, ...(audioCodec !== null ? { audioBackend: 'webcodecs' as const } : {}) }
      const rankedCandidates = context.wasmDecoders?.length ? [webCodecs, wasm] : [webCodecs]
      return {
        baseCandidates: rankedCandidates,
        adjustments: [],
        rankedCandidates,
        selection: { backend: mocks.webCodecs, intent, capabilities: context.snapshot, mediaCapabilities: context.media },
      }
    },
  }),
}))
vi.mock('@mx-player-max/decoder-wasm-vpx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mx-player-max/decoder-wasm-vpx')>()
  class FakeWorkerDecoder implements VideoDecoderAdapterLike {
    readonly decodeQueueSize = 0
    readonly configure = vi.fn(async () => undefined)
    readonly decode = vi.fn()
    readonly flush = vi.fn(async () => undefined)
    readonly reset = vi.fn(async () => undefined)
    readonly close = vi.fn()
    constructor(options: { callbacks: VideoDecoderAdapterCallbacks }) { mocks.createWorker(options) }
  }
  return {
    ...actual,
    createLibvpxVp8Plugin: (...args: Parameters<typeof actual.createLibvpxVp8Plugin>) => {
      mocks.createPlugin()
      return actual.createLibvpxVp8Plugin(...args)
    },
    WorkerLibvpxVp8DecoderAdapter: FakeWorkerDecoder,
    createLibvpxVp8Registration: () => ({ ...actual.createLibvpxVp8Registration(), create: (options: { callbacks: VideoDecoderAdapterCallbacks }) => new FakeWorkerDecoder(options) }),
  }
})

import { createMediaEngine } from '../src/index'
import { createLibvpxVp9Registration } from '@mx-player-max/decoder-wasm-vpx'

afterEach(() => {
  mocks.contexts.splice(0)
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  mocks.media.tracks = [{ id: 1, kind: 'video', codecId: 'V_VP8', codec: 'vp8', width: 640, height: 360, frameRate: 30 }]
  mocks.report.query.video = { codec: 'vp8', codedWidth: 640, codedHeight: 360, framerate: 30 }
  mocks.report.query.audio = null
  mocks.report.webCodecs.audio = { status: 'unknown', reasons: ['track-absent'], configPresent: false }
  mocks.snapshot.webCodecsAudio = false
})

describe('MediaEngine approved WASM backend', () => {
  it('does not select an explicitly supplied restricted VP9 factory in production', async () => {
    const registration = createLibvpxVp9Registration()
    mocks.media.tracks = [{ id: 1, kind: 'video', codecId: 'V_VP9', codec: 'vp09.00.21.08', width: 641, height: 359 }]
    mocks.report.query.video = { codec: 'vp09.00.21.08', codedWidth: 641, codedHeight: 359, framerate: 30 }
    const engine = createMediaEngine({ createCustomPipeline: options => new TestPipeline(true).attach(options) })
    try {
      await expect(engine.load({ ...loadOptions('https://assets.example.test/wasm/'), wasmVideoDecoders: [registration] })).rejects.toMatchObject({ code: ErrorCodes.STRATEGY_ALL_CANDIDATES_FAILED })
      expect(mocks.contexts[0]?.wasmDecoders).toEqual([])
      expect(mocks.createWorker).not.toHaveBeenCalled()
    } finally { engine.close() }
  })

  it.each([['vp09.00.21.08', '0', 8, false], ['vp09.02.21.10', '2', 10, true]] as const)('atomically uses the public %s factory with real metadata and mixed audio=%s in internal acceptance', async (codec, profile, bitDepth, audio) => {
    const base = createLibvpxVp9Registration()
    const create = vi.fn((_context: WasmVideoDecoderFactoryContext) => ({ decodeQueueSize: 0, configure: vi.fn(async () => undefined), decode: vi.fn(), flush: vi.fn(async () => undefined), reset: vi.fn(async () => undefined), close: vi.fn() }))
    const registration: WasmVideoDecoderRegistration = { ...base, create }
    mocks.media.tracks = [{ id: 1, kind: 'video', codecId: 'V_VP9', codec, profile, bitDepth, width: 641, height: 359 }]
    mocks.report.query.video = { codec, codedWidth: 641, codedHeight: 359, framerate: 30 }
    if (audio) {
      mocks.media.tracks.push({ id: 2, kind: 'audio', codecId: 'A_OPUS', codec: 'opus', sampleRate: 48_000, channels: 2 })
      mocks.report.query.audio = { codec: 'opus', sampleRate: 48_000, numberOfChannels: 2 }
      mocks.report.webCodecs.audio = { status: 'supported', reasons: ['actual-probe'], configPresent: true }
      mocks.snapshot.webCodecsAudio = true
    }
    const order: string[] = [], pipelines: TestPipeline[] = [], errors = vi.fn(), changes = vi.fn()
    const engine = createMediaEngine({ wasmReviewGate: () => true, createCustomPipeline(options) {
      const pipeline = new TestPipeline(pipelines.length === 0, order)
      pipelines.push(pipeline)
      return pipeline.attach(options)
    } })
    engine.on('error', errors)
    engine.on('backendchange', changes)
    try {
      await engine.load({ ...loadOptions('https://assets.example.test/wasm/'), wasmVideoDecoders: [registration] })
      expect(order).toEqual(['initialize:webcodecs', 'close:webcodecs', 'initialize:wasm'])
      expect(create).toHaveBeenCalledOnce()
      expect(create.mock.calls[0]?.[0]).toMatchObject({ track: { codec, profile, bitDepth, width: 641, height: 359 } })
      expect(engine.selection?.backend).toMatchObject({ kind: 'wasm', videoCodec: codec, ...(audio ? { audioBackend: 'webcodecs' } : {}) })
      expect(registration.review).toBe('restricted')
      const previous = pipelines[0]
      expect(previous?.options.callbacks.isActive()).toBe(false)
      previous?.options.callbacks.onEvent({ type: 'error', error: { code: 'STALE_CANDIDATE', message: 'old', recoverable: false } })
      expect(errors).not.toHaveBeenCalled()
      expect(changes).toHaveBeenCalledOnce()
    } finally { engine.close() }
  })
  it('does not register a WASM declaration without an asset base URL', async () => {
    const pipeline = new TestPipeline()
    const engine = createMediaEngine({ createCustomPipeline: (options) => pipeline.attach(options) })

    await engine.load(loadOptions())

    expect(mocks.contexts[0]?.wasmDecoders).toBeUndefined()
    expect(mocks.createPlugin).not.toHaveBeenCalled()
    expect(mocks.createWorker).not.toHaveBeenCalled()
    expect(engine.selection?.backend.kind).toBe('webcodecs')
    engine.close()
  })

  it('does not create or fetch a WASM decoder when WebCodecs commits first', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const pipeline = new TestPipeline()
    const engine = createMediaEngine({ createCustomPipeline: (options) => pipeline.attach(options) })

    await engine.load(loadOptions('https://assets.example.test/wasm/'))

    expect(mocks.contexts[0]?.wasmDecoders).toEqual([
      expect.objectContaining({ codec: 'vp8', supportsVideo: true, supportsAudio: false }),
    ])
    expect(mocks.createWorker).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
    expect(engine.decisionTrace?.attempts).toEqual([
      { index: 0, candidateId: 'webcodecs-custom', kind: 'webcodecs', status: 'selected', errorCode: null },
    ])
    engine.close()
  })

  it('closes a failed WebCodecs scope before atomically committing WASM', async () => {
    const order: string[] = []
    const pipelines: TestPipeline[] = []
    const engine = createMediaEngine({
      createCustomPipeline(options) {
        const pipeline = new TestPipeline(pipelines.length === 0, order)
        pipelines.push(pipeline)
        return pipeline.attach(options)
      },
    })

    await engine.load(loadOptions('https://assets.example.test/wasm'))

    expect(order).toEqual(['initialize:webcodecs', 'close:webcodecs', 'initialize:wasm'])
    expect(pipelines[0]?.options.callbacks.isActive()).toBe(false)
    expect(pipelines[1]?.options.dependencies).toEqual(expect.objectContaining({
      decoderConfig: { codec: 'vp8', codedWidth: 640, codedHeight: 360 },
      decoderConfigSupported: true,
      createDecoder: expect.any(Function),
    }))
    expect(mocks.createWorker).toHaveBeenCalledOnce()
    expect(engine.selection?.backend.kind).toBe('wasm')
    expect(engine.decisionTrace).toMatchObject({
      status: 'selected',
      selectedCandidateId: 'wasm-custom',
      attempts: [
        { candidateId: 'webcodecs-custom', status: 'failed', errorCode: 'CUSTOM_OPERATION_FAILED' },
        { candidateId: 'wasm-custom', status: 'selected', errorCode: null },
      ],
    })
    engine.close()
    expect(pipelines[1]?.close).toHaveBeenCalledOnce()
  })
})

class TestPipeline {
  readonly stats: CustomVideoStats = {
    decodedFrames: 0, deliveredFrames: 0, droppedFrames: 0, droppedStaleFrames: 0,
    droppedPreSeekFrames: 0, queuedFrames: 0, decodeQueueSize: 0, bufferedDuration: 0, endOfStream: false,
  }
  readonly audioStats: CustomAudioStats | null = null
  readonly audioClock: AudioClockSnapshot = {
    source: 'media-wall-clock', mediaTime: 0, contextTime: 0, renderedFrames: 0,
    sampleRate: 0, playbackRate: 1, running: false, underrun: false, epoch: 0,
  }
  readonly volume = 1
  readonly muted = false
  readonly playbackRate = 1
  readonly epoch = 0
  readonly close = vi.fn(() => { this.order?.push(`close:${this.label()}`) })
  readonly play = vi.fn(async () => undefined)
  readonly pause = vi.fn()
  readonly seek = vi.fn(async () => undefined)
  readonly setPlaybackRate = vi.fn()
  readonly setVolume = vi.fn()
  readonly setMuted = vi.fn()
  readonly readVideoFrame = vi.fn(async (): Promise<DecodedVideoFrame | null> => null)
  options!: CustomMediaPipelineOptions

  constructor(readonly fail = false, readonly order?: string[]) {}

  attach(options: CustomMediaPipelineOptions): CustomMediaPipeline {
    this.options = options
    return this as unknown as CustomMediaPipeline
  }

  async initialize(): Promise<void> {
    this.order?.push(`initialize:${this.label()}`)
    if (this.fail) throw new Error('WebCodecs initialization failed')
    this.options.dependencies?.createDecoder?.({ onFrame: vi.fn(), onError: vi.fn(), onDequeue: vi.fn() })
    this.options.callbacks.onEvent({ type: 'ready' })
  }

  label(): string { return this.options.dependencies?.decoderConfig ? 'wasm' : 'webcodecs' }
}

function loadOptions(wasmBaseUrl?: string) {
  return {
    target: new FakeVideo() as unknown as HTMLElement,
    source: { kind: 'file' as const, file: new Blob(['media']) as File },
    intent: 'frame-access' as const,
    ...(wasmBaseUrl === undefined ? {} : { wasmBaseUrl }),
  }
}
