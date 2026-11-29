import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErrorCodes, type DemuxPacket } from '@mx-player-max/types'
import {
  AudioDecoderAdapter,
  type AudioDecoderRuntime,
  type AudioDecoderRuntimeCallbacks,
  type EncodedAudioChunkFactory,
} from '../src/index'

class FakeRuntime implements AudioDecoderRuntime {
  state: AudioDecoderRuntime['state'] = 'unconfigured'
  decodeQueueSize = 0
  readonly configure = vi.fn((_config: AudioDecoderConfig) => { this.state = 'configured' })
  readonly decode = vi.fn((_chunk: EncodedAudioChunk) => { this.decodeQueueSize += 1 })
  readonly flush = vi.fn(async () => {})
  readonly reset = vi.fn(() => { this.state = 'unconfigured'; this.decodeQueueSize = 0 })
  readonly close = vi.fn(() => { this.state = 'closed' })
}

function setup() {
  const runtimes: FakeRuntime[] = []
  const callbackSets: AudioDecoderRuntimeCallbacks[] = []
  const onData = vi.fn()
  const onError = vi.fn()
  const onDequeue = vi.fn()
  const onSkippedPacket = vi.fn()
  const chunkFactory: EncodedAudioChunkFactory = { create: vi.fn((init) => init as unknown as EncodedAudioChunk) }
  const adapter = new AudioDecoderAdapter({
    callbacks: { onData, onError, onDequeue, onSkippedPacket }, chunkFactory,
    runtimeFactory: (callbacks) => { callbackSets.push(callbacks); const runtime = new FakeRuntime(); runtimes.push(runtime); return runtime },
  })
  return { adapter, runtimes, callbackSets, onData, onError, onDequeue, onSkippedPacket, chunkFactory }
}

// Let the fake runtime deliver raw PCM; unlike a browser, Node has no AudioData constructor.
function rawOpus(frames = 960, channels = 1): AudioData {
  vi.stubGlobal('AudioData', class { constructor(readonly init: AudioDataInit) {} })
  return {
    sampleRate: 48_000, numberOfFrames: frames, numberOfChannels: channels, timestamp: 0, close: vi.fn(),
    copyTo(target: Float32Array, { planeIndex, frameOffset = 0 }: AudioDataCopyToOptions) {
      for (let i = 0; i < target.length; i++) target[i] = planeIndex * frames + frameOffset + i
    },
  } as unknown as AudioData
}
afterEach(() => vi.unstubAllGlobals())

