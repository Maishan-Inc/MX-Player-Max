import { describe, expect, it, vi } from 'vitest'
import { createCustomHarness, FakeAudioData, packet } from './custom-fakes'

function audioPacket(timestamp: number, duration = 10_000) {
  return packet(timestamp, { trackId: 2, kind: 'audio', duration, keyframe: true })
}

/**
 * The processor renders nothing while paused, and `startBufferDuration` on its own can fill the
 * MessagePort queue, so the block that arrived before the first `consumed` ack used to hit the
 * hard `AUDIO_BUFFER_OVERFLOW` inside `enqueue` and kill the session. Decoded PCM the transport
 * has no room for is held by the controller instead, counted as buffered, and handed over as
 * soon as the processor acknowledges a block.
 */
describe('CustomMediaPipeline audio holdback', () => {
  it('reserves delayed AudioDecoder outputs after dequeue reports zero, until PCM actually arrives', async () => {
    const harness = createCustomHarness({ audio: true, customAudio: { maxDecodeQueueSize: 2 },
      responses: [{ packets: Array.from({ length: 30 }, (_, index) => audioPacket(index * 5_000, 5_000)), endOfStream: false }] })
    try {
      await harness.pipeline.initialize()
      const decoder = harness.audioDecoder()
      if (!decoder) throw new Error('missing audio decoder')
      decoder.decode.mockImplementation((value, epoch) => {
        decoder.decoded.push({ packet: value, epoch })
        decoder.callbacks.onDequeue(epoch)
      })
      await harness.pipeline.play()
      await vi.waitFor(() => expect(decoder.decoded).toHaveLength(2))
      expect(decoder.decodeQueueSize).toBe(0)
      decoder.emitData(new FakeAudioData({ timestamp: 0, frames: 240 }))
      await vi.waitFor(() => expect(decoder.decoded).toHaveLength(3))
      expect(harness.pipeline.audioStats?.overflows).toBe(0)
      expect(harness.events.filter(event => event.type === 'error')).toEqual([])
    } finally { harness.pipeline.close() }
  })
  it('bounds startup holdback by the existing decoder budget and stops refilling when paused', async () => {
    const harness = createCustomHarness({ audio: true, customAudio: { maxDecodeQueueSize: 2 },
      responses: [{ packets: Array.from({ length: 30 }, (_, index) => audioPacket(index * 5_000, 5_000)), endOfStream: false }] })
    try {
      await harness.pipeline.initialize()
      const output = harness.audioOutput()
      if (!output) throw new Error('missing audio fake')
      Object.defineProperty(output, 'pendingMessageBlocks', { get: () => output.blocks.length })
      await harness.pipeline.play()
      await vi.waitFor(() => expect(harness.audioDecoder()?.decoded).toHaveLength(10))
      expect(output.blocks).toHaveLength(8)
      expect(harness.pipeline.audioStats?.bufferedFrames).toBe(2400)
      expect(harness.events.filter(event => event.type === 'playing')).toEqual([])
      harness.pipeline.pause()
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(harness.audioDecoder()?.decoded).toHaveLength(10)
      expect(harness.pipeline.audioStats?.overflows).toBe(0)
      expect(harness.events.filter(event => event.type === 'error')).toEqual([])
    } finally { harness.pipeline.close() }
  })
  it('fills the unchanged startup duration through bounded holdback when a cropped first block fills MessagePort slots', async () => {
    // 31 + 7*1024 = 7199 frames, one frame below the default 150ms at 48kHz.
    const durations = [646, ...Array<number>(8).fill(21_333)]
    let timestamp = 0
    const packets = durations.map(duration => { const value = audioPacket(timestamp, duration); timestamp += duration; return value })
    const harness = createCustomHarness({ audio: true, responses: [{ packets, endOfStream: false }] })
    try {
      await harness.pipeline.initialize()
      const output = harness.audioOutput()
      if (!output) throw new Error('missing audio fake')
      Object.defineProperty(output, 'pendingMessageBlocks', { get: () => output.blocks.length })
      await harness.pipeline.play()
      await vi.waitFor(() => expect(harness.events.filter(event => event.type === 'playing')).toHaveLength(1))
      expect(output.blocks).toHaveLength(8)
      expect(harness.pipeline.audioStats?.bufferedFrames).toBe(8223)
      expect(harness.audioDecoder()?.decoded).toHaveLength(9)
      expect(harness.pipeline.audioStats?.overflows).toBe(0)
      output.consume(31)
      expect(output.blocks).toHaveLength(8)
      expect(harness.pipeline.audioStats?.bufferedFrames).toBe(8192)
      expect(harness.events.filter(event => event.type === 'error')).toEqual([])
    } finally { harness.pipeline.close() }
  })
  it('holds decoded PCM the transport cannot take, then hands it over on acknowledgement', async () => {
    const harness = createCustomHarness({
      audio: true,
      customAudio: { maxMessagePortPendingBlocks: 1 },
      responses: [{ packets: [audioPacket(0)], endOfStream: false }],
    })
    await harness.pipeline.initialize()
    await harness.pipeline.play()
    const output = harness.audioOutput()
    const decoder = harness.audioDecoder()
    if (!output || !decoder) throw new Error('missing audio fakes')
    await vi.waitFor(() => expect(output.blocks).toHaveLength(1))

    decoder.emitData(new FakeAudioData({ timestamp: 10_000, frames: 480 }), 0)

    // Transport holds one block, the controller holds the other. Nothing dropped, no error.
    expect(output.blocks).toHaveLength(1)
    expect(harness.pipeline.audioStats).toMatchObject({ decodedBlocks: 2, bufferedFrames: 960, overflows: 0 })
    expect(harness.events.filter((event) => event.type === 'error')).toHaveLength(0)

    output.consume(480, 0)
    await vi.waitFor(() => expect(harness.pipeline.audioStats?.bufferedFrames).toBe(480))
    expect(output.blocks).toHaveLength(1)
    expect(harness.pipeline.audioStats?.decodedBlocks).toBe(2)
    harness.pipeline.close()
  })

  it('reports overflow only once held blocks outrun the decoder queue budget', async () => {
    const harness = createCustomHarness({
      audio: true,
      customAudio: { maxMessagePortPendingBlocks: 1, maxDecodeQueueSize: 1 },
      responses: [{ packets: [audioPacket(0)], endOfStream: false }],
    })
    await harness.pipeline.initialize()
    await harness.pipeline.play()
    const output = harness.audioOutput()
    const decoder = harness.audioDecoder()
    if (!output || !decoder) throw new Error('missing audio fakes')
    await vi.waitFor(() => expect(output.blocks).toHaveLength(1))

    // One held block is within budget; a second one means the feed never honoured high water.
    decoder.emitData(new FakeAudioData({ timestamp: 10_000, frames: 480 }), 0)
    expect(harness.pipeline.audioStats?.overflows).toBe(0)
    decoder.emitData(new FakeAudioData({ timestamp: 20_000, frames: 480 }), 0)
    await vi.waitFor(() => expect(harness.pipeline.audioStats?.overflows).toBe(1))
    harness.pipeline.close()
  })
})
