export type SourceDescriptor =
  | { kind: 'file'; file: File }
  | { kind: 'url'; url: string; headers?: Record<string, string> }

/** A half-open byte range `[start, endExclusive)` from the source start. */
export interface ByteRange {
  /** Inclusive byte offset. */
  start: number
  /** Exclusive byte offset. */
  endExclusive: number
}

/** Bytes and source validators returned by one exact range read. */
export interface RangeReadResult {
  data: Uint8Array
  /** Total source length in bytes, or null when the remote total is unknown. */
  sourceLength: number | null
  contentRange: string | null
  etag: string | null
}

/** Retry counts and delays. `maxRetries` excludes the initial attempt. */
export interface RetryPolicy {
  maxRetries: number
  /** Initial retry delay in milliseconds. */
  baseDelayMs: number
  /** Maximum retry delay in milliseconds. */
  maxDelayMs: number
}

/** Exact cache identity for a source generation and half-open byte range. */
export interface RangeCacheKey {
  sourceKey: string
  range: ByteRange
  etag: string | null
}

export interface RangeCache {
  get(key: RangeCacheKey): RangeReadResult | null
  set(key: RangeCacheKey, value: RangeReadResult): void
  deleteSource(sourceKey: string): void
  clear(): void
}

export interface RangeLoaderOptions {
  signal?: AbortSignal
  retry?: RetryPolicy
  cache?: RangeCache
}

export type TrackKind = 'video' | 'audio' | 'subtitle'

/** Normalized browser platform family used for diagnostics and scoring hints. */
export type OperatingSystem = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'unknown'

/** Result of validating one concrete media capability. */
export type CapabilitySupport = 'supported' | 'unsupported' | 'unknown'

/** Microsecond timestamps as integers. See docs/architecture/overview.md §5. */
export type Micros = number

export type PlaybackIntent = 'normal' | 'frame-access' | 'filters' | 'editing' | 'low-power' | 'ai-enhance'

export type NativeCrossOrigin = 'anonymous' | 'use-credentials' | null

export type NativePreload = 'none' | 'metadata' | 'auto'

export interface NativeMediaOptions {
  crossOrigin?: NativeCrossOrigin
  preload?: NativePreload
  playsInline?: boolean
  /** Metadata wait timeout in milliseconds. Defaults to 15,000 ms. */
  metadataTimeoutMs?: number
}

export interface NativeMediaFeatures {
  fullscreen: boolean
  pictureInPicture: boolean
  requestVideoFrameCallback: boolean
  fastSeek: boolean
}

export interface NativePlaybackStats {
  presentedFrames: number
  droppedFrames: number | null
  mediaTime: Micros | null
  lastCallbackTime: Micros | null
}

/** Bounded video-only decoding controls for the Phase 4 custom pipeline. */
export interface CustomVideoOptions {
  /** Maximum decoded frames owned by the pipeline, including decoder reservations. Defaults to 8. */
  maxDecodedFrames?: number
  /** Maximum number of chunks submitted to VideoDecoder. Defaults to 8. */
  maxDecodeQueueSize?: number
  /** Queue depth at or below which a paused decode pump may resume. Defaults to 3. */
  lowWaterMark?: number
  /** Maximum queued and reserved frame duration in integer microseconds. Defaults to 1,000,000. */
  maxBufferedDuration?: Micros
  /** Worker/configure/flush/seek operation timeout in milliseconds. Defaults to 10,000. */
  operationTimeoutMs?: number
  hardwareAcceleration?: 'no-preference' | 'prefer-hardware' | 'prefer-software'
  optimizeForLatency?: boolean
  /** Preferred presentation backend. `auto` tries WebGPU, WebGL2, then Canvas2D. */
  renderer?: VideoRendererPreference
  /** Crop, rotation, fit, and output-density controls applied by the renderer. */
  render?: VideoTransformOptions
  /** Fixed, bounded color filter applied by the renderer. */
  filter?: VideoFilterOptions
  /** Request HDR preservation. A renderer only reports success after end-to-end confirmation. */
  preserveHdr?: boolean
}

export type VideoRendererPreference = 'auto' | 'webgpu' | 'webgl2' | 'canvas2d'
export type CustomRendererKind = Exclude<RendererKind, 'native'>
export type VideoFilterKind = 'none' | 'grayscale' | 'brightness' | 'contrast' | 'saturate'
export type VideoRotation = 0 | 90 | 180 | 270
export type VideoFit = 'contain' | 'cover' | 'fill'

export interface VideoCropRect {
  x: number
  y: number
  width: number
  height: number
}

export interface VideoTransformOptions {
  crop?: VideoCropRect
  rotation?: VideoRotation
  fit?: VideoFit
  /** Override the output CSS width in pixels. Both output dimensions must be supplied together. */
  outputWidth?: number
  /** Override the output CSS height in pixels. Both output dimensions must be supplied together. */
  outputHeight?: number
  /** Override `window.devicePixelRatio`. Valid values are finite and greater than zero. */
  devicePixelRatio?: number
}

export type VideoFilterOptions =
  | { kind: 'none' }
  | { kind: 'grayscale'; amount?: number }
  | { kind: 'brightness'; amount?: number }
  | { kind: 'contrast'; amount?: number }
  | { kind: 'saturate'; amount?: number }

export type RendererState =
  | 'uninitialized'
  | 'initializing'
  | 'ready'
  | 'lost'
  | 'rebuilding'
  | 'fallback'
  | 'error'
  | 'closed'

export type RendererColorMode = 'sdr-bt709' | 'sdr-srgb' | 'hdr' | 'unknown'
export type RendererColorRange = 'full' | 'limited' | 'unknown'

export interface RendererCapabilities {
  kind: CustomRendererKind
  available: boolean
  filters: readonly VideoFilterKind[]
  maxTextureDimension2d: number
  externalTexture: boolean
  hdr: boolean
  lossRecovery: boolean
}

export interface RendererStats {
  kind: CustomRendererKind
  state: RendererState
  presentedFrames: number
  droppedFrames: number
  waitFrames: number
  invalidFrames: number
  fallbackCount: number
  width: number
  height: number
  devicePixelRatio: number
  colorMode: RendererColorMode
  colorRange: RendererColorRange
  hdrPreserved: boolean
  hdrReason: string | null
  filter: VideoFilterKind
}

/**
 * A decoded frame whose ownership has transferred to the caller.
 * The caller must invoke `frame.close()` exactly once.
 */
export interface DecodedVideoFrame {
  frame: VideoFrame
  timestamp: Micros
  duration: Micros | null
  epoch: number
}

/** GPU-resident rgba8unorm frame with top-left origin, within its texture bounds. */
export interface GpuVideoFrame {
  readonly texture: GPUTexture
  readonly width: number
  readonly height: number
  readonly timestamp: Micros
  readonly epoch?: number
  /** Submitted GPU work must complete before presentation or returning this texture. */
  readonly completion?: Promise<void>
  /** Return the texture to its bounded pool exactly once. */
  readonly release: () => void
}

export interface CustomVideoStats {
  decodedFrames: number
  deliveredFrames: number
  droppedFrames: number
  droppedStaleFrames: number
  droppedPreSeekFrames: number
  queuedFrames: number
  decodeQueueSize: number
  bufferedDuration: Micros
  endOfStream: boolean
}

export type AudioLatencyHint = 'interactive' | 'balanced' | 'playback' | number

