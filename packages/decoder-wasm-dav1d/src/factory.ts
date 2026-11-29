import type { TrackInfo, WasmDecoderDeclaration, WasmVideoDecoderAdapter, WasmVideoDecoderFactoryContext, WasmVideoDecoderRegistration } from '@mx-player-max/types'
import { createDav1dAv1Plugin } from './plugin'
import { createDav1dAv1VideoDecoderConfig, WorkerDav1dAv1DecoderAdapter, type Dav1dAv1WorkerTransportFactory } from './worker-adapter'

export interface Dav1dAv1RegistrationOptions { readonly transportFactory?: Dav1dAv1WorkerTransportFactory }
export function createDav1dAv1Registration(options: Dav1dAv1RegistrationOptions = {}): WasmVideoDecoderRegistration {
  const plugin = createDav1dAv1Plugin()
  return Object.freeze({
    id: plugin.id, review: plugin.manifest.review?.status ?? 'pending',
    declare(track: TrackInfo): WasmDecoderDeclaration | null {
      if (!plugin.supports(track.codec ?? '', track)) return null
      return { codec: track.codec?.trim().toLowerCase() ?? '', supportsVideo: true, supportsAudio: false, variants: ['simd', 'single'] }
    },
    configuration: createDav1dAv1VideoDecoderConfig,
    create(context: WasmVideoDecoderFactoryContext): WasmVideoDecoderAdapter {
      createDav1dAv1VideoDecoderConfig(context.track)
      return new WorkerDav1dAv1DecoderAdapter({ ...context, ...(options.transportFactory === undefined ? {} : { transportFactory: options.transportFactory }) })
    },
  } satisfies WasmVideoDecoderRegistration)
}
