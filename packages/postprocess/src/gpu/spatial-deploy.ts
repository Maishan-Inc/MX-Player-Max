import type { GpuGraphLayer } from './graph'
import { spatialPairConvolutionShader } from './spatial-convolution'
import { PACKED_ACTIVATION_FUNCTIONS } from './wgsl'

/** Only the five folded convolutions, never a similarly shaped unfused or residual layer. */
export function supportsSpatialDeploy(layer: GpuGraphLayer): boolean {
  return layer.kind === 'conv' && layer.kernel === 3 && layer.stride === 1 && layer.padMode === 'zero'
    && layer.inputChannels === 24 && layer.outputChannels === 24 && layer.bias !== undefined && layer.residualFrom === undefined
    && ((/^body\.[0-3]-deploy$/.test(layer.id) && layer.activation === 'gelu')
      || (layer.id === 'tail-deploy' && layer.activation === 'none'))
}

export function spatialDeployShader(gelu: boolean): string {
  const activate = (v: string): string => gelu ? `vec4<f32>(act(${v}.x),act(${v}.y),act(${v}.z),act(${v}.w))` : v
  return spatialPairConvolutionShader(24, `  textureStore(outputTex, vec2<i32>(x, y), i32(id.z), ${activate('left')});
  if (u32(x+1) < params.outputWidth) { textureStore(outputTex, vec2<i32>(x+1, y), i32(id.z), ${activate('right')}); }
`, PACKED_ACTIVATION_FUNCTIONS)
}
