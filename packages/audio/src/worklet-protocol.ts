import type { AudioOutputState } from '@mx-player-max/types'

export interface WorkletPcmMessage {
  type: 'pcm'
  sequence: number
  epoch: number
  frames: number
  channels: number
  sampleRate: number
  data: ArrayBuffer
}

export interface WorkletResetMessage { type: 'reset'; epoch: number; progressIntervalFrames?: number }
/** No more PCM will arrive in this epoch; draining the final block is normal EOS. */
export interface WorkletEndOfStreamMessage { type: 'end-of-stream'; epoch: number }
export interface WorkletPlaybackMessage { type: 'playback'; paused: boolean; rate: number; epoch: number }
export interface WorkletSharedInitMessage {
  type: 'shared-init'
  epoch: number
  channels: number
  capacityFrames: number
  header: SharedArrayBuffer
  samples: SharedArrayBuffer
}

export type AudioWorkletInputMessage = WorkletPcmMessage | WorkletResetMessage | WorkletPlaybackMessage | WorkletSharedInitMessage | WorkletEndOfStreamMessage

export interface WorkletConsumedMessage { type: 'consumed'; sequence: number; epoch: number; frames: number }
/** Actual cumulative input frames consumed in this epoch, never wall-time estimates. */
export interface WorkletProgressMessage { type: 'progress'; epoch: number; renderedFrames: number }
export interface WorkletProgressReadyMessage { type: 'progress-ready'; epoch: number; intervalFrames: number }
export interface WorkletUnderrunMessage { type: 'underrun'; epoch: number }
export interface WorkletStateMessage { type: 'state'; epoch: number; state: AudioOutputState }
export type AudioWorkletOutputMessage = WorkletConsumedMessage | WorkletProgressMessage | WorkletProgressReadyMessage | WorkletUnderrunMessage | WorkletStateMessage
