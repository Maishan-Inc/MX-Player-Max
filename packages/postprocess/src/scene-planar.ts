import { measureSceneCut, type SceneCutMetrics } from './scene-cut'

export interface PlanarScenePixels {
  readonly data: Uint8Array
  readonly width: number
  readonly height: number
  readonly visible: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  readonly fullRange: boolean
  readonly layout: readonly { readonly offset: number; readonly stride: number }[]
}

/** I4208/BT709 detection samples only; this never changes model inputs or renders pixels. */
export function samplePlanarScene(input: PlanarScenePixels): number[] {
  const invalid = (): never => { throw new Error('SCENE_PLANAR_INPUT_INVALID') }
  const { data, width, height, visible, layout } = input
  if (![width, height].every(value => Number.isSafeInteger(value) && value > 0 && value <= 8192)
      || !(data instanceof Uint8Array)
      || ![visible.x, visible.y, visible.width, visible.height].every(Number.isSafeInteger)
      || visible.x < 0 || visible.y < 0 || visible.width < 1 || visible.height < 1 || visible.x + visible.width > width || visible.y + visible.height > height
      || typeof input.fullRange !== 'boolean' || layout.length !== 3) invalid()
  for (let i = 0; i < 3; i++) {
    const plane = layout[i], columns = i ? Math.ceil(width / 2) : width, rows = i ? Math.ceil(height / 2) : height
    if (!plane || !Number.isSafeInteger(plane.offset) || !Number.isSafeInteger(plane.stride) || plane.offset < 0 || plane.stride < columns
        || plane.offset + plane.stride * (rows - 1) + columns > data.byteLength) invalid()
  }
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    const first = layout[i]!, second = layout[j]!
    const end = (plane: { readonly offset: number; readonly stride: number }, index: number): number => plane.offset
      + plane.stride * ((index ? Math.ceil(height / 2) : height) - 1) + (index ? Math.ceil(width / 2) : width)
    if (first.offset < end(second, j) && second.offset < end(first, i)) invalid()
  }
  const yPlane = layout[0]!, uPlane = layout[1]!, vPlane = layout[2]!, samples: number[] = []
  const kr = .2126, kb = .0722, kg = 1 - kr - kb
  // Center-sited420 reconstruction matches the VideoFrame GPU upload: the
  // chroma texel center spans a2x2 luma cell. Nearest chroma invents edge colors.
  const chroma = (plane: { readonly offset: number; readonly stride: number }, sx: number, sy: number): number => {
    const fx = Math.max(0, Math.min(Math.ceil(width / 2) - 1, (sx - .5) / 2))
    const fy = Math.max(0, Math.min(Math.ceil(height / 2) - 1, (sy - .5) / 2))
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(x0 + 1, Math.ceil(width / 2) - 1), y1 = Math.min(y0 + 1, Math.ceil(height / 2) - 1)
    const tx = fx - x0, ty = fy - y0
    const read = (x: number, y: number): number => data[plane.offset + y * plane.stride + x] ?? invalid()
    return (read(x0, y0) * (1 - tx) + read(x1, y0) * tx) * (1 - ty) + (read(x0, y1) * (1 - tx) + read(x1, y1) * tx) * ty
  }
  for (let y = 0; y < 18; y++) for (let x = 0; x < 32; x++) {
    const sx = visible.x + Math.floor((x + .5) * visible.width / 32), sy = visible.y + Math.floor((y + .5) * visible.height / 18)
    const yByte = data[yPlane.offset + sy * yPlane.stride + sx] ?? invalid()
    const uByte = chroma(uPlane, sx, sy), vByte = chroma(vPlane, sx, sy)
    const yy = (yByte - (input.fullRange ? 0 : 16)) / (input.fullRange ? 255 : 219)
    const u = (uByte - 128) / (input.fullRange ? 255 : 224), v = (vByte - 128) / (input.fullRange ? 255 : 224)
    for (const value of [yy + 2 * (1 - kr) * v, yy - 2 * kb * (1 - kb) / kg * u - 2 * kr * (1 - kr) / kg * v, yy + 2 * (1 - kb) * u]) {
      samples.push(Math.round(Math.max(0, Math.min(1, value)) * 255) / 255)
    }
  }
  return samples
}

export function canSamplePlanarFrame(frame: VideoFrame): boolean {
  try {
    const color = frame.colorSpace
    return frame.format === 'I420' && color.matrix === 'bt709' && color.primaries === 'bt709' && color.transfer === 'bt709'
      && typeof color.fullRange === 'boolean' && frame.visibleRect !== null && frame.codedWidth > 0 && frame.codedHeight > 0
  } catch { return false }
}

