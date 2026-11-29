import { describe, expect, it, vi } from 'vitest'
import { ErrorCodes, type ByteRange, type DemuxPacket, type RangeLoaderOptions, type RangeReadResult } from '@mx-player-max/types'
import { DemuxError, Mp4ContainerAdapter, probeContainer, type ContainerSelection, type RangeLoader } from '../src/index'
import { createMp4PacketBatchFixture, type Mp4PacketBatchFixture } from './fixtures/mp4'

class PacketRangeLoader implements RangeLoader {
  readonly reads: ByteRange[] = []
  latencyMs = 0
  rejectRead: number | null = null
  shortRead: number | null = null
  changedLengthRead: number | null = null
  constructor(readonly fixture: Mp4PacketBatchFixture) {}
  async read(range: ByteRange, _options?: RangeLoaderOptions): Promise<RangeReadResult> {
    const index = this.reads.length
    this.reads.push({ ...range })
    if (this.latencyMs) await new Promise<void>(resolve => setTimeout(resolve, this.latencyMs))
    if (index === this.rejectRead) throw new DemuxError(ErrorCodes.RANGE_NETWORK_FAILED, 'Deterministic packet Range failure')
    const data = this.fixture.bytes.slice(range.start, range.endExclusive - (index === this.shortRead ? 1 : 0))
    return { data, sourceLength: this.fixture.bytes.length + (index === this.changedLengthRead ? 1 : 0), etag: null, contentRange: null }
  }
  close(): void {}
}

function expectedPackets(fixture: Mp4PacketBatchFixture): DemuxPacket[] {
  return fixture.packets.map(({ dts: _dts, offset: _offset, ...packet }) => packet)
}

async function select(loader: PacketRangeLoader, limits: ConstructorParameters<typeof Mp4ContainerAdapter>[0] = {}): Promise<ContainerSelection> {
  const selection = await probeContainer(loader, { limits })
  loader.reads.length = 0
  return selection
}

describe('MP4 packet batch Range delivery', () => {
  it('delivers a multiplexed 32-packet batch within the refill window with per-Range latency', async () => {
    const fixture = createMp4PacketBatchFixture(), loader = new PacketRangeLoader(fixture)
    const selection = await select(loader)
    loader.latencyMs = 25
    vi.useFakeTimers()
    let received: DemuxPacket[] | null = null
    const pending = selection.demuxer.next().then(packets => { received = packets })
    try {
      await vi.advanceTimersByTimeAsync(500)
      expect(received, 'Serial tiny Range requests must not consume the entire 500ms refill window').toEqual(expectedPackets(fixture).slice(0, 32))
    } finally {
      await vi.runAllTimersAsync(); await pending; vi.useRealTimers(); selection.demuxer.close()
    }
  })

  it('preserves decode order, signed composition times and all packet bytes across batches and seek', async () => {
    const fixture = createMp4PacketBatchFixture({ reverseVideoChunks: true }), loader = new PacketRangeLoader(fixture)
    const selection = await select(loader), actual: DemuxPacket[] = []
    for (;;) {
      const batch = await selection.demuxer.next()
      if (!batch.length) break
      expect(batch.length).toBeLessThanOrEqual(32)
      actual.push(...batch)
    }
    expect(actual).toEqual(expectedPackets(fixture))
    expect(actual[0]?.data.buffer).not.toBe(actual[1]?.data.buffer)
    actual[0]!.data.fill(255)
    await selection.demuxer.seek(0)
    expect(await selection.demuxer.next()).toEqual(expectedPackets(fixture).slice(0, 32))
    selection.demuxer.close()
  })

  it('combines nearby packet reads within one mdat and never spans another mdat header', async () => {
    const fixture = createMp4PacketBatchFixture({ separateMdats: true }), loader = new PacketRangeLoader(fixture)
    const selection = await select(loader)
    expect(await selection.demuxer.next()).toEqual(expectedPackets(fixture).slice(0, 32))
    expect(loader.reads.length).toBe(2)
    for (const range of loader.reads) {
      expect(range.endExclusive - range.start).toBeLessThanOrEqual(64 * 1024)
      expect(fixture.mediaData.some(mdat => range.start >= mdat.start && range.endExclusive <= mdat.endExclusive)).toBe(true)
    }
    selection.demuxer.close()
  })

  it('retains zero-size packets and segments large packets within the original Range and Worker limits', async () => {
    const fixture = createMp4PacketBatchFixture({ videoSizes: [0, 80 * 1024, 4], audioSizes: [16, 16, 16] })
    const loader = new PacketRangeLoader(fixture), selection = await select(loader, { maxReadRangeBytes: 32 * 1024, maxWorkerMessageBytes: 80 * 1024 })
    const actual: DemuxPacket[] = []
    for (;;) {
      const batch = await selection.demuxer.next()
      if (!batch.length) break
      expect(batch.reduce((sum, packet) => sum + packet.data.length, 0)).toBeLessThanOrEqual(80 * 1024)
      actual.push(...batch)
    }
    expect(actual).toEqual(expectedPackets(fixture))
    expect(actual[0]?.data.length).toBe(0)
    expect(loader.reads.every(range => range.endExclusive - range.start <= 32 * 1024)).toBe(true)
    selection.demuxer.close()
  })

  it('does not skip earlier packets when a later Range in a batch fails', async () => {
    const fixture = createMp4PacketBatchFixture({ separateMdats: true }), loader = new PacketRangeLoader(fixture)
    const selection = await select(loader)
    loader.rejectRead = 1
    await expect(selection.demuxer.next()).rejects.toMatchObject({ code: ErrorCodes.RANGE_NETWORK_FAILED })
    loader.rejectRead = null
    expect(await selection.demuxer.next()).toEqual(expectedPackets(fixture).slice(0, 32))
    selection.demuxer.close()
  })

  it.each(['shortRead', 'changedLengthRead'] as const)('preserves validation errors for a merged %s response', async fault => {
    const fixture = createMp4PacketBatchFixture({ videoSizes: [48 * 1024, 48 * 1024], audioSizes: [16, 16] })
    const loader = new PacketRangeLoader(fixture), selection = await select(loader)
    loader[fault] = 1
    await expect(selection.demuxer.next()).rejects.toMatchObject({ code: fault === 'shortRead' ? ErrorCodes.CONTAINER_TRUNCATED : ErrorCodes.RANGE_SOURCE_CHANGED })
    selection.demuxer.close()
  })
})
