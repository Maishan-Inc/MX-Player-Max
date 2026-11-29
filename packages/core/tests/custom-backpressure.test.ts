import { describe, expect, it, vi } from 'vitest'
import { createCustomHarness, packet } from './custom-fakes'

describe('CustomMediaPipeline backpressure', () => {
  it('renews bounded audio lookahead after real PCM consumption while the same video packet remains blocked', async () => {
    const audio = (timestamp: number) => packet(timestamp, { trackId: 2, kind: 'audio', duration: 20_000 })
    const harness = createCustomHarness({ audio: true,
      customAudio: { startBufferDuration: 10_000, lowWaterMark: 0 },
      customVideo: { maxDecodedFrames: 3, lowWaterMark: 1 }, responses: [
        { packets: [audio(0), packet(0), packet(33_333, { keyframe: false }), packet(66_666, { keyframe: false })], endOfStream: false },
        { packets: [packet(100_000, { keyframe: false }), audio(20_000)], endOfStream: false },
        { packets: [packet(133_333, { keyframe: false }), audio(40_000)], endOfStream: false },
        { packets: [packet(166_666, { keyframe: false }), audio(60_000)], endOfStream: false },
      ] })
    try {
      await harness.pipeline.initialize(); await harness.pipeline.play()
      await vi.waitFor(() => expect(harness.pipeline.stats.queuedFrames).toBe(3))
      for (const expected of [2, 3, 4]) {
        harness.audioOutput()?.consume(960)
        await vi.waitFor(() => expect(harness.audioDecoder()?.decoded).toHaveLength(expected))
        expect(harness.decoder().decoded).toHaveLength(3)
        expect(harness.pipeline.stats.queuedFrames).toBe(3)
      }
      expect(harness.demux.read).toHaveBeenCalledTimes(4)
      expect(harness.audioDecoder()?.decoded.map(value => value.packet.timestamp)).toEqual([0, 20_000, 40_000, 60_000])
      expect(harness.pipeline.audioStats?.underruns).toBe(0)
      expect(harness.events.some(event => event.type === 'error')).toBe(false)
    } finally { harness.pipeline.close() }
  })
  it('retains a compressed delta packet while pause releases video backpressure', async () => {
    const harness=createCustomHarness({customVideo:{maxDecodedFrames:1,lowWaterMark:0},responses:[{packets:[packet(0),packet(33_333,{keyframe:false}),packet(66_666,{keyframe:false})],endOfStream:false}]})
    try {
      await harness.pipeline.initialize();await harness.pipeline.play()
      await vi.waitFor(()=>expect(harness.pipeline.stats.queuedFrames).toBe(1))
      harness.pipeline.pause()
      const first=await harness.pipeline.readVideoFrame();first?.frame.close()
      await new Promise(resolve=>setTimeout(resolve,0))
      await harness.pipeline.play()
      await vi.waitFor(()=>expect(harness.decoder().decoded).toHaveLength(2))
      expect(harness.decoder().decoded.map(entry=>entry.packet.timestamp)).toEqual([0,33_333])
      const second=await harness.pipeline.readVideoFrame();second?.frame.close()
      await vi.waitFor(()=>expect(harness.decoder().decoded).toHaveLength(3))
      expect(harness.decoder().decoded.map(entry=>entry.packet.timestamp)).toEqual([0,33_333,66_666])
    } finally {harness.pipeline.close()}
  })
  for (const sameResponse of [false, true]) {
    it(`refills underrun audio past a full video queue (${sameResponse ? 'pending packet' : 'next read'}) without exceeding capacity`, async () => {
      const audio = packet(0, { trackId: 2, kind: 'audio', duration: 20_000 })
      const initial = [audio, packet(0), packet(33_333, { keyframe: false }), packet(66_666, { keyframe: false })]
      const refill = [packet(100_000, { keyframe: false }), { ...audio, timestamp: 20_000 }]
      const harness = createCustomHarness({
        audio: true, customAudio: { startBufferDuration: 10_000, lowWaterMark: 0 },
        customVideo: { maxDecodedFrames: 3, lowWaterMark: 1 },
        responses: sameResponse
          ? [{ packets: [...initial, ...refill], endOfStream: false }]
          : [{ packets: initial, endOfStream: false }, { packets: refill, endOfStream: false }],
      })
      try {
        await harness.pipeline.initialize()
        await harness.pipeline.play()
        await vi.waitFor(() => expect(harness.pipeline.stats.queuedFrames).toBe(3))
        expect(harness.decoder().decoded).toHaveLength(3)
        expect(harness.audioDecoder()?.decoded).toHaveLength(1)
        harness.audioOutput()?.consume()
        harness.audioOutput()?.underrun()
        await vi.waitFor(() => expect(harness.audioDecoder()?.decoded).toHaveLength(2))
        expect(harness.decoder().decoded).toHaveLength(3)
        expect(harness.pipeline.stats.queuedFrames).toBe(3)
        expect(harness.demux.read.mock.calls.length).toBeLessThanOrEqual(2)
        harness.audioOutput()?.consume()
        const frame = await harness.pipeline.readVideoFrame()
        frame?.frame.close()
        await vi.waitFor(() => expect(harness.decoder().decoded).toHaveLength(4))
        expect(harness.decoder().decoded.map((entry) => entry.packet.timestamp)).toEqual([0, 33_333, 66_666, 100_000])
        expect(harness.pipeline.stats.queuedFrames).toBe(3)
        expect(harness.events.some((event) => event.type === 'error')).toBe(false)
      } finally { harness.pipeline.close() }
    })
  }

  it('stops compressed lookahead after one additional response without audio', async () => {
    const harness = createCustomHarness({ audio: true, customAudio: { startBufferDuration: 0 },
      customVideo: { maxDecodedFrames: 1, lowWaterMark: 0 }, responses: [
        { packets: [packet(0), packet(33_333, { keyframe: false })], endOfStream: false },
        { packets: [packet(66_666, { keyframe: false })], endOfStream: false },
        { packets: [packet(99_999, { keyframe: false })], endOfStream: false },
      ],
    })
    try {
      await harness.pipeline.initialize()
      await harness.pipeline.play()
      await vi.waitFor(() => expect(harness.demux.read).toHaveBeenCalledTimes(2))
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(harness.demux.read).toHaveBeenCalledTimes(2)
      harness.audioOutput()?.consume(0)
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(harness.demux.read).toHaveBeenCalledTimes(2)
      expect(harness.pipeline.stats.queuedFrames).toBe(1)
    } finally { harness.pipeline.close() }
  })

  it('rejects compressed lookahead beyond the total Worker byte budget', async () => {
    const harness = createCustomHarness({ audio: true, customAudio: { startBufferDuration: 0 },
      customVideo: { maxDecodedFrames: 1, lowWaterMark: 0 }, responses: [
        { packets: [packet(0), packet(33_333, { keyframe: false, data: new Uint8Array(16 * 1024 * 1024) })], endOfStream: false },
        { packets: [packet(66_666, { keyframe: false, data: new Uint8Array(16 * 1024 * 1024 + 1) })], endOfStream: false },
      ],
    })
    try {
      await harness.pipeline.initialize()
      await harness.pipeline.play()
      await vi.waitFor(() => expect(harness.events.find((event) => event.type === 'error')).toMatchObject({
        type: 'error', error: { code: 'WEBCODECS_WORKER_FAILED', recoverable: false },
      }))
      expect(harness.decoder().decoded).toHaveLength(1)
      expect(harness.demux.read).toHaveBeenCalledTimes(2)
    } finally { harness.pipeline.close() }
  })

  it('stops Demux reads at the high watermark and resumes at the low watermark', async () => {
    const responses = Array.from({ length: 6 }, (_, index) => ({
      packets: [packet(index * 10, { keyframe: index === 0, duration: 10 })], endOfStream: false,
    }))
    const harness = createCustomHarness({ responses, customVideo: { maxDecodedFrames: 3, lowWaterMark: 1, maxBufferedDuration: 100 } })
    await harness.pipeline.initialize()
    await harness.pipeline.play()
    await vi.waitFor(() => expect(harness.pipeline.stats.queuedFrames).toBe(3))
    expect(harness.demux.read).toHaveBeenCalledTimes(3)
    const first = await harness.pipeline.readVideoFrame()
    await Promise.resolve()
    expect(harness.demux.read).toHaveBeenCalledTimes(3)
    const second = await harness.pipeline.readVideoFrame()
    await vi.waitFor(() => expect(harness.demux.read.mock.calls.length).toBeGreaterThan(3))
    first?.frame.close()
    second?.frame.close()
    harness.pipeline.close()
  })

  it('honors maxBufferedDuration and decoder decodeQueueSize', async () => {
    const harness = createCustomHarness({ responses: [
      { packets: [packet(0, { duration: 60 })], endOfStream: false },
      { packets: [packet(60, { keyframe: false, duration: 60 })], endOfStream: false },
    ], customVideo: { maxDecodedFrames: 8, lowWaterMark: 0, maxBufferedDuration: 60, maxDecodeQueueSize: 1 } })
    await harness.pipeline.initialize()
    await harness.pipeline.play()
    await vi.waitFor(() => expect(harness.pipeline.stats.queuedFrames).toBe(1))
    expect(harness.demux.read).toHaveBeenCalledOnce()
    const frame = await harness.pipeline.readVideoFrame()
    await vi.waitFor(() => expect(harness.demux.read).toHaveBeenCalledTimes(2))
    frame?.frame.close()
    harness.pipeline.close()
  })

  it('bounds pending pull readers', async () => {
    const harness = createCustomHarness()
    await harness.pipeline.initialize()
    const readers = Array.from({ length: 64 }, () => harness.pipeline.readVideoFrame())
    await expect(harness.pipeline.readVideoFrame()).rejects.toMatchObject({ code: 'CUSTOM_OPERATION_FAILED' })
    harness.pipeline.close()
    await Promise.allSettled(readers)
  })

  it('waits for decoder dequeue before requesting more compressed packets', async () => {
    const harness = createCustomHarness({ responses: [
      { packets: [packet(0)], endOfStream: false },
      { packets: [packet(33_333, { keyframe: false })], endOfStream: false },
    ], customVideo: { maxDecodeQueueSize: 1 } })
    await harness.pipeline.initialize()
    harness.decoder().autoOutput = false
    await harness.pipeline.play()
    await vi.waitFor(() => expect(harness.decoder().decodeQueueSize).toBe(1))
    expect(harness.demux.read).toHaveBeenCalledOnce()
    harness.decoder().dequeue()
    await vi.waitFor(() => expect(harness.demux.read).toHaveBeenCalledTimes(2))
    harness.pipeline.close()
  })

  it('keeps a lookahead frame queued for the interpolation stage', async () => {
    // lowWaterMark 0 lets the pump stop at a single queued frame once backpressure
    // has engaged. Interpolation needs `peekNext` to find a successor, so a
    // lookahead of 1 has to raise the mark or the AI chain returns null forever.
    const responses = Array.from({ length: 6 }, (_, index) => ({
      packets: [packet(index * 10, { keyframe: index === 0, duration: 10 })], endOfStream: false,
    }))
    const harness = createCustomHarness({ responses, customVideo: { maxDecodedFrames: 3, lowWaterMark: 0, maxBufferedDuration: 100 } })
    await harness.pipeline.initialize()
    expect(harness.pipeline.videoLookahead).toBe(0)
    harness.pipeline.setVideoLookahead(1)
    expect(harness.pipeline.videoLookahead).toBe(1)
    await harness.pipeline.play()
    await vi.waitFor(() => expect(harness.pipeline.stats.queuedFrames).toBe(3))
    const drained = [await harness.pipeline.readVideoFrame(), await harness.pipeline.readVideoFrame()]
    await vi.waitFor(() => expect(harness.pipeline.stats.queuedFrames).toBeGreaterThanOrEqual(2))
    for (const frame of drained) frame?.frame.close()
    harness.pipeline.close()
  })

  it('refuses a lookahead the configured queue cannot hold', async () => {
    const harness = createCustomHarness({ customVideo: { maxDecodedFrames: 2, lowWaterMark: 0 } })
    await harness.pipeline.initialize()
    expect(() => harness.pipeline.setVideoLookahead(1)).toThrow(/maxDecodedFrames of at least 3/)
    expect(() => harness.pipeline.setVideoLookahead(-1)).toThrow(/integer in \[0, 8\]/)
    expect(harness.pipeline.videoLookahead).toBe(0)
    harness.pipeline.close()
  })

  it('turns an unsolicited normal-frame overflow into an error instead of silently dropping', async () => {
    const harness = createCustomHarness({ customVideo: { maxDecodedFrames: 1, lowWaterMark: 0 } })
    await harness.pipeline.initialize()
    const first = harness.decoder().emitFrame(0)
    const overflow = harness.decoder().emitFrame(1)
    expect(first.close).toHaveBeenCalledOnce()
    expect(overflow.close).toHaveBeenCalledOnce()
    expect(harness.events.find((event) => event.type === 'error')).toMatchObject({ type: 'error', error: { code: 'WEBCODECS_QUEUE_OVERFLOW' } })
  })
})
