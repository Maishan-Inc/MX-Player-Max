function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0))
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.byteLength
  }
  return result
}

function typeBytes(type: string): Uint8Array {
  return Uint8Array.from([...type].map((character) => character.charCodeAt(0)))
}

function u16(value: number): Uint8Array {
  const bytes = new Uint8Array(2)
  new DataView(bytes.buffer).setUint16(0, value)
  return bytes
}

function u32(value: number): Uint8Array {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value)
  return bytes
}

function u64(value: bigint): Uint8Array {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setBigUint64(0, value)
  return bytes
}

function box(type: string, payload: Uint8Array): Uint8Array {
  return concat(u32(payload.byteLength + 8), typeBytes(type), payload)
}

function extendedBox(type: string, payload: Uint8Array): Uint8Array {
  return concat(u32(1), typeBytes(type), u64(BigInt(payload.byteLength + 16)), payload)
}

function sizeZeroBox(type: string, payload: Uint8Array): Uint8Array {
  return concat(u32(0), typeBytes(type), payload)
}

function fullBox(version: number, flags: number, payload: Uint8Array): Uint8Array {
  return concat(Uint8Array.of(version, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff), payload)
}

function mvhd(duration: number): Uint8Array {
  const payload = new Uint8Array(100)
  const view = new DataView(payload.buffer)
  view.setUint32(12, 1_000)
  view.setUint32(16, duration)
  return box('mvhd', payload)
}

function tkhd(): Uint8Array {
  const payload = new Uint8Array(84)
  const view = new DataView(payload.buffer)
  view.setUint32(12, 1)
  view.setUint32(76, 320 << 16)
  view.setUint32(80, 180 << 16)
  return box('tkhd', payload)
}

function mdhd(duration: number): Uint8Array {
  const payload = new Uint8Array(24)
  const view = new DataView(payload.buffer)
  view.setUint32(12, 1_000)
  view.setUint32(16, duration)
  view.setUint16(20, (5 << 10) | (14 << 5) | 7)
  return box('mdhd', payload)
}

function hdlr(audio = false): Uint8Array {
  const payload = new Uint8Array(24)
  payload.set(typeBytes(audio ? 'soun' : 'vide'), 8)
  return box('hdlr', payload)
}

interface VisualSampleEntryOptions {
  type?: string
  configType?: string
  config?: Uint8Array
}

interface AudioSampleEntryOptions {
  channels: number
  sampleRate: number
  config: Uint8Array
}

interface MoovOptions {
  empty?: boolean
  fragmented?: boolean
  co64?: boolean
  overflowOffset?: boolean
  videoSampleEntry?: VisualSampleEntryOptions
  timingEntries?: readonly { count: number; delta: number }[]
  audioSampleEntry?: AudioSampleEntryOptions
}

/**
 * The payload is the 8-byte SampleEntry — `reserved[6]` then `data_reference_index` — followed by
 * 70 bytes of visual fields, so the configuration box lands 78 bytes in. The builder used to
 * allocate only 70 and put the box 8 bytes early, which matched a reader that made the same
 * mistake and therefore hid it from every unit test.
 */
function visualSampleEntry(options: VisualSampleEntryOptions = {}): Uint8Array {
  const fields = new Uint8Array(78)
  const view = new DataView(fields.buffer)
  view.setUint16(6, 1)
  view.setUint16(24, 320)
  view.setUint16(26, 180)
  const config = box(options.configType ?? 'avcC', options.config ?? Uint8Array.of(1, 0x64, 0, 0x1f, 0xff))
  return box(options.type ?? 'avc1', concat(fields, config))
}

function table(type: string, entries: readonly Uint8Array[]): Uint8Array {
  return box(type, fullBox(0, 0, concat(u32(entries.length), ...entries)))
}

function audioSampleEntry(options: AudioSampleEntryOptions): Uint8Array {
  const fields = new Uint8Array(28)
  const view = new DataView(fields.buffer)
  view.setUint16(6, 1)
  view.setUint16(16, options.channels)
  view.setUint16(18, 16)
  view.setUint32(24, options.sampleRate * 65_536)
  const descriptor = concat(Uint8Array.of(5, options.config.length), options.config)
  return box('mp4a', concat(fields, box('esds', fullBox(0, 0, descriptor))))
}

