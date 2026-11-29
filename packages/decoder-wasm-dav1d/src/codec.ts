import type { TrackInfo } from '@mx-player-max/types'
import { validateAv1Obus } from './obus'

/** First implementation deliberately admits only Main 8-bit, non-monochrome 4:2:0. */
export function resolveDav1dMain8Codec(codec: string, track: TrackInfo): string | null {
  const normalized = codec.trim().toLowerCase()
  const match = /^av01\.0\.(\d{2})([mh])\.08(?:\.0\.11[0-2]\.\d{2}\.\d{2}\.\d{2}\.[01])?$/.exec(normalized)
  if (match === null || Number(match[1]) > 23 || (match[2] === 'h' && Number(match[1]) < 8) || track.kind !== 'video') return null
  if (track.codec !== undefined && track.codec.trim().toLowerCase() !== normalized) return null
  if (!dimension(track.width) || !dimension(track.height)) return null
  if (track.profile !== undefined && track.profile !== '0') return null
  if (track.bitDepth !== undefined && track.bitDepth !== 8) return null
  if (track.color?.bitDepth !== undefined && track.color.bitDepth !== 8) return null
  if (track.color?.chroma !== undefined && track.color.chroma !== '420') return null
  if (track.hdr === true || track.color?.transfer === 'pq' || track.color?.transfer === 'hlg' || track.color?.primaries === 'bt2020' || track.color?.primaries === 'p3' || track.color?.matrix === 'bt2020nc' || track.color?.matrix === 'bt2020c') return null
  if (track.color?.hdrFormat !== undefined && track.color.hdrFormat !== 'none') return null
  if ((track.width ?? 0) * (track.height ?? 0) > 16 * 1024 * 1024) return null
  if (track.codecPrivate !== undefined) {
    const bytes = new Uint8Array(track.codecPrivate)
    if (bytes.length < 4 || bytes.length > 1024 * 1024 || bytes[0] !== 0x81) return null
    if (bytes[1] !== Number(match[1]) || ((bytes[2] ?? 0) & 0xfc) !== (match[2] === 'h' ? 0x8c : 0x0c)) return null
    if (((bytes[3] ?? 0) & 0xe0) !== 0 || (((bytes[3] ?? 0) & 0x10) === 0 && ((bytes[3] ?? 0) & 0x0f) !== 0)) return null
    if (((bytes[2] ?? 0) & 3) === 3) return null
    if (bytes.length > 4 && !validateAv1Obus(bytes.subarray(4), true)) return null
  }
  return normalized.replace('m.', 'M.').replace('h.', 'H.')
}

function dimension(value: number | undefined): boolean {
  return value !== undefined && Number.isSafeInteger(value) && value > 0 && value <= 16_384
}
