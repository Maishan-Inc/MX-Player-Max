import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { FileRangeLoader, probeContainer } from '@mx-player-max/demux'
import { createMemoryWasmCache, createWasmDecoderManager, createWasmDecoderRegistry, type MxwfFrameFactory } from '@mx-player-max/decoder-wasm'
import { ErrorCodes, type CapabilitySnapshot, type DemuxPacket } from '@mx-player-max/types'
import { createDav1dAv1Plugin } from '../src/index'

describe('real dav1d Main 8-bit packets', () => {
  it.each(['mp4-av1-main-8bit-aac.mp4', 'mkv-av1-p0-8bit-opus.mkv'])('decodes %s, preserves PTS, flushes and resets boundedly', async filename => {
    const bytes = await readFile(new URL(`../../../tests/media/fixtures/${filename}`, import.meta.url))
    const loader = new FileRangeLoader(new File([bytes], filename))
    const selection = await probeContainer(loader)
    const track = selection.metadata.tracks.find(track => track.kind === 'video')
    if (!track) throw new Error('Missing AV1 track')
    const packets: DemuxPacket[] = []
    while (packets.length < 30) {
      const batch = await selection.demuxer.next()
      if (!batch.length) break
      packets.push(...batch.filter(packet => packet.kind === 'video'))
    }
    const first = packets[0]
    if (!first?.keyframe) throw new Error('Missing AV1 keyframe')
    for (const variant of ['single', 'simd'] as const) {
      const wasm = await readFile(new URL(`../wasm/dav1d-av1-v2-${variant}.wasm`, import.meta.url))
      const captured: { hash: string; timestamp: number; duration: number | undefined; format: string }[] = []
      const factory: MxwfFrameFactory = { create(data, init) {
        captured.push({ hash: createHash('sha256').update(data).digest('hex'), timestamp: init.timestamp, duration: init.duration, format: init.format })
        return { close: vi.fn() } as unknown as VideoFrame
      } }
      const manager = createWasmDecoderManager({ baseUrl: 'https://internal.test/wasm/', registry: createWasmDecoderRegistry([createDav1dAv1Plugin({ frameFactory: factory })]), cache: createMemoryWasmCache(), fetcher: async () => new Response(wasm), requireApprovedReview: false })
      const snapshot = { crossOriginIsolated: false, sharedArrayBuffer: false, wasmSimd: variant === 'simd', wasmThreads: false } as CapabilitySnapshot
      const decoder = await manager.load('av1', track, snapshot)
      try {
        for (const packet of packets) decoder.decode(packet)
        await decoder.flush()
        expect(captured.length).toBe(packets.length)
        expect(captured.every(frame => frame.format === 'I420')).toBe(true)
        expect(captured.map(frame => frame.timestamp)).toEqual(packets.map(packet => packet.timestamp))
        expect(captured.map(frame => frame.duration ?? null)).toEqual(packets.map(packet => packet.duration))
        const keyHash = captured[0]?.hash
        for (let cycle = 0; cycle < 20; cycle++) {
          captured.splice(0)
          await decoder.reset()
          const timestamp = 4_500_000_000 + cycle * 33333
          decoder.decode({ ...first, timestamp })
          await decoder.flush()
          expect(captured).toHaveLength(1)
          expect(captured[0]?.hash).toBe(keyHash)
          expect(captured[0]?.timestamp).toBe(timestamp)
          expect(decoder.decodeQueueSize).toBe(0)
        }
        await decoder.reset()
        expect(() => decoder.decode({ ...first, data: new Uint8Array([0]) })).toThrowError(expect.objectContaining({ code: ErrorCodes.WASM_DECODE_FAILED }))
        expect(decoder.decodeQueueSize).toBe(0)
      } finally { decoder.close(); decoder.close(); manager.close() }
    }
    selection.demuxer.close(); loader.close()
  })
  it('keeps the production review gate closed before asset downloads', async () => {
    const fetcher = vi.fn()
    const manager = createWasmDecoderManager({ baseUrl: 'https://internal.test/wasm/', registry: createWasmDecoderRegistry([createDav1dAv1Plugin()]), fetcher })
    const track = { id: 1, kind: 'video', codecId: 'V_AV1', codec: 'av01.0.04M.08', width: 320, height: 180 } as const
    await expect(manager.load('av1', track, {} as CapabilitySnapshot)).rejects.toMatchObject({ code: ErrorCodes.WASM_REVIEW_REQUIRED })
    expect(fetcher).not.toHaveBeenCalled(); manager.close()
  })
})