/** Bounded custom-audio controls. All duration fields use integer microseconds. */
export interface CustomAudioOptions {
  /** Maximum compressed chunks submitted to AudioDecoder. Defaults to 16. */
  maxDecodeQueueSize?: number
  /** Maximum decoded PCM duration retained by the output path. Defaults to 2,000,000 us. */
  maxBufferedDuration?: Micros
  /** Decode/feed resumes at or below this buffered duration. Defaults to 500,000 us. */
  lowWaterMark?: Micros
  /** Output starts after this duration is buffered, or at EOS. Defaults to 150,000 us. */
  startBufferDuration?: Micros
  /** Maximum transferable PCM blocks awaiting MessagePort acknowledgement. Defaults to 8. */
  maxMessagePortPendingBlocks?: number
  /** AudioDecoder/AudioWorklet operation timeout. Defaults to 10,000 ms. */
  operationTimeoutMs?: number
  /** Forwarded to AudioContext. Numeric values are seconds. Defaults to `interactive`. */
  latencyHint?: AudioLatencyHint
  /** Optional AudioContext output sample rate. Valid range is 8,000-192,000 Hz. */
  outputSampleRate?: number
}

export type AudioOutputState =
  | 'uninitialized'
  | 'ready'
  | 'buffering'
  | 'running'
  | 'paused'
  | 'drained'
  | 'closed'

export type AudioTransportKind = 'shared-array-buffer' | 'message-port' | 'none'

export interface CustomAudioStats {
  decodedBlocks: number
  decodedFrames: number
  renderedFrames: number
  droppedStaleBlocks: number
  droppedPreSeekFrames: number
  underruns: number
  overflows: number
  decodeQueueSize: number
  bufferedFrames: number
  bufferedDuration: Micros
  inputSampleRate: number | null
  outputSampleRate: number | null
  channels: number | null
  pendingMessageBlocks: number
  transport: AudioTransportKind
  outputState: AudioOutputState
  endOfStream: boolean
}

export interface AudioClockSnapshot {
  source: 'audio-context' | 'wall-clock'
  mediaTime: Micros
  contextTime: Micros | null
  renderedFrames: number
  sampleRate: number | null
  playbackRate: number
  running: boolean
  underrun: boolean
  epoch: number
}

export type VideoFrameScheduleAction = 'wait' | 'present' | 'drop'

/** Custom renderer submission timing, not a measurement of physical display/audio output. */
export interface VideoPresentationSample {
  epoch: number
  timestamp: Micros
  mediaTime: Micros
  /** Video PTS minus the master clock at submission; positive means early. */
  driftMicros: Micros
  clockSource: AudioClockSnapshot['source']
}

export interface VideoFrameScheduleDecision {
  action: VideoFrameScheduleAction
  drift: Micros
  wait: Micros
}

/** 色彩原色。决定色域范围。 */
export type ColorPrimaries = 'bt709' | 'bt2020' | 'p3' | 'bt601' | 'unknown'

/**
 * 传输函数（EOTF）。SDR 与 HDR 的真正分界线。
 * pq 为绝对亮度映射（流媒体/蓝光），hlg 为相对亮度映射（广播，SDR 部分兼容）。
 */
export type TransferFunction = 'bt1886' | 'srgb' | 'pq' | 'hlg' | 'unknown'

/** 矩阵系数。nc = non-constant luminance，c = constant luminance。 */
export type MatrixCoefficients = 'bt709' | 'bt601' | 'bt2020nc' | 'bt2020c' | 'unknown'

export type HdrFormat = 'none' | 'hdr10' | 'hdr10plus' | 'hlg' | 'dolby-vision'

/**
 * Dolby Vision Profile。兼容性差别极大，必须显式区分：
 * - 5：单层 IPT-PQ-c2，忽略 RPU 会导致画面严重偏色（解码成功但结果错误）
 * - 7：双层 BL+EL+RPU，基础层 HDR10 兼容
 * - 8.1：单层，基础层即合规 HDR10，可安全降级
 */
export type DolbyVisionProfile = 4 | 5 | 7 | 8 | 9

/** ST 2086 母版显示元数据。色度坐标为 CIE 1931 xy，亮度单位 nits。 */
export interface MasteringDisplayMetadata {
  redPrimary?: readonly [number, number]
  greenPrimary?: readonly [number, number]
  bluePrimary?: readonly [number, number]
  whitePoint?: readonly [number, number]
  maxLuminance?: number
  minLuminance?: number
}

/** CTA-861.3 内容光度级别，单位 nits。 */
export interface ContentLightLevel {
  /** 最大内容光度级别 */
  maxCLL?: number
  /** 最大帧平均光度级别 */
  maxFALL?: number
}

/**
 * 结构化色彩描述。
 * HDR 需要位深、传输函数、色域三者同时成立；8-bit 无法承载 HDR（会产生色带）。
 */
export interface ColorInfo {
  bitDepth?: 8 | 10 | 12
  /** Chroma subsampling used by custom decoder output. */
  chroma?: '420' | '422' | '444'
  primaries?: ColorPrimaries
  transfer?: TransferFunction
  matrix?: MatrixCoefficients
  /** 全范围（0-255）或有限范围（16-235） */
  fullRange?: boolean
  hdrFormat?: HdrFormat
  /** 仅当 hdrFormat 为 dolby-vision 时有意义。Profile 5 需拒绝或警告。 */
  dolbyVisionProfile?: DolbyVisionProfile
  masteringDisplay?: MasteringDisplayMetadata
  contentLightLevel?: ContentLightLevel
}

/** 对象音频格式。本身不是 Codec，是承载在 carrier 码流中的元数据层。 */
export type AudioObjectFormat = 'none' | 'atmos' | 'dtsx'

/** 对象音频的载体 Codec。WebCodecs AudioDecoder 均不支持这些格式。 */
export type AudioObjectCarrier = 'ec-3' | 'truehd' | 'ac-4' | 'dts-hd'

/**
 * 对象音频描述。
 * 探测到并不代表能渲染——Web 平台无对象渲染器，也无 bitstream 透传 API，
 * 自定义管线下必然降混为 bedLayout 声道布局。
 */
export interface AudioObjectInfo {
  format?: AudioObjectFormat
  carrier?: AudioObjectCarrier
  /** 核心床布局，如 '5.1'、'7.1' */
  bedLayout?: string
  objectCount?: number
}

export interface TrackInfo {
  id: number
  kind: TrackKind
  codecId: string
  codec?: string
  codecPrivate?: ArrayBuffer
  language?: string
  name?: string
  width?: number
  height?: number
  frameRate?: number
  bitrate?: number
  profile?: string
  level?: string
  /** @deprecated 使用 `color.bitDepth`。保留以兼容既有读取方。 */
  bitDepth?: number
  /** @deprecated 使用 `color.primaries` / `color.transfer` / `color.matrix`。 */
  colorSpace?: string
  /** @deprecated 使用 `color.hdrFormat`。boolean 无法区分 Dolby Vision Profile 5 与 8.1。 */
  hdr?: boolean
  /** 结构化色彩与 HDR 描述。 */
  color?: ColorInfo
  sampleRate?: number
  channels?: number
  /** 对象音频（Atmos / DTS:X）描述。 */
  audioObjects?: AudioObjectInfo
}

export interface MediaDescriptor {
  container: string
  tracks: TrackInfo[]
  duration: Micros | null
  size: number | null
  mimeType: string | null
}

/** One compressed container packet. No decoding has been performed. */
export interface DemuxPacket {
  trackId: number
  kind: TrackKind
  /** Presentation timestamp in integer microseconds. */
  timestamp: Micros
  /** Packet duration in integer microseconds, or null when absent. */
  duration: Micros | null
  keyframe: boolean
  data: Uint8Array
}

