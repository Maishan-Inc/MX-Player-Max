import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErrorCodes, type TrackInfo } from '@mx-player-max/types'
import {
  createLibvpxVp8Registration,
  createLibvpxVp9Registration,
  libvpxVp8Manifest,
  libvpxVp9Manifest,
} from '../src/index'

const vp9: TrackInfo = { id: 1, kind: 'video', codecId: 'V_VP9', codec: 'vp09.00.21.08', profile: '0', bitDepth: 8, width: 641, height: 359 }
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('public libvpx codec factories', () => {
  it('declares the full demuxed VP9 configuration without changing restricted review', () => {
    const factory = createLibvpxVp9Registration()
    expect(factory.review).toBe(libvpxVp9Manifest.review?.status)
    expect(factory.review).toBe('restricted')
    expect(factory.declare(vp9)).toEqual({ codec: vp9.codec, supportsVideo: true, supportsAudio: false, variants: ['threaded', 'simd', 'single'] })
    expect(factory.configuration(vp9)).toEqual({ codec: vp9.codec, codedWidth: 641, codedHeight: 359 })
  })

  it('keeps approved VP8 in the same public factory contract', () => {
    const track: TrackInfo = { ...vp9, codecId: 'V_VP8', codec: 'vp8' }
    const factory = createLibvpxVp8Registration()
    expect(factory.review).toBe(libvpxVp8Manifest.review?.status)
    expect(factory.declare(track)?.codec).toBe('vp8')
    expect(factory.configuration(track).codec).toBe('vp8')
  })

  it('supports profile 2 I420P10 without declaring HDR preservation', () => {
    const track: TrackInfo = { ...vp9, codec: 'vp09.02.21.10', profile: '2', bitDepth: 10, color: { bitDepth: 10, chroma: '420' } }
    const factory = createLibvpxVp9Registration()
    expect(factory.declare(track)?.codec).toBe(track.codec)
    expect(factory.configuration(track).codec).toBe(track.codec)
    expect(factory.declare(track)).not.toHaveProperty('hdrPreserved')
  })

  it.each([
    { ...vp9, profile: '2' },
    { ...vp9, codec: 'vp09.02.21.10', profile: '2', bitDepth: 8, color: { bitDepth: 10, chroma: '420' } },
    { ...vp9, codec: 'vp09.00.21.08.03' },
    { ...vp9, width: 16_385 },
    { ...vp9, height: 0 },
    { ...vp9, kind: 'audio' },
  ] satisfies TrackInfo[])('rejects inconsistent or unsupported track metadata %# before decoder creation', track => {
    const factory = createLibvpxVp9Registration()
    expect(factory.declare(track)).toBeNull()
    expect(() => factory.configuration(track)).toThrowError(expect.objectContaining({ code: ErrorCodes.WASM_MANIFEST_INVALID }))
  })

  it('does not fetch, construct workers, compile WASM or inspect isolation during declaration', () => {
    const fetcher = vi.fn(() => { throw new Error('Unexpected eager asset fetch') })
    const compile = vi.spyOn(WebAssembly, 'compile')
    vi.stubGlobal('fetch', fetcher)
    vi.stubGlobal('Worker', class { constructor() { throw new Error('Unexpected eager Worker') } })
    const factory = createLibvpxVp9Registration()
    expect(factory.declare(vp9)).not.toBeNull()
    expect(factory.configuration(vp9).codedWidth).toBe(641)
    expect(fetcher).not.toHaveBeenCalled()
    expect(compile).not.toHaveBeenCalled()
    compile.mockRestore()
  })
})
