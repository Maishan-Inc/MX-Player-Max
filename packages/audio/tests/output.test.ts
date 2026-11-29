import { describe, expect, it, vi } from 'vitest'
import { ErrorCodes } from '@mx-player-max/types'
import {
  AudioWorkletOutput,
  resolveCustomAudioOptions,
  SHARED_AVAILABLE_FRAMES,
  SHARED_CLOSED,
  SHARED_PAUSED,
  type AudioContextLike,
  type AudioMessagePort,
  type AudioOutputRuntime,
  type AudioParamLike,
  type AudioWorkletInputMessage,
  type AudioWorkletNodeLike,
  type AudioWorkletOutputMessage,
  type GainNodeLike,
} from '../src/index'

class FakePort implements AudioMessagePort {
  readonly messages: AudioWorkletInputMessage[] = []
  listener: ((event: MessageEvent<AudioWorkletOutputMessage>) => void) | null = null
  readonly close = vi.fn()
  postMessage(message: AudioWorkletInputMessage): void { this.messages.push(message) }
  addEventListener(_type: 'message', listener: (event: MessageEvent<AudioWorkletOutputMessage>) => void): void { this.listener = listener }
  removeEventListener(): void { this.listener = null }
  respond(message: AudioWorkletOutputMessage): void { this.listener?.({ data: message } as MessageEvent<AudioWorkletOutputMessage>) }
}

function harness(options: { isolated?: boolean; resumeReject?: boolean; workletUnavailable?: boolean } = {}) {
  const port = new FakePort()
  const param: AudioParamLike = { value: 1, cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() }
  const gain: GainNodeLike = { gain: param, connect: vi.fn(), disconnect: vi.fn() }
  const node: AudioWorkletNodeLike = { port, connect: vi.fn(), disconnect: vi.fn() }
  const context: AudioContextLike = {
    sampleRate: 48_000, currentTime: 1, state: 'suspended', destination: {},
    ...(options.workletUnavailable ? {} : { audioWorklet: { addModule: vi.fn(async () => {}) } }), createGain: () => gain,
    resume: options.resumeReject ? vi.fn(async () => { throw new Error('blocked') }) : vi.fn(async () => {}),
    suspend: vi.fn(async () => {}), close: vi.fn(async () => {}),
  }
  const runtime: AudioOutputRuntime = { createContext: () => context, createWorkletNode: () => node }
  const callbacks = { onConsumed: vi.fn(), onUnderrun: vi.fn(), onState: vi.fn() }
  const output = new AudioWorkletOutput({ options: resolveCustomAudioOptions(), capabilities: { crossOriginIsolated: options.isolated ?? false, sharedArrayBuffer: options.isolated ?? false }, callbacks, runtime })
  return { output, port, param, context, callbacks }
}