/** Browser-independent video configuration used to build WebCodecs requests. */
export interface VideoCodecConfig {
  codec: string
  codedWidth?: number
  codedHeight?: number
  displayWidth?: number
  displayHeight?: number
  bitrate?: number
  framerate?: number
  description?: ArrayBuffer
}

/** Browser-independent audio configuration used to build WebCodecs requests. */
export interface AudioCodecConfig {
  codec: string
  sampleRate?: number
  numberOfChannels?: number
  bitrate?: number
  description?: ArrayBuffer
}

export interface MediaCapabilityQuery {
  container: string
  mimeType: string | null
  video: VideoCodecConfig | null
  audio: AudioCodecConfig | null
}

export interface CapabilityResult {
  status: CapabilitySupport
  reasons: readonly string[]
}

export interface DecodingCapabilityInfo {
  supported: boolean
  smooth: boolean
  powerEfficient: boolean
}

export interface NativeTrackCapability extends CapabilityResult {
  contentType: string | null
  canPlayType: '' | 'maybe' | 'probably'
  decodingInfo?: DecodingCapabilityInfo
}

export interface WebCodecsCapability extends CapabilityResult {
  configPresent: boolean
}

export interface MediaCapabilityReport {
  schemaVersion: number
  query: MediaCapabilityQuery
  native: {
    video: NativeTrackCapability
    audio: NativeTrackCapability
    playable: CapabilitySupport
    reasons: readonly string[]
  }
  webCodecs: {
    video: WebCodecsCapability
    audio: WebCodecsCapability
    playable: CapabilitySupport
    reasons: readonly string[]
  }
}

export interface WasmDecoderDeclaration {
  codec: string
  supportsVideo: boolean
  supportsAudio: boolean
  variants?: readonly ('single' | 'simd' | 'threaded')[]
}

/** Packet decoder contract shared by codec factories; it contains no runtime selection logic. */
export interface WasmVideoDecoderCallbacks {
  onFrame(frame: VideoFrame, epoch: number): void
  onError(error: EngineError, epoch: number): void
  onDequeue(epoch: number): void
}

export interface WasmVideoDecoderAdapter {
  readonly decodeQueueSize: number
  configure(config: VideoDecoderConfig, supported: boolean, epoch: number): Promise<void>
  decode(packet: DemuxPacket, epoch: number): void
  flush(epoch: number): Promise<void>
  reset(epoch: number): Promise<void>
  close(): void
}

export interface WasmVideoDecoderFactoryContext {
  readonly baseUrl: string
  readonly track: TrackInfo
  readonly capabilities: CapabilitySnapshot
  readonly callbacks: WasmVideoDecoderCallbacks
}

/**
 * A lazy codec registration. declare/configure must not load assets or probe WASM features;
 * Core calls create only after this candidate is selected and its WASM capabilities are probed.
 * review reflects the actual asset manifest, independently of technical test authorization.
 */
export interface WasmVideoDecoderRegistration {
  readonly id: string
  readonly review: 'approved' | 'restricted' | 'pending'
  declare(track: TrackInfo): WasmDecoderDeclaration | null
  configuration(track: TrackInfo): VideoDecoderConfig
  create(context: WasmVideoDecoderFactoryContext): WasmVideoDecoderAdapter
}

/**
 * A codec a decoder backend will actually attempt. Capability probing answers whether the *browser*
 * can decode something; this answers whether the backend behind a candidate is willing to, which is
 * a narrower question. Chrome's `AudioDecoder` handles Vorbis given the container's CodecPrivate,
 * for instance, while a backend may deliberately not cover it.
 */
export interface DecoderCodecDeclaration {
  readonly kind: 'video' | 'audio'
  /** `exact` matches the whole codec string; `prefix` matches a family such as `mp4a.40.`. */
  readonly match: 'exact' | 'prefix'
  readonly codec: string
  /** Highest channel count the backend accepts, when it is limited. */
  readonly maxChannels?: number
}

/**
 * The one interpreter of {@link DecoderCodecDeclaration}, so a producer and a consumer in different
 * packages cannot drift apart on what a declaration means.
 */
export function codecWithinDecoderScope(
  declarations: readonly DecoderCodecDeclaration[],
  kind: 'video' | 'audio',
  codec: string,
  channels?: number,
): boolean {
  const normalized = codec.trim().toLowerCase()
  if (normalized.length === 0) return false
  return declarations.some((declaration) => {
    if (declaration.kind !== kind) return false
    const target = declaration.codec.trim().toLowerCase()
    if (target.length === 0) return false
    const matches = declaration.match === 'exact'
      ? normalized === target
      : normalized.length > target.length && normalized.startsWith(target)
    if (!matches) return false
    return declaration.maxChannels === undefined || channels === undefined || channels <= declaration.maxChannels
  })
}

/**
 * What a decoder backend needs from the realm before a decoded frame can leave it.
 *
 * Codec scope answers whether a backend is willing to decode something; this answers whether the
 * object it hands the result over in can be constructed at all, which no amount of codec probing
 * covers. libvpx decodes into linear WASM memory and then wraps the planes in a `VideoFrame`, so a
 * browser without that constructor runs every decode step correctly and fails only on the handover.
 */
export interface DecoderFrameOutputDeclaration {
  /** The global constructor the backend builds its output frames with, such as `VideoFrame`. */
  readonly frameConstructor: string
  /** Whether that constructor exists where the decoder will run. The host answers this. */
  readonly available: boolean
}

/**
 * The one interpreter of {@link DecoderFrameOutputDeclaration}, so a producer and a consumer in
 * different packages cannot drift apart on what a declaration means. An absent declaration is
 * usable, which is what keeps a host that declares nothing behaving exactly as it did before.
 */
export function decoderFrameOutputUsable(declaration?: DecoderFrameOutputDeclaration): boolean {
  return declaration === undefined || declaration.available
}

export interface WebGpuFeatureSnapshot {
  available: boolean
  float32Filterable: boolean
  shaderF16: boolean
  maxComputeWorkgroupStorageSize: number
  maxTextureDimension2d: number
  maxBufferSize: number
  importExternalTexture: boolean
  adapterVendor: string | null
  adapterArchitecture: string | null
  isFallbackAdapter: boolean
}

export interface CapabilitySnapshot {
  schemaVersion: number
  sdkVersion: string
  browser: 'chromium' | 'webkit' | 'gecko' | 'unknown'
  browserVersion: string | null
  platform: OperatingSystem
  crossOriginIsolated: boolean
  sharedArrayBuffer: boolean
  wasmSimd: boolean
  wasmThreads: boolean
  htmlVideo: boolean
  mediaCapabilities: boolean
  webCodecsVideo: boolean
  webCodecsAudio: boolean
  webGpu: boolean
  webGl2: boolean
  canvas2d: boolean
  workerMediaSource: boolean
  webGpuFeatures: WebGpuFeatureSnapshot
  quirks: string[]
}

export interface CapabilityContext {
  snapshot: CapabilitySnapshot
  media: MediaCapabilityReport
  wasmDecoders?: readonly WasmDecoderDeclaration[]
  /** A video WASM candidate may use the independently verified existing AudioDecoder backend. */
  wasmAudioBackend?: 'webcodecs'
  /**
   * What the WebCodecs backend itself will attempt. Without it the strategy layer can only see the
   * browser's verdict and will rank a candidate the backend rejects at initialisation time.
   */
  webCodecsCodecs?: readonly DecoderCodecDeclaration[]
  /**
   * What the WASM backend needs in order to hand a decoded frame over. Without it the strategy layer
   * sees only that a decoder was declared, and will rank a candidate that decodes the media
   * correctly and then fails on the frame the realm cannot construct.
   */
  wasmFrameOutput?: DecoderFrameOutputDeclaration
}

