import { WorkerDecoderAdapter, type DecoderWorkerTransport, type DecoderWorkerTransportFactory, type VideoDecoderAdapterLike, type VideoDecoderAdapterCallbacks } from '@mx-player-max/decoder-worker'
import { createWasmError } from '@mx-player-max/decoder-wasm'
import { ErrorCodes, type CapabilitySnapshot, type TrackInfo } from '@mx-player-max/types'
import { resolveDav1dMain8Codec } from './codec'
import type { Dav1dAv1WorkerConfig } from './worker-controller'
import { createWasmWorkerError, wasmWorkerErrors } from './worker-errors'

export type Dav1dAv1WorkerTransport = DecoderWorkerTransport<Dav1dAv1WorkerConfig>
export type Dav1dAv1WorkerTransportFactory = DecoderWorkerTransportFactory<Dav1dAv1WorkerConfig>
export interface WorkerDav1dAv1DecoderAdapterOptions {
  readonly callbacks: VideoDecoderAdapterCallbacks
  readonly baseUrl: string
  readonly track: TrackInfo
  readonly capabilities: CapabilitySnapshot
  readonly transportFactory?: Dav1dAv1WorkerTransportFactory
  readonly sessionId?: string
  readonly operationTimeoutMs?: number
}
export function createDav1dAv1VideoDecoderConfig(track: TrackInfo): VideoDecoderConfig {
  const codec = resolveDav1dMain8Codec(track.codec ?? '', track)
  if (codec === null || track.width === undefined || track.height === undefined) throw createWasmError(ErrorCodes.WASM_MANIFEST_INVALID, 'The dav1d AV1 track is unsupported or inconsistent', false)
  return { codec, codedWidth: track.width, codedHeight: track.height }
}
export class WorkerDav1dAv1DecoderAdapter implements VideoDecoderAdapterLike {
  readonly #adapter: WorkerDecoderAdapter<Dav1dAv1WorkerConfig>
  readonly #config: Dav1dAv1WorkerConfig
  constructor(options: WorkerDav1dAv1DecoderAdapterOptions) {
    this.#config = { kind: 'dav1d-av1', baseUrl: options.baseUrl, track: options.track, capabilities: options.capabilities }
    this.#adapter = new WorkerDecoderAdapter({ callbacks: options.callbacks,
      config: { transportFactory: options.transportFactory ?? createBrowserDav1dAv1WorkerTransport, createError: createWasmWorkerError, errors: wasmWorkerErrors },
      ...(options.sessionId === undefined ? {} : { sessionId: options.sessionId }),
      ...(options.operationTimeoutMs === undefined ? {} : { operationTimeoutMs: options.operationTimeoutMs }),
    })
  }
  get decodeQueueSize(): number { return this.#adapter.decodeQueueSize }
  configure(config: VideoDecoderConfig, _supported: boolean, epoch: number): Promise<void> {
    const expected = createDav1dAv1VideoDecoderConfig(this.#config.track)
    if (config.codec.trim().toLowerCase() !== expected.codec.toLowerCase() || config.codedWidth !== expected.codedWidth || config.codedHeight !== expected.codedHeight) throw createWasmError(ErrorCodes.WASM_MANIFEST_INVALID, 'The AV1 WASM config does not match the selected track', false)
    return this.#adapter.configure(this.#config, epoch)
  }
  decode: VideoDecoderAdapterLike['decode'] = (packet, epoch) => this.#adapter.decode(packet, epoch)
  flush: VideoDecoderAdapterLike['flush'] = epoch => this.#adapter.flush(epoch)
  reset: VideoDecoderAdapterLike['reset'] = epoch => this.#adapter.reset(epoch)
  close: VideoDecoderAdapterLike['close'] = () => this.#adapter.close()
}
export function createBrowserDav1dAv1WorkerTransport(): Dav1dAv1WorkerTransport {
  if (typeof Worker === 'undefined') throw createWasmError(ErrorCodes.WASM_WORKER_FAILED, 'Dedicated Worker is unavailable for dav1d AV1', false)
  try { return new Worker(new URL('./worker-entry.js', import.meta.url), { type: 'module', name: 'mx-player-max-dav1d-av1-decoder' }) } catch {
    throw createWasmError(ErrorCodes.WASM_WORKER_FAILED, 'The dav1d AV1 Worker could not be created', false)
  }
}
