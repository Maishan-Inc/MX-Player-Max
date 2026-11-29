import { describe, expect, it, vi } from 'vitest'
import { ErrorCodes } from '@mx-player-max/types'
import { createCustomHarness, FakeAudioData, packet } from './custom-fakes'

function audioPacket(timestamp: number, duration = 10_000) {
  return packet(timestamp, { trackId: 2, kind: 'audio', duration, keyframe: true })
}

describe('CustomMediaPipeline audio integration', () => {
  it('signals terminal PCM only after decoder EOF and lets AudioContext time the remaining video without inventing consumed samples', async () => {
    const harness = createCustomHarness({ audio: true, customAudio: { startBufferDuration: 0 }, responses: [{ packets: [audioPacket(0), packet(0)], endOfStream: true }] })
    try {
      await harness.pipeline.initialize()
      await harness.pipeline.play()
      const output = harness.audioOutput()
      if (!output) throw new Error('missing fake audio output')
      await vi.waitFor(() => expect(harness.pipeline.audioStats?.endOfStream).toBe(true))
      expect(output.finish).toHaveBeenCalledExactlyOnceWith(0)
      output.consume()
      const count = output.renderedFrames, endedAudioTime = harness.pipeline.audioClock.mediaTime
      output.contextTime += .25
      expect(harness.pipeline.audioClock).toMatchObject({ source: 'audio-context', mediaTime: endedAudioTime + 250_000, renderedFrames: count })
      harness.pipeline.pause()
      const paused = harness.pipeline.audioClock.mediaTime
      output.contextTime += 10
      expect(harness.pipeline.audioClock.mediaTime).toBe(paused)
      await harness.pipeline.play()
      output.contextTime += .125
      expect(harness.pipeline.audioClock.mediaTime).toBe(paused + 125_000)
      expect(harness.pipeline.audioClock.renderedFrames).toBe(count)
      expect(harness.pipeline.audioStats?.underruns).toBe(0)
    } finally { harness.pipeline.close() }
  })

  it('uses decoder source timestamps for PCM overlap cropping without counting them as seek preroll', async () => {
    const harness = createCustomHarness({ audio: true })
    try {
      await harness.pipeline.initialize()
      const decoder = harness.audioDecoder(), output = harness.audioOutput()
      if (!decoder || !output) throw new Error('missing fake audio path')
      const first = new FakeAudioData({ timestamp: 7_000, frames: 648 })
      const second = new FakeAudioData({ timestamp: 20_500, frames: 960 })
      const overlap = new FakeAudioData({ timestamp: 40_500, frames: 960 })
      decoder.callbacks.onData(first as unknown as AudioData, 0, 7_000)
      decoder.callbacks.onData(second as unknown as AudioData, 0, 28_000)
      decoder.callbacks.onData(overlap as unknown as AudioData, 0, 35_000)
      decoder.callbacks.onData(new FakeAudioData({ timestamp: 60_500, frames: 960 }) as unknown as AudioData, 0, 35_000)
      expect(harness.pipeline.audioStats).toMatchObject({ bufferedFrames: 2304, droppedPreSeekFrames: 0 })
      output.consume()
      expect(harness.pipeline.audioClock.mediaTime).toBe(55_000)
      expect(first.close).toHaveBeenCalledOnce()
      expect(second.close).toHaveBeenCalledOnce()
      expect(overlap.close).toHaveBeenCalledOnce()
    } finally { harness.pipeline.close() }
  })

  for (const polled of [false, true]) {
    it(`reports one recovery only after current-epoch PCM consumption (${polled ? 'shared counter polling' : 'message ack'})`, async () => {
      const harness = createCustomHarness({ audio: true, customAudio: { startBufferDuration: 0 },
        responses: [{ packets: [audioPacket(0), packet(0)], endOfStream: false }],
      })
      try {
        await harness.pipeline.initialize()
        await harness.pipeline.play()
        const output = harness.audioOutput()
        const decoder = harness.audioDecoder()
        if (!output || !decoder) throw new Error('missing fake audio path')
        await vi.waitFor(() => expect(output.bufferedFrames).toBe(480))
        expect(harness.events.filter((event) => event.type === 'playing')).toHaveLength(1)
        output.consume()
        output.underrun()
        decoder.emitData(new FakeAudioData({ timestamp: 10_000 }))
        expect(harness.pipeline.audioClock.underrun).toBe(true)
        expect(harness.events.filter((event) => event.type === 'playing')).toHaveLength(1)
        output.callbacks.onConsumed(output.renderedFrames, output.epoch)
        if (polled) {
          output.renderedFrames += 120
          // Reading the clock must not re-enter engine callbacks or clear the recovery latch.
          expect(harness.pipeline.audioClock.underrun).toBe(true)
        }
        output.consume(120)
        expect(harness.pipeline.audioClock.underrun).toBe(false)
        expect(harness.events.filter((event) => event.type === 'playing')).toHaveLength(2)
        output.consume(120)
        expect(harness.events.filter((event) => event.type === 'playing')).toHaveLength(2)
        output.underrun()
        harness.pipeline.pause()
        output.callbacks.onConsumed(output.renderedFrames + 1, output.epoch)
        output.callbacks.onConsumed(output.renderedFrames + 1, output.epoch - 1)
        expect(harness.events.filter((event) => event.type === 'playing')).toHaveLength(2)
      } finally { harness.pipeline.close() }
    })
  }

  it('starts the video-only wall clock from the first decoded frame', async () => {
    const harness = createCustomHarness({
      customVideo: { maxDecodeQueueSize: 1 },
      responses: [{ packets: [packet(250_000, { keyframe: true })], endOfStream: false }],
    })
    await harness.pipeline.initialize()
    harness.decoder().autoOutput = false
    await harness.pipeline.play()
    await vi.waitFor(() => expect(harness.decoder().decoded).toHaveLength(1))
    expect(harness.pipeline.audioClock).toMatchObject({ source: 'wall-clock', running: false, mediaTime: 0, epoch: 0 })
    expect(harness.events.some((event) => event.type === 'playing')).toBe(false)

    harness.decoder().emitFrame(250_000, 33_333, 0)
    expect(harness.pipeline.audioClock).toMatchObject({ source: 'wall-clock', running: true, epoch: 0 })
    expect(harness.pipeline.audioClock.mediaTime).toBeGreaterThanOrEqual(250_000)
    expect(harness.events.filter((event) => event.type === 'playing')).toHaveLength(1)
    const frame = await harness.pipeline.readVideoFrame()
    frame?.frame.close()
    harness.pipeline.close()
  })

  it('routes audio and video packets from one Demux session and observes startup buffering', async () => {
    const harness = createCustomHarness({
      audio: true,
      customAudio: { startBufferDuration: 10_000 },
      responses: [{ packets: [audioPacket(0), packet(0)], endOfStream: false }],
    })
    await harness.pipeline.initialize()
    await harness.pipeline.play()
    await vi.waitFor(() => expect(harness.audioDecoder()?.decoded).toHaveLength(1))
    expect(harness.decoder().decoded).toHaveLength(1)
    expect(harness.audioOutput()?.play).toHaveBeenCalledWith(0)
    expect(harness.demux.start).toHaveBeenCalledOnce()
    expect(harness.pipeline.audioStats).toMatchObject({ decodedBlocks: 1, bufferedFrames: 480, outputState: 'running' })
    const frame = await harness.pipeline.readVideoFrame()
    frame?.frame.close()
    harness.pipeline.close()
  })

  it('includes the AudioDecoder queue in Demux backpressure', async () => {
    const harness = createCustomHarness({
      audio: true,
      customAudio: { maxDecodeQueueSize: 1 },
      responses: [
        { packets: [audioPacket(0)], endOfStream: false },
        { packets: [audioPacket(10_000)], endOfStream: false },
      ],
    })
    await harness.pipeline.initialize()
    const decoder = harness.audioDecoder()
    if (!decoder) throw new Error('missing fake audio decoder')
    decoder.autoOutput = false
    await harness.pipeline.play()
    await vi.waitFor(() => expect(decoder.decodeQueueSize).toBe(1))
    expect(harness.demux.read).toHaveBeenCalledOnce()
    decoder.dequeue()
    // Dequeue alone does not mean its delayed PCM output has been delivered.
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(harness.demux.read).toHaveBeenCalledOnce()
    decoder.emitData(new FakeAudioData({ timestamp: 0, frames: 480 }))
    await vi.waitFor(() => expect(harness.demux.read).toHaveBeenCalledTimes(2))
    harness.pipeline.close()
  })

  /**
   * A machine with no usable audio output device leaves `AudioContext.resume()` pending forever
   * instead of rejecting, so the reason the blocked-autoplay path above reports never arrived.
   * Because the audio clock gates the video pump, `play()` hung and the whole session sat in
   * `ready` with no error, no event and nothing to report — observed in headless Firefox, where a
   * committed acceptance case failed only as an opaque 120 s harness timeout.
   */
  it('reports a blocked context instead of hanging when resume never settles', async () => {
    vi.useFakeTimers()
    try {
      const harness = createCustomHarness({ audio: true, customAudio: { operationTimeoutMs: 1_000 } })
      await harness.pipeline.initialize()
      const output = harness.audioOutput()
      if (!output) throw new Error('missing fake audio output')
      output.resumeNeverSettles = true
      const pending = harness.pipeline.play()
      const assertion = expect(pending).rejects.toMatchObject({ code: ErrorCodes.AUDIO_AUTOPLAY_BLOCKED, recoverable: true })
      await vi.advanceTimersByTimeAsync(1_000)
      await assertion
      expect(output.play).not.toHaveBeenCalled()
      harness.pipeline.close()
    } finally {
      vi.useRealTimers()
    }
  })

  it('rolls back a blocked play request and applies rate, volume and mute to the output graph', async () => {
    const harness = createCustomHarness({ audio: true })
    await harness.pipeline.initialize()
    const output = harness.audioOutput()
    if (!output) throw new Error('missing fake audio output')
    output.resumeError = { code: ErrorCodes.AUDIO_AUTOPLAY_BLOCKED, message: 'blocked', recoverable: true }
    await expect(harness.pipeline.play()).rejects.toMatchObject({ code: ErrorCodes.AUDIO_AUTOPLAY_BLOCKED })
    output.resumeError = null
    await harness.pipeline.play()
    harness.pipeline.setPlaybackRate(1.5)
    harness.pipeline.setVolume(0.25)
    harness.pipeline.setMuted(true)
    harness.pipeline.pause()
    expect(output.setPlaybackRate).toHaveBeenCalledWith(1.5, 0)
    expect(output.setVolume).toHaveBeenCalledWith(0.25)
    expect(output.setMuted).toHaveBeenCalledWith(true)
    expect(output.pause).toHaveBeenCalledWith(0)
    harness.pipeline.close()
  })

  it('advances the media clock only from consumed samples and preserves underrun state', async () => {
    const harness = createCustomHarness({
      audio: true,
      customAudio: { startBufferDuration: 0 },
      responses: [{ packets: [audioPacket(0), packet(0)], endOfStream: false }],
    })
    await harness.pipeline.initialize()
    await harness.pipeline.play()
    const output = harness.audioOutput()
    if (!output) throw new Error('missing fake audio output')
    await vi.waitFor(() => expect(output.bufferedFrames).toBe(480))
    expect(harness.pipeline.audioClock.mediaTime).toBe(0)
    output.consume(240)
    expect(harness.pipeline.audioClock.mediaTime).toBe(5_000)
    output.underrun()
    expect(harness.pipeline.audioClock).toMatchObject({ mediaTime: 5_000, underrun: true, source: 'audio-context' })
    expect(harness.events.filter((event) => event.type === 'audiounderrun')).toHaveLength(1)
    harness.pipeline.close()
  })

  it('sample-crops crossing seek audio and closes stale epoch AudioData', async () => {
    const harness = createCustomHarness({
      audio: true,
      responses: [{ packets: [audioPacket(10_000), packet(15_000, { keyframe: true })], endOfStream: false }],
    })
    await harness.pipeline.initialize()
    await harness.pipeline.seek(15_000)
    const output = harness.audioOutput()
    const decoder = harness.audioDecoder()
    if (!output || !decoder) throw new Error('missing fake audio path')
    expect(output.blocks[0]).toMatchObject({ timestamp: 15_000, frames: 240, epoch: 1 })
    expect(harness.pipeline.audioStats?.droppedPreSeekFrames).toBe(240)
    const stale = new FakeAudioData({ timestamp: 0 })
    decoder.emitData(stale, 0)
    expect(stale.close).toHaveBeenCalledOnce()
    const frame = await harness.pipeline.readVideoFrame()
    frame?.frame.close()
    harness.pipeline.close()
  })

  it('flushes both decoders and emits ended only after video and PCM drain', async () => {
    const harness = createCustomHarness({
      audio: true,
      customAudio: { startBufferDuration: 0 },
      responses: [{ packets: [audioPacket(0), packet(0)], endOfStream: true }],
    })
    await harness.pipeline.initialize()
    await harness.pipeline.play()
    await vi.waitFor(() => expect(harness.pipeline.stats.endOfStream).toBe(true))
    expect(harness.decoder().flush).toHaveBeenCalledOnce()
    expect(harness.audioDecoder()?.flush).toHaveBeenCalledOnce()
    const frame = await harness.pipeline.readVideoFrame()
    expect(harness.events.filter((event) => event.type === 'ended')).toHaveLength(0)
    harness.audioOutput()?.consume()
    await vi.waitFor(() => expect(harness.events.filter((event) => event.type === 'ended')).toHaveLength(1))
    expect(await harness.pipeline.readVideoFrame()).toBeNull()
    frame?.frame.close()
    harness.pipeline.close()
  })

  it('closes audio resources and releases late AudioData without event leakage', async () => {
    const harness = createCustomHarness({ audio: true })
    await harness.pipeline.initialize()
    const decoder = harness.audioDecoder()
    const output = harness.audioOutput()
    if (!decoder || !output) throw new Error('missing fake audio path')
    harness.pipeline.close()
    const eventCount = harness.events.length
    const late = new FakeAudioData({ timestamp: 0 })
    decoder.emitData(late, 0)
    expect(decoder.close).toHaveBeenCalledOnce()
    expect(output.close).toHaveBeenCalledOnce()
    expect(late.close).toHaveBeenCalledOnce()
    expect(harness.events).toHaveLength(eventCount)
  })
})