export type BackendKind = 'html-video' | 'webcodecs' | 'wasm' | 'mse'
export type RendererKind = 'native' | 'webgpu' | 'webgl2' | 'canvas2d'

export interface BackendCandidate {
  id: string
  kind: BackendKind
  videoCodec: string | null
  audioCodec: string | null
  /** Present for mixed WASM video / WebCodecs audio; it does not declare WASM audio support. */
  audioBackend?: 'webcodecs'
  renderer: RendererKind
  score: number
  reasons: string[]
  requires: string[]
}

export interface AiPlan {
  readonly interpolation: boolean
  readonly superResolution: boolean
  readonly proposedTier: AiQualityTier
  readonly reasons: string[]
}

export interface PlaybackSelection {
  backend: BackendCandidate
  intent: PlaybackIntent
  capabilities: CapabilitySnapshot
  mediaCapabilities: MediaCapabilityReport
  aiPlan?: AiPlan
}

/**
 * A candidate the strategy layer deliberately did not produce, and the code the backend behind it
 * would have failed with. Without this the reason disappears: the load ends as
 * `STRATEGY_NO_VIABLE_BACKEND`, which cannot tell an unsupported audio codec from an unknown
 * container.
 */
export interface StrategyExclusion {
  readonly candidateId: string
  readonly kind: BackendKind
  readonly errorCode: string
  readonly reasons: readonly string[]
}

export interface StrategyEvaluation {
  readonly baseCandidates: readonly Readonly<BackendCandidate>[]
  readonly adjustments: readonly Readonly<PlatformScoreAdjustment>[]
  readonly rankedCandidates: readonly Readonly<BackendCandidate>[]
  readonly selection: PlaybackSelection | null
  readonly exclusions?: readonly Readonly<StrategyExclusion>[]
}

export type PlaybackDecisionStatus = 'evaluating' | 'initializing' | 'selected' | 'failed' | 'closed'
export type PlaybackDecisionAttemptStatus = 'initializing' | 'selected' | 'failed' | 'skipped'

export interface PlaybackDecisionMediaSummary {
  readonly container: string
  readonly mimeType: string | null
  readonly videoCodec: string | null
  readonly audioCodec: string | null
  readonly duration: Micros | null
}

export interface PlaybackDecisionCandidateTrace {
  readonly candidateId: string
  readonly kind: BackendKind
  readonly renderer: RendererKind
  readonly initialScore: number
  readonly finalScore: number
  readonly reasons: readonly string[]
  readonly requires: readonly string[]
  readonly adjustment: Readonly<PlatformScoreAdjustment> | null
}

export interface PlaybackDecisionAttempt {
  readonly index: number
  readonly candidateId: string
  readonly kind: BackendKind
  readonly status: PlaybackDecisionAttemptStatus
  readonly errorCode: string | null
}

export interface PlaybackDecisionTrace {
  readonly schemaVersion: 1
  readonly sessionEpoch: number
  readonly generatedAtMs: number
  readonly status: PlaybackDecisionStatus
  readonly intent: PlaybackIntent
  readonly media: PlaybackDecisionMediaSummary
  readonly candidates: readonly PlaybackDecisionCandidateTrace[]
  readonly attempts: readonly PlaybackDecisionAttempt[]
  readonly selectedCandidateId: string | null
  readonly finalErrorCode: string | null
}

export interface PlatformScoreAdjustment {
  candidateId: string
  scoreDelta: number
  reasons: readonly string[]
}

export type SubtitleFormat = 'srt' | 'ass' | 'ssa'
export type SubtitleSourceKind = 'embedded' | 'file' | 'url'
export type SubtitleTrackState = 'idle' | 'loading' | 'ready' | 'selected' | 'disabled' | 'error'
export type SubtitleState = 'disabled' | 'idle' | 'loading' | 'ready' | 'showing' | 'ended' | 'error' | 'closed'
export type SubtitleDiagnosticSeverity = 'warning' | 'error'
export type SubtitleAlignment =
  | 'top-left' | 'top-center' | 'top-right'
  | 'middle-left' | 'middle-center' | 'middle-right'
  | 'bottom-left' | 'bottom-center' | 'bottom-right'

export const SubtitleErrorCodes = {
  SUBTITLE_INPUT_INVALID: 'SUBTITLE_INPUT_INVALID',
  SUBTITLE_INPUT_TOO_LARGE: 'SUBTITLE_INPUT_TOO_LARGE',
  SUBTITLE_LINE_TOO_LONG: 'SUBTITLE_LINE_TOO_LONG',
  SUBTITLE_CUE_LIMIT_EXCEEDED: 'SUBTITLE_CUE_LIMIT_EXCEEDED',
  SUBTITLE_TIME_INVALID: 'SUBTITLE_TIME_INVALID',
  SUBTITLE_PARSE_BUDGET_EXCEEDED: 'SUBTITLE_PARSE_BUDGET_EXCEEDED',
  SUBTITLE_SRT_INVALID: 'SUBTITLE_SRT_INVALID',
  SUBTITLE_ASS_INVALID: 'SUBTITLE_ASS_INVALID',
  SUBTITLE_ASS_UNSUPPORTED_FEATURE: 'SUBTITLE_ASS_UNSUPPORTED_FEATURE',
  SUBTITLE_FORMAT_UNSUPPORTED: 'SUBTITLE_FORMAT_UNSUPPORTED',
  SUBTITLE_SOURCE_INVALID: 'SUBTITLE_SOURCE_INVALID',
  SUBTITLE_SOURCE_CONFLICT: 'SUBTITLE_SOURCE_CONFLICT',
  SUBTITLE_SOURCE_UNSUPPORTED: 'SUBTITLE_SOURCE_UNSUPPORTED',
  SUBTITLE_SOURCE_TOO_LARGE: 'SUBTITLE_SOURCE_TOO_LARGE',
  SUBTITLE_CORS_FAILED: 'SUBTITLE_CORS_FAILED',
  SUBTITLE_NETWORK_FAILED: 'SUBTITLE_NETWORK_FAILED',
  SUBTITLE_ABORTED: 'SUBTITLE_ABORTED',
  SUBTITLE_PACKET_INVALID: 'SUBTITLE_PACKET_INVALID',
  SUBTITLE_TRACK_ID_CONFLICT: 'SUBTITLE_TRACK_ID_CONFLICT',
  SUBTITLE_TRACK_NOT_FOUND: 'SUBTITLE_TRACK_NOT_FOUND',
  SUBTITLE_TRACK_REMOVE_FORBIDDEN: 'SUBTITLE_TRACK_REMOVE_FORBIDDEN',
  SUBTITLE_OVERLAY_UNAVAILABLE: 'SUBTITLE_OVERLAY_UNAVAILABLE',
  SUBTITLE_OVERLAY_INVALID: 'SUBTITLE_OVERLAY_INVALID',
  SUBTITLE_STYLE_INVALID: 'SUBTITLE_STYLE_INVALID',
  SUBTITLE_STORE_FAILED: 'SUBTITLE_STORE_FAILED',
  SUBTITLE_OPERATION_FAILED: 'SUBTITLE_OPERATION_FAILED',
  SUBTITLE_CLOSED: 'SUBTITLE_CLOSED',
} as const

export type SubtitleErrorCode = (typeof SubtitleErrorCodes)[keyof typeof SubtitleErrorCodes]

export interface SubtitleCueStyle {
  /** Validated CSS font-family stack. */
  fontFamily?: string
  /** CSS pixel size. */
  fontSize?: number
  /** Validated hexadecimal color. */
  color?: string
  /** Validated hexadecimal outline color. */
  outlineColor?: string
  /** CSS pixel outline width. */
  outlineWidth?: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  alignment?: SubtitleAlignment
  /** Horizontal percentage within the overlay, from 0 through 100. */
  x?: number
  /** Vertical percentage within the overlay, from 0 through 100. */
  y?: number
}

