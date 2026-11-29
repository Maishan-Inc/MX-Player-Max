import {
  createCapabilityContext,
  detectCapabilities,
  detectWasmCapabilities,
  probeMediaCapabilities,
} from '@mx-player-max/capabilities'
import { createRangeLoader, probeContainer, type RangeLoader } from '@mx-player-max/demux'
import { WEBCODECS_CODEC_SCOPE } from '@mx-player-max/decoder-webcodecs'
import { describeWasmFrameOutput } from '@mx-player-max/decoder-wasm-vpx'
import { createPlatformPolicy } from '@mx-player-max/platform'
import { createStrategyEngine } from '@mx-player-max/strategy'
import { createRenderer } from '@mx-player-max/renderers'
import type { ManagedVideoRenderer, RendererEvent, RendererFactoryOptions } from '@mx-player-max/renderers'
import type {
  AiPostProcessRequest,
  AiPostProcessStatus,
  AiStageStatus,
  AiUnavailableReason,
  AudioClockSnapshot,
  CustomAudioStats,
  CustomVideoStats,
  DecodedVideoFrame,
  EngineEventListener,
  EngineEventMap,
  EngineEventName,
  EngineError,
  MediaDescriptor,
  MediaEngine,
  Micros,
  MXPlayerOptions,
  NativeMediaFeatures,
  NativePlaybackStats,
  PlaybackSelection,
  BackendCandidate,
  PlaybackState,
  SourceDescriptor,
  CustomRendererKind,
  RendererStats,
  RendererState,
  VideoFilterOptions,
  VideoTransformOptions,
  ExternalSubtitleSourceDescriptor,
  SubtitleCueStyle,
  SubtitleState,
  SubtitleTrack,
  SubtitleTrackOptions,
  PlaybackSnapshot,
  PlaybackDecisionTrace,
  StrategyEvaluation,
  TrackInfo,
  WasmVideoDecoderRegistration,
  PlaybackChangeReason,
  MediaPreviewImage,
  MediaPreviewRequest,
  MediaPreviewProvider,
  PresentationMode,
} from '@mx-player-max/types'
import { ErrorCodes } from '@mx-player-max/types'
import { CustomMediaPipeline, type CustomMediaPipelineOptions } from './custom/pipeline'
import { createWasmSession } from './custom/wasm-session'
import type { CustomPipelineEvent } from './custom/events'
import { createEngineError, isEngineError, type EngineErrorException } from './native/errors'
import { NativeMediaPipeline, type NativePipelineEvent } from './native/pipeline'
import { isNativePlaybackBuffering } from './native/video-element-adapter'
import { resolveVideoTarget, type ResolvedVideoTarget } from './native/target'
import { CustomRenderLoop } from './custom/render-loop'
import {
  AiPipeline,
  RIFE_V425_MANIFEST,
  RT4KSR_X2_MANIFEST,
  WebGpuInterpolationStage,
  WebGpuSuperResolutionStage,
  loadAiModelAsset,
  parseMxai,
  type AiPipelineEvent,
  type AiPipelineOptions,
} from '@mx-player-max/postprocess'
import type { CustomRenderableFrame } from './custom/render-loop'
import { CoreSubtitleController } from './subtitles'
import { DEFAULT_SUBTITLE_STYLE, toSubtitleError } from '@mx-player-max/subtitles'
import { createPlaybackSnapshot, updatePlaybackSnapshot } from './playback/snapshot'
import { normalizePlaybackRanges, type RawPlaybackRange } from './playback/ranges'
import { PreviewManager } from './playback/preview-manager'
import { NativePreviewController } from './native/preview'
import {
  runCandidateAttempts,
  type CandidateAttemptContext,
  type CandidateAttemptScope,
} from './playback/candidate-controller'
import {
  beginDecisionAttempt,
  closeDecisionTrace,
  createDecisionTrace,
  failDecisionAttempt,
  failDecisionTrace,
  selectDecisionAttempt,
} from './playback/decision-trace'

export { EngineErrorException, isEngineError } from './native/errors'
export { NativeMediaPipeline } from './native/pipeline'
export { CustomMediaPipeline } from './custom/pipeline'
export { CoreSubtitleController } from './subtitles'
export { CustomAudioController } from './custom/audio-controller'
export { DemuxWorkerSession, createBrowserDemuxWorkerTransport } from './custom/demux-session'
export { DEFAULT_CUSTOM_VIDEO_OPTIONS, resolveCustomVideoOptions, VideoFrameQueue } from './custom/frame-queue'
export { createVideoElementAdapter } from './native/video-element-adapter'
export type { MediaEngine } from '@mx-player-max/types'
export type { VideoElementAdapter } from './native/video-element-adapter'
export type { NativePipelineEvent } from './native/pipeline'
export type { CustomPipelineEvent } from './custom/events'
export type {
  CustomMediaPipelineOptions,
  CustomPipelineCallbacks,
  CustomPipelineDependencies,
} from './custom/pipeline'
export type {
  DemuxSessionLike,
  DemuxWorkerTransport,
  DemuxWorkerTransportFactory,
} from './custom/demux-session'

type ActivePipeline =
  | { kind: 'native'; pipeline: NativeMediaPipeline }
  | { kind: 'custom-video'; pipeline: CustomMediaPipeline }

interface ResolvedCustomCanvasTarget {
  canvas: HTMLCanvasElement
  restore(): void
}

export interface MediaEngineDependencies {
  createCustomPipeline?(options: CustomMediaPipelineOptions): CustomMediaPipeline
  createRenderer?(options: RendererFactoryOptions): ManagedVideoRenderer
  /** Internal acceptance injection only. The normal SDK uses actual approved manifest review. */
  wasmReviewGate?(registration: WasmVideoDecoderRegistration): boolean
}

