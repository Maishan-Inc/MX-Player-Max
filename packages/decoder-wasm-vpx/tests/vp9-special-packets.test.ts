import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { FileRangeLoader, probeContainer } from '@mx-player-max/demux'
import { createMemoryWasmCache, createWasmDecoderManager, createWasmDecoderRegistry } from '@mx-player-max/decoder-wasm'
import { ErrorCodes, type CapabilitySnapshot, type DemuxPacket } from '@mx-player-max/types'
import { createLibvpxVp9Plugin, type MxwfFrameFactory } from '../src/index'

// Real compressed packets from the retained, independently hashed 641x359 fixtures.
// The superframe index and show-existing header are constructed per VP9 uncompressed syntax.
// This tests packet handling, not a claim that an encoder-generated alt-ref corpus was tested.
describe('real VP9 superframe / show-existing / bounded reset', () => {
  it.each([0, 2] as const)('decodes profile %s special packets with exact planes and 64-bit PTS', async profile => {
    const filename = `webm-vp9-p${profile}-${profile === 2 ? '10' : '8'}bit-641x359.webm`
    const bytes = await readFile(new URL(`fixtures/${filename}`, import.meta.url))
    const loader = new FileRangeLoader(new File([bytes], filename))
    const selection = await probeContainer(loader)
    const track = selection.metadata.tracks.find(value => value.kind === 'video')
    if (!track?.codec) throw new Error('Missing VP9 track')
    const packets: DemuxPacket[] = []
    while (packets.length < 2) {
      const batch = await selection.demuxer.next()
      if (!batch.length) break
      packets.push(...batch.filter(value => value.kind === 'video'))
    }
    const first = packets[0], second = packets[1]
    if (!first?.keyframe || !second) throw new Error('Missing real VP9 key/delta pair')
    const wasm = await readFile(fileURLToPath(new URL('../wasm/libvpx-vp9-single.wasm', import.meta.url)))
    const captured: { bytes: Uint8Array; timestamp: number; format: string }[] = []
    const factory: MxwfFrameFactory = { create(data, init) {
      captured.push({ bytes: Uint8Array.from(data), timestamp: init.timestamp, format: init.format })
      return { close: vi.fn() } as unknown as VideoFrame
    } }
    const manager = createWasmDecoderManager({ baseUrl: 'https://internal.test/wasm/',
      registry: createWasmDecoderRegistry([createLibvpxVp9Plugin({ frameFactory: factory })]),
      cache: createMemoryWasmCache(), fetcher: async () => new Response(wasm), requireApprovedReview: false })
    const snapshot = { crossOriginIsolated: false, sharedArrayBuffer: false, wasmSimd: false, wasmThreads: false } as CapabilitySnapshot
    const decoder = await manager.load('vp9', track, snapshot)
    try {
      decoder.decode(first)
      decoder.decode(second)
      await decoder.flush()
      const sequential = captured.splice(0)
      expect(sequential).toHaveLength(2)
      await decoder.reset()
      const marker = 0xc0 | ((3 - 1) << 3) | (2 - 1)
      const data = new Uint8Array(first.data.length + second.data.length + 8)
      const invisibleKey = Uint8Array.from(first.data)
      expect((invisibleKey[0] ?? 0) & 2).toBe(2)
      invisibleKey[0] = (invisibleKey[0] ?? 0) & ~2
      data.set(invisibleKey)
      data.set(second.data, first.data.length)
      let index = first.data.length + second.data.length
      data[index++] = marker
      for (const length of [first.data.length, second.data.length]) for (let shift = 0; shift < 24; shift += 8) data[index++] = (length >>> shift) & 255
      data[index] = marker
      decoder.decode({ ...first, data })
      await decoder.flush()
      // A normal superframe contains an invisible reference and its visible dependent frame.
      // libvpx exposes the final visible picture for this compressed packet, not both endpoints.
      expect(captured).toHaveLength(1)
      expect(hash(captured[0]?.bytes)).toBe(hash(sequential[1]?.bytes))
      captured.splice(0)
      await decoder.reset()
      decoder.decode(first)
      const key = captured.shift()
      decoder.decode({ ...first, keyframe: false, timestamp: 4_500_000_000, data: new Uint8Array([profile === 2 ? 0x98 : 0x88]) })
      expect(captured).toHaveLength(1)
      expect(hash(captured[0]?.bytes)).toBe(hash(key?.bytes))
      expect(captured[0]?.timestamp).toBe(4_500_000_000)
      expect(captured[0]?.format).toBe(profile === 2 ? 'I420P10' : 'I420')
      for (let cycle = 0; cycle < 20; cycle++) {
        captured.splice(0)
        await decoder.reset()
        decoder.decode({ ...first, timestamp: 4_500_000_000 + cycle * 33_333 })
        await decoder.flush()
        expect(captured).toHaveLength(1)
        expect(hash(captured[0]?.bytes)).toBe(hash(key?.bytes))
        expect(decoder.decodeQueueSize).toBe(0)
      }
      await decoder.reset()
      expect(() => decoder.decode({ ...first, data: new Uint8Array([0]) })).toThrowError(expect.objectContaining({ code: ErrorCodes.WASM_DECODE_FAILED }))
      expect(decoder.decodeQueueSize).toBe(0)
    } finally { decoder.close(); manager.close(); selection.demuxer.close(); loader.close() }
  })
})

function hash(bytes: Uint8Array | undefined): string {
  if (!bytes) throw new Error('Expected a decoded plane buffer')
  return createHash('sha256').update(bytes).digest('hex')
}