function createStbl(chunkOffset: bigint, options: MoovOptions): Uint8Array {
  const empty = options.empty === true
  const entry = options.audioSampleEntry ? audioSampleEntry(options.audioSampleEntry) : visualSampleEntry(options.videoSampleEntry)
  const stsd = box('stsd', fullBox(0, 0, concat(u32(1), entry)))
  const stts = table('stts', empty ? [] : (options.timingEntries ?? [{ count: 2, delta: 1_000 }]).map(entry => concat(u32(entry.count), u32(entry.delta))))
  const ctts = empty ? null : table('ctts', [concat(u32(1), u32(0)), concat(u32(1), u32(500))])
  const stsc = table('stsc', empty ? [] : [concat(u32(1), u32(2), u32(1))])
  const stsz = box('stsz', fullBox(0, 0, concat(
    u32(0),
    u32(empty ? 0 : 2),
    ...(empty ? [] : [u32(2), u32(2)]),
  )))
  const actualOffset = options.overflowOffset === true ? BigInt(Number.MAX_SAFE_INTEGER) + 1n : chunkOffset
  const offsets = options.co64 === true
    ? table('co64', empty ? [] : [u64(actualOffset)])
    : table('stco', empty ? [] : [u32(Number(actualOffset))])
  const stss = empty ? null : table('stss', [u32(1)])
  return box('stbl', concat(stsd, stts, ...(ctts === null ? [] : [ctts]), stsc, stsz, offsets, ...(stss === null ? [] : [stss])))
}

function createMoov(chunkOffset: bigint, options: MoovOptions): Uint8Array {
  const stbl = createStbl(chunkOffset, options)
  const minf = box('minf', stbl)
  const mdia = box('mdia', concat(mdhd(options.empty === true ? 0 : 2_000), hdlr(options.audioSampleEntry !== undefined), minf))
  const trak = box('trak', concat(tkhd(), mdia))
  const mvex = options.fragmented === true ? box('mvex', new Uint8Array()) : new Uint8Array()
  return box('moov', concat(mvhd(options.empty === true ? 0 : 2_000), trak, mvex))
}

export interface Mp4FixtureOptions {
  tailMoov?: boolean
  extendedFree?: boolean
  sizeZeroMdat?: boolean
  co64?: boolean
  overflowOffset?: boolean
  videoSampleEntry?: VisualSampleEntryOptions
  timingEntries?: readonly { count: number; delta: number }[]
  audioSampleEntry?: AudioSampleEntryOptions
}

export function createMp4Fixture(options: Mp4FixtureOptions = {}): Uint8Array {
  const ftyp = box('ftyp', concat(typeBytes('isom'), u32(0), typeBytes('isom'), typeBytes('mp42')))
  const free = options.extendedFree === true ? extendedBox('free', Uint8Array.of(0xaa)) : new Uint8Array()
  const mdatPayload = Uint8Array.of(0xaa, 0xab, 0xba, 0xbb)
  if (options.tailMoov === true) {
    const mdat = box('mdat', mdatPayload)
    const chunkOffset = BigInt(ftyp.byteLength + free.byteLength + 8)
    return concat(ftyp, free, mdat, createMoov(chunkOffset, options))
  }
  const temporaryMoov = createMoov(0n, options)
  const chunkOffset = BigInt(ftyp.byteLength + free.byteLength + temporaryMoov.byteLength + 8)
  const moov = createMoov(chunkOffset, options)
  const mdat = options.sizeZeroMdat === true ? sizeZeroBox('mdat', mdatPayload) : box('mdat', mdatPayload)
  return concat(ftyp, free, moov, mdat)
}

export function createFragmentedMp4Fixture(): Uint8Array {
  const ftyp = box('ftyp', concat(typeBytes('iso6'), u32(0), typeBytes('iso6'), typeBytes('dash')))
  const moov = createMoov(0n, { empty: true, fragmented: true, co64: false, overflowOffset: false })
  return concat(ftyp, moov, box('moof', new Uint8Array()))
}

export function createInvalidMp4BoxSizeFixture(): Uint8Array {
  return concat(u32(4), typeBytes('ftyp'), new Uint8Array(16))
}

export interface Mp4PacketBatchFixture {
  bytes: Uint8Array
  mediaData: readonly { start: number; endExclusive: number }[]
  packets: readonly {
    trackId: number
    kind: 'video' | 'audio'
    dts: number
    timestamp: number
    duration: number
    keyframe: boolean
    data: Uint8Array
    offset: number
  }[]
}

