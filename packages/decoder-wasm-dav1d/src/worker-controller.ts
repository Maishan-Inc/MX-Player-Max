import {
  DecoderWorkerController,
  type DecoderAdapterCallbacks,
  type DecoderAdapterLike,
  type DecoderWorkerPort,
  type DecoderWorkerRequest,
} from '@mx-player-max/decoder-worker'
import {
  createMemoryWasmCache,
  createWasmDecoderManager,
  createWasmDecoderRegistry,
  type WasmDecoderInstance,
  type WasmDecoderManager,
} from '@mx-player-max/decoder-wasm'
import type { CapabilitySnapshot, DemuxPacket, TrackInfo } from '@mx-player-max/types'
import { createDav1dAv1Plugin } from './plugin'
import { createWasmWorkerError, wasmWorkerErrors } from './worker-errors'

export interface Dav1dAv1WorkerConfig {
  readonly kind: 'dav1d-av1'
  readonly baseUrl: string
  readonly track: TrackInfo
  readonly capabilities: CapabilitySnapshot
}

export interface Dav1dAv1WorkerBackendOptions {
  readonly fetcher?: typeof fetch
  /** Explicit local technical acceptance of a restricted plugin; production callers leave this unset. */
  readonly requireApprovedReview?: boolean
}

export class Dav1dAv1WorkerBackend implements DecoderAdapterLike<Dav1dAv1WorkerConfig> {
  readonly #callbacks: DecoderAdapterCallbacks
  readonly #options: Dav1dAv1WorkerBackendOptions
  #manager: WasmDecoderManager | null = null
  #instance: WasmDecoderInstance | null = null
  #epoch = 0
  #closed = false

  constructor(callbacks: DecoderAdapterCallbacks, options: Dav1dAv1WorkerBackendOptions = {}) {
    this.#callbacks = callbacks
    this.#options = options
  }

  get decodeQueueSize(): number { return this.#instance?.decodeQueueSize ?? 0 }

  async configure(config: Dav1dAv1WorkerConfig, epoch: number): Promise<void> {
    this.#ensureOpen()
    this.#epoch = epoch
    if (this.#instance) return
    const plugin = createDav1dAv1Plugin()
    const manager = createWasmDecoderManager({
      baseUrl: config.baseUrl,
      registry: createWasmDecoderRegistry([plugin]),
      cache: createMemoryWasmCache(),
      ...(this.#options.fetcher === undefined ? {} : { fetcher: this.#options.fetcher }),
      ...(this.#options.requireApprovedReview === undefined ? {} : { requireApprovedReview: this.#options.requireApprovedReview }),
    })
    this.#manager = manager
    try {
      this.#instance = await manager.load('av1', config.track, config.capabilities, {
        callbacks: {
          onFrame: (frame) => this.#callbacks.onFrame(frame, this.#epoch),
          onError: (error) => this.#callbacks.onError(error, this.#epoch),
          onDequeue: () => this.#callbacks.onDequeue(this.#epoch),
        },
      })
    } catch (cause) {
      manager.close()
      if (this.#manager === manager) this.#manager = null
      throw cause
    }
  }

  decode(packet: DemuxPacket, epoch: number): void {
    this.#ensureEpoch(epoch)
    this.#instance?.decode(packet)
  }

  async flush(epoch: number): Promise<void> {
    this.#ensureEpoch(epoch)
    await this.#instance?.flush()
  }

  async reset(epoch: number): Promise<void> {
    this.#ensureOpen()
    this.#epoch = epoch
    await this.#instance?.reset()
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.#instance?.close()
    this.#instance = null
    this.#manager?.close()
    this.#manager = null
  }

  #ensureEpoch(epoch: number): void {
    this.#ensureOpen()
    if (epoch !== this.#epoch || !this.#instance) throw createWasmWorkerError(wasmWorkerErrors.aborted, 'The dav1d WASM decoder Worker epoch is inactive', true)
  }

  #ensureOpen(): void {
    if (this.#closed) throw createWasmWorkerError(wasmWorkerErrors.aborted, 'The dav1d WASM decoder Worker is closed', false)
  }
}

export interface Dav1dAv1WorkerControllerOptions extends Dav1dAv1WorkerBackendOptions {
  readonly createBackend?: (callbacks: DecoderAdapterCallbacks) => DecoderAdapterLike<Dav1dAv1WorkerConfig>
}

export class Dav1dAv1WorkerController {
  readonly #controller: DecoderWorkerController<Dav1dAv1WorkerConfig>

  constructor(port: DecoderWorkerPort, options: Dav1dAv1WorkerControllerOptions = {}) {
    this.#controller = new DecoderWorkerController(port, {
      createAdapter: options.createBackend ?? ((callbacks) => new Dav1dAv1WorkerBackend(callbacks, options)),
      createError: createWasmWorkerError,
      errors: wasmWorkerErrors,
    })
  }

  handle(request: DecoderWorkerRequest<Dav1dAv1WorkerConfig>): Promise<void> { return this.#controller.handle(request) }
  close(): void { this.#controller.close() }
}

export type { DecoderWorkerPort }
