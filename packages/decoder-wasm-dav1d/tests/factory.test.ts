import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDav1dAv1Registration, dav1dAv1Manifest } from '../src/index'
import type { TrackInfo } from '@mx-player-max/types'

const track: TrackInfo = { id: 1, kind: 'video', codecId: 'V_AV1', codec: 'av01.0.04M.08', width: 641, height: 359, color: { bitDepth: 8, chroma: '420' } }
afterEach(() => vi.unstubAllGlobals())
describe('public dav1d registration', () => {
  it('uses the full selected codec, real review and working variants', () => {
    const registration = createDav1dAv1Registration()
    expect(registration.review).toBe('restricted')
    expect(registration.review).toBe(dav1dAv1Manifest.review?.status)
    expect(registration.declare(track)).toEqual({ codec: 'av01.0.04m.08', supportsVideo: true, supportsAudio: false, variants: ['simd', 'single'] })
    expect(registration.configuration(track)).toEqual({ codec: 'av01.0.04M.08', codedWidth: 641, codedHeight: 359 })
    expect(dav1dAv1Manifest.variants.threaded).toBeUndefined()
  })
  it('does not load or probe anything while declaring a candidate', () => {
    const fetcher = vi.fn(() => { throw new Error('Eager fetch') })
    vi.stubGlobal('fetch', fetcher)
    vi.stubGlobal('Worker', class { constructor() { throw new Error('Eager Worker') } })
    const compile = vi.spyOn(WebAssembly, 'compile')
    expect(createDav1dAv1Registration().declare(track)).not.toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
    expect(compile).not.toHaveBeenCalled()
    compile.mockRestore()
  })
  it('rejects 10-bit, 444, HDR metadata claims and inconsistent dimensions', () => {
    const registration = createDav1dAv1Registration()
    expect(registration.declare({ ...track, bitDepth: 10 })).toBeNull()
    expect(registration.declare({ ...track, color: { bitDepth: 8, chroma: '444' } })).toBeNull()
    expect(registration.declare({ ...track, width: 16384, height: 16384 })).toBeNull()
    expect(registration.declare(track)).not.toHaveProperty('hdrPreserved')
  })
})
