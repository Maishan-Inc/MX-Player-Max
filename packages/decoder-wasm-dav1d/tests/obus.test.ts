import { describe, expect, it } from 'vitest'
import { validateAv1Obus } from '../src/obus'
describe('AV1 OBU framing bounds', () => {
  it('accepts a sized sequence header and temporal delimiter', () => {
    expect(validateAv1Obus(new Uint8Array([0x0a, 1, 0, 0x12, 0]))).toBe(true)
    expect(validateAv1Obus(new Uint8Array([0x0a, 1, 0]), true)).toBe(true)
  })
  it.each([[], [0], [0x80], [0x0b, 0], [0x08], [0x0a, 0x80], [0x0a, 0x7f], [0x0e, 1, 0], [0x0e, 0x20, 0]])('rejects malformed/unbounded OBU %#', bytes => {
    expect(validateAv1Obus(new Uint8Array(bytes))).toBe(false)
  })
  it('rejects frame output in configOBUs', () => {
    expect(validateAv1Obus(new Uint8Array([0x32, 1, 0]), true)).toBe(false)
  })
})
