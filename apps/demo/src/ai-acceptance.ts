import { MXPlayer } from '@mx-player-max/sdk'
import { attachPlayerUi, type PlayerUiController } from '@mx-player-max/ui'
import type { AiPostProcessDiagnostics } from '@mx-player-max/types'

export interface AiAcceptanceSnapshot {
  readonly state: string
  readonly elapsedMs: number
  readonly firstFrameMs: number | null
  readonly firstEnhancedFrameMs: number | null
  /** First observed AudioWorklet PCM consumption ack; not physical speaker onset. */
  readonly firstPcmMs: number | null
  readonly presentedFrames: number
  readonly uniqueTimestamps: number
  readonly maxSubmissionDriftMicros: number
  readonly presentationIntervalsMs: readonly number[]
  readonly ai: AiPostProcessDiagnostics | null
  readonly aiStatus: MXPlayer['playback']['ai']
  readonly audio: MXPlayer['customAudioStats']
  readonly video: MXPlayer['customVideoStats']
  readonly clock: MXPlayer['audioClock']
  readonly renderer: MXPlayer['rendererStats']
  readonly bufferedAhead: number
  readonly errors: readonly string[]
  readonly isolated: boolean
  readonly currentTime: number | null
  readonly decision: MXPlayer['decisionTrace']
  readonly media: MXPlayer['media']
  readonly rafFps: number
  readonly canvasSize: readonly number[]
}
declare global { interface Window {
  __aiPlayer?: MXPlayer
  __aiSnapshot?: () => AiAcceptanceSnapshot
  __aiUi?: PlayerUiController
} }