export function createMediaEngine(dependencies: MediaEngineDependencies = {}): MediaEngine {
  let currentState: PlaybackState = 'idle'
  let currentMedia: MediaDescriptor | null = null
  let currentSelection: PlaybackSelection | null = null
  let activePipeline: ActivePipeline | null = null
  let probeReader: RangeLoader | null = null
  let target: ResolvedVideoTarget | null = null
  let customCanvas: ResolvedCustomCanvasTarget | null = null
  let activeRenderer: ManagedVideoRenderer | null = null
  let renderLoop: CustomRenderLoop | null = null
  let aiPipeline: AiPipeline | null = null
  let aiRuntimeState: 'idle' | 'loading' | 'calibrating' | 'ready' | 'degraded' | 'failed' = 'idle'
  /** Set while a WebGPU custom session is active; owns lazy stage construction. */
  let aiControl: {
    readonly reason: AiUnavailableReason | null
    readonly modelConfigured: boolean
    apply(request: AiPostProcessRequest): Promise<void>
  } | null = null
  let subtitleController: CoreSubtitleController | null = null
  let customPipelineReady = false
  let customRendererRequired = false
  let epoch = 0
  let closed = false
  let playbackSnapshot: PlaybackSnapshot = createPlaybackSnapshot(0)
  let currentDecisionTrace: PlaybackDecisionTrace | null = null
  /**
   * The options the current session was loaded with, kept so a render-mode switch can rebuild the
   * session without the host having to hand them back. `load()` is otherwise the only place they
   * exist, which is why runtime switching previously required the host to call it again.
   */
  let currentOptions: MXPlayerOptions | null = null
  /**
   * External subtitle tracks added after load, in the order they were added. The subtitle controller
   * is torn down with the pipeline, so a switch has to re-add them or the viewer silently loses
   * every sidecar track they picked.
   */
  let externalSubtitleTracks: { readonly id: string; readonly source: ExternalSubtitleSourceDescriptor; readonly options?: SubtitleTrackOptions }[] = []
  let switchingRenderMode = false
  let previewManager: PreviewManager | NativePreviewController | null = null
  let customPreviewProvider: MediaPreviewProvider | undefined
  let customPlayingIntent = false
  let customPlayedRanges: RawPlaybackRange[] = []
  let customLastTime: number | null = null
  let customSeeking = false
  let customBuffering = false
  let detachPresentationObserver: (() => void) | null = null
  const listeners = new Map<EngineEventName, Set<(payload: unknown) => void>>()

  const emit = <K extends EngineEventName>(event: K, payload: EngineEventMap[K]): void => {
    const eventListeners = listeners.get(event)
    if (!eventListeners) return
    for (const listener of [...eventListeners]) listener(payload)
  }

  const publishDecisionTrace = (trace: PlaybackDecisionTrace): void => {
    currentDecisionTrace = trace
    emit('decisionchange', { trace })
  }

  const setState = (next: PlaybackState): void => {
    if (currentState === next) return
    const previous = currentState
    currentState = next
    emit('statechange', { previous, current: next })
    commitPlayback({ state: next }, 'state')
  }

  const commitPlayback = (input: Parameters<typeof updatePlaybackSnapshot>[1], reason: PlaybackChangeReason): void => {
    const next = updatePlaybackSnapshot(playbackSnapshot, { ...input, sessionEpoch: epoch })
    playbackSnapshot = next
    emit('playbackchange', { snapshot: next, reason })
  }

  const aiStageOff = (reason: AiUnavailableReason): AiStageStatus => ({ enabled: false, available: false, unavailableReason: reason })

  /** What the UI needs in order to render, enable or grey out each AI toggle. */
  const aiStatus = (): AiPostProcessStatus => {
    const control = aiControl
    if (!control || control.reason !== null) {
      const reason = control?.reason ?? 'renderer-path'
      return { tier: 'off', interpolation: aiStageOff(reason), superResolution: aiStageOff(reason) }
    }
    return {
      tier: aiPipeline?.tier ?? 'off',
      diagnostics: aiPipeline ? { ...aiPipeline.diagnostics, state: aiRuntimeState === 'loading' || aiRuntimeState === 'calibrating' ? aiRuntimeState : aiPipeline.diagnostics.state } : {
        state: aiRuntimeState, targetFps: 60, measuredFps: 0, enhancedFrames: 0, interpolatedFrames: 0, inferenceP50Ms: 0, inferenceP95Ms: 0,
        frameBudgetMs: 10, degradationReason: null, requestedInterpolation: false, requestedSuperResolution: false,
      },
      // Both stages run a graph that is verified against the upstream forward pass
      // (docs/development/webgpu-harness.md), so availability is a capability
      // question: a WebGPU custom session plus a configured model root.
      interpolation: {
        enabled: aiPipeline?.interpolationEnabled === true,
        available: control.modelConfigured,
        unavailableReason: control.modelConfigured ? null : 'model-unavailable',
      },
      superResolution: {
        enabled: aiPipeline?.superResolutionEnabled === true,
        available: control.modelConfigured,
        unavailableReason: control.modelConfigured ? null : 'model-unavailable',
      },
    }
  }

  const ensureOpen = (): void => {
    if (closed) throw createEngineError(ErrorCodes.ENGINE_CLOSED, 'The media engine is closed', false)
  }

  const disposeTarget = (): void => {
    if (!target?.owned || !target.video) return
    try { target.video.parentNode?.removeChild(target.video) } catch { /* best effort cleanup */ }
  }

  const disposeCustomCanvas = (): void => {
    if (!customCanvas) return
    try { customCanvas.restore() } catch { /* best effort cleanup */ }
    customCanvas = null
  }

  const releaseUnusedOwnedVideo = (): void => {
    if (!target?.owned || !target.video) return
    try { target.video.parentNode?.removeChild(target.video) } catch { /* best effort cleanup */ }
  }

  /**
   * Put a freshly loaded session back where the previous one was. Position first so a resumed
   * session never plays a burst from zero, then the subtitle tracks the host had added, then play
   * only if it was playing. A subtitle track that cannot be restored must not fail the switch: the
   * video is the thing the viewer is watching, and the warning is already surfaced as an event.
   */
  const restoreSession = async (
    resumeAt: Micros | null,
    wasPlaying: boolean,
    tracks: readonly { readonly id: string; readonly source: ExternalSubtitleSourceDescriptor; readonly options?: SubtitleTrackOptions }[],
    selectedSubtitleId: string | null,
  ): Promise<void> => {
    if (resumeAt !== null && resumeAt > 0) await engine.seek(resumeAt)
    const restored = new Map<string, string>()
    for (const entry of tracks) {
      try {
        const track = await engine.addSubtitleTrack(entry.source, entry.options)
        restored.set(entry.id, track.id)
      } catch { /* reported as a subtitle warning; playback continues */ }
    }
    if (selectedSubtitleId !== null) {
      // Track ids are minted per controller, so the new id for the old selection is what to select.
      const target = restored.get(selectedSubtitleId) ?? selectedSubtitleId
      try { await engine.selectSubtitleTrack(target) } catch { /* same reasoning as above */ }
    }
    if (wasPlaying) await engine.play()
  }

  const disposePipeline = (): void => {
    detachPresentationObserver?.()
    detachPresentationObserver = null
    previewManager?.close()
    previewManager = null
    customPreviewProvider = undefined
    subtitleController?.close()
    subtitleController = null
    renderLoop?.close()
    renderLoop = null
    aiPipeline?.close()
    aiPipeline = null
    aiControl = null
    aiRuntimeState = 'idle'
    activeRenderer?.close()
    activeRenderer = null
    probeReader?.close()
    probeReader = null
    activePipeline?.pipeline.close()
    activePipeline = null
    disposeCustomCanvas()
    disposeTarget()
    target = null
    customPlayingIntent = false
    customPlayedRanges = []
    customLastTime = null
    customSeeking = false
    customBuffering = false
    customPipelineReady = false
    customRendererRequired = false
  }

  const emitError = (error: EngineError): void => {
    if (closed) return
    setState('error')
    commitPlayback({ lastError: error, buffering: false, seeking: false }, 'error')
    emit('error', { error: publicEngineError(error) })
  }

  const syncNativePlayback = (reason: PlaybackChangeReason = 'time'): void => {
    if (activePipeline?.kind !== 'native') return
    const video = activePipeline.pipeline.video
    const duration = secondsToMicrosValue(video.duration)
    const currentTime = secondsToMicrosValue(video.currentTime)
    const played = normalizePlaybackRanges(video.played, duration)
    const buffered = normalizePlaybackRanges(video.buffered, duration)
    const features = activePipeline.pipeline.features
    const targetElement = target?.target
    const fullscreen = features.fullscreen || Boolean(targetElement && typeof targetElement.requestFullscreen === 'function')
    const buffering = playbackSnapshot.buffering && isNativePlaybackBuffering(video)
    commitPlayback({
      state: currentState,
      paused: video.paused,
      currentTime,
      duration,
      played,
      buffered,
      bufferedAhead: computeSnapshotBufferedAhead(buffered, currentTime),
      volume: video.volume,
      muted: video.muted,
      playbackRate: video.playbackRate,
      seeking: video.seeking || currentState === 'seeking',
      buffering,
      capabilities: {
        seek: true,
        volume: true,
        playbackRate: true,
        fullscreen,
        pictureInPicture: features.pictureInPicture,
        preview: previewManager?.available === true,
      },
    }, reason)
  }

  const syncCustomPlayback = (reason: PlaybackChangeReason = 'time'): void => {
    if (activePipeline?.kind !== 'custom-video') return
    const pipeline = activePipeline.pipeline
    const clock = pipeline.audioClock
    const duration = currentMedia?.duration ?? null
    const currentTime = toMicrosValue(clock.mediaTime)
    if (currentTime !== null && customPlayingIntent) appendPlayedRange(customPlayedRanges, currentTime)
    const videoBuffered = pipeline.stats.bufferedDuration
    const audioBuffered = pipeline.audioStats?.bufferedDuration ?? 0
    const horizon = Math.max(0, videoBuffered, audioBuffered)
    const buffered = currentTime === null || horizon <= 0
      ? []
      : normalizePlaybackRanges([{ start: currentTime, end: duration === null ? currentTime + horizon : Math.min(duration, currentTime + horizon) }], duration)
    const targetElement = target?.target
    commitPlayback({
      state: currentState,
      paused: !customPlayingIntent,
      currentTime,
      duration,
      played: normalizePlaybackRanges(customPlayedRanges, duration),
      buffered,
      bufferedAhead: horizon,
      volume: pipeline.volume,
      muted: pipeline.muted,
      playbackRate: pipeline.playbackRate,
      seeking: customSeeking,
      buffering: customBuffering,
      capabilities: {
        seek: true,
        volume: true,
        playbackRate: true,
        fullscreen: Boolean(targetElement && typeof targetElement.requestFullscreen === 'function'),
        pictureInPicture: false,
        preview: previewManager?.available === true,
      },
      ai: aiStatus(),
    }, reason)
    customLastTime = currentTime
  }

  const syncPlayback = (reason: PlaybackChangeReason = 'time'): void => {
    if (activePipeline?.kind === 'native') syncNativePlayback(reason)
    else if (activePipeline?.kind === 'custom-video') syncCustomPlayback(reason)
    else commitPlayback({ state: currentState }, reason)
  }

  const observePresentation = (loadEpoch: number): void => {
    detachPresentationObserver?.()
    const currentTarget = target
    const doc = currentTarget?.target.ownerDocument
    if (!currentTarget || !doc || typeof doc.addEventListener !== 'function' || typeof doc.removeEventListener !== 'function') {
      detachPresentationObserver = null
      return
    }
    const update = (): void => {
      if (closed || loadEpoch !== epoch || target !== currentTarget) return
      const pipElement = (doc as Document & { pictureInPictureElement?: Element | null }).pictureInPictureElement ?? null
      const fullscreenElement = doc.fullscreenElement
      const mode: PresentationMode = pipElement !== null
        ? 'picture-in-picture'
        : fullscreenElement !== null
          ? 'fullscreen'
          : 'inline'
      commitPlayback({ presentationMode: mode }, 'presentation')
      syncPlayback('capabilities')
    }
    doc.addEventListener('fullscreenchange', update)
    detachPresentationObserver = (): void => doc.removeEventListener('fullscreenchange', update)
  }

  const handleNativeEvent = (event: NativePipelineEvent, loadEpoch: number): void => {
    if (closed || loadEpoch !== epoch || activePipeline?.kind !== 'native' || currentState === 'error') return
    switch (event.type) {
      case 'ready': {
        if (currentState === 'playing') break
        const wasReady = currentState === 'ready'
        setState('ready')
        if (!wasReady && currentSelection) emit('ready', { selection: currentSelection })
        syncNativePlayback('load')
        break
      }
      case 'playing': subtitleController?.play(); setState('playing'); commitPlayback({ buffering: false, paused: false }, 'state'); syncNativePlayback('state'); break
      case 'paused': subtitleController?.pause(); if (currentState !== 'ended') setState('paused'); commitPlayback({ buffering: false, paused: true }, 'state'); syncNativePlayback('state'); break
      case 'seeking': subtitleController?.seekStarted(); setState('seeking'); commitPlayback({ seeking: true }, 'state'); syncNativePlayback('state'); break
      case 'seeked': subtitleController?.seekCompleted(); setState(activePipeline.pipeline.video.paused ? 'ready' : 'playing'); commitPlayback({ seeking: false, buffering: false }, 'state'); syncNativePlayback('state'); break
      case 'buffering': {
        const buffering = isNativePlaybackBuffering(activePipeline.pipeline.video)
        commitPlayback({ buffering, bufferedAhead: event.bufferedAhead }, 'buffer')
        if (buffering) emit('buffering', { bufferedAhead: event.bufferedAhead })
        syncNativePlayback('buffer')
        break
      }
      case 'timeupdate': emit('timeupdate', { currentTime: event.currentTime, duration: event.duration }); syncNativePlayback('time'); break
      case 'propertychange': syncNativePlayback(event.property === 'rate' ? 'rate' : 'volume'); break
      case 'presentationchange': commitPlayback({ presentationMode: event.mode }, 'presentation'); syncNativePlayback('presentation'); break
      case 'ended': subtitleController?.ended(); setState('ended'); commitPlayback({ buffering: false, seeking: false, paused: true }, 'state'); syncNativePlayback('state'); break
      case 'error': emitError(event.error); break
      case 'loading': if (currentState !== 'closed') setState('loading'); syncNativePlayback('state'); break
    }
  }

  const handleCustomEvent = (event: CustomPipelineEvent, loadEpoch: number): void => {
    if (closed || loadEpoch !== epoch || activePipeline?.kind !== 'custom-video' || currentState === 'error') return
    switch (event.type) {
      case 'ready': {
        customPipelineReady = true
        publishCustomReady()
        break
      }
      case 'playing': customPlayingIntent = true; customBuffering = false; customSeeking = false; aiPipeline?.resume(); renderLoop?.start(); subtitleController?.play(); setState('playing'); syncCustomPlayback('state'); break
      case 'paused': customPlayingIntent = false; customBuffering = false; renderLoop?.pause(); subtitleController?.pause(); if (currentState !== 'ended') setState('paused'); syncCustomPlayback('state'); break
      case 'seeking': customSeeking = true; customBuffering = false; renderLoop?.stop(true); aiPipeline?.reset(activePipeline.pipeline.epoch); subtitleController?.seekStarted(); setState('seeking'); syncCustomPlayback('state'); break
      case 'seeked': customSeeking = false; customBuffering = false; if (event.resume === 'playing') { customPlayingIntent = true; aiPipeline?.resume(); renderLoop?.start() } else customPlayingIntent = false; subtitleController?.seekCompleted(); setState(event.resume); syncCustomPlayback('state'); break
      case 'frameavailable': emit('frameavailable', { queuedFrames: event.queuedFrames, bufferedDuration: event.bufferedDuration }); syncCustomPlayback('buffer'); break
      case 'audiostatechange': emit('audiostatechange', { state: event.stats.outputState, stats: event.stats }); break
      case 'audiounderrun': emit('audiounderrun', { count: event.stats.underruns, bufferedDuration: event.stats.bufferedDuration }); break
      case 'clockupdate': subtitleController?.clockUpdate(); emit('clockupdate', { clock: event.clock }); syncCustomPlayback('time'); break
      case 'buffering': customBuffering = customPlayingIntent; emit('buffering', { bufferedAhead: event.bufferedAhead }); syncCustomPlayback('buffer'); break
      case 'ended': customPlayingIntent = false; customBuffering = false; customSeeking = false; renderLoop?.stop(true); subtitleController?.ended(); setState('ended'); syncCustomPlayback('state'); break
      case 'error': emitError(event.error); break
    }
  }

  const publishCustomReady = (): void => {
    if (!customPipelineReady || (customRendererRequired && activeRenderer?.state !== 'ready')) return
    const wasReady = currentState === 'ready'
    setState('ready')
    if (!wasReady && currentSelection) emit('ready', { selection: currentSelection })
    syncCustomPlayback('load')
  }

  const handleRendererEvent = (event: RendererEvent, loadEpoch: number): void => {
    if (closed || loadEpoch !== epoch || activePipeline?.kind !== 'custom-video' || !activeRenderer) return
    if (event.type === 'state') {
      // A completed GPU output can still be waiting for its clock slot. Device
      // recovery must discard it as well as any inference that is still pending.
      if (event.current === 'lost' || event.current === 'rebuilding') renderLoop?.stop(true)
      else if (event.current === 'ready' && customPlayingIntent && !customSeeking) renderLoop?.start()
      emit('rendererstatechange', { kind: event.kind, previous: event.previous, current: event.current, reason: event.reason })
    } else if (event.type === 'fallback') {
      emit('rendererchange', { previous: event.previous, current: event.current, reason: event.reason })
    } else if (event.type === 'stats') {
      emit('rendererstats', { stats: event.stats })
    } else if (event.type === 'error') {
      emit('error', { error: { code: event.error.code, message: event.error.message, recoverable: event.error.recoverable } })
    }
  }

  const handleAiEvent = (event: AiPipelineEvent, loadEpoch: number): void => {
    if (closed || loadEpoch !== epoch || activePipeline?.kind !== 'custom-video') return
    if (aiPipeline) activePipeline.pipeline.setVideoLookahead(aiPipeline.lookaheadFrames)
    if (event.type === 'qualitychange' && event.previous !== undefined && event.current !== undefined) {
      emit('qualitychange', { previous: event.previous, current: event.current, reasons: [event.reason] })
    } else if (event.type === 'error') {
      emit('error', { error: { code: ErrorCodes.RENDERER_AI_PIPELINE_FAILED, message: event.reason, recoverable: true } })
    } else if (event.type === 'fallback' && event.error === undefined) {
      emit('error', { error: { code: ErrorCodes.RENDERER_AI_PIPELINE_FAILED, message: `AI post-processing fell back to passthrough: ${event.reason}`, recoverable: true } })
    }
    syncCustomPlayback('ai')
  }

  const handleSubtitleEvent = (event: import('@mx-player-max/subtitles').SubtitleManagerEvent, loadEpoch: number): void => {
    if (closed || loadEpoch !== epoch) return
    switch (event.type) {
      case 'trackchange': emit('subtitletrackchange', event); break
      case 'cuechange': emit('subtitlecuechange', event); break
      case 'statechange': emit('subtitlestatechange', event); break
      case 'stylechange': emit('subtitlestylechange', event); break
      case 'warning':
        emit('subtitlewarning', event)
        if (event.diagnostic.severity === 'error') {
          emit('error', { error: { code: event.diagnostic.code, message: event.diagnostic.message, recoverable: true } })
        }
        break
    }
  }

  const setupSubtitles = async (
    source: SourceDescriptor,
    media: MediaDescriptor,
    loadEpoch: number,
    resolvedTarget: ResolvedVideoTarget,
    surface: HTMLVideoElement | HTMLCanvasElement | null,
    rendererKind: CustomRendererKind | null,
    subtitleOptions: MXPlayerOptions['subtitles'],
  ): Promise<void> => {
    let controller: CoreSubtitleController | null = null
    try {
      controller = new CoreSubtitleController({
        source,
        media,
        target: resolvedTarget,
        surface,
        rendererKind,
        ...(subtitleOptions === undefined ? {} : { subtitleOptions }),
        ...(activePipeline?.kind === 'custom-video' ? {
          getCustomClock: () => activePipeline?.kind === 'custom-video' ? activePipeline.pipeline.audioClock : null,
          getCustomPlaying: () => activePipeline?.kind === 'custom-video' && activePipeline.pipeline.audioClock.running,
        } : {}),
        onEvent: (event) => handleSubtitleEvent(event, loadEpoch),
      })
      subtitleController = controller
      await controller.initialize()
    } catch (cause) {
      controller?.close()
      if (subtitleController === controller) subtitleController = null
      if (closed || loadEpoch !== epoch) return
      const safeError = toSubtitleError(cause, ErrorCodes.SUBTITLE_OPERATION_FAILED, 'Subtitle initialization failed', true)
      const code = safeError.code
      emit('error', { error: { code, message: 'Subtitle initialization failed; playback continues', recoverable: true } })
    }
  }

  const engine: MediaEngine = {
    get state() { return currentState },
    get media() { return currentMedia },
    get selection() { return currentSelection },
    get nativeFeatures(): NativeMediaFeatures | null {
      return currentSelection !== null && activePipeline?.kind === 'native' ? activePipeline.pipeline.features : null
    },
    get nativeStats(): NativePlaybackStats | null {
      return currentSelection !== null && activePipeline?.kind === 'native' ? activePipeline.pipeline.stats : null
    },
    get customVideoStats(): CustomVideoStats | null {
      return currentSelection !== null && activePipeline?.kind === 'custom-video' ? activePipeline.pipeline.stats : null
    },
    get customAudioStats(): CustomAudioStats | null {
      return currentSelection !== null && activePipeline?.kind === 'custom-video' ? activePipeline.pipeline.audioStats : null
    },
    get audioClock(): AudioClockSnapshot | null {
      return currentSelection !== null && activePipeline?.kind === 'custom-video' ? activePipeline.pipeline.audioClock : null
    },
    get rendererKind(): CustomRendererKind | null { return currentSelection !== null && activePipeline?.kind === 'custom-video' ? activeRenderer?.kind ?? null : null },
    get rendererState(): RendererState | null { return currentSelection !== null && activePipeline?.kind === 'custom-video' ? activeRenderer?.state ?? null : null },
    get rendererStats(): RendererStats | null { return currentSelection !== null && activePipeline?.kind === 'custom-video' ? activeRenderer?.stats ?? null : null },
    get subtitleTracks(): readonly SubtitleTrack[] { return subtitleController?.tracks ?? [] },
    get selectedSubtitleTrack(): string | null { return subtitleController?.selectedTrackId ?? null },
    get subtitleState(): SubtitleState { return subtitleController?.state ?? 'disabled' },
    get subtitleStyle(): SubtitleCueStyle { return subtitleController?.style ?? { ...DEFAULT_SUBTITLE_STYLE } },
    get playback(): PlaybackSnapshot { return playbackSnapshot },
    get decisionTrace(): PlaybackDecisionTrace | null { return currentDecisionTrace },

    on<K extends EngineEventName>(event: K, listener: EngineEventListener<K>): () => void {
      let eventListeners = listeners.get(event)
      if (!eventListeners) {
        eventListeners = new Set()
        listeners.set(event, eventListeners)
      }
      const stored = listener as unknown as (payload: unknown) => void
      eventListeners.add(stored)
      return () => engine.off(event, listener)
    },

    off<K extends EngineEventName>(event: K, listener: EngineEventListener<K>): void {
      listeners.get(event)?.delete(listener as unknown as (payload: unknown) => void)
    },

    once<K extends EngineEventName>(event: K, listener: EngineEventListener<K>): () => void {
      const wrapped = ((payload: EngineEventMap[K]) => {
        engine.off(event, wrapped)
        listener(payload)
      }) as EngineEventListener<K>
      return engine.on(event, wrapped)
    },

    async load(options: MXPlayerOptions): Promise<void> {
      ensureOpen()
      const loadEpoch = ++epoch
      const previousSelection = currentSelection?.backend ?? null
      disposePipeline()
      currentOptions = options
      // A switch replays the ledger, so only a host-driven load starts a fresh one.
      if (!switchingRenderMode) externalSubtitleTracks = []
      currentMedia = null
      currentSelection = null
      currentDecisionTrace = null
      customPipelineReady = false
      customRendererRequired = false
      playbackSnapshot = createPlaybackSnapshot(loadEpoch)
      commitPlayback({ state: 'loading', lastError: null }, 'load')
      setState('loading')
      const requestedIntent = options.intent ?? 'normal'
      const filterEnabled = options.customVideo?.filter !== undefined && options.customVideo.filter.kind !== 'none'
      const intent = filterEnabled && (requestedIntent === 'normal' || requestedIntent === 'low-power') ? 'filters' : requestedIntent

      try {
        target = resolveVideoTarget(options.target)
        validateSource(options.source)
        const reader = createRangeLoader(options.source)
        probeReader = reader
        let containerSelection: Awaited<ReturnType<typeof probeContainer>> | null = null
        try {
          containerSelection = await probeContainer(reader)
        } finally {
          try { containerSelection?.demuxer.close() } finally {
            reader.close()
            if (probeReader === reader) probeReader = null
          }
        }
        if (loadEpoch !== epoch || closed) throw loadAborted(intent)
        const media = containerSelection.metadata.media
        currentMedia = media
        const capabilities = await detectCapabilities({ includeWasm: false })
        const report = await probeMediaCapabilities(media, { snapshot: capabilities })
        const wasmSession = createWasmSession(options.wasmBaseUrl, media.tracks, options.wasmVideoDecoders, dependencies.wasmReviewGate)
        const context = createCapabilityContext(capabilities, report, wasmSession?.declarations, WEBCODECS_CODEC_SCOPE, describeWasmFrameOutput())
        context.wasmAudioBackend = 'webcodecs'
        emit('capabilities', { context })
        const policy = createPlatformPolicy(capabilities)
        const strategy = createStrategyEngine(policy)
        const evaluation = typeof strategy.evaluate === 'function'
          ? strategy.evaluate(media, intent, context)
          : legacyStrategyEvaluation(strategy.select(media, intent, context))
        publishDecisionTrace(createDecisionTrace(evaluation, media, intent, loadEpoch, Date.now()))
        if (evaluation.rankedCandidates.length === 0) {
          throw createEngineError(ErrorCodes.STRATEGY_NO_VIABLE_BACKEND, 'No verified playback candidate is available', false)
        }

        const result = await runCandidateAttempts<{
          readonly selection: PlaybackSelection
          activate(): void
        }>({
          candidates: evaluation.rankedCandidates,
          isSessionActive: () => !closed && loadEpoch === epoch,
          createInactiveError: () => loadAborted(intent),
          getErrorCode: (cause, candidate) => candidateErrorCode(cause, candidate),
          isRecoverable: (cause) => isCandidateInitializationRecoverable(cause),
          onAttempt: (attempt) => {
            const candidate = evaluation.rankedCandidates[attempt.index]
            const trace = currentDecisionTrace
            if (!candidate || !trace || trace.sessionEpoch !== loadEpoch) return
            const next = attempt.status === 'initializing'
              ? beginDecisionAttempt(trace, candidate, attempt.index, Date.now())
              : attempt.status === 'failed'
                ? failDecisionAttempt(trace, candidate, attempt.index, attempt.errorCode ?? ErrorCodes.CUSTOM_OPERATION_FAILED, Date.now())
                : selectDecisionAttempt(trace, candidate, attempt.index, Date.now())
            publishDecisionTrace(next)
          },
          createScope: (candidate, attemptContext): CandidateAttemptScope<{
            readonly selection: PlaybackSelection
            activate(): void
          }> => createCandidateScope(candidate, attemptContext),
        })

        result.value.activate()
        if (!target) throw createEngineError(ErrorCodes.ENGINE_INVALID_TARGET, 'Subtitle target is unavailable', false)
        if (activePipeline?.kind === 'native') {
          await setupSubtitles(options.source, media, loadEpoch, target, target.video, null, options.subtitles)
          if (options.autoplay === true) {
            try { await activePipeline.pipeline.play() } catch (cause) {
              const error = toEngineError(cause, ErrorCodes.NATIVE_AUTOPLAY_BLOCKED, 'Autoplay was blocked by the browser')
              if (error.code === ErrorCodes.NATIVE_OPERATION_FAILED) {
                throw createEngineError(ErrorCodes.NATIVE_AUTOPLAY_BLOCKED, 'Autoplay was blocked by the browser', true, cause)
              }
              throw error
            }
          }
        } else if (activePipeline?.kind === 'custom-video') {
          await setupSubtitles(options.source, media, loadEpoch, target, customCanvas?.canvas ?? null, activeRenderer?.kind ?? null, options.subtitles)
          if (loadEpoch !== epoch || closed) throw loadAborted(intent)
          if (options.autoplay === true) await activePipeline.pipeline.play()
        }
        return

        function createCandidateScope(
          candidate: Readonly<BackendCandidate>,
          attemptContext: CandidateAttemptContext,
        ): CandidateAttemptScope<{ readonly selection: PlaybackSelection; activate(): void }> {
          let candidateCapabilities = capabilities
          let playbackSelection = selectionForCandidate(candidate, intent, candidateCapabilities, report, evaluation.selection)
          const bufferedEvents: Array<() => void> = []
          let committed = false
          let activated = false
          const dispatch = (callback: () => void): void => {
            if (activated) callback()
            else if (attemptContext.isActive() || committed) bufferedEvents.push(callback)
          }
          return {
            async initialize(): Promise<void> {
              if (!target) target = resolveVideoTarget(options.target)
              if (candidate.kind === 'html-video') {
                if (intent !== 'normal' && intent !== 'low-power') {
                  throw createEngineError(ErrorCodes.NATIVE_BACKEND_UNAVAILABLE, 'The native backend cannot provide frame access', true)
                }
                if (options.source.kind === 'url' && options.source.headers && Object.keys(options.source.headers).length > 0) {
                  throw createEngineError(ErrorCodes.NATIVE_CUSTOM_HEADERS_UNSUPPORTED, 'Custom headers cannot be sent by an HTML video element', true)
                }
                const contentType = report.native.video.contentType ?? report.native.audio.contentType
                if (report.native.playable !== 'supported' || !contentType) {
                  throw createEngineError(ErrorCodes.NATIVE_NOT_SUPPORTED, 'The media is not supported by the native video path', true)
                }
                if (!target.video) throw createEngineError(ErrorCodes.ENGINE_INVALID_TARGET, 'Native playback requires a video element or container target', false)
                const nativePipeline = new NativeMediaPipeline(target.video, {
                  isActive: () => !closed && loadEpoch === epoch && (attemptContext.isActive() || committed),
                  onEvent: (event) => dispatch(() => handleNativeEvent(event, loadEpoch)),
                })
                activePipeline = { kind: 'native', pipeline: nativePipeline }
                await nativePipeline.load(options.source, contentType, options.native)
                if (!attemptContext.isActive()) throw loadAborted(intent)
                previewManager = new NativePreviewController({
                  source: options.source,
                  contentType,
                  ...(options.native === undefined ? {} : { native: options.native }),
                  epoch: loadEpoch,
                  duration: media.duration,
                  ownerDocument: target.target.ownerDocument ?? null,
                })
                return
              }

              if (candidate.kind !== 'webcodecs' && candidate.kind !== 'wasm') {
                throw createEngineError(ErrorCodes.CUSTOM_BACKEND_UNAVAILABLE, `The ${candidate.kind} backend has no Core adapter`, true)
              }
              const isWasmCandidate = candidate.kind === 'wasm'
              if (isWasmCandidate) {
                candidateCapabilities = await detectWasmCapabilities(capabilities)
                if (!attemptContext.isActive()) throw loadAborted(intent)
                playbackSelection = selectionForCandidate(candidate, intent, candidateCapabilities, report, evaluation.selection)
              }
              const shouldCreateRenderer = dependencies.createRenderer !== undefined || dependencies.createCustomPipeline === undefined
              if ((intent === 'normal' || intent === 'low-power') && !shouldCreateRenderer) {
                throw createEngineError(ErrorCodes.CUSTOM_BACKEND_UNAVAILABLE, 'The selected custom path cannot provide complete playback without a renderer', true)
              }
              if (!isWasmCandidate && (!capabilities.webCodecsVideo || report.webCodecs.video.status !== 'supported' || !report.query.video)) {
                throw createEngineError(ErrorCodes.WEBCODECS_NOT_SUPPORTED, 'The selected video configuration is not supported by WebCodecs', true)
              }
              const hasAudioTrack = media.tracks.some((track) => track.kind === 'audio')
              if (isWasmCandidate && hasAudioTrack && candidate.audioBackend !== 'webcodecs') {
                throw createEngineError(ErrorCodes.CUSTOM_AUDIO_BACKEND_UNAVAILABLE, 'The WASM video candidate requires a verified existing audio backend', true)
              }
              if (hasAudioTrack && (!capabilities.webCodecsAudio || report.webCodecs.audio.status !== 'supported' || !report.query.audio)) {
                throw createEngineError(ErrorCodes.CUSTOM_AUDIO_BACKEND_UNAVAILABLE, 'The selected audio configuration is not supported by WebCodecs', true)
              }
              const wasmDecoder = isWasmCandidate ? wasmSession?.select(candidate.videoCodec) ?? null : null
              if (isWasmCandidate && (!wasmSession || !wasmDecoder)) {
                throw createEngineError(ErrorCodes.CUSTOM_BACKEND_UNAVAILABLE, 'The selected WASM decoder is unavailable for this video track', true)
              }
              releaseUnusedOwnedVideo()
              customRendererRequired = shouldCreateRenderer
              if (shouldCreateRenderer) customCanvas = createCustomCanvasTarget(target)
              customPreviewProvider = options.preview?.provider
              previewManager = new PreviewManager({
                epoch: loadEpoch,
                duration: media.duration,
                ...(customPreviewProvider === undefined ? {} : { provider: customPreviewProvider }),
              })
              if (intent === 'ai-enhance' && playbackSelection.aiPlan?.proposedTier === 'off') {
                dispatch(() => emit('error', { error: { code: ErrorCodes.RENDERER_AI_UNSUPPORTED, message: 'AI post-processing is unavailable; continuing with passthrough', recoverable: true } }))
              }
              const pipelineOptions: CustomMediaPipelineOptions = {
                source: options.source,
                media,
                capabilityReport: report,
                capabilities: candidateCapabilities,
                ...(options.customVideo === undefined ? {} : { customVideo: options.customVideo }),
                ...(options.customAudio === undefined ? {} : { customAudio: options.customAudio }),
                callbacks: {
                  isActive: () => !closed && loadEpoch === epoch && (attemptContext.isActive() || committed),
                  onEvent: (event) => dispatch(() => handleCustomEvent(event, loadEpoch)),
                },
                ...(wasmSession === null || wasmDecoder === null ? {} : {
                  dependencies: {
                    decoderConfig: wasmDecoder.registration.configuration(wasmDecoder.track),
                    decoderConfigSupported: true,
                    createDecoder: (callbacks) => wasmDecoder.registration.create({
                      callbacks,
                      baseUrl: wasmSession.baseUrl,
                      track: wasmDecoder.track,
                      capabilities: candidateCapabilities,
                    }),
                  },
                }),
              }
              const customPipeline = dependencies.createCustomPipeline?.(pipelineOptions) ?? new CustomMediaPipeline(pipelineOptions)
              activePipeline = { kind: 'custom-video', pipeline: customPipeline }
              await customPipeline.initialize()
              if (shouldCreateRenderer && customCanvas) {
                const rendererOptions: RendererFactoryOptions = {
                  capabilities: candidateCapabilities,
                  ...(options.customVideo?.renderer === undefined ? {} : { preference: options.customVideo.renderer }),
                  ...(options.customVideo?.filter === undefined ? {} : { filter: options.customVideo.filter }),
                  ...(options.customVideo?.render === undefined ? {} : { transform: options.customVideo.render }),
                  ...(options.customVideo?.preserveHdr === undefined ? {} : { preserveHdr: options.customVideo.preserveHdr }),
                  onEvent: (event) => dispatch(() => handleRendererEvent(event, loadEpoch)),
                }
                activeRenderer = dependencies.createRenderer?.(rendererOptions)
                  ?? createRenderer(options.customVideo?.renderer ?? 'auto', rendererOptions)
                await activeRenderer.attach(customCanvas.canvas)
                const renderer = activeRenderer
                const rendererDevice = renderer.kind === 'webgpu' ? renderer.device : null
                const rendererDevice2 = rendererDevice
                const decodedSource = 'decodedFrameSource' in customPipeline ? customPipeline.decodedFrameSource : null
                const softwareGpu = capabilities.webGpuFeatures.isFallbackAdapter === true
                const capabilityReason: AiUnavailableReason | null = !rendererDevice2 || !decodedSource
                  ? 'renderer-path'
                  : softwareGpu ? 'device-capability' : null
                let rt4kSrModel: ReturnType<typeof parseMxai> | undefined
                let rifeModel: ReturnType<typeof parseMxai> | undefined
                let aiRequestTail: Promise<void> = Promise.resolve()

                const loadModel = async (
                  manifest: typeof RT4KSR_X2_MANIFEST,
                  cached: ReturnType<typeof parseMxai> | undefined,
                  label: string,
                ): Promise<ReturnType<typeof parseMxai>> => {
                  if (cached) return cached
                  if (options.aiModelBaseUrl === undefined) {
                    throw createEngineError(ErrorCodes.RENDERER_AI_MODEL_LOAD_FAILED, 'No aiModelBaseUrl is configured for AI post-processing', true)
                  }
                  try {
                    const asset = await loadAiModelAsset(manifest, 'f32', { baseUrl: options.aiModelBaseUrl })
                    return parseMxai(asset.bytes)
                  } catch (cause) {
                    throw createEngineError(aiModelErrorCode(cause), `${label} model load failed`, true, cause)
                  }
                }

                /**
                 * Build only the stages the request actually switches on, and attach
                 * them to the pipeline that may already exist. Nothing is downloaded
                 * or allocated for a toggle that stays off.
                 */
                const applyAiRequestNow = async (request: AiPostProcessRequest): Promise<void> => {
                  if (closed || loadEpoch !== epoch) throw loadAborted(intent)
                  if (capabilityReason !== null || !rendererDevice2 || !decodedSource) {
                    throw createEngineError(ErrorCodes.RENDERER_AI_UNSUPPORTED, 'AI post-processing is unavailable for this session', true)
                  }
                  let superResolution: WebGpuSuperResolutionStage | undefined
                  let interpolation: WebGpuInterpolationStage | undefined
                  const sourceFps = customPipeline.videoTrack.frameRate ?? 30
                  const interpolationFps = options.aiPostProcess?.interpolation === 'target-120' ? 120 : options.aiPostProcess?.interpolation === 'target-60' ? 60 : Math.min(60, sourceFps * 2)
                  const resumeAfter = customPipeline.playing
                  if (resumeAfter) customPipeline.pause()
                  renderLoop?.pause()
                  await renderLoop?.settlePending()
                  try {
                    aiRuntimeState = 'loading'
                    if (committed) syncCustomPlayback('ai')
                    if (request.superResolution === true && aiPipeline?.hasSuperResolution !== true) {
                      rt4kSrModel = await loadModel(RT4KSR_X2_MANIFEST, rt4kSrModel, 'RT4KSR')
                      if (closed || loadEpoch !== epoch) throw loadAborted(intent)
                      superResolution = new WebGpuSuperResolutionStage({ device: rendererDevice2, model: rt4kSrModel })
                    }
                    if (request.interpolation === true && aiPipeline?.hasInterpolation !== true) {
                      rifeModel = await loadModel(RIFE_V425_MANIFEST, rifeModel, 'RIFE')
                      if (closed || loadEpoch !== epoch) throw loadAborted(intent)
                      interpolation = new WebGpuInterpolationStage({ device: rendererDevice2, model: rifeModel,
                        ...(options.aiPostProcess?.sceneCutProtection === undefined ? {} : { sceneCutProtection: options.aiPostProcess.sceneCutProtection }),
                        ...(options.aiPostProcess?.sceneCutDetection === undefined ? {} : { sceneCutDetection: options.aiPostProcess.sceneCutDetection }),
                      })
                    }
                    if (aiPipeline) {
                      aiPipeline.attachStages({
                        ...(interpolation === undefined ? {} : { interpolation }),
                        ...(superResolution === undefined ? {} : { superResolution }),
                      })
                      aiPipeline.setStages(request)
                    } else if (interpolation || superResolution) {
                      aiPipeline = new AiPipeline({
                        upstream: decodedSource,
                        ...(interpolation === undefined ? {} : { interpolation }),
                        ...(superResolution === undefined ? {} : { superResolution }),
                        interpolationEnabled: request.interpolation === true,
                        superResolutionEnabled: request.superResolution === true,
                        initialTier: playbackSelection.aiPlan?.proposedTier ?? 'medium',
                        targetFps: request.interpolation === true ? interpolationFps : sourceFps,
                        sourceFps,
                        ...(options.aiPostProcess?.frameBudgetRatio === undefined ? {} : { frameBudgetRatio: options.aiPostProcess.frameBudgetRatio }),
                        ...(options.aiPostProcess?.allowDegradation === undefined ? {} : { allowDegradation: options.aiPostProcess.allowDegradation }),
                        ...(options.aiPostProcess?.maxTier === undefined ? {} : { maxTier: options.aiPostProcess.maxTier }),
                        onEvent: (event) => dispatch(() => handleAiEvent(event, loadEpoch)),
                      })
                    } else {
                      aiRuntimeState = 'idle'
                      return
                    }
                    interpolation = undefined
                    superResolution = undefined
                    aiPipeline.configureCadence(aiPipeline.diagnostics.requestedInterpolation ? interpolationFps : sourceFps)
                    aiRuntimeState = 'calibrating'
                    if (committed) syncCustomPlayback('ai')
                    if (request.interpolation === true || request.superResolution === true) {
                      const track = customPipeline.videoTrack
                      await aiPipeline.calibrate(rendererDevice2, track.width ?? 1, track.height ?? 1)
                      if (closed || loadEpoch !== epoch) throw loadAborted(intent)
                    }
                    aiRuntimeState = 'ready'
                  } catch (cause) {
                    if (loadEpoch === epoch) aiRuntimeState = 'failed'
                    interpolation?.close()
                    superResolution?.close()
                    if (isEngineError(cause)) throw cause
                    throw createEngineError(ErrorCodes.RENDERER_AI_PIPELINE_FAILED, 'The AI post-processing pipeline could not be created', true, cause)
                  } finally {
                    if (resumeAfter && !closed && loadEpoch === epoch) await customPipeline.play()
                  }
                  // Interpolation synthesises between two decoded frames, so the queue
                  // has to hold the successor of the frame at the clock.
                  customPipeline.setVideoLookahead(aiPipeline.lookaheadFrames)
                }
                const applyAiRequest = (request: AiPostProcessRequest): Promise<void> => {
                  const task = aiRequestTail.then(() => applyAiRequestNow(request))
                  aiRequestTail = task.catch(() => {})
                  return task
                }

                aiControl = { reason: capabilityReason, modelConfigured: options.aiModelBaseUrl !== undefined, apply: applyAiRequest }

                if (intent === 'ai-enhance' && capabilityReason === null) {
                  // Requested up front: build the stages now so the first frame is enhanced.
                  // `aiPlan` is the strategy's device-capability recommendation; the
                  // `aiPostProcess` config is the application's explicit opt-out.
                  const bootstrap = {
                    superResolution: options.aiPostProcess?.superResolution !== 'off' && playbackSelection.aiPlan?.superResolution !== false,
                    interpolation: options.aiPostProcess?.interpolation !== 'off' && playbackSelection.aiPlan?.interpolation === true,
                  }
                  if (bootstrap.superResolution || bootstrap.interpolation) {
                    try {
                      await applyAiRequest(bootstrap)
                    } catch (cause) {
                      const error = toEngineError(cause, ErrorCodes.RENDERER_AI_PIPELINE_FAILED, 'AI post-processing could not start')
                      dispatch(() => emit('error', { error: { code: error.code, message: error.message, recoverable: true } }))
                    }
                  }
                }
                renderLoop = new CustomRenderLoop({
                  readVideoFrame: () => customPipeline.readVideoFrame(),
                  keepAliveWhenEmpty: capabilityReason === null,
                  prefetch: capabilityReason === null,
                  ...(aiControl?.reason !== null ? {} : {
                    readRenderableFrame: async (): Promise<CustomRenderableFrame | null> => {
                      const active = aiPipeline
                      if (!active) {
                        const decoded = await customPipeline.readVideoFrame()
                        return decoded === null ? null : { kind: 'video', frame: decoded }
                      }
                      const clock = customPipeline.audioClock
                      const processed = await active.submitFrameAt(active.nextRequestTime(clock.mediaTime, clock.playbackRate), clock.epoch, clock.playbackRate)
                      // Not `processed.timestamp`: interpolation keeps reading the earlier
                      // of its two inputs for every phase between them, so the chain
                      // reports how far the queue may actually be released.
                      const detached = customPipeline.consumeFramesThrough(active.consumedThrough)
                      if (!processed) {
                        for (const value of detached) safeCloseVideoFrame(value.frame)
                        return null
                      }
                      if (processed.location === 'cpu') {
                        const delivered = detached.find((value) => value.frame === processed.frame)
                        for (const value of detached) if (value !== delivered) safeCloseVideoFrame(value.frame)
                        if (!delivered) return { kind: 'video', frame: { frame: processed.frame.clone(), timestamp: processed.timestamp, duration: null, epoch: clock.epoch } }
                        return { kind: 'video', frame: delivered }
                      }
                      for (const value of detached) safeCloseVideoFrame(value.frame)
                      return { kind: 'gpu', frame: { ...processed, epoch: clock.epoch }, ...(processed.completion ? { completion: processed.completion } : {}) }
                    },
                  }),
                  getClock: () => customPipeline.audioClock,
                  getClockWakeupIntervalMs: () => aiPipeline?.interpolationEnabled || aiPipeline?.superResolutionEnabled ? 4 : null,
                  onPresented: (sample, enhanced) => {
                    aiPipeline?.notePresented(enhanced)
                    dispatch(() => emit('videopresentation', { sample, sessionEpoch: loadEpoch }))
                  },
                  renderer,
                  isActive: () => !closed && loadEpoch === epoch && activePipeline?.kind === 'custom-video',
                  onError: (error) => dispatch(() => handleRendererEvent({ type: 'error', kind: renderer.kind, error }, loadEpoch)),
                })
              }
            },
            commit() {
              currentSelection = playbackSelection
              committed = true
              return {
                selection: playbackSelection,
                activate(): void {
                  if (activated) return
                  activated = true
                  observePresentation(loadEpoch)
                  emit('backendchange', { previous: previousSelection, current: playbackSelection.backend, reason: 'strategy-selection' })
                  for (const event of bufferedEvents.splice(0)) event()
                  if (activePipeline?.kind === 'custom-video') publishCustomReady()
                },
              }
            },
            dispose(): void { disposePipeline() },
          }
        }
      } catch (cause) {
        if (loadEpoch !== epoch || closed) throw loadAborted(intent, cause)
        const error = mapLoadError(cause, intent)
        const traceAtFailure = currentDecisionTrace as PlaybackDecisionTrace | null
        if (traceAtFailure?.sessionEpoch === loadEpoch && traceAtFailure.status !== 'selected') {
          publishDecisionTrace(failDecisionTrace(traceAtFailure, error.code, Date.now()))
        }
        if (error.code === ErrorCodes.NATIVE_AUTOPLAY_BLOCKED || error.code === ErrorCodes.AUDIO_AUTOPLAY_BLOCKED) {
          if (currentState !== 'ready') setState('ready')
          emit('error', { error: publicEngineError(error) })
        } else {
          emitError(error)
          disposePipeline()
        }
        throw error
      }
    },

    async play(): Promise<void> {
      ensureOpen()
      if (!activePipeline) throw createEngineError(ErrorCodes.NATIVE_OPERATION_FAILED, 'No media is loaded', true)
      await activePipeline.pipeline.play()
    },

    pause(): void {
      ensureOpen()
      activePipeline?.pipeline.pause()
    },

    async seek(time: Micros): Promise<void> {
      ensureOpen()
      if (!activePipeline) throw createEngineError(ErrorCodes.NATIVE_OPERATION_FAILED, 'No media is loaded', true)
      if (activePipeline.kind === 'native') await activePipeline.pipeline.seek(time / 1_000_000)
      else await activePipeline.pipeline.seek(time)
    },

    setPlaybackRate(rate: number): void {
      ensureOpen()
      if (!activePipeline) throw createEngineError(ErrorCodes.NATIVE_OPERATION_FAILED, 'No media is loaded', true)
      activePipeline.pipeline.setPlaybackRate(rate)
      subtitleController?.rateChanged()
      syncPlayback('rate')
    },

    setVolume(volume: number): void {
      ensureOpen()
      if (!activePipeline) throw createEngineError(ErrorCodes.NATIVE_OPERATION_FAILED, 'No media is loaded', true)
      activePipeline.pipeline.setVolume(volume)
      syncPlayback('volume')
    },

    setMuted(muted: boolean): void {
      ensureOpen()
      if (!activePipeline) throw createEngineError(ErrorCodes.NATIVE_OPERATION_FAILED, 'No media is loaded', true)
      activePipeline.pipeline.setMuted(muted)
      syncPlayback('volume')
    },

    async setAiPostProcess(request: AiPostProcessRequest): Promise<void> {
      ensureOpen()
      const control = aiControl
      if (activePipeline?.kind !== 'custom-video' || !control) {
        throw createEngineError(ErrorCodes.RENDERER_AI_UNSUPPORTED, 'AI post-processing requires an active WebGPU custom session', true)
      }
      try { await control.apply(request) }
      finally { if (!closed && control === aiControl) syncCustomPlayback('ai') }
    },

    async setVideoFilter(filter: VideoFilterOptions): Promise<void> {
      ensureOpen()
      /**
       * A filter needs the custom pipeline. Rather than telling the host to reload, migrate the
       * session: `switchRenderMode` preserves the position, the epoch chain and the subtitle
       * selection, so a filter can be applied to a Native session the way a viewer expects.
       */
      if (activePipeline?.kind !== 'custom-video' || !activeRenderer) {
        if (!currentOptions) throw createEngineError(ErrorCodes.RENDERER_BACKEND_UNAVAILABLE, 'No media is loaded', true)
        await engine.switchRenderMode({ pipeline: 'custom', customVideo: { ...currentOptions.customVideo, filter } })
        return
      }
      activeRenderer.setFilter(filter)
    },

    /**
     * Move the loaded media onto the other pipeline without the host re-issuing `load()`.
     *
     * Phase 6 only chose a pipeline at load time, so turning a filter on -- or coming back off the
     * custom path -- meant the host had to reload and the viewer lost their position, their sidecar
     * subtitle tracks and their place in the epoch chain. The renderer and the decoder are fixed
     * when a session is created, so a switch is still a rebuild underneath; what changes is that the
     * engine performs it and carries the session state across.
     *
     * Continuity is defined as: position is restored by seeking the new pipeline to where the old one
     * was, the epoch strictly increases (a rebuild is a new session for every epoch-keyed consumer,
     * so pretending otherwise would let stale frames and stale PCM through), external subtitle tracks
     * are re-added in order and the previous selection is reselected, and playback resumes only if it
     * was playing. On failure the previous options are restored and reloaded, so a rejected switch
     * leaves a playing session rather than a dead one.
     */
    async switchRenderMode(request: { pipeline: 'native' | 'custom'; customVideo?: MXPlayerOptions['customVideo'] }): Promise<void> {
      ensureOpen()
      const previousOptions = currentOptions
      if (!previousOptions || !activePipeline) {
        throw createEngineError(ErrorCodes.RENDERER_BACKEND_UNAVAILABLE, 'No media is loaded', true)
      }
      if (switchingRenderMode) {
        throw createEngineError(ErrorCodes.RENDERER_BACKEND_UNAVAILABLE, 'A render-mode switch is already in progress', true)
      }
      const already = request.pipeline === 'native' ? activePipeline.kind === 'native' : activePipeline.kind === 'custom-video'
      if (already && request.customVideo === undefined) return

      const resumeAt = playbackSnapshot.currentTime
      const wasPlaying = playbackSnapshot.state === 'playing'
      const selectedSubtitle = subtitleController?.selectedTrackId ?? null
      const restoreTracks = [...externalSubtitleTracks]
      /**
       * `normal` is the only intent that keeps the native candidate rankable, and `filters` is the
       * lowest intent that requires frame access. An explicit AI intent is preserved, since dropping
       * to `filters` would silently disable the AI plan the host asked for.
       */
      const intent = request.pipeline === 'native'
        ? 'normal' as const
        : previousOptions.intent === 'ai-enhance' || previousOptions.intent === 'frame-access'
          ? previousOptions.intent
          : 'filters' as const
      const nextOptions: MXPlayerOptions = {
        ...previousOptions,
        intent,
        ...(request.pipeline === 'native'
          // A lingering filter would re-derive the `filters` intent and defeat the switch.
          ? { customVideo: { ...previousOptions.customVideo, filter: { kind: 'none' } } }
          : { customVideo: { ...previousOptions.customVideo, ...request.customVideo } }),
      }

      switchingRenderMode = true
      try {
        await engine.load(nextOptions)
        await restoreSession(resumeAt, wasPlaying, restoreTracks, selectedSubtitle)
      } catch (cause) {
        // Leave the viewer with the session they had rather than a torn-down one.
        try {
          await engine.load(previousOptions)
          await restoreSession(resumeAt, wasPlaying, restoreTracks, selectedSubtitle)
        } catch { /* the original failure is the one worth reporting */ }
        throw cause
      } finally {
        switchingRenderMode = false
      }
    },

    setVideoTransform(transform: VideoTransformOptions): void {
      ensureOpen()
      if (activePipeline?.kind !== 'custom-video' || !activeRenderer) throw createEngineError(ErrorCodes.RENDERER_BACKEND_UNAVAILABLE, 'A Custom renderer is not active', true)
      activeRenderer.setTransform(transform)
    },
    listSubtitleTracks(): readonly SubtitleTrack[] { return subtitleController?.listTracks() ?? [] },
    addSubtitleTrack(source: ExternalSubtitleSourceDescriptor, options?: SubtitleTrackOptions): Promise<SubtitleTrack> {
      if (!subtitleController) return Promise.reject(createEngineError(ErrorCodes.SUBTITLE_OPERATION_FAILED, 'No media is loaded for subtitles', true))
      return subtitleController.addTrack(source, options).then((track) => {
        // Remembered so a render-mode switch, which rebuilds the subtitle controller, can restore it.
        externalSubtitleTracks.push({ id: track.id, source, ...(options === undefined ? {} : { options }) })
        return track
      })
    },
    selectSubtitleTrack(trackId: string | null): Promise<void> {
      if (!subtitleController) return Promise.reject(createEngineError(ErrorCodes.SUBTITLE_OPERATION_FAILED, 'No media is loaded for subtitles', true))
      return subtitleController.selectTrack(trackId)
    },
    removeSubtitleTrack(trackId: string): void {
      if (!subtitleController) throw createEngineError(ErrorCodes.SUBTITLE_OPERATION_FAILED, 'No media is loaded for subtitles', true)
      externalSubtitleTracks = externalSubtitleTracks.filter((entry) => entry.id !== trackId)
      subtitleController.removeTrack(trackId)
    },
    closeSubtitles(): void { subtitleController?.closeSubtitles() },
    setSubtitleStyle(style: SubtitleCueStyle): void {
      if (!subtitleController) throw createEngineError(ErrorCodes.SUBTITLE_OPERATION_FAILED, 'No media is loaded for subtitles', true)
      subtitleController.setStyle(style)
    },
    resetSubtitleStyle(): void {
      if (!subtitleController) throw createEngineError(ErrorCodes.SUBTITLE_OPERATION_FAILED, 'No media is loaded for subtitles', true)
      subtitleController.resetStyle()
    },
    attachSubtitleOverlay(host?: HTMLElement): void {
      if (!subtitleController) throw createEngineError(ErrorCodes.SUBTITLE_OVERLAY_UNAVAILABLE, 'Subtitle overlay is not available', true)
      try { subtitleController.attachOverlay(host) } catch { throw createEngineError(ErrorCodes.SUBTITLE_OVERLAY_UNAVAILABLE, 'Subtitle overlay is not available', true) }
    },
    detachSubtitleOverlay(): void { subtitleController?.detachOverlay() },

    readVideoFrame(): Promise<DecodedVideoFrame | null> {
      try { ensureOpen() } catch (cause) { return Promise.reject(cause) }
      if (activePipeline?.kind !== 'custom-video') {
        return Promise.reject(createEngineError(ErrorCodes.CUSTOM_FRAME_ACCESS_UNAVAILABLE, 'The active native pipeline does not expose VideoFrame objects', false))
      }
      return activePipeline.pipeline.readVideoFrame()
    },

    requestPreview(request: MediaPreviewRequest): Promise<MediaPreviewImage | null> {
      try { ensureOpen() } catch (cause) { return Promise.reject(cause) }
      if (!previewManager) return Promise.resolve(null)
      return previewManager.request(request)
    },

    async requestFullscreen(): Promise<void> {
      ensureOpen()
      if (!target) throw createEngineError(ErrorCodes.NATIVE_FULLSCREEN_UNSUPPORTED, 'Fullscreen requires an active playback target', true)
      if (activePipeline?.kind === 'native') {
        await activePipeline.pipeline.requestFullscreen(target.container ?? subtitleController?.fullscreenHost ?? undefined)
      } else {
        const element = target.target
        const fullscreenEnabled = element.ownerDocument?.fullscreenEnabled === true
        if (!fullscreenEnabled || typeof element.requestFullscreen !== 'function') throw createEngineError(ErrorCodes.NATIVE_FULLSCREEN_UNSUPPORTED, 'Fullscreen is not supported by the playback host', true)
        try { await Promise.resolve(element.requestFullscreen()) } catch (cause) { throw createEngineError(ErrorCodes.NATIVE_FULLSCREEN_BLOCKED, 'Fullscreen was blocked by the browser', true, cause) }
      }
      commitPlayback({ presentationMode: 'fullscreen' }, 'presentation')
    },

    async exitFullscreen(): Promise<void> {
      ensureOpen()
      if (activePipeline?.kind === 'native') await activePipeline.pipeline.exitFullscreen()
      else {
        const doc = target?.target.ownerDocument ?? (typeof document === 'undefined' ? null : document)
        if (!doc || typeof doc.exitFullscreen !== 'function') throw createEngineError(ErrorCodes.NATIVE_FULLSCREEN_UNSUPPORTED, 'Fullscreen is not supported by this document', true)
        await Promise.resolve(doc.exitFullscreen())
      }
      commitPlayback({ presentationMode: 'inline' }, 'presentation')
    },

    async requestPictureInPicture(): Promise<void> {
      ensureOpen()
      if (activePipeline?.kind !== 'native') throw createEngineError(ErrorCodes.NATIVE_PIP_UNSUPPORTED, 'Picture-in-Picture requires a native video element or a later custom renderer', true)
      await activePipeline.pipeline.requestPictureInPicture()
      commitPlayback({ presentationMode: 'picture-in-picture' }, 'presentation')
    },

    async exitPictureInPicture(): Promise<void> {
      ensureOpen()
      if (activePipeline?.kind !== 'native') throw createEngineError(ErrorCodes.NATIVE_PIP_UNSUPPORTED, 'Picture-in-Picture requires a native video element or a later custom renderer', true)
      await activePipeline.pipeline.exitPictureInPicture()
      commitPlayback({ presentationMode: 'inline' }, 'presentation')
    },

    close(): void {
      if (closed) return
      closed = true
      ++epoch
      if (currentDecisionTrace) publishDecisionTrace(closeDecisionTrace(currentDecisionTrace, Date.now()))
      disposePipeline()
      currentMedia = null
      currentSelection = null
      setState('closed')
      listeners.clear()
    },
  }

  return engine
}