describe('AudioWorkletOutput', () => {
  it('negotiates shared progress and forwards the actual atomic count before drain', async () => {
    const h = harness({ isolated: true })
    await h.output.initialize(1, 0)
    const init = h.port.messages.find(message => message.type === 'shared-init')
    if (init?.type !== 'shared-init') throw new Error('missing shared descriptor')
    expect(h.port.messages).toContainEqual({ type: 'reset', epoch: 0, progressIntervalFrames: 512 })
    expect(h.output.pcmProgressSupported).toBe(false)
    h.port.respond({ type: 'progress-ready', epoch: 0, intervalFrames: 512 })
    expect(h.output.pcmProgressSupported).toBe(true)
    h.output.play(0)
    const header = new Int32Array(init.header)
    Atomics.store(header, 4, 1024)
    Atomics.store(header, SHARED_AVAILABLE_FRAMES, 4096)
    h.port.respond({ type: 'progress', epoch: 0, renderedFrames: 512 })
    expect(h.callbacks.onConsumed).toHaveBeenLastCalledWith(1024, 0)
    expect(h.output.bufferedFrames).toBe(4096)
    expect(h.output.state).toBe('running')
    const count = h.callbacks.onConsumed.mock.calls.length
    h.port.respond({ type: 'progress', epoch: 0, renderedFrames: 512 })
    h.port.respond({ type: 'progress', epoch: 0, renderedFrames: 2048 })
    h.port.respond({ type: 'progress', epoch: 0, renderedFrames: -1 })
    expect(h.callbacks.onConsumed).toHaveBeenCalledTimes(count)
    h.output.close()
    expect(h.output.pcmProgressSupported).toBe(false)
  })

  it('renegotiates shared feedback on reset and rejects retired epoch progress', async () => {
    const h = harness({ isolated: true })
    await h.output.initialize(1, 0)
    h.port.respond({ type: 'progress-ready', epoch: 0, intervalFrames: 512 })
    h.output.reset(1)
    expect(h.output.pcmProgressSupported).toBe(false)
    expect(h.port.messages).toContainEqual({ type: 'reset', epoch: 1, progressIntervalFrames: 512 })
    h.port.respond({ type: 'progress-ready', epoch: 0, intervalFrames: 512 })
    h.port.respond({ type: 'progress', epoch: 0, renderedFrames: 512 })
    expect(h.output.pcmProgressSupported).toBe(false)
    expect(h.callbacks.onConsumed).not.toHaveBeenCalled()
    h.port.respond({ type: 'progress-ready', epoch: 1, intervalFrames: 128 })
    expect(h.output.pcmProgressSupported).toBe(false)
    h.port.respond({ type: 'progress-ready', epoch: 1, intervalFrames: 512 })
    expect(h.output.pcmProgressSupported).toBe(true)
    const init = h.port.messages.filter(message => message.type === 'shared-init').at(-1)
    if (init?.type !== 'shared-init') throw new Error('missing current descriptor')
    Atomics.store(new Int32Array(init.header), 4, 512)
    h.port.respond({ type: 'progress', epoch: 1, renderedFrames: 512 })
    expect(h.callbacks.onConsumed).toHaveBeenLastCalledWith(512, 1)
    h.output.close()
  })
  it('sends fresh paused shared storage on reset and ignores writes/events from the retired descriptor', async () => {
    const h = harness({ isolated: true })
    await h.output.initialize(1, 0)
    const first = h.port.messages.find(message => message.type === 'shared-init')
    if (first?.type !== 'shared-init') throw new Error('missing initial shared descriptor')
    h.output.play(0)
    h.output.enqueue({ data: Float32Array.of(1, 2), frames: 2, channels: 1, sampleRate: 48_000, timestamp: 0, duration: 42, epoch: 0 })
    h.output.reset(1)
    const second = h.port.messages.filter(message => message.type === 'shared-init').at(-1)
    if (second?.type !== 'shared-init') throw new Error('missing reset shared descriptor')
    expect(second.epoch).toBe(1)
    expect(second.header).not.toBe(first.header)
    expect(second.samples).not.toBe(first.samples)
    expect(second.capacityFrames).toBe(first.capacityFrames)
    expect(Atomics.load(new Int32Array(first.header), SHARED_CLOSED)).toBe(1)
    expect(Atomics.load(new Int32Array(second.header), SHARED_PAUSED)).toBe(1)
    h.output.enqueue({ data: Float32Array.of(101, 102), frames: 2, channels: 1, sampleRate: 48_000, timestamp: 0, duration: 42, epoch: 1 })
    Atomics.add(new Int32Array(first.header), 4, 2)
    Atomics.store(new Int32Array(first.header), SHARED_AVAILABLE_FRAMES, 0)
    h.port.respond({ type: 'underrun', epoch: 0 })
    h.port.respond({ type: 'state', state: 'drained', epoch: 0 })
    expect(h.output.bufferedFrames).toBe(2)
    expect(h.output.renderedFrames).toBe(0)
    expect(h.output.state).toBe('ready')
    expect(h.callbacks.onUnderrun).not.toHaveBeenCalled()
    h.output.close()
  })

  it('forwards actual partial consumption, releases slots separately and renegotiates after reset', async () => {
    const h = harness()
    await h.output.initialize(1, 0)
    expect(h.output.pcmProgressSupported).toBe(false)
    h.port.respond({ type: 'progress-ready', epoch: 0, intervalFrames: 512 })
    expect(h.output.pcmProgressSupported).toBe(true)
    h.output.play(0)
    h.output.enqueue({ data: new Float32Array(960), frames: 960, channels: 1, sampleRate: 48_000, timestamp: 0, duration: 20_000, epoch: 0 })
    h.port.respond({ type: 'progress', epoch: 0, renderedFrames: 512 })
    expect(h.output.renderedFrames).toBe(512); expect(h.output.bufferedFrames).toBe(448); expect(h.output.pendingMessageBlocks).toBe(1)
    h.port.respond({ type: 'progress', epoch: 0, renderedFrames: 960 })
    h.port.respond({ type: 'consumed', epoch: 0, sequence: 1, frames: 960 })
    expect(h.callbacks.onConsumed.mock.calls).toEqual([[512, 0], [960, 0], [960, 0]])
    expect(h.output.pendingMessageBlocks).toBe(0); expect(h.output.renderedFrames).toBe(960)
    h.output.reset(1)
    expect(h.output.pcmProgressSupported).toBe(false); expect(h.output.renderedFrames).toBe(0)
    h.port.respond({ type: 'progress', epoch: 0, renderedFrames: 1000 })
    expect(h.callbacks.onConsumed).toHaveBeenCalledTimes(3)
    h.output.close()
    expect(h.output.bufferedFrames).toBe(0)
  })
  for (const isolated of [false, true]) {
    it(`sends EOF after final PCM, reports terminal drain and clears it on reset (${isolated})`, async () => {
      const h = harness({ isolated })
      await h.output.initialize(1, 0)
      h.output.play(0)
      h.output.enqueue({ data: Float32Array.of(.5), frames: 1, channels: 1, sampleRate: 48_000, timestamp: 0, duration: 21, epoch: 0 })
      h.output.finish(0)
      expect(h.port.messages.at(-1)).toEqual({ type: 'end-of-stream', epoch: 0 })
      expect(() => h.output.enqueue({ data: Float32Array.of(.5), frames: 1, channels: 1, sampleRate: 48_000, timestamp: 21, duration: 21, epoch: 0 })).toThrow()
      if (isolated) {
        const init = h.port.messages.find(message => message.type === 'shared-init')
        if (init?.type !== 'shared-init') throw new Error('missing shared init')
        Atomics.store(new Int32Array(init.header), 4, 1)
        Atomics.store(new Int32Array(init.header), SHARED_AVAILABLE_FRAMES, 0)
      } else h.port.respond({ type: 'consumed', epoch: 0, sequence: 1, frames: 1 })
      h.port.respond({ type: 'state', epoch: 0, state: 'drained' })
      expect(h.output.state).toBe('drained')
      expect(h.output.renderedFrames).toBe(1)
      h.output.reset(1)
      h.output.play(1)
      h.port.respond({ type: 'state', epoch: 0, state: 'drained' })
      expect(h.output.state).toBe('running')
      h.output.enqueue({ data: Float32Array.of(.5), frames: 1, channels: 1, sampleRate: 48_000, timestamp: 0, duration: 21, epoch: 1 })
      h.output.close()
    })
  }

  for (const isolated of [false, true]) {
    it(`restores running from consumed PCM, preserves pause and rejects stale recovery (${isolated ? 'shared' : 'messages'})`, async () => {
      const h = harness({ isolated })
      await h.output.initialize(1, 0)
      h.output.play(0)
      h.port.respond({ type: 'underrun', epoch: 0 })
      expect(h.output.state).toBe('buffering')
      h.output.setPlaybackRate(1.5, 0)
      expect(h.port.messages.at(-1)).toMatchObject({ type: 'playback', paused: false, rate: 1.5, epoch: 0 })
      h.output.enqueue({ data: Float32Array.of(1, 2), frames: 2, channels: 1, sampleRate: 48_000, timestamp: 0, duration: 42, epoch: 0 })
      expect(h.output.state).toBe('buffering')
      if (isolated) {
        const init = h.port.messages.find((message) => message.type === 'shared-init')
        if (init?.type !== 'shared-init') throw new Error('missing shared descriptor')
        Atomics.store(new Int32Array(init.header), 4, 1)
        h.port.respond({ type: 'state', state: 'running', epoch: 0 })
      } else h.port.respond({ type: 'consumed', sequence: 1, frames: 2, epoch: 0 })
      expect(h.output.state).toBe('running')
      expect(h.callbacks.onConsumed).toHaveBeenLastCalledWith(isolated ? 1 : 2, 0)
      h.output.pause(0)
      h.port.respond({ type: 'underrun', epoch: 0 })
      h.port.respond({ type: 'state', state: 'running', epoch: 0 })
      expect(h.output.state).toBe('paused')
      h.output.reset(1)
      h.port.respond({ type: 'state', state: 'running', epoch: 0 })
      expect(h.output.state).toBe('ready')
      h.output.close()
    })
  }

  it('builds node -> gain -> destination and uses bounded MessagePort PCM', async () => {
    const h = harness()
    await h.output.initialize(2, 0)
    expect(h.output.transport).toBe('message-port')
    h.output.enqueue({ data: Float32Array.of(1, 10, 2, 20), frames: 2, channels: 2, sampleRate: 48_000, timestamp: 0, duration: 42, epoch: 0 })
    expect(h.output.pendingMessageBlocks).toBe(1)
    h.port.respond({ type: 'consumed', sequence: 1, epoch: 0, frames: 2 })
    expect(h.callbacks.onConsumed).toHaveBeenCalledWith(2, 0)
    h.output.close()
  })

  it('selects SharedArrayBuffer only for confirmed isolated capability', async () => {
    const h = harness({ isolated: true })
    await h.output.initialize(1, 2)
    expect(h.output.transport).toBe('shared-array-buffer')
    expect(h.port.messages[0]).toMatchObject({ type: 'shared-init', epoch: 2 })
    h.output.setPlaybackRate(1.5, 2)
    h.output.play(2)
    expect(h.port.messages).toContainEqual({ type: 'playback', paused: false, rate: 1.5, epoch: 2 })
    h.output.reset(3)
    expect(h.port.messages).toContainEqual({ type: 'reset', epoch: 3, progressIntervalFrames: 512 })
    h.output.close()
  })

  it('uses GainNode for smooth volume/mute and maps autoplay rejection', async () => {
    const h = harness({ resumeReject: true })
    await h.output.initialize(2, 0)
    h.output.setVolume(0.5)
    h.output.setMuted(true)
    expect(h.param.setTargetAtTime).toHaveBeenLastCalledWith(0, 1, 0.005)
    await expect(h.output.resumeContext()).rejects.toMatchObject({ code: ErrorCodes.AUDIO_AUTOPLAY_BLOCKED })
    h.output.close()
  })

  it('closes a created AudioContext when AudioWorklet is unavailable', async () => {
    const h = harness({ workletUnavailable: true })
    await expect(h.output.initialize(2, 0)).rejects.toMatchObject({ code: ErrorCodes.AUDIO_WORKLET_UNAVAILABLE })
    expect(h.context.close).toHaveBeenCalledOnce()
  })

  /**
   * The shared path seeds the processor epoch through `shared-init`. The MessagePort path has
   * no such message, and the processor drops every `pcm` and `playback` whose epoch differs
   * from its own, so a session on any epoch but 0 rendered silence until it was reset.
   */
  it('seeds the processor epoch when the MessagePort transport is chosen', async () => {
    const h = harness()
    await h.output.initialize(2, 4)
    expect(h.port.messages).toEqual([{ type: 'reset', epoch: 4, progressIntervalFrames: 512 }])
  })

  /**
   * `enqueue` past the pending limit is a hard `AUDIO_BUFFER_OVERFLOW`, and the processor
   * consumes nothing while paused, so producers have to be able to ask first.
   */
  it('refuses further blocks at the pending limit and accepts again once acknowledged', async () => {
    const h = harness()
    await h.output.initialize(1, 0)
    const limit = resolveCustomAudioOptions().maxMessagePortPendingBlocks
    for (let index = 0; index < limit; index += 1) {
      expect(h.output.canAccept(1)).toBe(true)
      h.output.enqueue({ data: Float32Array.of(0.5), frames: 1, channels: 1, sampleRate: 48_000, timestamp: index, duration: 21, epoch: 0 })
    }
    expect(h.output.pendingMessageBlocks).toBe(limit)
    expect(h.output.canAccept(1)).toBe(false)
    expect(() => h.output.enqueue({ data: Float32Array.of(0.5), frames: 1, channels: 1, sampleRate: 48_000, timestamp: limit, duration: 21, epoch: 0 }))
      .toThrowError(expect.objectContaining({ code: ErrorCodes.AUDIO_BUFFER_OVERFLOW }))
    h.port.respond({ type: 'consumed', sequence: 1, epoch: 0, frames: 1 })
    expect(h.output.canAccept(1)).toBe(true)
    h.output.close()
    expect(h.output.canAccept(1)).toBe(false)
  })
})
