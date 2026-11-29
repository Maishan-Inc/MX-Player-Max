import { createWasmError } from '@mx-player-max/decoder-wasm'
import { ErrorCodes, type TrackInfo, type WasmDecoderDeclaration, type WasmVideoDecoderAdapter, type WasmVideoDecoderFactoryContext, type WasmVideoDecoderRegistration } from '@mx-player-max/types'
import { createLibvpxVp8Plugin, createLibvpxVp9Plugin } from './plugin'
import {
  WorkerLibvpxVp8DecoderAdapter,
  WorkerLibvpxVp9DecoderAdapter,
  createLibvpxVp8VideoDecoderConfig,
  createLibvpxVp9VideoDecoderConfig,
  type LibvpxVp8WorkerTransportFactory,
} from './worker-adapter'

export interface LibvpxVideoDecoderRegistrationOptions {
  /** Internal acceptance may supply a separate Worker; its actual manifest review is unchanged. */
  readonly transportFactory?: LibvpxVp8WorkerTransportFactory
}

export function createLibvpxVp8Registration(options: LibvpxVideoDecoderRegistrationOptions = {}): WasmVideoDecoderRegistration {
  return createRegistration('vp8', options)
}

export function createLibvpxVp9Registration(options: LibvpxVideoDecoderRegistrationOptions = {}): WasmVideoDecoderRegistration {
  return createRegistration('vp9', options)
}

function createRegistration(codec: 'vp8' | 'vp9', options: LibvpxVideoDecoderRegistrationOptions): WasmVideoDecoderRegistration {
  const plugin = codec === 'vp9' ? createLibvpxVp9Plugin() : createLibvpxVp8Plugin()
  const createConfig = codec === 'vp9' ? createLibvpxVp9VideoDecoderConfig : createLibvpxVp8VideoDecoderConfig
  const variants = (['threaded', 'simd', 'single'] as const).filter(variant => plugin.manifest.variants[variant] !== undefined)
  const resolveConfig = (track: TrackInfo): VideoDecoderConfig | null => {
    if (!validDimension(track.width) || !validDimension(track.height) || !plugin.supports(track.codec ?? codec, track)) return null
    return createConfig(track)
  }
  return Object.freeze({
    id: plugin.id,
    review: plugin.manifest.review?.status ?? 'pending',
    declare(track: TrackInfo): WasmDecoderDeclaration | null {
      const config = resolveConfig(track)
      return config === null ? null : { codec: track.codec?.trim().toLowerCase() ?? config.codec, supportsVideo: true, supportsAudio: false, variants }
    },
    configuration(track: TrackInfo): VideoDecoderConfig {
      const config = resolveConfig(track)
      if (config === null) throw createWasmError(ErrorCodes.WASM_MANIFEST_INVALID, `The libvpx ${codec.toUpperCase()} track is unsupported or inconsistent`, false)
      return config
    },
    create(context: WasmVideoDecoderFactoryContext): WasmVideoDecoderAdapter {
      if (resolveConfig(context.track) === null) throw createWasmError(ErrorCodes.WASM_MANIFEST_INVALID, 'The libvpx selected track is unsupported', false)
      const adapterOptions = { ...context, ...(options.transportFactory === undefined ? {} : { transportFactory: options.transportFactory }) }
      return codec === 'vp9' ? new WorkerLibvpxVp9DecoderAdapter(adapterOptions) : new WorkerLibvpxVp8DecoderAdapter(adapterOptions)
    },
  } satisfies WasmVideoDecoderRegistration)
}

function validDimension(value: number | undefined): boolean {
  return value !== undefined && Number.isSafeInteger(value) && value > 0 && value <= 16_384
}
