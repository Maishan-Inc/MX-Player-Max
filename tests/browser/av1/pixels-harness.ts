import { FileRangeLoader, probeContainer } from '@mx-player-max/demux'
import { detectCapabilities } from '@mx-player-max/capabilities'
import { WorkerDav1dAv1DecoderAdapter, createDav1dAv1VideoDecoderConfig } from '@mx-player-max/decoder-wasm-dav1d'
import type { DemuxPacket } from '@mx-player-max/types'

interface Pixels { readonly timestamp: number; readonly format: string | null; readonly width: number; readonly height: number; readonly bytes: number; readonly sha256: string; readonly color: VideoColorSpaceInit }
declare global { interface Window { __av1PixelAcceptance: { run(container: 'mp4' | 'webm' | 'odd'): Promise<unknown> } } }
window.__av1PixelAcceptance = { run }

async function copy(frame: VideoFrame): Promise<Pixels> {
  try {
    const bytes = new Uint8Array(frame.allocationSize())
    await frame.copyTo(bytes)
    return { timestamp: frame.timestamp, format: frame.format, width: frame.visibleRect?.width ?? 0, height: frame.visibleRect?.height ?? 0,
      bytes: bytes.length, color: frame.colorSpace.toJSON(), sha256: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('') }
  } finally { frame.close() }
}

async function run(container: 'mp4' | 'webm' | 'odd'): Promise<unknown> {
  const bytes = await (await fetch(`/fixture/av1-${container}.${container === 'mp4' ? 'mp4' : 'webm'}`)).arrayBuffer()
  const fixtureSha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('')
  const loader = new FileRangeLoader(new File([bytes], 'av1-pixel-reference.webm'))
  const selection = await probeContainer(loader)
  const track = selection.metadata.tracks.find(value => value.kind === 'video')
  if (!track) throw new Error('AV1 reference track missing')
  const packets: DemuxPacket[] = []
  while (true) {
    const batch = await selection.demuxer.next()
    if (!batch.length) break
    packets.push(...batch.filter(value => value.kind === 'video'))
  }
  selection.demuxer.close(); loader.close()
  const config: VideoDecoderConfig = { ...createDav1dAv1VideoDecoderConfig(track), hardwareAcceleration: 'prefer-software', ...(track.codecPrivate === undefined ? {} : { description: track.codecPrivate }) }
  const supported = await VideoDecoder.isConfigSupported(config)
  if (!supported.supported) throw new Error('The independent Chrome software AV1 reference is unavailable')
  const reference: Promise<Pixels>[] = [], errors: string[] = []
  const decoder = new VideoDecoder({ output: frame => reference.push(copy(frame)), error: error => errors.push(error.message) })
  try {
    decoder.configure(config)
    for (const packet of packets) decoder.decode(new EncodedVideoChunk({ type: packet.keyframe ? 'key' : 'delta', timestamp: packet.timestamp, ...(packet.duration === null ? {} : { duration: packet.duration }), data: packet.data }))
    await decoder.flush()
  } finally { decoder.close() }
  const captures: Promise<Pixels>[] = []
  const capabilities = await detectCapabilities({ includeWasm: true, forceRefresh: true })
  const adapter = new WorkerDav1dAv1DecoderAdapter({ baseUrl: new URL('/wasm/', location.href).href, track, capabilities,
    transportFactory: () => new Worker(new URL('./worker-entry.ts', import.meta.url), { type: 'module', name: 'mxp-internal-av1-pixels' }),
    callbacks: { onFrame: frame => captures.push(copy(frame)), onError: error => errors.push(error.code), onDequeue: () => undefined } })
  try {
    await adapter.configure(config, true, 0)
    for (const packet of packets) adapter.decode(packet, 0)
    await adapter.flush(0)
    const wasm = await Promise.all(captures), native = await Promise.all(reference)
    return { fixtureSha256, container, track, packets: packets.length, referenceMethod: 'Current Chrome VideoDecoder prefer-software; full visible plane copy SHA-256',
      wasm, native, mismatches: wasm.filter((frame, index) => frame.sha256 !== native[index]?.sha256),
      colorMismatches: wasm.filter((frame, index) => JSON.stringify(frame.color) !== JSON.stringify(native[index]?.color)), errors }
  } finally { adapter.close() }
}
