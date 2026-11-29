import type { GpuConvNode } from './graph'
import { spatialPairConvolutionShader } from './spatial-convolution'

/** Both pixels use zero padding, the same weights, and their own identity residual. */
export function supportsSpatialPair(node: GpuConvNode): boolean {
  return node.kernel === 3 && node.stride === 1 && node.inputChannels === node.channels
    && node.channels > 0 && node.channels % 4 === 0 && node.residual === node.input
    && node.activation === 'leaky-relu'
}

export function spatialResidualShader(channels: number): string {
  return spatialPairConvolutionShader(channels, `  left += textureLoad(residualTex, vec2<i32>(x, y), i32(id.z), 0);
  textureStore(outputTex, vec2<i32>(x, y), i32(id.z), select(left, left * params.leakySlope, left < vec4<f32>(0.0)));
  if (u32(x + 1) < params.outputWidth) {
    right += textureLoad(residualTex, vec2<i32>(x + 1, y), i32(id.z), 0);
    textureStore(outputTex, vec2<i32>(x + 1, y), i32(id.z), select(right, right * params.leakySlope, right < vec4<f32>(0.0)));
  }
`)
}