/** Actual SDK, demux, WebCodecs, AudioWorklet, AI and WebGPU canvas path. */
export async function runAiAcceptance(): Promise<void> {
  const parameters = new URL(location.href).searchParams
  const root = document.getElementById('root')
  if (!root) throw new Error('AI_ACCEPTANCE_ROOT_MISSING')
  root.innerHTML = '<main><button id="ai-start">Start AI acceptance</button><div id="ai-host" style="width:1280px;height:720px"></div></main>'
  const host = document.getElementById('ai-host')
  const button = document.getElementById('ai-start')
  if (!host || !button) throw new Error('AI_ACCEPTANCE_HOST_MISSING')
  button.addEventListener('click', () => { void start(host, parameters) }, { once: true })
}
async function start(host: HTMLElement, parameters: URLSearchParams): Promise<void> {
  const started = performance.now()
  const errors: string[] = []
  const mode = parameters.get('mode') ?? 'sr'
  const size = /motion-(\d+)x(\d+)-/.exec(parameters.get('sample') ?? 'motion-1280x720-30.webm')
  const inputWidth = Number(parameters.get('input-width') ?? size?.[1] ?? 0)
  const inputHeight = Number(parameters.get('input-height') ?? size?.[2] ?? 0)
  const outputSized = parameters.get('surface') === 'output' && (size !== null || parameters.has('input-width') || parameters.has('input-height'))
  if (outputSized) {
    if (!Number.isSafeInteger(inputWidth) || !Number.isSafeInteger(inputHeight) || inputWidth < 1 || inputHeight < 1 || inputWidth > 8192 || inputHeight > 8192) throw new Error('AI_ACCEPTANCE_INPUT_DIMENSIONS_INVALID')
    const scale = mode === 'rife' ? 1 : 2
    host.style.width = `${inputWidth * scale}px`
    host.style.height = `${inputHeight * scale}px`
  }
  let firstFrameMs: number | null = null, firstEnhancedFrameMs: number | null = null, firstPcmMs: number | null = null
  let lastTime = 0, maxDrift = 0, lastTimestamp = -1, uniqueTimestamps = 0
  const rafTimes: number[] = []
  const measureRaf = (time: number): void => {
    rafTimes.push(time); while (rafTimes.length > 240) rafTimes.shift()
    if ((player.customAudioStats?.renderedFrames ?? 0) > 0) firstPcmMs ??= performance.now() - started
    if (window.__aiPlayer === player) requestAnimationFrame(measureRaf)
  }
  const intervals: number[] = []
  const player = new MXPlayer({
    target: host, source: { kind: 'url', url: new URL(parameters.get('sample') ?? '/ai-media/motion-1280x720-30.webm', location.href).href },
    intent: 'ai-enhance', aiModelBaseUrl: new URL('/models/', location.href).href,
    aiPostProcess: { sceneCutProtection: parameters.get('scene') === 'off' ? 'off' : 'conservative', sceneCutDetection: parameters.get('detector') === 'gpu' ? 'gpu' : 'planar-preferred', interpolation: mode === 'sr' ? 'off' : parameters.get('target') === 'auto' ? 'auto' : parameters.get('target') === '120' ? 'target-120' : 'target-60', superResolution: mode === 'rife' ? 'off' : 'x2', allowDegradation: parameters.get('degrade') === 'true', frameBudgetRatio: Number(parameters.get('budget') ?? '0.6'), maxTier: 'high' },
    customVideo: { renderer: 'webgpu', hardwareAcceleration: 'no-preference', maxDecodedFrames: 12, maxDecodeQueueSize: 8, operationTimeoutMs: 30_000 },
    customAudio: { operationTimeoutMs: 30_000 }, subtitles: { enabled: true },
  })
  window.__aiPlayer = player
  requestAnimationFrame(measureRaf)
  player.on('error', e => { errors.push(e.error.code) })
  player.on('videopresentation', ({ sample }) => {
    const now = performance.now()
    firstFrameMs ??= now - started
    const ai = player.playback.ai.diagnostics
    // Generation can finish while an earlier endpoint still waits for presentation.
    if ((ai?.presentedEnhancedFrames ?? 0) > 0) firstEnhancedFrameMs ??= now - started
    if (lastTime > 0) intervals.push(now - lastTime)
    if (intervals.length > 3600) intervals.shift()
    lastTime = now
    if (sample.timestamp !== lastTimestamp) uniqueTimestamps++
    lastTimestamp = sample.timestamp
    maxDrift = Math.max(maxDrift, Math.abs(sample.driftMicros))
  })
  window.__aiSnapshot = (): AiAcceptanceSnapshot => ({
    state: player.state, elapsedMs: performance.now() - started, firstFrameMs, firstEnhancedFrameMs, firstPcmMs,
    presentedFrames: player.rendererStats?.presentedFrames ?? 0, uniqueTimestamps,
    maxSubmissionDriftMicros: maxDrift, presentationIntervalsMs: [...intervals], ai: player.playback.ai.diagnostics ?? null,
    aiStatus: player.playback.ai, audio: player.customAudioStats, video: player.customVideoStats, clock: player.audioClock,
    renderer: player.rendererStats, bufferedAhead: player.playback.bufferedAhead, errors: [...errors], isolated: crossOriginIsolated,
    currentTime: player.playback.currentTime,
    decision: player.decisionTrace,
    media: player.media,
    rafFps: rafTimes.length < 2 ? 0 : (rafTimes.length - 1) * 1000 / ((rafTimes.at(-1) ?? 0) - (rafTimes[0] ?? 0)),
    canvasSize: [host.querySelector('canvas')?.width ?? 0, host.querySelector('canvas')?.height ?? 0],
  })
  try {
    await player.ready
    const track = player.media?.tracks.find(value => value.kind === 'video')
    if (outputSized && (track?.width !== inputWidth || track.height !== inputHeight)) throw new Error('AI_ACCEPTANCE_INPUT_DIMENSIONS_MISMATCH')
    player.setMuted(true)
    if (parameters.get('ui') === 'true') window.__aiUi = attachPlayerUi(player, host, { locale: 'zh-CN' })
    await player.addSubtitleTrack({ kind: 'file', file: new File(['1\n00:00:01,000 --> 00:59:59,000\nAI motion · 字幕覆盖保持原尺寸'], 'ai-motion.srt'), format: 'srt' }).then(track => player.selectSubtitleTrack(track.id))
    await player.play()
    document.body.dataset.status = 'running'
  } catch (error) {
    errors.push(error instanceof Error ? error.stack ?? error.message : String(error))
    document.body.dataset.status = 'failed'
  }
}