function validateSource(source: SourceDescriptor): void {
  if (source.kind === 'file') {
    if (!source.file || typeof source.file !== 'object') throw createEngineError(ErrorCodes.NATIVE_SOURCE_INVALID, 'The local media source is invalid', false)
    return
  }
  try {
    const base = typeof document !== 'undefined' ? document.baseURI : undefined
    const parsed = new URL(source.url, base)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol')
  } catch (cause) {
    throw createEngineError(ErrorCodes.NATIVE_SOURCE_INVALID, 'The remote media source must use HTTP or HTTPS', false, cause)
  }
}

function createCustomCanvasTarget(resolved: ResolvedVideoTarget | null): ResolvedCustomCanvasTarget {
  if (!resolved) throw createEngineError(ErrorCodes.RENDERER_TARGET_INVALID, 'A Custom renderer has no output target', false)
  if (isCanvasTarget(resolved.target)) return { canvas: resolved.target, restore: () => {} }
  const doc = resolved.target.ownerDocument
  if (!doc) throw createEngineError(ErrorCodes.RENDERER_TARGET_INVALID, 'A Custom renderer target has no owner document', false)
  let canvas: HTMLCanvasElement
  try { canvas = doc.createElement('canvas') }
  catch (cause) { throw createEngineError(ErrorCodes.RENDERER_TARGET_INVALID, 'The Custom renderer canvas could not be created', false, cause) }
  try {
    if (resolved.container) {
      canvas.style.display = 'block'
      canvas.style.width = '100%'
      canvas.style.height = '100%'
      resolved.container.appendChild(canvas)
      return { canvas, restore: () => { canvas.parentNode?.removeChild(canvas) } }
    }
    const video = resolved.video
    const parent = video?.parentNode
    if (!video || !parent || typeof (parent as { replaceChild?: unknown }).replaceChild !== 'function') throw new Error('detached-target')
    parent.replaceChild(canvas, video)
    return {
      canvas,
      restore: () => {
        if (canvas.parentNode && typeof (canvas.parentNode as { replaceChild?: unknown }).replaceChild === 'function') {
          canvas.parentNode.replaceChild(video, canvas)
        }
      },
    }
  } catch (cause) {
    throw createEngineError(ErrorCodes.RENDERER_TARGET_INVALID, 'The Custom renderer canvas could not be attached', false, cause)
  }
}

