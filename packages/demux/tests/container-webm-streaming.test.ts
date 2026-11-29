import { describe, expect, it, vi } from 'vitest'
import { FileRangeLoader, WebMContainerAdapter, probeContainer } from '../src/index'
import { createMultiClusterEbmlFixture } from './fixtures/ebml'

function fixture(options: Parameters<typeof createMultiClusterEbmlFixture>[0] = {}): FileRangeLoader {
  return new FileRangeLoader(new File([createMultiClusterEbmlFixture(options)], 'multi-cluster.webm'))
}

describe('WebM bounded probe and continued playback', () => {
  it('continues through the true tail when the file is larger than the forward probe budget', async () => {
    const loader = fixture()
    const selection = await probeContainer(loader, { adapters: [new WebMContainerAdapter({ maxForwardScanBytes: 512 })] })
    const timestamps: number[] = []
    for (;;) {
      const packets = await selection.demuxer.next()
      if (packets.length === 0) break
      timestamps.push(packets[0]!.timestamp)
    }
    expect(timestamps).toEqual(Array.from({ length: 40 }, (_, index) => index * 1_000_000))
    selection.demuxer.close()
    loader.close()
  })

  it('probes a long file with bounded requests and resolves tail Cues from SeekHead', async () => {
    const loader = fixture({ clusters: 80, seekHead: true })
    const read = vi.spyOn(loader, 'read')
    const selection = await probeContainer(loader, { adapters: [new WebMContainerAdapter({ maxForwardScanBytes: 512 })] })
    expect(selection.metadata.hasSeekIndex).toBe(true)
    expect(read.mock.calls.length).toBeLessThan(20)
    await selection.demuxer.seek(75_000_000)
    expect((await selection.demuxer.next())[0]?.timestamp).toBe(75_000_000)
    expect((await selection.demuxer.next())[0]?.timestamp).toBe(76_000_000)
    await selection.demuxer.seek(0)
    expect((await selection.demuxer.next())[0]?.timestamp).toBe(0)
    expect((await selection.demuxer.next())[0]?.timestamp).toBe(1_000_000)
    selection.demuxer.close()
    loader.close()
  })

  it('keeps no-index seek bounded while permitting sequential playback beyond that budget', async () => {
    const loader = fixture()
    const selection = await probeContainer(loader, { adapters: [new WebMContainerAdapter({ maxForwardScanBytes: 512 })] })
    await expect(selection.demuxer.seek(39_000_000)).rejects.toMatchObject({ code: 'CONTAINER_LIMIT_EXCEEDED' })
    await selection.demuxer.seek(1_000_000)
    expect((await selection.demuxer.next())[0]?.timestamp).toBe(1_000_000)
    selection.demuxer.close()
    loader.close()
  })

  it.each(['invalidSeekPosition', 'wrongSeekTarget'] as const)('rejects an invalid indexed metadata location (%s)', async (fault) => {
    const loader = fixture({ seekHead: true, [fault]: true })
    await expect(new WebMContainerAdapter({ maxForwardScanBytes: 512 }).probe(loader)).rejects.toMatchObject({ code: 'CONTAINER_INVALID' })
    loader.close()
  })

  it('continues unknown-length Clusters without losing the tail or looping at EOF', async () => {
    const loader = fixture({ unknownCluster: true, seekHead: true })
    const selection = await probeContainer(loader, { adapters: [new WebMContainerAdapter({ maxForwardScanBytes: 512 })] })
    await selection.demuxer.seek(38_000_000)
    expect((await selection.demuxer.next())[0]?.timestamp).toBe(38_000_000)
    expect((await selection.demuxer.next())[0]?.timestamp).toBe(39_000_000)
    await expect(selection.demuxer.next()).resolves.toEqual([])
    await selection.demuxer.seek(0)
    expect((await selection.demuxer.next())[0]?.timestamp).toBe(0)
    selection.demuxer.close()
    loader.close()
  })

  it('reports a malformed deferred tail instead of silently treating it as EOF', async () => {
    const loader = fixture({ seekHead: true, corruptLastCluster: true })
    const selection = await probeContainer(loader, { adapters: [new WebMContainerAdapter({ maxForwardScanBytes: 512 })] })
    await selection.demuxer.seek(38_000_000)
    expect((await selection.demuxer.next())[0]?.timestamp).toBe(38_000_000)
    await expect(selection.demuxer.next()).rejects.toMatchObject({ code: 'CONTAINER_INVALID' })
    selection.demuxer.close()
    loader.close()
  })
})
