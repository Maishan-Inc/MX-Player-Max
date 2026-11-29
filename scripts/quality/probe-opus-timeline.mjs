import { build } from '../../packages/browser/node_modules/esbuild/lib/main.js'
import { open, mkdtemp, writeFile } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { withWebGpuPage } from './webgpu-harness.mjs'
import { sourceFingerprint } from './source-fingerprint.mjs'
import { assertWorkspaceDataPath, createWindowsChromePaths } from './windows-chrome-paths.mjs'

// Decode actual compressed Opus in headless Chrome, without an AI graph,
// video decoder or AudioContext. This is a low-load timestamp regression probe.
const root = fileURLToPath(new URL('../..', import.meta.url))
const option = (name, fallback) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const sample = assertWorkspaceDataPath(root, option('sample', 'tests/media/generated/ai/motion-1280x720-30-long.webm'))
const output = assertWorkspaceDataPath(root, option('output', `.release-tmp/chrome-windows/opus-timeline-${Date.now()}.json`))
const paths = createWindowsChromePaths(root)
const temporary = await mkdtemp(resolve(paths.temp, 'opus-timeline-'))
const fingerprint = await sourceFingerprint(root)
await build({ entryPoints: [resolve(root, 'packages/demux/src/index.ts')], bundle: true, platform: 'node', format: 'esm', outfile: resolve(temporary, 'demux.mjs') })
await build({ stdin: { contents: `export { PcmStreamProcessor } from ${JSON.stringify(resolve(root, 'packages/audio/src/index.ts'))}; export { AudioDecoderAdapter } from ${JSON.stringify(resolve(root, 'packages/decoder-webcodecs/src/index.ts'))};`, resolveDir: root }, bundle: true, platform: 'browser', format: 'esm', outfile: resolve(temporary, 'audio.mjs') })
const { WebMContainerAdapter } = await import(pathToFileURL(resolve(temporary, 'demux.mjs')).href)
const handle = await open(sample, 'r')
let demuxer
try {
  const size = (await handle.stat()).size
  const loader = { async read({ start, endExclusive }) {
    const data = new Uint8Array(Math.min(endExclusive, size) - start)
    const { bytesRead } = await handle.read(data, 0, data.length, start)
    if (bytesRead !== data.length) throw new Error('Incomplete local sample Range read')
    return { data, sourceLength: size, contentRange: null, etag: null }
  }, close() {} }
  const adapter = new WebMContainerAdapter(), metadata = await adapter.probe(loader)
  demuxer = adapter.createDemuxer(loader, metadata)
  const track = metadata.tracks.find(value => value.kind === 'audio' && value.codec === 'opus')
  if (!track?.codecPrivate) throw new Error('The sample must have an Opus track with OpusHead')
  const packets = []
  while ((packets.at(-1)?.timestamp ?? 0) < 130_000_000) {
    const batch = await demuxer.next()
    if (!batch.length) break
    packets.push(...batch.filter(packet => packet.trackId === track.id).map(packet => ({ timestamp: packet.timestamp, data: [...packet.data] })))
  }
  const result = await withWebGpuPage(async page => page.evaluate(async ({ packets, description, channels }) => {
    const { PcmStreamProcessor, AudioDecoderAdapter } = await import('/opus/audio.mjs')
    const processor = new PcmStreamProcessor(48_000), records = [], errors = []
    let totalInputFrames = 0, totalOutputFrames = 0
    const decoder = new AudioDecoderAdapter({ callbacks: {
      onData(data, epoch, sourceTimestamp) {
        const runtimeTimestamp = data.timestamp, frames = data.numberOfFrames
        totalInputFrames += frames
        const block = processor.process(data, epoch, null, sourceTimestamp)
        totalOutputFrames += block?.frames ?? 0
        records.push({ sourceTimestamp, runtimeTimestamp, frames, outputFrames: block?.frames ?? 0, outputTimestamp: block?.timestamp ?? null, totalOutputFrames })
      }, onError(error) { errors.push(error.code) }, onDequeue() {},
    } })
    try {
      await decoder.configure({ codec: 'opus', sampleRate: 48_000, numberOfChannels: channels, description: new Uint8Array(description) }, true, 0)
      for (const packet of packets) {
        while (decoder.decodeQueueSize >= 8) await new Promise(resolve => setTimeout(resolve, 1))
        decoder.decode({ kind: 'audio', trackId: 2, keyframe: true, timestamp: packet.timestamp, duration: null, data: new Uint8Array(packet.data) }, 0)
      }
      await decoder.flush(0)
    } finally { decoder.close() }
    const last = records.at(-1), anchor = records[0]?.outputTimestamp ?? 0
    const pcmEndMicros = anchor + totalOutputFrames * 1_000_000 / 48_000
    const sourceEndMicros = (last?.sourceTimestamp ?? 0) + (last?.frames ?? 0) * 1_000_000 / 48_000
    return { records, errors, totalInputFrames, totalOutputFrames, pcmEndMicros, sourceEndMicros, timelineErrorMicros: pcmEndMicros - sourceEndMicros, runtimeTimestampDriftMicros: (last?.runtimeTimestamp ?? 0) - (last?.sourceTimestamp ?? 0) }
  }, { packets, channels: track.channels, description: [...new Uint8Array(track.codecPrivate)] }), { routes: { '/opus/': temporary } })
  const sourceFingerprintAtEnd = await sourceFingerprint(root)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(sample)) hash.update(chunk)
  const passed = result.records.length > 100 && result.errors.length === 0 && Math.abs(result.timelineErrorMicros) <= 1000 && fingerprint === sourceFingerprintAtEnd
  await writeFile(output, JSON.stringify({ command: process.argv.slice(1), sourceFingerprint: fingerprint, sourceFingerprintAtEnd, sample, sampleBytes: size, sampleSha256: hash.digest('hex'), loadContext: process.env.MXP_CHROME_LOAD_CONTEXT, mode: 'Opus decoder and PCM only; no AI graph, video decoder or audio output', ...result, validation: { passed } }, null, 2) + '\n', { flag: 'wx' })
  console.log(JSON.stringify({ output, packets: result.records.length, timelineErrorMicros: result.timelineErrorMicros, runtimeTimestampDriftMicros: result.runtimeTimestampDriftMicros, passed }))
  if (!passed) process.exitCode = 1
} finally { demuxer?.close(); await handle.close() }