function isCanvasTarget(value: HTMLElement): value is HTMLCanvasElement {
  if (typeof HTMLCanvasElement !== 'undefined' && value instanceof HTMLCanvasElement) return true
  return String((value as { tagName?: unknown }).tagName ?? '').toLowerCase() === 'canvas'
}

function toMicrosValue(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return null
  const micros = Math.round(value)
  return Number.isSafeInteger(micros) && micros >= 0 ? micros : null
}

function secondsToMicrosValue(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return null
  return toMicrosValue(value * 1_000_000)
}

function computeSnapshotBufferedAhead(
  ranges: readonly { start: number; end: number }[],
  currentTime: number | null,
): number {
  if (currentTime === null) return 0
  for (const range of ranges) if (currentTime >= range.start && currentTime <= range.end) return Math.max(0, range.end - currentTime)
  return 0
}

function appendPlayedRange(ranges: RawPlaybackRange[], currentTime: number): void {
  const previous = ranges[ranges.length - 1]
  if (!previous) {
    ranges.push({ start: currentTime, end: currentTime })
    return
  }
  const lower = Math.min(previous.end, currentTime)
  const upper = Math.max(previous.end, currentTime)
  if (upper - lower <= 2_000_000) {
    previous.end = upper
    previous.start = Math.min(previous.start, lower)
  } else {
    ranges.push({ start: currentTime, end: currentTime })
  }
  if (ranges.length > 96) ranges.splice(0, ranges.length - 96)
}