export interface SubtitleCue {
  cueId: string
  trackId: string
  start: Micros
  end: Micros
  text: string
  layer: number
  style?: SubtitleCueStyle
}

export interface SubtitleCueMetadata {
  cueId: string
  start: Micros
  end: Micros
  layer: number
}

export interface SubtitleDiagnostic {
  code: SubtitleErrorCode
  severity: SubtitleDiagnosticSeverity
  message: string
  line?: number
  cueId?: string
}

export type ExternalSubtitleSourceDescriptor =
  | { kind: 'file'; file: File; format?: SubtitleFormat }
  | { kind: 'url'; url: string; format?: SubtitleFormat }

export type SubtitleSourceDescriptor =
  | { kind: 'embedded'; trackId: number; format?: SubtitleFormat }
  | ExternalSubtitleSourceDescriptor

/** A safe source summary. It never contains a File object or complete URL. */
export interface SubtitleTrackSource {
  kind: SubtitleSourceKind
  format: SubtitleFormat
  embeddedTrackId?: number
}

export interface SubtitleTrack {
  id: string
  source: SubtitleTrackSource
  format: SubtitleFormat
  language: string | null
  name: string
  state: SubtitleTrackState
  cueCount: number
  diagnosticCount: number
}

export interface SubtitleTrackOptions {
  id?: string
  language?: string
  name?: string
}

export interface SubtitleParserLimits {
  maxInputBytes: number
  maxLineLength: number
  maxLines: number
  maxCues: number
  maxCueTextLength: number
  maxDiagnostics: number
  parseBudgetMs: number
}

export interface SubtitleParserLimitsInput {
  maxInputBytes?: number
  maxLineLength?: number
  maxLines?: number
  maxCues?: number
  maxCueTextLength?: number
  maxDiagnostics?: number
  parseBudgetMs?: number
}

export interface SubtitleSourceLimits {
  maxResponseBytes: number
  maxResponseChunks: number
  maxPacketBatches: number
  operationTimeoutMs: number
}

export interface SubtitleSourceLimitsInput {
  maxResponseBytes?: number
  maxResponseChunks?: number
  maxPacketBatches?: number
  operationTimeoutMs?: number
}

export interface SubtitleParseResult {
  cues: SubtitleCue[]
  diagnostics: SubtitleDiagnostic[]
}

export type SubtitleClockSource = 'native-media' | 'audio-context' | 'wall-clock'

export interface SubtitleClockSnapshot {
  source: SubtitleClockSource
  mediaTime: Micros
  playbackRate: number
  playing: boolean
  ended: boolean
  epoch: number
}

export interface SubtitleStyleStore {
  load(scope: string): SubtitleCueStyle
  save(scope: string, style: SubtitleCueStyle): void
  clear?(scope: string): void
}

export interface SubtitleOptions {
  enabled?: boolean
  overlayHost?: HTMLElement
  defaultTrackId?: string
  parserLimits?: SubtitleParserLimitsInput
  sourceLimits?: SubtitleSourceLimitsInput
  styleStore?: SubtitleStyleStore
}

export type SubtitleTrackChangeReason = 'enumerated' | 'added' | 'selected' | 'disabled' | 'removed' | 'loaded' | 'failed'

export interface EngineError {
  code: string
  message: string
  cause?: unknown
  recoverable: boolean
}

export type PlaybackState = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'seeking' | 'ended' | 'error' | 'closed'

export interface PlaybackTimeRange {
  readonly start: Micros
  readonly end: Micros
}

export type PresentationMode = 'inline' | 'fullscreen' | 'picture-in-picture'

export interface PlaybackControlCapabilities {
  readonly seek: boolean
  readonly volume: boolean
  readonly playbackRate: boolean
  readonly fullscreen: boolean
  readonly pictureInPicture: boolean
  readonly preview: boolean
}

export interface PlaybackErrorSummary {
  readonly code: string
  readonly recoverable: boolean
}

/** Why an AI post-processing stage cannot be switched on for the current session. */
export type AiUnavailableReason =
  /** The session runs on the native or a non-WebGPU renderer; AI needs a WebGPU custom pipeline. */
  | 'renderer-path'
  /** No usable WebGPU adapter, or only a software fallback adapter. */
  | 'device-capability'
  /** No `aiModelBaseUrl` was configured, or the model asset failed to load or verify. */
  | 'model-unavailable'
  /** The GPU device was lost during playback. */
  | 'device-lost'
  /** The stage exists as an interface but has no verified implementation yet. */
  | 'not-implemented'

export interface AiStageStatus {
  /** The stage is currently transforming frames. */
  readonly enabled: boolean
  /** `setAiPostProcess` can switch this stage on for the current session. */
  readonly available: boolean
  readonly unavailableReason: AiUnavailableReason | null
}

export interface AiPostProcessStatus {
  readonly tier: AiQualityTier
  readonly interpolation: AiStageStatus
  readonly superResolution: AiStageStatus
  readonly diagnostics?: AiPostProcessDiagnostics
}

/** Logical GPU submissions; headless values do not measure physical scanout. */
/** Allocated buffer/texture sizes; excludes driver overhead and other processes. */
export interface AiGpuResourceStats {
  readonly weightsBytes: number
  readonly activationsBytes: number
  readonly outputsBytes: number
  readonly uploadsBytes: number
  readonly parametersBytes: number
}

/** Final GPU outputs submitted by the bounded AI consumer; not display scanout. */
export interface AiGpuCompletionStats {
  readonly submittedGpuOutputs: number
  readonly completedGpuOutputs: number
  readonly rejectedGpuOutputs: number
  readonly inFlightGpuOutputs: number
  readonly maximumInFlightGpuOutputs: number
}

export interface AiPostProcessDiagnostics {
  readonly sceneCut?: AiSceneCutDiagnostics
  readonly gpuResources?: AiGpuResourceStats
  /** Cumulative completion accounting includes stale work, which never counts as enhancement. */
  readonly gpuCompletions?: AiGpuCompletionStats
  readonly state: 'idle' | 'loading' | 'calibrating' | 'ready' | 'degraded' | 'failed'
  readonly targetFps: number
  readonly measuredFps: number
  /** Total presented GPU-enhanced outputs; decoded interpolation endpoints are excluded. */
  readonly presentedEnhancedFrames?: number
  readonly inputWidth?: number
  readonly inputHeight?: number
  readonly outputWidth?: number
  readonly outputHeight?: number
  /** Allocated GPU resource sizes, not driver-measured VRAM. */
  readonly gpuResourceBytes?: number
  readonly enhancedFrames: number
  readonly interpolatedFrames: number
  readonly inferenceP50Ms: number
  readonly inferenceP95Ms: number
  readonly frameBudgetMs: number
  readonly degradationReason: string | null
  readonly requestedInterpolation: boolean
  readonly requestedSuperResolution: boolean
}

/** Runtime request to switch AI post-processing stages on or off. */
export interface AiPostProcessRequest {
  readonly interpolation?: boolean
  readonly superResolution?: boolean
}

export interface PlaybackSnapshot {
  readonly sessionEpoch: number
  readonly state: PlaybackState
  readonly paused: boolean
  readonly currentTime: Micros | null
  readonly duration: Micros | null
  readonly played: readonly PlaybackTimeRange[]
  readonly buffered: readonly PlaybackTimeRange[]
  readonly bufferedAhead: Micros
  readonly volume: number
  readonly muted: boolean
  readonly playbackRate: number
  readonly seeking: boolean
  readonly buffering: boolean
  readonly presentationMode: PresentationMode
  readonly capabilities: PlaybackControlCapabilities
  readonly ai: AiPostProcessStatus
  readonly lastError: PlaybackErrorSummary | null
}

