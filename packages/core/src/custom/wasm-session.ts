import { resolveWasmAssetUrl } from '@mx-player-max/decoder-wasm'
import { createLibvpxVp8Registration, createLibvpxVp9Registration } from '@mx-player-max/decoder-wasm-vpx'
import { createDav1dAv1Registration } from '@mx-player-max/decoder-wasm-dav1d'
import type { TrackInfo, WasmDecoderDeclaration, WasmVideoDecoderRegistration } from '@mx-player-max/types'

export interface SelectedWasmVideoDecoder {
  readonly track: TrackInfo
  readonly registration: WasmVideoDecoderRegistration
}

export interface WasmSession {
  readonly baseUrl: string
  readonly declarations: readonly WasmDecoderDeclaration[]
  select(codec: string | null): SelectedWasmVideoDecoder | null
}

/** Pure declaration selection: never probes features, creates Workers or loads assets. */
export function createWasmSession(
  baseUrl: string | undefined,
  tracks: readonly TrackInfo[],
  registrations?: readonly WasmVideoDecoderRegistration[],
  reviewGate: (registration: WasmVideoDecoderRegistration) => boolean = registration => registration.review === 'approved',
): WasmSession | null {
  if (baseUrl === undefined) return null
  const marker = '__mx_player_max_wasm_base__.wasm'
  const resolvedMarker = resolveWasmAssetUrl(baseUrl, marker)
  const normalizedBaseUrl = resolvedMarker.slice(0, -marker.length)
  const track = tracks.find(value => value.kind === 'video')
  const entries: { declaration: WasmDecoderDeclaration; registration: WasmVideoDecoderRegistration }[] = []
  if (track) for (const registration of registrations ?? [createLibvpxVp8Registration(), createLibvpxVp9Registration(), createDav1dAv1Registration()]) {
    if (!reviewGate(registration)) continue
    const declaration = registration.declare(track)
    if (!declaration?.supportsVideo || declaration.codec.trim().toLowerCase() !== track.codec?.trim().toLowerCase()) continue
    entries.push({ declaration, registration })
  }
  return {
    baseUrl: normalizedBaseUrl,
    declarations: entries.map(entry => ({ ...entry.declaration })),
    select(codec): SelectedWasmVideoDecoder | null {
      if (!track || codec === null) return null
      const entry = entries.find(value => value.declaration.codec.trim().toLowerCase() === codec.trim().toLowerCase())
      return entry ? { track, registration: entry.registration } : null
    },
  }
}
