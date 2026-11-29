import { describe, expect, it, vi } from 'vitest'
import { AudioSampleClock, MessagePcmTransport, coalescePcmBlocks, type AudioMessagePort, type AudioWorkletInputMessage, type AudioWorkletOutputMessage, type PcmBlock } from '../src/index'

interface ProcessorLike {
  port: { onmessage: ((event: MessageEvent<AudioWorkletInputMessage>) => void) | null; postMessage(message: AudioWorkletOutputMessage): void }
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean
}
async function processorClass(): Promise<new() => ProcessorLike> {
  vi.resetModules()
  let registered: (new() => ProcessorLike) | null = null
  class Base { readonly port = { onmessage: null as ((event: MessageEvent<AudioWorkletInputMessage>) => void) | null, postMessage: vi.fn() } }
  vi.stubGlobal('AudioWorkletProcessor', Base)
  vi.stubGlobal('registerProcessor', (_name: string, constructor: new() => ProcessorLike) => { registered = constructor })
  await import('../src/worklet-processor')
  if (!registered) throw new Error('processor missing')
  return registered
}
function block(frames = 960, offset = 0, epoch = 0): PcmBlock {
  return { data: Float32Array.from({ length: frames }, (_, i) => offset+i+1), frames, channels: 1, sampleRate: 48_000, timestamp: Math.round(offset/48_000*1_000_000), duration: Math.round(frames/48_000*1_000_000), epoch }
}
class Port implements AudioMessagePort {
  readonly sent: AudioWorkletInputMessage[] = []
  readonly listeners = new Set<(event: MessageEvent<AudioWorkletOutputMessage>) => void>()
  postMessage(message: AudioWorkletInputMessage): void { this.sent.push(message) }
  addEventListener(_type: 'message', listener: (event: MessageEvent<AudioWorkletOutputMessage>) => void): void { this.listeners.add(listener) }
  removeEventListener(_type: 'message', listener: (event: MessageEvent<AudioWorkletOutputMessage>) => void): void { this.listeners.delete(listener) }
  respond(message: AudioWorkletOutputMessage): void { for (const listener of this.listeners) listener({ data: message } as MessageEvent<AudioWorkletOutputMessage>) }
}
describe('actual consumed PCM progress and bounded batching', () => {
  for (const rate of [1, 1.25]) for (const frames of [960, 1920, 2880]) {
    it(`preserves actual output and <=12ms sample-clock lag for ${frames} frames at ${rate}x`, async () => {
      try {
        const Processor = await processorClass(), processor = new Processor(), port = new Port()
        const reports: AudioWorkletOutputMessage[] = [], clock = new AudioSampleClock(48_000)
        let rendered = 0
        const transport = new MessagePcmTransport(port, 8, { onConsumed: delta => { rendered += delta; clock.updateRenderedFrames(rendered) }, onUnderrun: () => { throw new Error('unexpected underrun') } })
        port.postMessage = message => processor.port.onmessage?.({ data: message } as MessageEvent<AudioWorkletInputMessage>)
        processor.port.postMessage = message => reports.push(message)
        const flush = (): void => { for (const report of reports.splice(0)) port.respond(report) }
        transport.reset(0); flush()
        expect(transport.progressSupported).toBe(true)
        clock.setAnchor(0); clock.play(); clock.setPlaybackRate(rate)
        for (let i = 0; i < 4; i++) transport.enqueue(block(frames, i*frames))
        port.postMessage({ type: 'end-of-stream', epoch: 0 }); transport.setPlayback(false, rate)
        let actual = 0, maximumLag = 0
        const total = frames*4
        while (actual < total) {
          const output = new Float32Array(128), before = actual
          processor.process([], [[output]])
          const count = Math.min(total-actual, Math.floor(128*rate))
          for (let i = 0; i < Math.min(128, Math.ceil(count/rate)); i++) expect(output[i]).toBe(before+Math.floor(i*rate)+1)
          actual += count; flush(); maximumLag = Math.max(maximumLag, actual-rendered)
          expect(rendered).toBeLessThanOrEqual(actual)
        }
        expect(rendered).toBe(total); expect(transport.pendingFrames).toBe(0); expect(transport.pendingBlocks).toBe(0)
        expect(maximumLag/48).toBeLessThanOrEqual(12)
        transport.close()
      } finally { vi.unstubAllGlobals(); vi.resetModules() }
    })
  }
  it('keeps slots until complete ACK and notifies capacity without double counting', () => {
    const port = new Port(), onConsumed = vi.fn(), transport = new MessagePcmTransport(port, 1, { onConsumed, onUnderrun: vi.fn() })
    transport.reset(0); port.respond({ type: 'progress-ready', epoch: 0, intervalFrames: 512 })
    const sequence = transport.enqueue(block(2880))
    port.respond({ type: 'progress', epoch: 0, renderedFrames: 512 })
    expect(transport.pendingFrames).toBe(2368); expect(transport.canEnqueue).toBe(false)
    port.respond({ type: 'progress', epoch: 0, renderedFrames: 2880 })
    expect(transport.pendingFrames).toBe(0); expect(transport.canEnqueue).toBe(false)
    port.respond({ type: 'consumed', epoch: 0, sequence, frames: 2880 })
    expect(transport.canEnqueue).toBe(true); expect(onConsumed).toHaveBeenLastCalledWith(0, 0)
    expect(onConsumed.mock.calls.reduce((sum, [delta]) => sum+Number(delta), 0)).toBe(2880)
    transport.close()
    expect(transport.pendingFrames).toBe(0); expect(transport.progressSupported).toBe(false)
  })
  it('ignores invalid, duplicate, future and stale progress and ACKs', () => {
    const port = new Port(), onConsumed = vi.fn(), transport = new MessagePcmTransport(port, 2, { onConsumed, onUnderrun: vi.fn() })
    transport.reset(0); port.respond({ type: 'progress-ready', epoch: 0, intervalFrames: 512 })
    const a = transport.enqueue(block()), b = transport.enqueue(block(960, 960))
    port.respond({ type: 'progress', epoch: 0, renderedFrames: 512 })
    for (const renderedFrames of [NaN, Infinity, -1, 1.5, 1921, Number.MAX_SAFE_INTEGER+1, 512, 256]) port.respond({ type: 'progress', epoch: 0, renderedFrames })
    port.respond({ type: 'progress', epoch: 1, renderedFrames: 1000 })
    port.respond({ type: 'consumed', epoch: 0, sequence: b, frames: 960 })
    expect(onConsumed).toHaveBeenCalledExactlyOnceWith(512, 0); expect(transport.pendingBlocks).toBe(2)
    port.respond({ type: 'consumed', epoch: 0, sequence: a, frames: 960 })
    port.respond({ type: 'consumed', epoch: 0, sequence: a, frames: 960 })
    expect(onConsumed).toHaveBeenCalledTimes(2)
    transport.reset(1); expect(transport.progressSupported).toBe(false)
    port.respond({ type: 'progress-ready', epoch: 0, intervalFrames: 512 }); port.respond({ type: 'progress', epoch: 0, renderedFrames: 1920 })
    expect(onConsumed).toHaveBeenCalledTimes(2); expect(transport.pendingFrames).toBe(0)
    transport.close()
  })
  it('retains legacy complete ACK and refuses late or mismatched negotiation', () => {
    const port = new Port(), onConsumed = vi.fn(), transport = new MessagePcmTransport(port, 2, { onConsumed, onUnderrun: vi.fn() })
    transport.reset(0); port.respond({ type: 'progress-ready', epoch: 0, intervalFrames: 1024 })
    expect(transport.progressSupported).toBe(false)
    const sequence = transport.enqueue(block())
    port.respond({ type: 'progress', epoch: 0, renderedFrames: 512 }); expect(onConsumed).not.toHaveBeenCalled()
    port.respond({ type: 'consumed', epoch: 0, sequence, frames: 960 })
    port.respond({ type: 'progress-ready', epoch: 0, intervalFrames: 512 }); expect(transport.progressSupported).toBe(false)
    expect(onConsumed).toHaveBeenCalledExactlyOnceWith(960, 0)
    transport.close()
  })
  it('preserves pause, resets actual sample progress and ignores old PCM/EOF/playback', async () => {
    try {
      const Processor = await processorClass(), processor = new Processor(), messages: AudioWorkletOutputMessage[] = []
      processor.port.postMessage = message => messages.push(message)
      const send = (data: AudioWorkletInputMessage): void => processor.port.onmessage?.({ data } as MessageEvent<AudioWorkletInputMessage>)
      send({ type: 'reset', epoch: 0, progressIntervalFrames: 512 }); send({ sequence: 1, ...block(2880), type: 'pcm', data: block(2880).data.buffer as ArrayBuffer })
      send({ type: 'playback', paused: false, rate: 1, epoch: 0 })
      for (let i = 0; i < 4; i++) processor.process([], [[new Float32Array(128)]])
      expect(messages.at(-1)).toEqual({ type: 'progress', epoch: 0, renderedFrames: 512 })
      send({ type: 'playback', paused: true, rate: 1, epoch: 0 }); const count = messages.length
      const output = new Float32Array(128).fill(99); processor.process([], [[output]])
      expect([...output]).toEqual(Array<number>(128).fill(0)); expect(messages).toHaveLength(count)
      send({ type: 'reset', epoch: 1, progressIntervalFrames: 512 })
      send({ type: 'end-of-stream', epoch: 0 }); send({ type: 'playback', paused: false, rate: 16, epoch: 0 })
      send({ sequence: 2, ...block(16, 0, 0), type: 'pcm', data: block(16).data.buffer as ArrayBuffer })
      send({ sequence: 3, ...block(16, 0, 1), type: 'pcm', data: block(16).data.buffer as ArrayBuffer })
      send({ type: 'end-of-stream', epoch: 1 }); send({ type: 'playback', paused: false, rate: 1, epoch: 1 })
      processor.process([], [[output]])
      expect([...output.slice(0, 16)]).toEqual(Array.from({ length: 16 }, (_, i) => i+1))
      expect(messages).toContainEqual({ type: 'progress', epoch: 1, renderedFrames: 16 })
      expect(messages.some(message => message.type === 'underrun' && message.epoch === 1)).toBe(false)
      expect(messages.some(message => message.type === 'consumed' && message.sequence === 2)).toBe(false)
    } finally { vi.unstubAllGlobals(); vi.resetModules() }
  })
  it('coalesces only already-held contiguous compatible blocks without changing sample bits', () => {
    const blocks = Array.from({ length: 4 }, (_, i) => block(960, i*960))
    const bytes = blocks.map(value => new Uint8Array(value.data.buffer).slice())
    const batch = coalescePcmBlocks(blocks, 2880)
    expect(batch?.blockCount).toBe(3); expect(batch?.block.frames).toBe(2880)
    expect(batch?.block.data).toEqual(Float32Array.from({ length: 2880 }, (_, i) => i+1))
    for (let i = 0; i < blocks.length; i++) expect(new Uint8Array(blocks[i]!.data.buffer)).toEqual(bytes[i])
    for (const change of [{ epoch: 1 }, { sampleRate: 44100 }, { channels: 2 }, { timestamp: 21000 }]) expect(coalescePcmBlocks([blocks[0]!, { ...blocks[1]!, ...change }], 2880)?.blockCount).toBe(1)
    expect(coalescePcmBlocks([], 2880)).toBeNull(); expect(coalescePcmBlocks([blocks[0]!], 960)?.block).toBe(blocks[0])
  })
  it('rejects invalid held PCM and clears pending counts on failed transfer and close', () => {
    for (const change of [{ frames: NaN }, { timestamp: -1 }, { duration: 1 }, { data: new Float32Array(1) }, { epoch: -1 }]) {
      expect(() => coalescePcmBlocks([{ ...block(), ...change }], 2880)).toThrow()
    }
    expect(() => coalescePcmBlocks([block()], 0)).toThrow()
    const port = new Port(), transport = new MessagePcmTransport(port, 1, { onConsumed: vi.fn(), onUnderrun: vi.fn() })
    port.postMessage = () => { throw new Error('transfer rejected') }
    expect(() => transport.enqueue(block())).toThrow()
    expect(transport.pendingFrames).toBe(0); expect(transport.pendingBlocks).toBe(0)
    port.postMessage = message => { port.sent.push(message) }; transport.enqueue(block()); transport.close()
    expect(transport.pendingFrames).toBe(0); expect(transport.pendingBlocks).toBe(0); expect(transport.canEnqueue).toBe(false)
  })
})
