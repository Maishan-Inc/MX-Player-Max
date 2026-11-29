import {
  createWasmError,
  type WasmDecoderCreateContext,
  type WasmDecoderInstance,
  type WasmDecoderPlugin,
  type WasmVariant,
} from '@mx-player-max/decoder-wasm'
import { ErrorCodes, type DemuxPacket } from '@mx-player-max/types'
import { createVideoFrameFromMxwf, type MxwfFrameFactory } from '@mx-player-max/decoder-wasm'
import { dav1dAv1Manifest } from './manifest'
import { resolveDav1dMain8Codec } from './codec'
import { validateAv1Obus } from './obus'
import { dav1dTrackColor } from './color'

interface MxwfExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  mxwf_abi_version(): number
  mxwf_alloc(byteLength: number): number
  mxwf_free(pointer: number): void
  mxwf_decoder_create(displayWidth: number, displayHeight: number, primaries: number, transfer: number, matrix: number, range: number): number
  mxwf_decoder_decode(handle: number, dataPointer: number, dataLength: number, timestampLo: number, timestampHi: number, durationLo: number, durationHi: number, flags: number): number
  mxwf_decoder_flush(handle: number): number
  mxwf_decoder_reset(handle: number): number
  mxwf_decoder_receive_frame(handle: number): number
  mxwf_frame_release(token: number): void
  mxwf_decoder_destroy(handle: number): void
  mxwf_debug_live_frames(): number
  mxwf_debug_live_bytes(): number
  _initialize?(): void
}

export interface Dav1dAv1PluginOptions { readonly frameFactory?: MxwfFrameFactory }

export function createDav1dAv1Plugin(options: Dav1dAv1PluginOptions = {}): WasmDecoderPlugin {
  return {
    id: 'dav1d-av1-mxwf1', priority: 100, manifest: dav1dAv1Manifest,
    supports: (codec, track) => resolveDav1dMain8Codec(codec === 'av1' ? track.codec ?? '' : codec, track) !== null,
    async create(context) {
      if (context.signal.aborted) throw createWasmError(ErrorCodes.WASM_ABORTED, 'AV1 initialization was aborted', true)
      if (resolveDav1dMain8Codec(context.track.codec ?? '', context.track) === null) throw createWasmError(ErrorCodes.WASM_MANIFEST_INVALID, 'AV1 selected track is unsupported', false)
      let instance: WebAssembly.Instance
      try { instance = await context.runtime.instantiate(context.module) } catch {
        throw createWasmError(ErrorCodes.WASM_INSTANTIATE_FAILED, 'The dav1d WASM module could not be instantiated', true)
      }
      const exports = readExports(instance.exports)
      if (exports.mxwf_abi_version() !== 1) throw createWasmError(ErrorCodes.WASM_EXPORT_INVALID, 'The dav1d MXWF ABI version is unsupported', false)
      try { exports._initialize?.() } catch {
        throw createWasmError(ErrorCodes.WASM_INSTANTIATE_FAILED, 'The dav1d runtime could not be initialized', true)
      }
      const handle = exports.mxwf_decoder_create(positiveDimension(context.track.width), positiveDimension(context.track.height), ...dav1dTrackColor(context.track))
      if (handle === 0) throw createWasmError(ErrorCodes.WASM_PLUGIN_INIT_FAILED, 'The dav1d AV1 decoder could not be created', true)
      const decoder = new Dav1dDecoderInstance(context, exports, handle, options.frameFactory)
      try { decoder.initializeHeaders() } catch (cause) { decoder.close(); throw cause }
      return decoder
    },
  }
}

class Dav1dDecoderInstance implements WasmDecoderInstance {
  readonly variant: WasmVariant
  readonly #context: WasmDecoderCreateContext
  readonly #exports: MxwfExports
  readonly #frameFactory: MxwfFrameFactory | undefined
  #handle: number
  #decodeQueueSize = 0
  #closed = false

  constructor(context: WasmDecoderCreateContext, exports: MxwfExports, handle: number, frameFactory?: MxwfFrameFactory) {
    this.variant = context.variant
    this.#context = context
    this.#exports = exports
    this.#handle = handle
    this.#frameFactory = frameFactory
  }

