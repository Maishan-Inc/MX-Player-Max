import { describe, expect, it, vi } from 'vitest'
import { createCustomHarness, FakeAudioData, packet } from './custom-fakes'

describe('CustomMediaPipeline negotiated PCM handoff', () => {
  for (const scenario of ['legacy', 'negotiated', 'reset-negotiation', 'shared'] as const) {
    it(`drains existing held PCM with unchanged budgets (${scenario})`, async () => {
      const harness = createCustomHarness({ audio: true, customAudio: { maxMessagePortPendingBlocks: 1, startBufferDuration: 0 },
        responses: [{ packets: [packet(0, { trackId: 2, kind: 'audio', duration: 20_000, keyframe: true })], endOfStream: false }] })
      try {
        await harness.pipeline.initialize()
        const output = harness.audioOutput(), decoder = harness.audioDecoder()
        if (!output || !decoder) throw new Error('missing audio fixture')
        Object.defineProperty(output, 'pendingMessageBlocks', { get: () => output.blocks.length })
        let negotiated = scenario !== 'legacy'
        Object.defineProperty(output, 'pcmProgressSupported', { get: () => negotiated })
        if (scenario === 'shared') Object.defineProperty(output, 'transport', { value: 'shared-array-buffer' })
        await harness.pipeline.play()
        await vi.waitFor(() => expect(output.blocks).toHaveLength(1))
        for (let i = 1; i <= 3; i++) decoder.emitData(new FakeAudioData({ timestamp: i*20_000, frames: 960 }), 0)
        expect(harness.pipeline.audioStats).toMatchObject({ decodedBlocks: 4, decodedFrames: 3840, bufferedFrames: 3840, overflows: 0 })
        if (scenario === 'reset-negotiation') negotiated = false
        output.consume(960)
        const expectedFrames = scenario === 'negotiated' ? 2880 : 960
        expect(output.blocks).toHaveLength(1); expect(output.blocks[0]?.frames).toBe(expectedFrames)
        expect(output.blocks[0]?.timestamp).toBe(20_000)
        expect(harness.pipeline.audioStats).toMatchObject({ decodedBlocks: 4, renderedFrames: 960, bufferedFrames: 2880, overflows: 0 })
        if (scenario === 'negotiated') {
          for (let i = 0; i < 3; i++) {
            expect(output.blocks[0]?.data[i*960*2]).toBe(0)
            expect(output.blocks[0]?.data[i*960*2+1]).toBe(1)
          }
        }
        expect(harness.events.filter(event => event.type === 'error')).toEqual([])
      } finally { harness.pipeline.close() }
    })
  }
})
