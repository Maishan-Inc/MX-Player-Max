import { describe, expect, it, vi } from 'vitest'
import {
  SharedPcmRingBuffer,
  SHARED_AVAILABLE_FRAMES,
  SHARED_CLOSED,
  SHARED_PAUSED,
  SHARED_READ_FRAME,
  SHARED_RENDERED_FRAMES,
  type AudioWorkletInputMessage,
  type AudioWorkletOutputMessage,
} from '../src/index'

interface ProcessorLike {
  port: {
    onmessage: ((event: MessageEvent<AudioWorkletInputMessage>) => void) | null
    postMessage(message: AudioWorkletOutputMessage): void
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean
}

async function withProcessor(test: (processor: ProcessorLike) => void): Promise<void> {
  vi.resetModules()
  let registered: (new() => ProcessorLike) | null = null
  class BaseProcessor {
    readonly port = {
      onmessage: null as ((event: MessageEvent<AudioWorkletInputMessage>) => void) | null,
      postMessage: vi.fn(),
    }
  }
  vi.stubGlobal('AudioWorkletProcessor', BaseProcessor)
  vi.stubGlobal('registerProcessor', (_name: string, constructor: new() => ProcessorLike) => { registered = constructor })
  try {
    await import('../src/worklet-processor')
    if (!registered) throw new Error('processor was not registered')
    test(new registered())
  } finally {
    vi.unstubAllGlobals()
    vi.resetModules()
  }
}

function send(processor: ProcessorLike, data: AudioWorkletInputMessage): void {
  processor.port.onmessage?.({ data } as MessageEvent<AudioWorkletInputMessage>)
}

function initialize(processor: ProcessorLike, ring: SharedPcmRingBuffer, epoch: number, rate = 1): void {
  send(processor, { type: 'shared-init', ...ring.descriptor, epoch })
  send(processor, { type: 'reset', epoch })
  ring.setPaused(false)
  send(processor, { type: 'playback', paused: false, rate, epoch })
}

/** Schedule a producer between the consumer's sample read and cursor publication. */
function beforeReadPublication(header: SharedArrayBuffer, callback: () => void): () => boolean {
  const nativeStore = Atomics.store
  const interleaved = Object.create(Atomics) as typeof Atomics
  let fired = false
  Object.defineProperty(interleaved, 'store', {
    value: (view: Int32Array, index: number, value: number): number => {
      if (!fired && view.buffer === header && index === SHARED_READ_FRAME) {
        fired = true
        callback()
      }
      return nativeStore(view, index, value)
    },
  })
  vi.stubGlobal('Atomics', interleaved)
  return () => fired
}

function stereo(first: number, frames: number): Float32Array {
  return Float32Array.from(Array.from({ length: frames }, (_, offset) => [first + offset, -(first + offset)]).flat())
}

describe('shared PCM producer/AudioWorklet interleavings', () => {
  it.each([0.5, 1.25])('reports actual input consumption at rate %s with bounded shared feedback', async rate => {
    await withProcessor(processor => {
      const ring = new SharedPcmRingBuffer(4096, 1)
      ring.write(new Float32Array(4096).fill(.25), 0)
      send(processor, { type: 'shared-init', ...ring.descriptor, epoch: 0 })
      send(processor, { type: 'reset', epoch: 0, progressIntervalFrames: 512 })
      ring.setPaused(false)
      send(processor, { type: 'playback', paused: false, rate, epoch: 0 })
      const calls = Math.ceil(512 / (128 * rate))
      for (let index = 0; index < calls; index++) processor.process([], [[new Float32Array(128)]])
      const total = ring.renderedFrames
      expect(total).toBe(calls * 128 * rate)
      expect(ring.availableFrames).toBe(4096 - total)
      const progress = vi.mocked(processor.port.postMessage).mock.calls.filter(call => call[0].type === 'progress')
      expect(progress).toHaveLength(1)
      expect(progress[0]?.[0]).toEqual({ type: 'progress', epoch: 0, renderedFrames: total })
    })
  })
  it('publishes negotiated actual PCM progress before a shared ring becomes empty', async () => {
    await withProcessor(processor => {
      const ring = new SharedPcmRingBuffer(2048, 1)
      ring.write(Float32Array.from({ length: 2048 }, (_, index) => index + 1), 0)
      send(processor, { type: 'shared-init', ...ring.descriptor, epoch: 0 })
      send(processor, { type: 'reset', epoch: 0, progressIntervalFrames: 512 })
      ring.setPaused(false)
      send(processor, { type: 'playback', paused: false, rate: 1, epoch: 0 })
      const post = vi.mocked(processor.port.postMessage)
      expect(post).toHaveBeenCalledWith({ type: 'progress-ready', epoch: 0, intervalFrames: 512 })
      for (let quantum = 0; quantum < 4; quantum++) {
        const output = new Float32Array(128)
        processor.process([], [[output]])
        expect(output[0]).toBe(quantum * 128 + 1)
        expect(output[127]).toBe((quantum + 1) * 128)
        expect(post.mock.calls.filter(call => call[0].type === 'progress')).toHaveLength(quantum === 3 ? 1 : 0)
      }
      expect(ring.availableFrames).toBe(1536)
      expect(ring.renderedFrames).toBe(512)
      expect(post).toHaveBeenCalledWith({ type: 'progress', epoch: 0, renderedFrames: 512 })
      expect(post.mock.calls.filter(call => call[0].type === 'underrun')).toHaveLength(0)
      send(processor, { type: 'playback', paused: true, rate: 1, epoch: 0 })
      processor.process([], [[new Float32Array(512)]])
      expect(ring.renderedFrames).toBe(512)
      expect(post.mock.calls.filter(call => call[0].type === 'progress')).toHaveLength(1)
    })
  })
  it('preserves a concurrent producer increment and every stereo sample', async () => {
    await withProcessor(processor => {
      const ring = new SharedPcmRingBuffer(16, 2)
      ring.write(stereo(1, 6), 0)
      initialize(processor, ring, 0)
      const fired = beforeReadPublication(ring.descriptor.header, () => { ring.write(stereo(7, 3), 0) })
      const first = [new Float32Array(3), new Float32Array(3)]
      processor.process([], [first])
      expect(fired()).toBe(true)
      expect(first.map(channel => [...channel])).toEqual([[1, 2, 3], [-1, -2, -3]])
      expect(ring.availableFrames).toBe(6)
      expect(ring.renderedFrames).toBe(3)
      const rest = [new Float32Array(6), new Float32Array(6)]
      processor.process([], [rest])
      expect(rest.map(channel => [...channel])).toEqual([[4, 5, 6, 7, 8, 9], [-4, -5, -6, -7, -8, -9]])
      expect(ring.availableFrames).toBe(0)
      expect(ring.renderedFrames).toBe(9)
      expect(ring.underruns).toBe(0)
      expect(processor.port.postMessage).not.toHaveBeenCalledWith({ type: 'underrun', epoch: 0 })
    })
  })

  it('uses newly published samples when the original quantum snapshot is exhausted', async () => {
    await withProcessor(processor => {
      const ring = new SharedPcmRingBuffer(8, 1)
      ring.write(Float32Array.of(1, 2), 0)
      initialize(processor, ring, 0)
      const nativeLoad = Atomics.load
      const interleaved = Object.create(Atomics) as typeof Atomics
      let fired = false
      Object.defineProperty(interleaved, 'load', {
        value: (view: Int32Array, index: number): number => {
          const value = nativeLoad(view, index)
          if (!fired && view.buffer === ring.descriptor.header && index === SHARED_AVAILABLE_FRAMES) {
            fired = true
            ring.write(Float32Array.of(3, 4), 0)
          }
          return value
        },
      })
      vi.stubGlobal('Atomics', interleaved)
      const output = new Float32Array(4)
      processor.process([], [[output]])
      expect(fired).toBe(true)
      expect([...output]).toEqual([1, 2, 3, 4])
      expect(ring.renderedFrames).toBe(4)
      expect(ring.availableFrames).toBe(0)
      expect(ring.underruns).toBe(0)
    })
  })

  it('preserves the 1.25x advance when new input arrives after the availability snapshot', async () => {
    await withProcessor(processor => {
      const ring = new SharedPcmRingBuffer(8, 1)
      ring.write(Float32Array.of(1, 2, 3, 4), 0)
      initialize(processor, ring, 0, 1.25)
      const warm = new Float32Array(3)
      processor.process([], [[warm]])
      expect([...warm]).toEqual([1, 2, 3])
      expect(ring.availableFrames).toBe(1)
      const nativeLoad = Atomics.load, interleaved = Object.create(Atomics) as typeof Atomics
      let fired = false
      Object.defineProperty(interleaved, 'load', {
        value: (view: Int32Array, index: number): number => {
          const value = nativeLoad(view, index)
          if (!fired && view.buffer === ring.descriptor.header && index === SHARED_AVAILABLE_FRAMES) {
            fired = true
            ring.write(Float32Array.of(5, 6, 7), 0)
          }
          return value
        },
      })
      vi.stubGlobal('Atomics', interleaved)
      const output = new Float32Array(2)
      processor.process([], [[output]])
      expect(fired).toBe(true)
      expect([...output]).toEqual([4, 6])
      expect(ring.renderedFrames).toBe(6)
      expect(ring.availableFrames).toBe(1)
      expect(ring.underruns).toBe(0)
    })
  })

  for (const rate of [1, 1.25]) {
    it(`wraps at ${rate}x, preserves pause phase and publishes only actual input consumption`, async () => {
      await withProcessor(processor => {
        const ring = new SharedPcmRingBuffer(16, 2)
        ring.write(stereo(1, 12), 0)
        initialize(processor, ring, 0, rate)
        const actual: number[][] = [[], []]
        const reference: number[] = []
        let phase = 0, read = 1, written = 12, consumed = 0
        for (let quantum = 0; quantum < 20; quantum += 1) {
          const count = quantum % 3 + 1
          const startRead = read
          for (let frame = 0; frame < count; frame += 1) {
            reference.push(read)
            phase += rate
            const advance = Math.floor(phase)
            phase -= advance
            read += advance
            consumed += advance
          }
          if (quantum === 7) {
            ring.setPaused(true)
            send(processor, { type: 'playback', paused: true, rate, epoch: 0 })
            const paused = [new Float32Array(3), new Float32Array(3)]
            processor.process([], [paused])
            expect(paused.map(channel => [...channel])).toEqual([[0, 0, 0], [0, 0, 0]])
            expect(ring.renderedFrames).toBe(startRead - 1)
            ring.setPaused(false)
            send(processor, { type: 'playback', paused: false, rate, epoch: 0 })
          }
          const channel = [new Float32Array(count), new Float32Array(count)]
          processor.process([], [channel])
          for (let index = 0; index < 2; index += 1) actual[index]!.push(...channel[index]!)
          const refill = ring.freeFrames
          ring.write(stereo(written + 1, refill), 0)
          written += refill
          expect(ring.availableFrames).toBe(16)
          expect(ring.renderedFrames).toBe(consumed)
        }
        expect(actual).toEqual([reference, reference.map(value => -value)])
        expect(ring.underruns).toBe(0)
      })
    })
  }

  it('retires reset storage so an in-flight old quantum cannot consume or publish into the next epoch', async () => {
    await withProcessor(processor => {
      const ring = new SharedPcmRingBuffer(8, 1)
      ring.write(Float32Array.of(1, 2, 3, 4), 0)
      initialize(processor, ring, 0)
      const old = ring.descriptor
      const fired = beforeReadPublication(old.header, () => {
        ring.reset(1)
        ring.write(Float32Array.of(101, 102, 103, 104), 1)
      })
      const oldOutput = new Float32Array(3)
      processor.process([], [[oldOutput]])
      expect(fired()).toBe(true)
      expect([...oldOutput]).toEqual([0, 0, 0])
      expect(ring.descriptor.header).not.toBe(old.header)
      expect(ring.descriptor.samples).not.toBe(old.samples)
      expect(Atomics.load(new Int32Array(old.header), SHARED_CLOSED)).toBe(1)
      expect(ring.availableFrames).toBe(4)
      expect(ring.renderedFrames).toBe(0)
      expect(Atomics.load(new Int32Array(ring.descriptor.header), SHARED_READ_FRAME)).toBe(0)
      expect(Atomics.load(new Int32Array(ring.descriptor.header), SHARED_PAUSED)).toBe(1)
      expect(processor.port.postMessage).not.toHaveBeenCalled()
      initialize(processor, ring, 1)
      const output = new Float32Array(4)
      processor.process([], [[output]])
      expect([...output]).toEqual([101, 102, 103, 104])
      expect(ring.renderedFrames).toBe(4)
      expect(ring.availableFrames).toBe(0)
    })
  })

  it('does not resurrect PCM or send underrun/drain events after a concurrent close', async () => {
    await withProcessor(processor => {
      const ring = new SharedPcmRingBuffer(4, 1)
      ring.write(Float32Array.of(1, 2), 0)
      initialize(processor, ring, 0)
      const oldHeader = new Int32Array(ring.descriptor.header)
      beforeReadPublication(ring.descriptor.header, () => { ring.close() })
      const output = new Float32Array(2)
      processor.process([], [[output]])
      expect([...output]).toEqual([0, 0])
      expect(ring.availableFrames).toBe(0)
      expect(Atomics.load(oldHeader, SHARED_AVAILABLE_FRAMES)).toBeGreaterThanOrEqual(0)
      expect(Atomics.load(oldHeader, SHARED_RENDERED_FRAMES)).toBe(0)
      expect(processor.port.postMessage).not.toHaveBeenCalled()
    })
  })
})
