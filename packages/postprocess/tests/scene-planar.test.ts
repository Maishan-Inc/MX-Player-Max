import { describe, expect, it } from 'vitest'
import { samplePlanarScene, PlanarSceneCutDetector, canSamplePlanarFrame } from '../src/scene-planar'

function planar(width = 65, height = 67) {
  const chromaWidth = Math.ceil(width / 2), chromaHeight = Math.ceil(height / 2), yStride = width + 3, cStride = chromaWidth + 2
  const uOffset = yStride * height + 7, vOffset = uOffset + cStride * chromaHeight + 9
  const data = new Uint8Array(vOffset + cStride * chromaHeight)
  data.fill(128); for (let y = 0; y < height; y++) data.fill(16 + y % 100, y * yStride, y * yStride + width)
  return { data, width, height, visible: { x: 0, y: 0, width, height }, fullRange: false,
    layout: [{ offset: 0, stride: yStride }, { offset: uOffset, stride: cStride }, { offset: vOffset, stride: cStride }] }
}
describe('bounded I420 scene sampling', () => {
  it('honors odd dimensions, independent plane strides, and the visible crop', () => {
    const input = planar(), grid = samplePlanarScene(input)
    expect(grid).toHaveLength(576 * 3)
    expect(grid[0]).toBe(Math.round((17 - 16) / 219 * 255) / 255)
    const cropped = samplePlanarScene({ ...input, visible: { x: 2, y: 4, width: 61, height: 59 } })
    expect(cropped[0]).toBe(Math.round((21 - 16) / 219 * 255) / 255)
  })
  it('validates complete planes and crop bounds before reading', () => {
    const input = planar()
    expect(() => samplePlanarScene({ ...input, data: input.data.slice(0, 100) })).toThrow('SCENE_PLANAR_INPUT_INVALID')
    expect(() => samplePlanarScene({ ...input, visible: { ...input.visible, x: 64 } })).toThrow('SCENE_PLANAR_INPUT_INVALID')
    expect(() => samplePlanarScene({ ...input, layout: [{ offset: 0, stride: 1 }, ...input.layout.slice(1)] })).toThrow('SCENE_PLANAR_INPUT_INVALID')
    expect(() => samplePlanarScene({ ...input, layout: [input.layout[0]!, { ...input.layout[1]!, offset: 0 }, input.layout[2]!] })).toThrow('SCENE_PLANAR_INPUT_INVALID')
  })
  it('uses explicit full-range luma and clamps BT709 RGB', () => {
    const input = planar(2, 2); input.data.fill(128)
    expect(samplePlanarScene({ ...input, fullRange: true })[0]).toBe(128 / 255)
    input.data.fill(16, 0, input.layout[1]!.offset);input.data.fill(255, input.layout[2]!.offset)
    expect(samplePlanarScene(input)[0]).toBe(Math.round(1.5748 * (255 - 128) / 224 * 255) / 255)
  })
  it('reconstructs centered chroma at color edges instead of nearest-cell steps', () => {
    const input = planar(4, 2);input.data.fill(128)
    const v = input.layout[2]!;input.data[v.offset] = 128;input.data[v.offset + 1] = 192
    const samples = samplePlanarScene({ ...input, fullRange: true })
    // Grid x8 samples luma x1:75% left chroma +25% right gives144.
    expect(samples[8 * 3]).toBe(Math.round((128 / 255 + 1.5748 * 16 / 255) * 255) / 255)
  })
})

