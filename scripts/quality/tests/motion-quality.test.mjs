import { test } from 'node:test'
import assert from 'node:assert/strict'
import { motionQuality } from '../motion-quality.mjs'
const image = (width, height, value) => Uint8Array.from({ length: width * height * 4 }, (_, i) => i % 4 === 3 ? 255 : value)
test('identical odd-sized image has exact pixels and unit local SSIM', () => {
  const a = image(9, 11, 32), measured = motionQuality(a, a, 9, 11)
  assert.equal(measured.exact, true); assert.equal(measured.psnrDb, null); assert.equal(measured.ssim, 1); assert.equal(measured.ssimWindows, 4)
})
test('constant error PSNR and a selected region match analytic values', () => {
  const measured = motionQuality(image(8, 8, 32), image(8, 8, 40), 8, 8, { one: Uint8Array.from({ length: 64 }, (_, i) => i === 3 ? 1 : 0) })
  assert.ok(Math.abs(measured.psnrDb - 20 * Math.log10(255 / 8)) < 1e-10)
  assert.equal(measured.regions.one.meanAbsoluteError8bit, 8); assert.equal(measured.regions.one.pixels, 1)
  assert.ok(measured.ssim > .9 && measured.ssim < 1)
})
test('truncated images and masks fail before scoring', () => {
  assert.throws(() => motionQuality(new Uint8Array(0), new Uint8Array(0), 1, 1), /shape/)
  assert.throws(() => motionQuality(image(1, 1, 0), image(1, 1, 0), 1, 1, { bad: [] }), /mask/)
})
