import type { TrackInfo } from '@mx-player-max/types'

/** Container hints for the supported SDR MXWF enums; unknown AV1 SDR follows Chrome's BT709 default. */
export function dav1dTrackColor(track: TrackInfo): readonly [number, number, number, number] {
  const color = track.color
  const primaries = color?.primaries === 'bt601' ? 3 : color?.primaries === 'bt709' ? 1 : 0
  const transfer = color?.transfer === 'srgb' ? 3 : color?.transfer === 'bt1886' ? (primaries === 3 ? 2 : 1) : 0
  const matrix = color?.matrix === 'bt601' ? 4 : color?.matrix === 'bt709' ? 2 : 0
  return [primaries, transfer, matrix, color?.fullRange === undefined ? 0 : color.fullRange ? 2 : 1]
}