function legacyStrategyEvaluation(selection: PlaybackSelection): StrategyEvaluation {
  const candidate = cloneBackendCandidate(selection.backend)
  return {
    baseCandidates: [cloneBackendCandidate(candidate)],
    adjustments: [],
    rankedCandidates: [candidate],
    selection,
  }
}

function selectionForCandidate(
  candidate: Readonly<BackendCandidate>,
  intent: PlaybackSelection['intent'],
  capabilities: PlaybackSelection['capabilities'],
  mediaCapabilities: PlaybackSelection['mediaCapabilities'],
  template: PlaybackSelection | null,
): PlaybackSelection {
  const selection: PlaybackSelection = {
    backend: cloneBackendCandidate(candidate),
    intent,
    capabilities,
    mediaCapabilities,
  }
  if (template?.aiPlan) {
    selection.aiPlan = {
      interpolation: template.aiPlan.interpolation,
      superResolution: template.aiPlan.superResolution,
      proposedTier: template.aiPlan.proposedTier,
      reasons: [...template.aiPlan.reasons],
    }
  }
  return selection
}

function cloneBackendCandidate(candidate: Readonly<BackendCandidate>): BackendCandidate {
  return {
    ...candidate,
    reasons: [...candidate.reasons],
    requires: [...candidate.requires],
  }
}