  get decodeQueueSize(): number { return this.#closed ? 0 : this.#decodeQueueSize }

  initializeHeaders(): void {
    const privateData = this.#context.track.codecPrivate
    if (privateData === undefined || privateData.byteLength <= 4) return
    const bytes = new Uint8Array(privateData, 4)
    const pointer = this.#exports.mxwf_alloc(bytes.length)
    if (pointer === 0) throw decodeError('The dav1d config OBU allocation failed')
    try {
      assertMemoryRange(pointer, bytes.length, this.#exports.memory.buffer.byteLength)
      new Uint8Array(this.#exports.memory.buffer, pointer, bytes.length).set(bytes)
      if (this.#exports.mxwf_decoder_decode(this.#handle, pointer, bytes.length, 0, 0, 0, 0, 0) !== 0) throw decodeError('The dav1d config OBUs are invalid')
      if (this.#exports.mxwf_debug_live_frames() !== 0) throw decodeError('The AV1 configuration unexpectedly produced picture output')
    } finally { this.#exports.mxwf_free(pointer) }
  }


  decode(packet: DemuxPacket): void {
    this.#ensureOpen()
    validatePacket(packet)
    this.#decodeQueueSize += 1
    let pointer = 0
    try {
      pointer = this.#exports.mxwf_alloc(packet.data.byteLength)
      if (pointer === 0) throw decodeError('The dav1d WASM input allocation failed')
      assertMemoryRange(pointer, packet.data.byteLength, this.#exports.memory.buffer.byteLength)
      new Uint8Array(this.#exports.memory.buffer, pointer, packet.data.byteLength).set(packet.data)
      const timestamp = splitMicros(packet.timestamp)
      const duration = packet.duration === null ? { lo: 0, hi: 0 } : splitMicros(packet.duration)
      const flags = (packet.duration === null ? 0 : 1) | (packet.keyframe ? 2 : 0)
      const result = this.#exports.mxwf_decoder_decode(this.#handle, pointer, packet.data.byteLength, timestamp.lo, timestamp.hi, duration.lo, duration.hi, flags)
      if (result !== 0) throw decodeError('The dav1d packet could not be decoded')
      this.#drainFrames()
    } finally {
      if (pointer !== 0) this.#exports.mxwf_free(pointer)
      this.#decodeQueueSize = Math.max(0, this.#decodeQueueSize - 1)
      this.#context.callbacks.onDequeue()
    }
  }

  async flush(): Promise<void> {
    this.#ensureOpen()
    const result = this.#exports.mxwf_decoder_flush(this.#handle)
    if (result !== 0) throw decodeError('The dav1d decoder flush failed')
    this.#drainFrames()
  }

  async reset(): Promise<void> {
    this.#ensureOpen()
    if (this.#exports.mxwf_decoder_reset(this.#handle) !== 0) throw createWasmError(ErrorCodes.WASM_RESET_FAILED, 'The dav1d decoder reset failed', true)
    this.#decodeQueueSize = 0
    this.initializeHeaders()
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    const handle = this.#handle
    this.#handle = 0
    this.#decodeQueueSize = 0
    if (handle !== 0) this.#exports.mxwf_decoder_destroy(handle)
  }

  #drainFrames(): void {
    while (true) {
      const pointer = this.#exports.mxwf_decoder_receive_frame(this.#handle)
      if (pointer === 0) return
      const frame = createVideoFrameFromMxwf(
        this.#exports.memory,
        pointer,
        (token) => this.#exports.mxwf_frame_release(token),
        this.#frameFactory,
      )
      this.#context.callbacks.onFrame(frame)
    }
  }

  #ensureOpen(): void {
    if (this.#closed || this.#handle === 0) throw createWasmError(ErrorCodes.WASM_CLOSED, 'The dav1d decoder is closed', false)
  }
}

function readExports(value: WebAssembly.Exports): MxwfExports {
  const memory = value.memory
  if (!(memory instanceof WebAssembly.Memory)) throw invalidExport('The dav1d WASM memory export is invalid')
  const required = [
    'mxwf_abi_version', 'mxwf_alloc', 'mxwf_free', 'mxwf_decoder_create', 'mxwf_decoder_decode',
    'mxwf_decoder_flush', 'mxwf_decoder_reset', 'mxwf_decoder_receive_frame', 'mxwf_frame_release',
    'mxwf_decoder_destroy', 'mxwf_debug_live_frames', 'mxwf_debug_live_bytes',
  ] as const
  for (const name of required) if (typeof value[name] !== 'function') throw invalidExport(`The dav1d WASM export ${name} is invalid`)
  if (value._initialize !== undefined && typeof value._initialize !== 'function') throw invalidExport('The dav1d WASM initialize export is invalid')
  return value as MxwfExports
}

function positiveDimension(value: number | undefined): number {
  if (value === undefined || !Number.isSafeInteger(value) || value <= 0 || value > 16_384) throw createWasmError(ErrorCodes.WASM_PLUGIN_INIT_FAILED, 'The dav1d track dimensions are invalid', false)
  return value
}

function validatePacket(packet: DemuxPacket): void {
  if (packet.kind !== 'video' || !validateAv1Obus(packet.data) || !validMicros(packet.timestamp) || (packet.duration !== null && !validMicros(packet.duration))) throw decodeError('The dav1d packet metadata or low-overhead OBU framing is invalid')
}

function validMicros(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0
}

function splitMicros(value: number): { lo: number; hi: number } {
  if (!validMicros(value)) throw decodeError('The dav1d packet timestamp is invalid')
  return { lo: value >>> 0, hi: Math.floor(value / 0x1_0000_0000) >>> 0 }
}

function assertMemoryRange(offset: number, length: number, total: number): void {
  if (!Number.isSafeInteger(offset) || offset <= 0 || length <= 0 || offset > total || length > total - offset) throw decodeError('The dav1d WASM input range is invalid')
}

function invalidExport(message: string) {
  return createWasmError(ErrorCodes.WASM_EXPORT_INVALID, message, false)
}

function decodeError(message: string) {
  return createWasmError(ErrorCodes.WASM_DECODE_FAILED, message, true)
}