describe('AudioDecoderAdapter', () => {
  it('releases fully skipped preroll packets only after the decoder accepts them', async () => {
    const h = setup(), header = new Uint8Array(19)
    header.set([79, 112, 117, 115, 72, 101, 97, 100, 1, 1, 208, 7]) // 2000 samples
    await h.adapter.configure({ codec: 'opus', sampleRate: 48_000, numberOfChannels: 1, description: header }, true, 2)
    const value = { ...packet(), data: Uint8Array.of(0xf8, 0) }
    h.runtimes[0]?.decode.mockImplementationOnce(() => { throw new Error('rejected') })
    expect(() => h.adapter.decode(value, 2)).toThrow()
    expect(h.onSkippedPacket).not.toHaveBeenCalled()
    h.adapter.decode(value, 2); h.adapter.decode(value, 2); h.adapter.decode(value, 2)
    expect(h.onSkippedPacket.mock.calls).toEqual([[2], [2]])
    const outputs = [rawOpus(), rawOpus(), rawOpus()]
    for (const output of outputs) h.callbackSets[0]?.output(output)
    for (const output of outputs) expect(output.close).toHaveBeenCalledOnce()
    expect(h.onData.mock.calls[0]?.[0].init.numberOfFrames).toBe(880)
    expect(h.onData).toHaveBeenCalledOnce()
    expect(h.onSkippedPacket).toHaveBeenCalledTimes(2)
    await h.adapter.flush(2)
  })
  it('releases a rejected Opus packet timing and restores its pre-skip for the next decode', async () => {
    const h = setup(), header = new Uint8Array(19)
    header.set([79, 112, 117, 115, 72, 101, 97, 100, 1, 1, 56, 1])
    await h.adapter.configure({ codec: 'opus', sampleRate: 48_000, numberOfChannels: 1, description: header }, true, 0)
    h.runtimes[0]?.decode.mockImplementationOnce(() => { throw new Error('rejected') })
    const value = { ...packet(), duration: null, data: Uint8Array.of(0xf8, 0) }
    expect(() => h.adapter.decode(value, 0)).toThrowError(expect.objectContaining({ code: ErrorCodes.WEBCODECS_AUDIO_DECODE_FAILED }))
    h.adapter.decode({ ...value, timestamp: 100_000 }, 0)
    const data = rawOpus()
    h.callbackSets[0]?.output(data)
    expect(h.onData).toHaveBeenCalledWith(expect.objectContaining({ init: expect.objectContaining({ numberOfFrames: 648 }) }), 0, 100_000)
    await expect(h.adapter.flush(0)).resolves.toBeUndefined()
  })

  it('preserves Opus packet timestamps when the runtime emits a continuous sample timeline', async () => {
    const h = setup()
    const header = new Uint8Array(19)
    header.set([79, 112, 117, 115, 72, 101, 97, 100, 1, 1, 56, 1]) // OpusHead, pre-skip 312
    await h.adapter.configure({ codec: 'opus', sampleRate: 48_000, numberOfChannels: 1, description: header }, true, 3)
    h.adapter.decode({ ...packet(), timestamp: 7_000, duration: null, data: Uint8Array.of(0xf8, 0) }, 3)
    h.adapter.decode({ ...packet(), timestamp: 28_000, duration: null, data: Uint8Array.of(0xf8, 0) }, 3)
    const first = rawOpus()
    const second = { numberOfFrames: 960, sampleRate: 48_000, timestamp: 20_500, close: vi.fn() } as unknown as AudioData
    h.callbackSets[0]?.output(first); h.callbackSets[0]?.output(second)
    expect(h.onData.mock.calls).toEqual([[expect.objectContaining({ init: expect.objectContaining({ numberOfFrames: 648 }) }), 3, 7_000], [second, 3, 28_000]])
    expect(h.onError).not.toHaveBeenCalled()
  })

  it('applies OpusHead pre-skip exactly once without mutating the probed header or mixing stereo planes', async () => {
    const h = setup(), bytes = new Uint8Array(27), header = bytes.subarray(4, 23)
    header.set([79, 112, 117, 115, 72, 101, 97, 100, 1, 2, 56, 1])
    await h.adapter.configure({ codec: 'opus', sampleRate: 48_000, numberOfChannels: 2, description: header }, true, 0)
    const configured = h.runtimes[0]!.configure.mock.calls[0]![0]
    expect(Array.from(new Uint8Array(configured.description as ArrayBuffer))).toEqual([...header.slice(0, 10), 0, 0, ...header.slice(12)])
    expect([...header.slice(10, 12)]).toEqual([56, 1])
    h.adapter.decode({ ...packet(), data: Uint8Array.of(0xf8, 0) }, 0)
    const input = rawOpus(960, 2)
    h.callbackSets[0]?.output(input)
    const { numberOfFrames, data } = h.onData.mock.calls[0]![0].init
    expect(numberOfFrames).toBe(648)
    expect([data[0], data[647], data[648], data[1295]]).toEqual([312, 959, 1272, 1919])
    expect(input.close).toHaveBeenCalledOnce()
    await h.adapter.flush(0)
  })

  it('acknowledges preroll that rounds up to the whole packet at a lower PCM rate', async () => {
    const h = setup(), header = new Uint8Array(19)
    header.set([79, 112, 117, 115, 72, 101, 97, 100, 1, 1, 119, 0])
    await h.adapter.configure({ codec: 'opus', sampleRate: 24_000, numberOfChannels: 1, description: header }, true, 1)
    h.adapter.decode({ ...packet(), data: Uint8Array.of(0x80, 0) }, 1) // 120 samples at 48 kHz
    const data = { sampleRate: 24_000, numberOfFrames: 60, numberOfChannels: 1, close: vi.fn() } as unknown as AudioData
    h.callbackSets[0]?.output(data)
    expect(data.close).toHaveBeenCalledOnce()
    expect(h.onSkippedPacket.mock.calls).toEqual([[1]])
    expect(h.onData).not.toHaveBeenCalled()
    expect(h.onError).not.toHaveBeenCalled()
    await h.adapter.flush(1)
  })

  it('bounds Opus timing reservations and rejects unexpected output instead of assigning another packet timestamp', async () => {
    const h = setup()
    await h.adapter.configure({ codec: 'opus', sampleRate: 48_000, numberOfChannels: 1 }, true, 0)
    h.adapter.decode({ ...packet(), data: Uint8Array.of(0xf8, 0) }, 0)
    const data = { numberOfFrames: 480, sampleRate: 48_000, close: vi.fn() } as unknown as AudioData
    h.callbackSets[0]?.output(data)
    expect(data.close).toHaveBeenCalledOnce()
    expect(h.onData).not.toHaveBeenCalled()
    expect(h.onError).toHaveBeenCalledWith(expect.objectContaining({ code: ErrorCodes.WEBCODECS_AUDIO_DATA_INVALID }), 0)
    await h.adapter.reset(1)
    await h.adapter.configure({ codec: 'opus', sampleRate: 48_000, numberOfChannels: 1 }, true, 1)
    for (let index = 0; index < 1024; index++) h.adapter.decode({ ...packet(), timestamp: index * 20_000, data: Uint8Array.of(0xf8, 0) }, 1)
    expect(() => h.adapter.decode({ ...packet(), data: Uint8Array.of(0xf8, 0) }, 1)).toThrowError(expect.objectContaining({ code: ErrorCodes.WEBCODECS_AUDIO_CONFIG_INVALID }))
  })

  it('validates Opus TOC frame counts and carries 2.5/10/60 ms packet timing', async () => {
    const h = setup()
    await h.adapter.configure({ codec: 'opus', sampleRate: 48_000, numberOfChannels: 1 }, true, 0)
    for (const [toc, frames] of [[0x80, 120], [0x60, 480], [0x18, 2880]] as const) {
      h.adapter.decode({ ...packet(), timestamp: frames, data: Uint8Array.of(toc, 0) }, 0)
      const data = { numberOfFrames: frames, sampleRate: 48_000, close: vi.fn() } as unknown as AudioData
      h.callbackSets[0]?.output(data)
      expect(h.onData).toHaveBeenLastCalledWith(data, 0, frames)
    }
    expect(() => h.adapter.decode({ ...packet(), data: Uint8Array.of(0xfb, 0) }, 0)).toThrowError(expect.objectContaining({ code: ErrorCodes.WEBCODECS_AUDIO_CONFIG_INVALID }))
    expect(() => h.adapter.decode({ ...packet(), data: Uint8Array.of(0xfb, 7) }, 0)).toThrowError(expect.objectContaining({ code: ErrorCodes.WEBCODECS_AUDIO_CONFIG_INVALID }))
  })

  it('configures verified audio and decodes compressed packets', async () => {
    const h = setup()
    await h.adapter.configure(config(), true, 2)
    h.adapter.decode(packet(), 2)
    expect(h.runtimes[0]?.configure).toHaveBeenCalledWith(config())
    expect(h.chunkFactory.create).toHaveBeenCalledWith(expect.objectContaining({ type: 'key', data: packet().data }))
    expect(h.adapter.decodeQueueSize).toBe(1)
  })

  it('forwards AudioData/dequeue/error with the active epoch', async () => {
    const h = setup()
    await h.adapter.configure(config(), true, 4)
    const data = { close: vi.fn() } as unknown as AudioData
    h.callbackSets[0]?.output(data)
    h.callbackSets[0]?.dequeue()
    h.callbackSets[0]?.error(new Error('private'))
    expect(h.onData).toHaveBeenCalledWith(data, 4)
    expect(h.onDequeue).toHaveBeenCalledWith(4)
    expect(h.onError).toHaveBeenCalledWith(expect.objectContaining({ code: ErrorCodes.WEBCODECS_AUDIO_DECODE_FAILED }), 4)
  })

  it('assigns the new epoch before a synchronous runtime callback', async () => {
    const h = setup()
    h.runtimes[0]?.configure.mockImplementationOnce(() => { h.callbackSets[0]?.error(new Error('synchronous')) })
    await h.adapter.configure(config(), true, 9)
    expect(h.onError).toHaveBeenCalledWith(expect.objectContaining({ code: ErrorCodes.WEBCODECS_AUDIO_DECODE_FAILED }), 9)
  })

  it('requires reconfigure after reset and closes stale generation output', async () => {
    const h = setup()
    await h.adapter.configure(config(), true, 0)
    await h.adapter.reset(1)
    expect(() => h.adapter.decode(packet(), 1)).toThrowError(expect.objectContaining({ code: ErrorCodes.WEBCODECS_AUDIO_ABORTED }))
    await h.adapter.configure(config(), true, 1)
    const close = vi.fn()
    h.callbackSets[0]?.output({ close } as unknown as AudioData)
    expect(close).toHaveBeenCalledOnce()
    expect(h.onData).not.toHaveBeenCalled()
  })

  it('maps configure/decode/flush/reset failures and closes idempotently', async () => {
    const h = setup()
    h.runtimes[0]?.configure.mockImplementationOnce(() => { throw new Error('configure') })
    await expect(h.adapter.configure(config(), true, 0)).rejects.toMatchObject({ code: ErrorCodes.WEBCODECS_AUDIO_CONFIGURE_FAILED })
    const d = setup(); await d.adapter.configure(config(), true, 0)
    d.runtimes[0]?.decode.mockImplementationOnce(() => { throw new Error('decode') })
    expect(() => d.adapter.decode(packet(), 0)).toThrowError(expect.objectContaining({ code: ErrorCodes.WEBCODECS_AUDIO_DECODE_FAILED }))
    d.runtimes[0]?.flush.mockRejectedValueOnce(new Error('flush'))
    await expect(d.adapter.flush(0)).rejects.toMatchObject({ code: ErrorCodes.WEBCODECS_AUDIO_FLUSH_FAILED })
    d.adapter.close(); d.adapter.close()
    expect(d.runtimes[0]?.close).toHaveBeenCalledOnce()
  })
})

function config(): AudioDecoderConfig { return { codec: 'mp3', sampleRate: 48_000, numberOfChannels: 2 } }
function packet(): DemuxPacket { return { trackId: 2, kind: 'audio', timestamp: 0, duration: 20_000, keyframe: true, data: Uint8Array.of(1) } }
