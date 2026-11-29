import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { FileRangeLoader, probeContainer } from '@mx-player-max/demux'
import { readMxwfFrameDescriptor } from '@mx-player-max/decoder-wasm'

interface Exports extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  _initialize(): void
  mxwf_decoder_create(w: number, h: number, p: number, t: number, m: number, r: number): number
  mxwf_alloc(bytes: number): number
  mxwf_free(pointer: number): void
  mxwf_decoder_decode(handle: number, pointer: number, bytes: number, lo: number, hi: number, dlo: number, dhi: number, flags: number): number
  mxwf_decoder_reset(handle: number): number
  mxwf_decoder_receive_frame(handle: number): number
  mxwf_frame_release(token: number): void
  mxwf_decoder_destroy(handle: number): void
  mxwf_debug_live_frames(): number
  mxwf_debug_live_bytes(): number
}
async function input(filename: string): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const file = await readFile(new URL(`fixtures/${filename}`, import.meta.url))
  const loader = new FileRangeLoader(new File([file], filename))
  const selection = await probeContainer(loader)
  const track = selection.metadata.tracks.find(track => track.kind === 'video')
  const packets = await selection.demuxer.next()
  const packet = packets.find(packet => packet.kind === 'video')
  selection.demuxer.close(); loader.close()
  if (!track?.width || !track.height || !packet) throw new Error('Fixture missing frame')
  return { bytes: packet.data, width: track.width, height: track.height }
}
describe('actual native dav1d output bounds and independent exclusions', () => {
  it.each(['single', 'simd'])('%s copies odd 420 planes and caps retained output', async variant => {
    const fixture = await input('av1-main8-641x359.webm')
    const module = await WebAssembly.compile(await readFile(new URL(`../wasm/dav1d-av1-v2-${variant}.wasm`, import.meta.url)))
    const e = (await WebAssembly.instantiate(module)).exports as Exports
    e._initialize()
    expect(e.memory.buffer.byteLength).toBe(256 * 1024 * 1024)
    expect(e.mxwf_decoder_create(16384, 16384, 0, 0, 0, 0)).toBe(0)
    const handle = e.mxwf_decoder_create(fixture.width, fixture.height, 0, 0, 0, 0)
    const pointer = e.mxwf_alloc(fixture.bytes.length)
    new Uint8Array(e.memory.buffer, pointer, fixture.bytes.length).set(fixture.bytes)
    try {
      for (let index = 0; index < 16; index++) expect(e.mxwf_decoder_decode(handle, pointer, fixture.bytes.length, index, 2, 33333, 0, 1)).toBe(0)
      expect(e.mxwf_debug_live_frames()).toBe(16)
      expect(e.mxwf_decoder_decode(handle, pointer, fixture.bytes.length, 16, 2, 33333, 0, 1)).not.toBe(0)
      expect(e.mxwf_debug_live_frames()).toBe(16)
      expect(e.mxwf_debug_live_bytes()).toBeLessThan(64 * 1024 * 1024)
      const descriptor = readMxwfFrameDescriptor(e.memory, e.mxwf_decoder_receive_frame(handle))
      expect(descriptor.codedWidth).toBe(641); expect(descriptor.codedHeight).toBe(359)
      expect(descriptor.planes.map(plane => [plane.rows, plane.rowBytes])).toEqual([[359, 641], [180, 321], [180, 321]])
      expect(descriptor.timestamp).toBe(8_589_934_592)
      expect(descriptor.colorSpace).toEqual({ primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false })
      e.mxwf_frame_release(descriptor.token)
      expect(e.mxwf_decoder_reset(handle)).toBe(0)
      expect(e.mxwf_debug_live_frames()).toBe(0); expect(e.mxwf_debug_live_bytes()).toBe(0)
    } finally { e.mxwf_free(pointer); e.mxwf_decoder_destroy(handle) }
    expect(e.mxwf_debug_live_frames()).toBe(0); expect(e.mxwf_debug_live_bytes()).toBe(0)
  })
  it.each(['av1-main10-rejected.webm', 'av1-main8-grain-rejected.webm'])('does not silently decode unsupported %s', async filename => {
    const fixture = await input(filename)
    const module = await WebAssembly.compile(await readFile(new URL('../wasm/dav1d-av1-v2-single.wasm', import.meta.url)))
    const e = (await WebAssembly.instantiate(module)).exports as Exports
    e._initialize()
    const handle = e.mxwf_decoder_create(fixture.width, fixture.height, 0, 0, 0, 0)
    const pointer = e.mxwf_alloc(fixture.bytes.length)
    new Uint8Array(e.memory.buffer, pointer, fixture.bytes.length).set(fixture.bytes)
    try {
      expect(e.mxwf_decoder_decode(handle, pointer, fixture.bytes.length, 0, 0, 33333, 0, 1)).not.toBe(0)
      expect(e.mxwf_debug_live_frames()).toBe(0)
    } finally { e.mxwf_free(pointer); e.mxwf_decoder_destroy(handle) }
    expect(e.mxwf_debug_live_bytes()).toBe(0)
  })
})
