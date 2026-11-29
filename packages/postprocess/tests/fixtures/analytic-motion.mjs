// Analytic scenes at exact t=0, .5 and 1. No interpolator supplies the reference.
export const truthCases = [
  'gray-cut', 'low-saturation-cut', 'full-flash', 'clipped-flash', 'exposure-ramp',
  'fast-pan', 'gray-pan', 'camera-blur', 'occlusion-reveal', 'object-crossing', 'local-motion', 'subtitle-lines',
]
const clamp = value => Math.max(0, Math.min(1, value))
const fract = value => value - Math.floor(value)
function background(x, y, variant = 0, width = 65, height = 67) {
  x = x * 65 / width
  y = y * 67 / height
  return .12 + .62 * (variant === 0
    ? .5 + .25 * Math.sin(x * .31) + .25 * Math.cos(y * .43)
    : .5 + .25 * Math.cos(x * .67 + y * .11) + .25 * Math.sin(y * .37))
}
function pixel(name, x, y, t, width, height) {
  const cut = name.endsWith('cut'), scene = cut && t >= .75 ? 1 : 0
  let value = background(x, y, scene, width, height), rgb = [value, value, value]
  if (name === 'gray-cut') return rgb
  if (name === 'low-saturation-cut') return scene ? [value + .015, value, value - .015] : [value - .015, value, value + .015]
  if (name === 'fast-pan' || name === 'gray-pan' || name === 'camera-blur') {
    const shifted = fract((x - width * 16 / 65 * t) / width) * width
    value = name !== 'camera-blur' ? background(shifted, y, 0, width, height) : [-2, -1, 0, 1, 2].reduce((sum, offset) => sum + background(shifted + offset * width / 65, y, 0, width, height), 0) / 5
    if (name === 'gray-pan') return [value, value, value]
    return [value, value * .75, value * .55]
  }
  rgb = [value * .65, value * .8, value]
  const rect = (cx, cy, w, h) => Math.abs(x - cx) <= w / 2 && Math.abs(y - cy) <= h / 2
  if (['local-motion', 'occlusion-reveal', 'object-crossing', 'subtitle-lines'].includes(name)) {
    if (rect(width * .2 + t * width * .5, height * .5, width * .18, height * .25)) rgb = [.95, .45, .08]
    if (name === 'object-crossing' && rect(width * .8 - t * width * .5, height * .53, width * .18, height * .2)) rgb = [.05, .8, .7]
    if (name === 'occlusion-reveal' && rect(width * .48, height * .5, width * .22, height * .7)) rgb = [.06, .06, .06]
  }
  if (name === 'subtitle-lines') {
    if (y === Math.floor(height * .82) || (y > height * .84 && y < height * .94 && x % 5 === 0)) rgb = [1, 1, 1]
  }
  // Global achromatic exposure preserves scene structure and is never a cut.
  if (name === 'full-flash') rgb = rgb.map(v => clamp(v + .55 * t))
  if (name === 'clipped-flash') rgb = rgb.map(v => clamp(v + t))
  if (name === 'exposure-ramp') rgb = rgb.map(v => clamp(v * (1 + .5 * t)))
  return rgb.map(clamp)
}
export function motionTruth(name, width = 65, height = 67) {
  if (!truthCases.includes(name)) throw new Error('Unknown analytic scene')
  if (![width, height].every(value => Number.isSafeInteger(value) && value > 0 && value <= 8192)) throw new Error('Invalid analytic scene size')
  const render = t => {
    const bytes = new Uint8Array(width * height * 4)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const rgb = pixel(name, x, y, t, width, height), at = (y * width + x) * 4
      for (let c = 0; c < 3; c++) bytes[at + c] = Math.round(clamp(rgb[c]) * 255)
      bytes[at + 3] = 255
    }
    return bytes
  }
  const a = render(0), b = render(1), middle = render(.5)
  const motionMask = new Uint8Array(width * height), edgeMask = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x, at = p * 4
    motionMask[p] = [0, 1, 2].some(c => a[at + c] !== b[at + c]) ? 1 : 0
    const previous = ((y * width) + Math.max(0, x - 1)) * 4
    edgeMask[p] = [0, 1, 2].some(c => Math.abs(middle[at + c] - middle[previous + c]) > 30) ? 1 : 0
  }
  return { name, width, height, a, b, middle, motionMask, edgeMask, cut: name.endsWith('cut'), switchTime: name.endsWith('cut') ? .75 : null,
    reference: 'Analytic independently rendered t=.5 scene; hard cut at t=.75; spatial equations in a normalized65x67 scene, native raster dimensions retained; exposure and finite box camera blur defined by pixel equations, 8bit quantization shared by all endpoints/reference.' }
}