function candidateErrorCode(cause: unknown, candidate: Readonly<BackendCandidate>): string {
  if (isEngineError(cause)) return cause.code
  return candidate.kind === 'html-video' ? ErrorCodes.NATIVE_OPERATION_FAILED : ErrorCodes.CUSTOM_OPERATION_FAILED
}

function isCandidateInitializationRecoverable(cause: unknown): boolean {
  if (!isEngineError(cause)) return true
  return cause.code !== ErrorCodes.ENGINE_CLOSED
    && cause.code !== ErrorCodes.ENGINE_INVALID_TARGET
    && cause.code !== ErrorCodes.NATIVE_SOURCE_INVALID
    && cause.code !== ErrorCodes.NATIVE_ABORTED
    && cause.code !== ErrorCodes.WEBCODECS_ABORTED
    && cause.code !== ErrorCodes.WASM_ABORTED
}

function mapLoadError(cause: unknown, intent: MXPlayerOptions['intent']): EngineErrorException {
  const customIntent = intent !== undefined && intent !== 'normal' && intent !== 'low-power'
  const code = typeof cause === 'object' && cause !== null && 'code' in cause ? String((cause as { code?: unknown }).code) : ''
  if (isEngineError(cause) && (customIntent || code.startsWith('CUSTOM_') || code.startsWith('WEBCODECS_') || code.startsWith('WASM_') || code.startsWith('AUDIO_') || code.startsWith('RENDERER_'))) return cause as EngineErrorException
  if (code === ErrorCodes.RANGE_CORS_FAILED) return createEngineError(ErrorCodes.NATIVE_CORS_FAILED, 'The remote media failed CORS validation', true, cause)
  if (code === ErrorCodes.RANGE_NETWORK_FAILED) return createEngineError(ErrorCodes.NATIVE_NETWORK_FAILED, 'The remote media network request failed', true, cause)
  if (code === ErrorCodes.RANGE_ABORTED) return createEngineError(ErrorCodes.NATIVE_ABORTED, 'The media load was aborted', true, cause)
  if (code === ErrorCodes.STRATEGY_NO_VIABLE_BACKEND) {
    return customIntent
      ? createEngineError(ErrorCodes.CUSTOM_BACKEND_UNAVAILABLE, 'The media has no supported WebCodecs frame-access path', false, cause)
      : createEngineError(ErrorCodes.NATIVE_NOT_SUPPORTED, 'The media has no supported native playback path', false, cause)
  }
  if (code === ErrorCodes.CONTAINER_UNSUPPORTED) return createEngineError(ErrorCodes.NATIVE_NOT_SUPPORTED, 'The media container is not supported', false, cause)
  if (isEngineError(cause)) return cause as EngineErrorException
  return createEngineError(customIntent ? ErrorCodes.CUSTOM_OPERATION_FAILED : ErrorCodes.NATIVE_OPERATION_FAILED, 'The media could not be loaded', true, cause)
}