interface SampleInput { readonly frame: VideoFrame; readonly timestamp: number }
interface SampleJob extends SampleInput {
  owned: VideoFrame | null
  readonly cached: readonly number[] | null
  readonly width: number
  readonly height: number
  readonly visible: PlanarScenePixels['visible']
  readonly fullRange: boolean
}
interface CachedSample extends SampleInput { readonly epoch: number; readonly values: number[] }

/** Two cached grids, one reusable copy buffer, at most two owned prepared pairs. */
export class PlanarSceneCutDetector {
  #epoch = -1
  #closed = false
  #pending = 0
  #tail: Promise<void> = Promise.resolve()
  #buffer = new Uint8Array(0)
  readonly #cache: CachedSample[] = []
  get cpuBufferBytes(): number { return this.#buffer.byteLength }
  reset(epoch: number): void {
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) throw new Error('SCENE_PLANAR_EPOCH_INVALID')
    this.#epoch = epoch;this.#cache.length = 0
  }
  detect(a: SampleInput, b: SampleInput, epoch: number): Promise<SceneCutMetrics> {
    if (this.#closed) return Promise.reject(new Error('Planar scene detector is closed'))
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) return Promise.reject(new Error('Planar scene detection belongs to an old epoch'))
    if (this.#pending >= 2) return Promise.reject(new Error('Planar scene queue capacity exceeded'))
    if (epoch > this.#epoch) this.reset(epoch)
    const jobs: SampleJob[] = []
    try {
      for (const input of [a, b]) {
        if (!canSamplePlanarFrame(input.frame) || !Number.isSafeInteger(input.timestamp) || input.timestamp < 0) throw new Error('SCENE_PLANAR_INPUT_UNSUPPORTED')
        const rect = input.frame.visibleRect
        if (!rect) throw new Error('SCENE_PLANAR_INPUT_INVALID')
        const found = this.#cache.find(value => value.frame === input.frame && value.timestamp === input.timestamp && value.epoch === epoch)
        jobs.push({ ...input, owned: found ? null : input.frame.clone(), cached: found?.values ?? null, width: input.frame.codedWidth, height: input.frame.codedHeight,
          visible: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, fullRange: input.frame.colorSpace.fullRange === true })
      }
    } catch (error) { for (const job of jobs) job.owned?.close();return Promise.reject(error) }
    this.#pending++
    const work = this.#tail.then(async () => {
      this.#check(epoch)
      const first = await this.#sample(jobs[0]!, epoch)
      this.#check(epoch)
      const second = await this.#sample(jobs[1]!, epoch)
      this.#check(epoch)
      return measureSceneCut(first, second)
    })
    const finalized = work.finally(() => {
      for (const job of jobs) { job.owned?.close();job.owned = null }
      this.#pending--
      if (this.#closed && this.#pending === 0) this.#destroy()
    })
    this.#tail = finalized.then(() => {}, () => {})
    return finalized
  }
  async #sample(job: SampleJob, epoch: number): Promise<readonly number[]> {
    if (job.cached) return job.cached
    const found = this.#cache.find(value => value.frame === job.frame && value.timestamp === job.timestamp && value.epoch === epoch)
    if (found) return found.values
    const owned = job.owned
    if (!owned) throw new Error('SCENE_PLANAR_CACHE_INVALID')
    const options: VideoFrameCopyToOptions = { rect: { x: 0, y: 0, width: job.width, height: job.height } }
    const size = owned.allocationSize(options)
    if (!Number.isSafeInteger(size) || size < 1 || size > 128 * 1024 * 1024) throw new Error('SCENE_PLANAR_INPUT_INVALID')
    if (this.#buffer.byteLength < size) this.#buffer = new Uint8Array(size)
    const buffer = this.#buffer.subarray(0, size)
    const layout = await owned.copyTo(buffer, options)
    this.#check(epoch)
    const values = samplePlanarScene({ data: buffer, width: job.width, height: job.height, visible: job.visible, fullRange: job.fullRange, layout })
    this.#cache.push({ frame: job.frame, timestamp: job.timestamp, epoch, values })
    if (this.#cache.length > 2) this.#cache.shift()
    owned.close();job.owned = null
    return values
  }
  close(): void { if (this.#closed) return;this.#closed = true;this.#cache.length = 0;if (this.#pending === 0) this.#destroy() }
  #destroy(): void { this.#buffer = new Uint8Array(0);this.#cache.length = 0 }
  #check(epoch: number): void {
    if (this.#closed) throw new Error('Planar scene detector is closed')
    if (epoch !== this.#epoch) throw new Error('Planar scene detection belongs to an old epoch')
  }
}
