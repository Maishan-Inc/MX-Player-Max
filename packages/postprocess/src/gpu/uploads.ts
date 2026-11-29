import type { PipelineFrame } from '../types'
import { TexturePool, type PooledTexture } from './texture-pool'

interface UploadEntry { frame: VideoFrame; epoch: number; lease: PooledTexture }
/** Bounded stage-local cache; borrows VideoFrames and owns only textures. */
export class VideoFrameUploads {
  readonly #queue: GPUQueue
  readonly #pool: TexturePool
  readonly #entries: UploadEntry[] = []
  #resolution = ''
  constructor(device: GPUDevice, queue: GPUQueue = device.queue) {
    this.#queue = queue
    this.#pool = new TexturePool({ device, capacity: 3, usage: 0x04 | 0x02 | 0x10 })
  }
  get resourceBytes(): number { return this.#pool.allocatedBytes }
  get(input: PipelineFrame, epoch: number): { texture: GPUTexture; width: number; height: number } {
    if (input.location === 'gpu') return input
    const found = this.#entries.find(entry => entry.frame === input.frame && entry.epoch === epoch)
    if (found) return found.lease
    const width = input.frame.displayWidth || input.frame.codedWidth
    const height = input.frame.displayHeight || input.frame.codedHeight
    const resolution = `${width}x${height}`
    if (resolution !== this.#resolution || this.#entries.some(e => e.epoch !== epoch)) {
      for (const entry of this.#entries.splice(0)) entry.lease.release()
      this.#pool.trimFree()
      this.#resolution = resolution
    }
    if (this.#entries.length === 2) this.#entries.shift()?.lease.release()
    const lease = this.#pool.acquire(width, height)
    try {
      this.#queue.copyExternalImageToTexture({ source: input.frame }, { texture: lease.texture }, { width, height })
      this.#entries.push({ frame: input.frame, epoch, lease })
      return lease
    } catch (error) { lease.release(); throw error }
  }
  close(): void { this.#entries.length = 0; this.#pool.close() }
}
