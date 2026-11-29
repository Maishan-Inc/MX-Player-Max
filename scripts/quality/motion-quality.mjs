/** Encoded 8-bit RGB PSNR and local 8x8 luminance SSIM; no natural-video ground truth. */
export function motionQuality(actual, reference, width, height, masks = {}) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
      || actual.length !== width * height * 4 || reference.length !== actual.length) throw new Error('Invalid quality image shape')
  const luma = (bytes, p) => (.2126 * bytes[p * 4] + .7152 * bytes[p * 4 + 1] + .0722 * bytes[p * 4 + 2]) / 255
  let squared = 0, absolute = 0, maxError = 0
  for (let p = 0; p < width * height; p++) for (let c = 0; c < 3; c++) {
    const d = Math.abs(actual[p * 4 + c] - reference[p * 4 + c])
    squared += d * d; absolute += d; maxError = Math.max(maxError, d)
  }
  let ssim = 0, windows = 0
  for (let by = 0; by < height; by += 8) for (let bx = 0; bx < width; bx += 8) {
    const a = [], b = []
    for (let y = by; y < Math.min(by + 8, height); y++) for (let x = bx; x < Math.min(bx + 8, width); x++) {
      const p = y * width + x; a.push(luma(actual, p)); b.push(luma(reference, p))
    }
    const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length
    let va = 0, vb = 0, cov = 0
    for (let i = 0; i < a.length; i++) { va += (a[i] - ma) ** 2; vb += (b[i] - mb) ** 2; cov += (a[i] - ma) * (b[i] - mb) }
    const divisor = Math.max(1, a.length - 1)
    ssim += ((2 * ma * mb + .01 ** 2) * (2 * cov / divisor + .03 ** 2))
      / ((ma * ma + mb * mb + .01 ** 2) * ((va + vb) / divisor + .03 ** 2)); windows++
  }
  const regions = {}
  for (const [name, mask] of Object.entries(masks)) {
    if (mask.length !== width * height) throw new Error('Invalid quality mask')
    let error = 0, pixels = 0
    for (let p = 0; p < mask.length; p++) if (mask[p]) { pixels++; for (let c = 0; c < 3; c++) error += Math.abs(actual[p * 4 + c] - reference[p * 4 + c]) }
    regions[name] = { pixels, meanAbsoluteError8bit: pixels ? error / (pixels * 3) : null }
  }
  const mse = squared / (width * height * 3)
  return { exact: squared === 0, psnrDb: mse ? 10 * Math.log10(255 ** 2 / mse) : null,
    ssim: ssim / windows, ssimWindows: windows, meanAbsoluteError8bit: absolute / (width * height * 3), maxError8bit: maxError, regions }
}