export type PlaybackChangeReason =
  | 'load'
  | 'state'
  | 'time'
  | 'buffer'
  | 'volume'
  | 'rate'
  | 'presentation'
  | 'capabilities'
  | 'ai'
  | 'error'

export interface MediaPreviewRequest {
  readonly time: Micros
  readonly width?: number
  readonly height?: number
  readonly signal?: AbortSignal
}

export interface MediaPreviewProviderRequest {
  readonly time: Micros
  readonly width: number
  readonly height: number
  readonly duration: Micros | null
  readonly sessionEpoch: number
  readonly signal: AbortSignal
}

export interface MediaPreviewProviderResult {
  readonly blob: Blob
  readonly time: Micros
  readonly width: number
  readonly height: number
}

export type MediaPreviewProvider = (
  request: MediaPreviewProviderRequest,
) => Promise<MediaPreviewProviderResult | null>

export interface MediaPreviewImage extends MediaPreviewProviderResult {
  readonly sessionEpoch: number
}

export interface MediaPreviewOptions {
  readonly provider?: MediaPreviewProvider
}

/** Stable event payloads shared by core, SDK, and optional UI adapters. */
export interface EngineEventMap {
  ready: { selection: PlaybackSelection }
  statechange: { previous: PlaybackState; current: PlaybackState }
  timeupdate: { currentTime: Micros; duration: Micros | null }
  buffering: { bufferedAhead: Micros }
  backendchange: { previous: BackendCandidate | null; current: BackendCandidate; reason: string }
  capabilities: { context: CapabilityContext }
  qualitychange: { previous: AiQualityTier; current: AiQualityTier; reasons: readonly string[] }
  /** Notification only. VideoFrame ownership is transferred exclusively by readVideoFrame(). */
  frameavailable: { queuedFrames: number; bufferedDuration: Micros }
  audiostatechange: { state: AudioOutputState; stats: CustomAudioStats }
  audiounderrun: { count: number; bufferedDuration: Micros }
  clockupdate: { clock: AudioClockSnapshot }
  rendererchange: { previous: CustomRendererKind | null; current: CustomRendererKind; reason: string }
  rendererstatechange: { kind: CustomRendererKind; previous: RendererState; current: RendererState; reason: string | null }
  rendererstats: { stats: RendererStats }
  /** No frame ownership is transferred. Native playback does not emit this event. */
  videopresentation: { sample: VideoPresentationSample; sessionEpoch: number }
  subtitletrackchange: { tracks: readonly SubtitleTrack[]; selectedTrackId: string | null; reason: SubtitleTrackChangeReason }
  subtitlecuechange: { trackId: string | null; cues: readonly SubtitleCueMetadata[]; currentTime: Micros; epoch: number }
  subtitlestatechange: { previous: SubtitleState; current: SubtitleState; trackId: string | null }
  subtitlestylechange: { style: SubtitleCueStyle }
  subtitlewarning: { trackId: string | null; diagnostic: SubtitleDiagnostic }
  playbackchange: { snapshot: PlaybackSnapshot; reason: PlaybackChangeReason }
  decisionchange: { trace: PlaybackDecisionTrace }
  error: { error: EngineError }
}

export type EngineEventName = keyof EngineEventMap
export type EngineEventListener<K extends EngineEventName> = (payload: EngineEventMap[K]) => void

export interface EngineEventSource {
  on<K extends EngineEventName>(event: K, listener: EngineEventListener<K>): () => void
  off<K extends EngineEventName>(event: K, listener: EngineEventListener<K>): void
  once<K extends EngineEventName>(event: K, listener: EngineEventListener<K>): () => void
}

/**
 * Known error codes. Projects extending the RENDERER_* namespace should keep
 * all AI-related failures under RENDERER_AI_* to avoid modifying the
 * cross-module error-code domain list in AGENTS.md §7.
 */
