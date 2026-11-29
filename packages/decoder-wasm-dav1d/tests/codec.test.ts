// Contract tests are installed before the native implementation.
import { describe, expect, it } from 'vitest'
import { resolveDav1dMain8Codec } from '../src/codec'
import type { TrackInfo } from '@mx-player-max/types'

const track: TrackInfo = { id: 1, kind: 'video', codecId: 'V_AV1', codec: 'av01.0.04M.08', width: 320, height: 180 }
describe('dav1d initial codec scope', () => {
  it('accepts Main 8-bit 420 with consistent av1C', () => {
    expect(resolveDav1dMain8Codec(track.codec ?? '', { ...track, codecPrivate: new Uint8Array([0x81, 4, 0x0c, 0]).buffer })).toBe('av01.0.04M.08')
  })
  it('accepts valid High tier only from level 4.0 and rejects unrepresentable HDR/color metadata', () => {
    const codec = 'av01.0.09H.08'
    expect(resolveDav1dMain8Codec(codec, { ...track, codec, codecPrivate: new Uint8Array([0x81, 9, 0x8c, 0]).buffer })).toBe(codec)
    expect(resolveDav1dMain8Codec(track.codec ?? '', { ...track, color: { transfer: 'pq' } })).toBeNull()
    expect(resolveDav1dMain8Codec(track.codec ?? '', { ...track, color: { primaries: 'bt2020' } })).toBeNull()
  })
  it.each(['av01.0.04M.10', 'av01.1.04M.08', 'av01.2.04M.12', 'av01.0.04H.08', 'av01.0.24M.08', 'av01.0.04M.08.1.110', 'av01.0.04M.08.0.000', 'vp9', 'av01'])('rejects unsupported or incomplete codec %s', codec => {
    expect(resolveDav1dMain8Codec(codec, { ...track, codec })).toBeNull()
  })
  it('rejects contradictory depth and profile metadata', () => {
    expect(resolveDav1dMain8Codec(track.codec ?? '', { ...track, bitDepth: 10 })).toBeNull()
    expect(resolveDav1dMain8Codec(track.codec ?? '', { ...track, profile: '1' })).toBeNull()
  })
  it('rejects malformed/contradictory av1C', () => {
    for (const bytes of [[0x80, 4, 12, 0], [0x81, 4, 0x4c, 0], [0x81, 4, 0, 0], [0x81, 5, 12, 0]]) {
      expect(resolveDav1dMain8Codec(track.codec ?? '', { ...track, codecPrivate: new Uint8Array(bytes).buffer })).toBeNull()
    }
  })
  it('rejects mismatched selected codec, audio and unbounded dimensions', () => {
    expect(resolveDav1dMain8Codec('av01.0.05M.08', track)).toBeNull()
    expect(resolveDav1dMain8Codec(track.codec ?? '', { ...track, kind: 'audio' })).toBeNull()
    expect(resolveDav1dMain8Codec(track.codec ?? '', { ...track, width: 16385 })).toBeNull()
  })
})
