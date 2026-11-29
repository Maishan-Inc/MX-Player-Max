/** Validate bounded AV1 low-overhead OBU framing before handing bytes to native code. */
export function validateAv1Obus(bytes: Uint8Array, configuration = false): boolean {
  if (bytes.length === 0 || bytes.length > (configuration ? 1024 * 1024 : 64 * 1024 * 1024)) return false
  let cursor = 0
  while (cursor < bytes.length) {
    const header = bytes[cursor++] ?? 0
    const type = (header >>> 3) & 15
    if ((header & 0x81) !== 0 || (header & 2) === 0 || type === 0 || (type > 7 && type !== 15)) return false
    if (configuration && type !== 1 && type !== 5 && type !== 15) return false
    if ((header & 4) !== 0) {
      const extension = bytes[cursor++]
      if (extension === undefined || (extension & 7) !== 0) return false
      // Initial scope is a single spatial/temporal layer.
      if ((extension & 0xf8) !== 0) return false
    }
    let length = 0, factor = 1, complete = false
    for (let index = 0; index < 8; index++) {
      const value = bytes[cursor++]
      if (value === undefined) return false
      length += (value & 127) * factor
      if (!Number.isSafeInteger(length) || length > bytes.length) return false
      if ((value & 128) === 0) { complete = true; break }
      factor *= 128
    }
    if (!complete || length > bytes.length - cursor) return false
    cursor += length
  }
  return cursor === bytes.length
}