function toEngineError(cause: unknown, fallbackCode: string, message: string): EngineErrorException {
  if (isEngineError(cause)) return cause as EngineErrorException
  return createEngineError(fallbackCode, message, true, cause)
}

function aiModelErrorCode(cause: unknown): typeof ErrorCodes.RENDERER_AI_MODEL_LOAD_FAILED | typeof ErrorCodes.RENDERER_AI_MODEL_HASH_MISMATCH {
  return String(cause).toLowerCase().includes('hash')
    ? ErrorCodes.RENDERER_AI_MODEL_HASH_MISMATCH
    : ErrorCodes.RENDERER_AI_MODEL_LOAD_FAILED
}

function loadAborted(intent: MXPlayerOptions['intent'], cause?: unknown): EngineErrorException {
  const customIntent = intent !== undefined && intent !== 'normal' && intent !== 'low-power'
  return createEngineError(customIntent ? ErrorCodes.WEBCODECS_ABORTED : ErrorCodes.NATIVE_ABORTED, 'The media load was superseded', true, cause)
}

function safeCloseVideoFrame(frame: VideoFrame): void {
  try { frame.close() } catch { /* best effort */ }
}

function publicEngineError(error: EngineError): EngineError {
  return { code: error.code, message: error.message, recoverable: error.recoverable }
}