export const ErrorCodes = {
  ENGINE_CLOSED: 'ENGINE_CLOSED',
  ENGINE_INVALID_TARGET: 'ENGINE_INVALID_TARGET',
  NATIVE_SOURCE_INVALID: 'NATIVE_SOURCE_INVALID',
  NATIVE_CUSTOM_HEADERS_UNSUPPORTED: 'NATIVE_CUSTOM_HEADERS_UNSUPPORTED',
  NATIVE_BACKEND_UNAVAILABLE: 'NATIVE_BACKEND_UNAVAILABLE',
  NATIVE_NOT_SUPPORTED: 'NATIVE_NOT_SUPPORTED',
  NATIVE_METADATA_TIMEOUT: 'NATIVE_METADATA_TIMEOUT',
  NATIVE_NETWORK_FAILED: 'NATIVE_NETWORK_FAILED',
  NATIVE_CORS_FAILED: 'NATIVE_CORS_FAILED',
  NATIVE_DECODE_FAILED: 'NATIVE_DECODE_FAILED',
  NATIVE_ABORTED: 'NATIVE_ABORTED',
  NATIVE_AUTOPLAY_BLOCKED: 'NATIVE_AUTOPLAY_BLOCKED',
  NATIVE_INVALID_TIME: 'NATIVE_INVALID_TIME',
  NATIVE_INVALID_RATE: 'NATIVE_INVALID_RATE',
  NATIVE_INVALID_VOLUME: 'NATIVE_INVALID_VOLUME',
  NATIVE_FULLSCREEN_UNSUPPORTED: 'NATIVE_FULLSCREEN_UNSUPPORTED',
  NATIVE_FULLSCREEN_BLOCKED: 'NATIVE_FULLSCREEN_BLOCKED',
  NATIVE_PIP_UNSUPPORTED: 'NATIVE_PIP_UNSUPPORTED',
  NATIVE_PIP_BLOCKED: 'NATIVE_PIP_BLOCKED',
  NATIVE_OPERATION_FAILED: 'NATIVE_OPERATION_FAILED',
  CUSTOM_BACKEND_UNAVAILABLE: 'CUSTOM_BACKEND_UNAVAILABLE',
  CUSTOM_VIDEO_TRACK_REQUIRED: 'CUSTOM_VIDEO_TRACK_REQUIRED',
  CUSTOM_FRAME_ACCESS_UNAVAILABLE: 'CUSTOM_FRAME_ACCESS_UNAVAILABLE',
  CUSTOM_INVALID_QUEUE_CONFIG: 'CUSTOM_INVALID_QUEUE_CONFIG',
  CUSTOM_SEEK_FAILED: 'CUSTOM_SEEK_FAILED',
  CUSTOM_OPERATION_FAILED: 'CUSTOM_OPERATION_FAILED',
  CUSTOM_AUDIO_BACKEND_UNAVAILABLE: 'CUSTOM_AUDIO_BACKEND_UNAVAILABLE',
  CUSTOM_AUDIO_TRACK_INVALID: 'CUSTOM_AUDIO_TRACK_INVALID',
  AUDIO_CONTEXT_UNAVAILABLE: 'AUDIO_CONTEXT_UNAVAILABLE',
  AUDIO_AUTOPLAY_BLOCKED: 'AUDIO_AUTOPLAY_BLOCKED',
  AUDIO_WORKLET_UNAVAILABLE: 'AUDIO_WORKLET_UNAVAILABLE',
  AUDIO_WORKLET_LOAD_FAILED: 'AUDIO_WORKLET_LOAD_FAILED',
  AUDIO_WORKLET_FAILED: 'AUDIO_WORKLET_FAILED',
  AUDIO_INVALID_QUEUE_CONFIG: 'AUDIO_INVALID_QUEUE_CONFIG',
  AUDIO_BUFFER_OVERFLOW: 'AUDIO_BUFFER_OVERFLOW',
  AUDIO_CHANNEL_LAYOUT_UNSUPPORTED: 'AUDIO_CHANNEL_LAYOUT_UNSUPPORTED',
  AUDIO_RESAMPLE_FAILED: 'AUDIO_RESAMPLE_FAILED',
  AUDIO_OPERATION_FAILED: 'AUDIO_OPERATION_FAILED',
  WEBCODECS_AUDIO_API_UNAVAILABLE: 'WEBCODECS_AUDIO_API_UNAVAILABLE',
  WEBCODECS_AUDIO_CONFIG_INVALID: 'WEBCODECS_AUDIO_CONFIG_INVALID',
  WEBCODECS_AUDIO_NOT_SUPPORTED: 'WEBCODECS_AUDIO_NOT_SUPPORTED',
  WEBCODECS_AUDIO_CONFIGURE_FAILED: 'WEBCODECS_AUDIO_CONFIGURE_FAILED',
  WEBCODECS_AUDIO_DECODE_FAILED: 'WEBCODECS_AUDIO_DECODE_FAILED',
  WEBCODECS_AUDIO_FLUSH_FAILED: 'WEBCODECS_AUDIO_FLUSH_FAILED',
  WEBCODECS_AUDIO_RESET_FAILED: 'WEBCODECS_AUDIO_RESET_FAILED',
  WEBCODECS_AUDIO_ABORTED: 'WEBCODECS_AUDIO_ABORTED',
  WEBCODECS_AUDIO_DATA_INVALID: 'WEBCODECS_AUDIO_DATA_INVALID',
  WEBCODECS_API_UNAVAILABLE: 'WEBCODECS_API_UNAVAILABLE',
  WEBCODECS_CONFIG_INVALID: 'WEBCODECS_CONFIG_INVALID',
  WEBCODECS_NOT_SUPPORTED: 'WEBCODECS_NOT_SUPPORTED',
  WEBCODECS_CONFIGURE_FAILED: 'WEBCODECS_CONFIGURE_FAILED',
  WEBCODECS_DECODE_FAILED: 'WEBCODECS_DECODE_FAILED',
  WEBCODECS_FLUSH_FAILED: 'WEBCODECS_FLUSH_FAILED',
  WEBCODECS_RESET_FAILED: 'WEBCODECS_RESET_FAILED',
  WEBCODECS_ABORTED: 'WEBCODECS_ABORTED',
  WEBCODECS_QUEUE_OVERFLOW: 'WEBCODECS_QUEUE_OVERFLOW',
  WEBCODECS_FRAME_INVALID: 'WEBCODECS_FRAME_INVALID',
  WEBCODECS_WORKER_FAILED: 'WEBCODECS_WORKER_FAILED',
  CAPABILITY_API_UNAVAILABLE: 'CAPABILITY_API_UNAVAILABLE',
  CAPABILITY_INVALID_CONFIG: 'CAPABILITY_INVALID_CONFIG',
  CAPABILITY_PROBE_FAILED: 'CAPABILITY_PROBE_FAILED',
  CAPABILITY_CACHE_FAILED: 'CAPABILITY_CACHE_FAILED',
  STRATEGY_NO_VIABLE_BACKEND: 'STRATEGY_NO_VIABLE_BACKEND',
  STRATEGY_INVALID_PLATFORM_ADJUSTMENT: 'STRATEGY_INVALID_PLATFORM_ADJUSTMENT',
  STRATEGY_ALL_CANDIDATES_FAILED: 'STRATEGY_ALL_CANDIDATES_FAILED',
  /**
   * The native path could have played this media, but the requested intent rules it out. Only ever
   * a decision-trace reason, never a load failure: it explains why a viable path was not attempted,
   * which is what lets the UI suggest switching back to the native render mode.
   */
  STRATEGY_NATIVE_EXCLUDED_BY_INTENT: 'STRATEGY_NATIVE_EXCLUDED_BY_INTENT',
  RANGE_INVALID: 'RANGE_INVALID',
  RANGE_UNSUPPORTED: 'RANGE_UNSUPPORTED',
  RANGE_CONTENT_RANGE_INVALID: 'RANGE_CONTENT_RANGE_INVALID',
  RANGE_RESPONSE_LENGTH_MISMATCH: 'RANGE_RESPONSE_LENGTH_MISMATCH',
  RANGE_CORS_FAILED: 'RANGE_CORS_FAILED',
  RANGE_NETWORK_FAILED: 'RANGE_NETWORK_FAILED',
  RANGE_ABORTED: 'RANGE_ABORTED',
  RANGE_RETRY_EXHAUSTED: 'RANGE_RETRY_EXHAUSTED',
  RANGE_CLOSED: 'RANGE_CLOSED',
  RANGE_REDIRECTED: 'RANGE_REDIRECTED',
  RANGE_HEADER_INVALID: 'RANGE_HEADER_INVALID',
  RANGE_HTTP_STATUS: 'RANGE_HTTP_STATUS',
  RANGE_SOURCE_CHANGED: 'RANGE_SOURCE_CHANGED',
  CONTAINER_UNSUPPORTED: 'CONTAINER_UNSUPPORTED',
  CONTAINER_TRUNCATED: 'CONTAINER_TRUNCATED',
  CONTAINER_INVALID: 'CONTAINER_INVALID',
  CONTAINER_LIMIT_EXCEEDED: 'CONTAINER_LIMIT_EXCEEDED',
  RENDERER_AI_UNSUPPORTED: 'RENDERER_AI_UNSUPPORTED',
  RENDERER_BACKEND_UNAVAILABLE: 'RENDERER_BACKEND_UNAVAILABLE',
  RENDERER_TARGET_INVALID: 'RENDERER_TARGET_INVALID',
  RENDERER_CONTEXT_UNAVAILABLE: 'RENDERER_CONTEXT_UNAVAILABLE',
  RENDERER_DEVICE_REQUEST_FAILED: 'RENDERER_DEVICE_REQUEST_FAILED',
  RENDERER_DEVICE_LOST: 'RENDERER_DEVICE_LOST',
  RENDERER_DEVICE_REBUILD_FAILED: 'RENDERER_DEVICE_REBUILD_FAILED',
  RENDERER_SHADER_FAILED: 'RENDERER_SHADER_FAILED',
  RENDERER_FRAME_INVALID: 'RENDERER_FRAME_INVALID',
  RENDERER_RESIZE_INVALID: 'RENDERER_RESIZE_INVALID',
  RENDERER_FILTER_UNSUPPORTED: 'RENDERER_FILTER_UNSUPPORTED',
  RENDERER_HDR_UNSUPPORTED: 'RENDERER_HDR_UNSUPPORTED',
  RENDERER_OPERATION_FAILED: 'RENDERER_OPERATION_FAILED',
  RENDERER_CLOSED: 'RENDERER_CLOSED',
  RENDERER_AI_MODEL_LOAD_FAILED: 'RENDERER_AI_MODEL_LOAD_FAILED',
  RENDERER_AI_MODEL_HASH_MISMATCH: 'RENDERER_AI_MODEL_HASH_MISMATCH',
  RENDERER_AI_PIPELINE_FAILED: 'RENDERER_AI_PIPELINE_FAILED',
  RENDERER_AI_BUDGET_EXCEEDED: 'RENDERER_AI_BUDGET_EXCEEDED',
  RENDERER_AI_DEVICE_LOST: 'RENDERER_AI_DEVICE_LOST',
  WASM_MANIFEST_INVALID: 'WASM_MANIFEST_INVALID',
  WASM_PLUGIN_DUPLICATE: 'WASM_PLUGIN_DUPLICATE',
  WASM_PLUGIN_NOT_FOUND: 'WASM_PLUGIN_NOT_FOUND',
  WASM_VARIANT_UNAVAILABLE: 'WASM_VARIANT_UNAVAILABLE',
  WASM_URL_INVALID: 'WASM_URL_INVALID',
  WASM_FETCH_FAILED: 'WASM_FETCH_FAILED',
  WASM_HASH_MISMATCH: 'WASM_HASH_MISMATCH',
  WASM_CACHE_FAILED: 'WASM_CACHE_FAILED',
  WASM_INSTANTIATE_FAILED: 'WASM_INSTANTIATE_FAILED',
  WASM_RUNTIME_UNAVAILABLE: 'WASM_RUNTIME_UNAVAILABLE',
  WASM_EXPORT_INVALID: 'WASM_EXPORT_INVALID',
  WASM_FRAME_ABI_INVALID: 'WASM_FRAME_ABI_INVALID',
  /**
   * The realm has no constructor for the frame the WASM backend hands decoded planes over in. A
   * browser gap, not a malformed descriptor: every field of the MXWF record can be valid and the
   * decode itself correct. Kept apart from `WASM_FRAME_ABI_INVALID` so that code keeps meaning
   * "the module and the host disagree about the frame layout" and sends a reader to the ABI.
   */
  WASM_FRAME_OUTPUT_UNAVAILABLE: 'WASM_FRAME_OUTPUT_UNAVAILABLE',
  WASM_DECODE_FAILED: 'WASM_DECODE_FAILED',
  WASM_RESET_FAILED: 'WASM_RESET_FAILED',
  WASM_WORKER_FAILED: 'WASM_WORKER_FAILED',
  WASM_PLUGIN_INIT_FAILED: 'WASM_PLUGIN_INIT_FAILED',
  WASM_REVIEW_REQUIRED: 'WASM_REVIEW_REQUIRED',
  WASM_ABORTED: 'WASM_ABORTED',
  WASM_CLOSED: 'WASM_CLOSED',
  WASM_ALL_VARIANTS_FAILED: 'WASM_ALL_VARIANTS_FAILED',
  PREVIEW_INPUT_INVALID: 'PREVIEW_INPUT_INVALID',
  ...SubtitleErrorCodes,
} as const

