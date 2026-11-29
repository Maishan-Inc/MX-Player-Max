import { readFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { FileRangeLoader, probeContainer } from '@mx-player-max/demux'
import { createMemoryWasmCache, createWasmDecoderManager, createWasmDecoderRegistry, type MxwfFrameFactory } from '@mx-player-max/decoder-wasm'
import type { CapabilitySnapshot } from '@mx-player-max/types'
import { createDav1dAv1Plugin } from '../src/index'

describe('actual AV1 integrity fallback and cache', () => {
  it('rejects corrupted SIMD bytes, decodes single and reuses only verified assets', async () => {
    const bytes = await readFile(new URL('fixtures/av1-main8-641x359.webm', import.meta.url))
    const loader = new FileRangeLoader(new File([bytes], 'av1.webm'))
    const selection = await probeContainer(loader)
    const track = selection.metadata.tracks.find(track => track.kind === 'video')
    const packet = (await selection.demuxer.next()).find(packet => packet.kind === 'video')
    if (!track || !packet) throw new Error('Missing AV1 frame')
    const single = await readFile(new URL('../wasm/dav1d-av1-v2-single.wasm', import.meta.url))
    const paths: string[] = []
    let frames = 0
    const factory: MxwfFrameFactory = { create() { frames++; return { close: vi.fn() } as unknown as VideoFrame } }
    const manager = createWasmDecoderManager({ baseUrl: 'https://internal.test/wasm/', cache: createMemoryWasmCache(), requireApprovedReview: false,
      registry: createWasmDecoderRegistry([createDav1dAv1Plugin({ frameFactory: factory })]), fetcher: async input => {
        const url = String(input); paths.push(url)
        return new Response(url.includes('-single.wasm') ? single : new Uint8Array([0, 1, 2]))
      } })
    const snapshot = { crossOriginIsolated: true, sharedArrayBuffer: true, wasmThreads: true, wasmSimd: true } as CapabilitySnapshot
    try {
      for (let index = 0; index < 2; index++) {
        const decoder = await manager.load('av1', track, snapshot)
        expect(decoder.variant).toBe('single')
        decoder.decode(packet); await decoder.flush(); decoder.close()
      }
      expect(frames).toBe(2)
      expect(paths.map(path => path.split('/').at(-1))).toEqual(['dav1d-av1-v2-simd.wasm', 'dav1d-av1-v2-single.wasm'])
      expect(paths.every(path => !path.includes('threaded'))).toBe(true)
    } finally { manager.close(); selection.demuxer.close(); loader.close() }
  })
})
