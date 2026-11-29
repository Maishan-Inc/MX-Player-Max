import { describe, expect, it, vi } from 'vitest'
import type { TrackInfo, WasmVideoDecoderRegistration } from '@mx-player-max/types'
import { createLibvpxVp8Registration, createLibvpxVp9Registration } from '@mx-player-max/decoder-wasm-vpx'
import { createDav1dAv1Registration } from '@mx-player-max/decoder-wasm-dav1d'
import { createWasmSession } from '../src/custom/wasm-session'

const vp9: TrackInfo = { id: 1, kind: 'video', codecId: 'V_VP9', codec: 'vp09.00.21.08', profile: '0', bitDepth: 8, width: 641, height: 359 }
describe('reviewed lazy WASM codec session', () => {
  it('declares full AV1 through the common session only inside the internal gate', () => {
    const av1: TrackInfo = { id: 1, kind: 'video', codecId: 'V_AV1', codec: 'av01.0.04M.08', width: 641, height: 359 }
    for (const registrations of [undefined, [createDav1dAv1Registration()]]) {
      expect(createWasmSession('https://media.example/wasm/', [av1], registrations)?.declarations).toEqual([])
      const internal = createWasmSession('https://media.example/wasm/', [av1], registrations, registration => registration.review === 'restricted')
      expect(internal?.declarations[0]).toMatchObject({ codec: 'av01.0.04m.08', variants: ['simd', 'single'] })
      expect(internal?.select(av1.codec!)?.registration.id).toBe('dav1d-av1-mxwf1')
      expect(internal?.select('av01.0.04M.10')).toBeNull()
    }
  })
  it('keeps restricted VP9 out of production declarations, including an explicit supplied factory', () => {
    for (const registrations of [undefined, [createLibvpxVp9Registration()]]) {
      const session = createWasmSession('https://media.example/wasm/', [vp9], registrations)
      expect(session?.declarations).toEqual([])
      expect(session?.select(vp9.codec!)).toBeNull()
    }
  })
  it('accepts only the first video track and retains approved VP8 without invoking any factory', () => {
    const vp8 = { ...vp9, codecId: 'V_VP8', codec: 'vp8' }
    const base = createLibvpxVp8Registration()
    const create = vi.fn(base.create)
    const registration: WasmVideoDecoderRegistration = { ...base, create }
    const session = createWasmSession('https://media.example/wasm/', [vp8, vp9], [registration])
    expect(session?.declarations.map(declaration => declaration.codec)).toEqual(['vp8'])
    expect(session?.select('vp8')?.track).toBe(vp8)
    expect(session?.select(vp9.codec!)).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })
  it('requires an explicit base URL even with supplied registrations', () => {
    expect(createWasmSession(undefined, [vp9], [createLibvpxVp9Registration()], () => true)).toBeNull()
  })
  it('allows isolated internal acceptance to retain actual restricted status and full codec metadata', () => {
    const registration = createLibvpxVp9Registration()
    const session = createWasmSession('https://media.example/wasm/', [vp9], [registration], () => true)
    expect(session?.declarations[0]).toMatchObject({ codec: vp9.codec, supportsAudio: false })
    expect(session?.select(vp9.codec!)?.registration.review).toBe('restricted')
    expect(session?.select('vp09.02.21.10')).toBeNull()
  })
  it('rejects a factory declaration for an unrelated codec or without video output', () => {
    const base = createLibvpxVp9Registration()
    for (const declaration of [{ codec: 'vp8', supportsVideo: true, supportsAudio: false },
      { codec: vp9.codec!, supportsVideo: false, supportsAudio: true }]) {
      const registration: WasmVideoDecoderRegistration = { ...base, declare: () => declaration }
      expect(createWasmSession('https://media.example/wasm/', [vp9], [registration], () => true)?.declarations).toEqual([])
    }
  })
})
