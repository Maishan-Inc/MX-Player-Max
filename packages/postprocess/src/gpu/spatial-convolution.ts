import { PACKED_CONVOLUTION_WGSL } from './wgsl'

/** Two independently accumulated output pixels share four input taps per row. */
export function spatialPairConvolutionShader(channels: number, epilogue: string, helpers = ''): string {
  if (!Number.isSafeInteger(channels) || channels < 4 || channels % 4 !== 0) throw new Error('Invalid spatial convolution channel count')
  const declarations = PACKED_CONVOLUTION_WGSL.slice(0, PACKED_CONVOLUTION_WGSL.indexOf('fn inputAt('))
    .replace('weights: array<f32>', 'weights: array<vec4<f32>>')
  // Packed weights use [outGroup, inputChannel, ky, kx, outputLane]. Keep the
  // original inputGroup / ky / kx / inputLane accumulation order for both pixels.
  const taps = [0, 1, 2].map(kx => ['x', 'y', 'z', 'w'].map((component, lane) => `
      {
        let w = weights[start + ${kx + 9 * lane}u];
        left += p${kx}.${component} * w;
        right += p${kx + 1}.${component} * w;
      }`).join('')).join('')
  return declarations + `
fn readZero(x: i32, y: i32, group: u32) -> vec4<f32> {
  if (x < 0 || y < 0 || x >= i32(params.inputWidth) || y >= i32(params.inputHeight)) { return vec4<f32>(0.0); }
  return textureLoad(inputTex, vec2<i32>(x, y), i32(group), 0);
}
${helpers}@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let x = i32(id.x * 2u);
  let y = i32(id.y);
  if (u32(x) >= params.outputWidth || id.y >= params.outputHeight || id.z >= params.outputGroups) { return; }
  let base = id.z * 4u;
  var left = vec4<f32>(bias[base], bias[base + 1u], bias[base + 2u], bias[base + 3u]);
  var right = left;
  for (var g = 0u; g < ${channels / 4}u; g++) {
    for (var ky = 0u; ky < 3u; ky++) {
      let yy = y + i32(ky) - 1;
      let p0 = readZero(x - 1, yy, g);
      let p1 = readZero(x, yy, g);
      let p2 = readZero(x + 1, yy, g);
      let p3 = readZero(x + 2, yy, g);
      let start = (id.z * ${channels}u + g * 4u) * 9u + ky * 3u;
      ${taps}
    }
  }
${epilogue}}`
}