function runtime() {
  const input = planar(64, 64), reads: (() => void)[] = [], failures: ((cause: Error) => void)[] = []
  let clones = 0, closed = 0, copies = 0
  const frame = () => ({ format: 'I420', codedWidth: 64, codedHeight: 64, visibleRect: { x: 0, y: 0, width: 64, height: 64 },
    colorSpace: { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', fullRange: false },
    clone: () => { clones++;return { allocationSize: () => input.data.byteLength,
      copyTo: async (destination: Uint8Array) => { copies++;await new Promise<void>((resolve, reject) => { reads.push(resolve);failures.push(reject) });destination.set(input.data);return input.layout },
      close: () => { closed++ },
    } },
  }) as unknown as VideoFrame
  const until = async (predicate: () => boolean): Promise<void> => { for (let i = 0; i < 100 && !predicate(); i++) await Promise.resolve();expect(predicate()).toBe(true) }
  return { frame, reads, failures, until, stats: () => ({ clones, closed, copies }) }
}
describe('planar detector frame ownership and epoch', () => {
  it('reuses immutable shared input samples and closes only its own clones', async () => {
    const r = runtime(), detector = new PlanarSceneCutDetector(), a = r.frame(), b = r.frame(), c = r.frame()
    const first = detector.detect({ frame: a, timestamp: 0 }, { frame: b, timestamp: 33333 }, 0)
    await r.until(() => r.reads.length === 1);r.reads[0]!();await r.until(() => r.reads.length === 2);r.reads[1]!()
    expect((await first).cut).toBe(false)
    const next = detector.detect({ frame: b, timestamp: 33333 }, { frame: c, timestamp: 66667 }, 0)
    await r.until(() => r.reads.length === 3);r.reads[2]!();await next
    expect(r.stats()).toEqual({ clones: 3, closed: 3, copies: 3 })
    expect(detector.cpuBufferBytes).toBeGreaterThan(0)
    detector.close();expect(detector.cpuBufferBytes).toBe(0)
  })
  it('reset during copy discards old samples and does not read the second stale input', async () => {
    const r = runtime(), detector = new PlanarSceneCutDetector(), a = r.frame(), b = r.frame()
    const pending = expect(detector.detect({ frame: a, timestamp: 0 }, { frame: b, timestamp: 33333 }, 0)).rejects.toThrow('old epoch')
    await r.until(() => r.reads.length === 1);detector.reset(1);r.reads[0]!();await pending
    expect(r.stats()).toEqual({ clones: 2, closed: 2, copies: 1 })
    detector.close()
  })
  it('bounds prepared pair ownership and drains on close', async () => {
    const r = runtime(), detector = new PlanarSceneCutDetector()
    const first = expect(detector.detect({ frame: r.frame(), timestamp: 0 }, { frame: r.frame(), timestamp: 1 }, 0)).rejects.toThrow('closed')
    const second = expect(detector.detect({ frame: r.frame(), timestamp: 2 }, { frame: r.frame(), timestamp: 3 }, 0)).rejects.toThrow('closed')
    await expect(detector.detect({ frame: r.frame(), timestamp: 4 }, { frame: r.frame(), timestamp: 5 }, 0)).rejects.toThrow('queue')
    await r.until(() => r.reads.length === 1);detector.close();r.reads[0]!();await Promise.all([first, second])
    expect(r.stats().clones).toBe(4);expect(r.stats().closed).toBe(4);expect(detector.cpuBufferBytes).toBe(0)
  })
  it('does not accept unknown/10-bit/color metadata and cannot alias changed PTS', async () => {
    const r = runtime(), a = r.frame()
    expect(canSamplePlanarFrame(a)).toBe(true)
    expect(canSamplePlanarFrame({ ...a, format: 'I420P10' } as VideoFrame)).toBe(false)
    expect(canSamplePlanarFrame({ ...a, colorSpace: { ...a.colorSpace, matrix: null } } as VideoFrame)).toBe(false)
  })
  it('changed PTS invalidates an otherwise identical VideoFrame cache key', async () => {
    const r = runtime(), detector = new PlanarSceneCutDetector(), a = r.frame(), b = r.frame()
    const first = detector.detect({ frame: a, timestamp: 0 }, { frame: b, timestamp: 1 }, 0)
    await r.until(() => r.reads.length === 1);r.reads[0]!();await r.until(() => r.reads.length === 2);r.reads[1]!();await first
    const second = detector.detect({ frame: a, timestamp: 2 }, { frame: b, timestamp: 1 }, 0)
    await r.until(() => r.reads.length === 3);r.reads[2]!();await second
    expect(r.stats().copies).toBe(3);expect(r.stats().closed).toBe(3);detector.close()
  })
  it('copy failure releases both clones and leaves later requests usable', async () => {
    const r = runtime(), detector = new PlanarSceneCutDetector()
    const failed = expect(detector.detect({ frame: r.frame(), timestamp: 0 }, { frame: r.frame(), timestamp: 1 }, 0)).rejects.toThrow('copy failure')
    await r.until(() => r.reads.length === 1);r.failures[0]!(new Error('copy failure'));await failed
    expect(r.stats().closed).toBe(2)
    const next = detector.detect({ frame: r.frame(), timestamp: 0 }, { frame: r.frame(), timestamp: 1 }, 0)
    await r.until(() => r.reads.length === 2);r.reads[1]!();await r.until(() => r.reads.length === 3);r.reads[2]!();await next
    expect(r.stats().closed).toBe(4);detector.close()
  })
})