export type AiQualityTier = 'off' | 'low' | 'medium' | 'high' | 'ultra'

export type AiSceneCutProtection = 'off' | 'conservative'

/** Detector work is separate from genuine RIFE generation and renderer submissions. */
export interface AiSceneCutDiagnostics {
  readonly mode: 'conservative'
  readonly detectedPairs: number
  /** Playback protection calls; calibration is excluded. Not generated frames. */
  readonly heldSynthesisRequests: number
  readonly sampledPairs: number
  readonly detectionP50Ms: number
  readonly detectionP95Ms: number
  readonly samplingBackend?: 'gpu' | 'planar' | 'mixed'
  /** Actual allocated CPU byte buffer for I420 readback; numeric grids are separate. */
  readonly cpuReadbackBytes?: number
  readonly planarFallbacks?: number
}

export interface AiPostProcessConfig {
  /** Default conservative; off retains unprotected full-model interpolation. */
  readonly sceneCutProtection?: AiSceneCutProtection
  /** Default planar-preferred for verified I4208/BT709; GPU is the fallback/reference. */
  readonly sceneCutDetection?: 'gpu' | 'planar-preferred'
  readonly interpolation?: 'off' | 'auto' | 'target-60' | 'target-120'
  readonly superResolution?: 'off' | 'auto' | 'x2'
  readonly maxTier?: AiQualityTier
  readonly frameBudgetRatio?: number
  readonly allowDegradation?: boolean
}

export interface MXPlayerOptions {
  target: string | HTMLElement
  source: SourceDescriptor
  intent?: PlaybackIntent
  wasmBaseUrl?: string
  /** Codec factories replace the built-in registry; only approved assets enter production candidates. */
  wasmVideoDecoders?: readonly WasmVideoDecoderRegistration[]
  aiModelBaseUrl?: string
  aiPostProcess?: AiPostProcessConfig
  autoplay?: boolean
  native?: NativeMediaOptions
  customVideo?: CustomVideoOptions
  customAudio?: CustomAudioOptions
  subtitles?: SubtitleOptions
  preview?: MediaPreviewOptions
}

export interface MediaEngine extends EngineEventSource {
  readonly state: PlaybackState
  readonly media: MediaDescriptor | null
  readonly selection: PlaybackSelection | null
  readonly nativeFeatures: NativeMediaFeatures | null
  readonly nativeStats: NativePlaybackStats | null
  readonly customVideoStats: CustomVideoStats | null
  readonly customAudioStats: CustomAudioStats | null
  readonly audioClock: AudioClockSnapshot | null
  readonly rendererKind: CustomRendererKind | null
  readonly rendererState: RendererState | null
  readonly rendererStats: RendererStats | null
  readonly subtitleTracks: readonly SubtitleTrack[]
  readonly selectedSubtitleTrack: string | null
  readonly subtitleState: SubtitleState
  readonly subtitleStyle: SubtitleCueStyle
  readonly playback: PlaybackSnapshot
  readonly decisionTrace: PlaybackDecisionTrace | null

  load(options: MXPlayerOptions): Promise<void>
  play(): Promise<void>
  pause(): void
  seek(time: Micros): Promise<void>
  setPlaybackRate(rate: number): void
  setVolume(volume: number): void
  setMuted(muted: boolean): void
  setVideoFilter(filter: VideoFilterOptions): Promise<void>
  /**
   * Move the loaded media onto the other pipeline without the host calling `load()` again.
   *
   * The renderer and decoder are fixed when a session is created, so this rebuilds the session
   * internally while carrying its state across: the playback position is restored, the session epoch
   * strictly increases, external subtitle tracks are re-added and the previous selection reapplied,
   * and playback resumes only if it was already playing. A failed switch restores the previous
   * session rather than leaving nothing loaded.
   *
   * Passing the pipeline already in use is a no-op unless `customVideo` overrides accompany it.
   */
  switchRenderMode(request: {
    readonly pipeline: 'native' | 'custom'
    readonly customVideo?: CustomVideoOptions
  }): Promise<void>
  /** Switch AI post-processing stages on or off for the active custom session. */
  setAiPostProcess(request: AiPostProcessRequest): Promise<void>
  setVideoTransform(transform: VideoTransformOptions): void
  listSubtitleTracks(): readonly SubtitleTrack[]
  addSubtitleTrack(source: ExternalSubtitleSourceDescriptor, options?: SubtitleTrackOptions): Promise<SubtitleTrack>
  selectSubtitleTrack(trackId: string | null): Promise<void>
  removeSubtitleTrack(trackId: string): void
  closeSubtitles(): void
  setSubtitleStyle(style: SubtitleCueStyle): void
  resetSubtitleStyle(): void
  attachSubtitleOverlay(host?: HTMLElement): void
  detachSubtitleOverlay(): void
  readVideoFrame(): Promise<DecodedVideoFrame | null>
  requestPreview(request: MediaPreviewRequest): Promise<MediaPreviewImage | null>
  requestFullscreen(): Promise<void>
  exitFullscreen(): Promise<void>
  requestPictureInPicture(): Promise<void>
  exitPictureInPicture(): Promise<void>
  close(): void
}

