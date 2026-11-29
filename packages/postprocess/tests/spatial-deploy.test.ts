import { describe, expect, it } from 'vitest'
import { supportsSpatialDeploy } from '../src/gpu/spatial-deploy'
import type { GpuGraphLayer } from '../src/gpu/graph'

describe('RT4KSR spatial deploy selection', () => {
  it('does not substitute a shader based on shape or layer name alone', () => {
    const body: GpuGraphLayer = { id: 'body.1-deploy', kind: 'conv', inputChannels: 24, outputChannels: 24,
      kernel: 3, stride: 1, activation: 'gelu', padMode: 'zero', weight: 'w', bias: 'b' }
    expect(supportsSpatialDeploy(body)).toBe(true)
    expect(supportsSpatialDeploy({ ...body, id: 'tail-deploy', activation: 'none' })).toBe(true)
    const { bias: _bias, ...withoutBias } = body
    expect(supportsSpatialDeploy(withoutBias)).toBe(false)
    const incompatible: Partial<GpuGraphLayer>[] = [ { id: 'upsample' }, { id: 'tail-deploy' }, { id: 'body.4-deploy' },
      { kind: 'layernorm' }, { activation: 'relu' }, { padMode: 'clamp' }, { padMode: 'constant' },
      { residualFrom: 'blockInput' }, { inputChannels: 12 }, { outputChannels: 48 }, { kernel: 1 }, { stride: 2 } ]
    for (const change of incompatible) expect(supportsSpatialDeploy({ ...body, ...change })).toBe(false)
  })
})
