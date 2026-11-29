import { describe, expect, it } from 'vitest'
import { dav1dTrackColor } from '../src/color'
import type { TrackInfo } from '@mx-player-max/types'
const track: TrackInfo = { id: 1, kind: 'video', codecId: 'V_AV1' }
describe('AV1 SDR container hints', () => {
  it('keeps unknown fields unset so bitstream metadata wins before the explicit SDR default', () => {
    expect(dav1dTrackColor(track)).toEqual([0, 0, 0, 0])
  })
  it('retains supported BT709/601 SDR hints and range', () => {
    expect(dav1dTrackColor({ ...track, color: { primaries: 'bt709', transfer: 'bt1886', matrix: 'bt709', fullRange: false } })).toEqual([1, 1, 2, 1])
    expect(dav1dTrackColor({ ...track, color: { primaries: 'bt601', transfer: 'bt1886', matrix: 'bt601', fullRange: true } })).toEqual([3, 2, 4, 2])
  })
})