/** Track chunks are physically separated; their DTS timelines are multiplexed. */
export function createMp4PacketBatchFixture(options: {
  videoSizes?: readonly number[]
  audioSizes?: readonly number[]
  separateMdats?: boolean
  reverseVideoChunks?: boolean
} = {}): Mp4PacketBatchFixture {
  const videoSizes = options.videoSizes ?? Array.from({ length: 32 }, () => 256)
  const audioSizes = options.audioSizes ?? Array.from({ length: 64 }, () => 128)
  const video = videoSizes.map((size, index) => ({
    trackId: 1, kind: 'video' as const, dts: index * 40_000,
    // Signed ctts exercises PTS reordering without changing decode order.
    timestamp: index * 40_000 + (index % 3 === 1 ? 80_000 : index % 3 === 2 ? -40_000 : 0),
    duration: 40_000, keyframe: index % 6 === 0,
    data: Uint8Array.from({ length: size }, (_, byte) => (71 + index * 3 + byte) & 255), offset: 0,
  }))
  const audio = audioSizes.map((size, index) => ({
    trackId: 2, kind: 'audio' as const, dts: index * 20_000, timestamp: index * 20_000,
    duration: 20_000, keyframe: true,
    data: Uint8Array.from({ length: size }, (_, byte) => (142 + index * 3 + byte) & 255), offset: 0,
  }))
  const makeTrack = (packets: typeof video | typeof audio, isAudio: boolean): Uint8Array => {
    const header = tkhd().slice()
    new DataView(header.buffer).setUint32(20, isAudio ? 2 : 1)
    const entry = isAudio ? audioSampleEntry({ channels: 2, sampleRate: 48_000, config: Uint8Array.of(0x11, 0x90) }) : visualSampleEntry()
    const stsd = box('stsd', fullBox(0, 0, concat(u32(1), entry)))
    const stts = table('stts', packets.length ? [concat(u32(packets.length), u32(isAudio ? 20 : 40))] : [])
    const ctts = isAudio ? new Uint8Array() : box('ctts', fullBox(1, 0, concat(u32(packets.length),
      ...packets.map(packet => concat(u32(1), u32((packet.timestamp - packet.dts) / 1_000 >>> 0))))))
    const stsc = table('stsc', packets.length ? [concat(u32(1), u32(1), u32(1))] : [])
    const stsz = box('stsz', fullBox(0, 0, concat(u32(0), u32(packets.length), ...packets.map(packet => u32(packet.data.length)))))
    const stco = table('stco', packets.map(packet => u32(packet.offset)))
    const stss = isAudio ? new Uint8Array() : table('stss', packets.flatMap((packet, index) => packet.keyframe ? [u32(index + 1)] : []))
    const stbl = box('stbl', concat(stsd, stts, ctts, stsc, stsz, stco, stss))
    const mdia = box('mdia', concat(mdhd(packets.length * (isAudio ? 20 : 40)), hdlr(isAudio), box('minf', stbl)))
    return box('trak', concat(header, mdia))
  }
  const movie = (): Uint8Array => box('moov', concat(mvhd(Math.max(video.length * 40, audio.length * 20)), makeTrack(video, false), makeTrack(audio, true)))
  const ftyp = box('ftyp', concat(typeBytes('isom'), u32(0), typeBytes('isom')))
  const moovLength = movie().byteLength
  const physicalVideo = options.reverseVideoChunks ? [...video].reverse() : video
  const physicalGroups = options.separateMdats ? [physicalVideo, audio] : [[...physicalVideo, ...audio]]
  const mediaData: { start: number; endExclusive: number }[] = [], mdats: Uint8Array[] = []
  let position = ftyp.byteLength + moovLength
  for (const group of physicalGroups) {
    const start = position + 8
    let offset = start
    for (const packet of group) { packet.offset = offset; offset += packet.data.length }
    mediaData.push({ start, endExclusive: offset })
    const mdat = box('mdat', concat(...group.map(packet => packet.data)))
    mdats.push(mdat); position += mdat.byteLength
  }
  return { bytes: concat(ftyp, movie(), ...mdats), mediaData,
    packets: [...video, ...audio].sort((left, right) => left.dts - right.dts || left.trackId - right.trackId) }
}

