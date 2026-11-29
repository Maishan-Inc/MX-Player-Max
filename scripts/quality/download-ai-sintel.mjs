import { mkdir, writeFile, access } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertWorkspaceDataPath } from './windows-chrome-paths.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const directory = assertWorkspaceDataPath(root, 'tests/media/generated/ai')
const file = resolve(directory, 'sintel-trailer.mp4')
await mkdir(directory, { recursive: true })
if (await access(file).then(() => true, () => false)) throw new Error('Existing sample will not be overwritten')
const url = 'https://media.w3.org/2010/05/sintel/trailer.mp4'
const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
if (!response.ok || !response.body) throw new Error(`Movie download failed: ${response.status}`)
const chunks = []
let length = 0
for await (const chunk of response.body) {
  length += chunk.length
  if (length > 32 * 1024 * 1024) throw new Error('Movie exceeds the 32 MiB sample budget')
  chunks.push(chunk)
}
const bytes = Buffer.concat(chunks)
if (bytes.toString('ascii', 4, 8) !== 'ftyp') throw new Error('Downloaded sample is not ISO BMFF')
const sha256 = createHash('sha256').update(bytes).digest('hex')
await writeFile(file, bytes, { flag: 'wx' })
await writeFile(resolve(directory, 'sintel-trailer-source.json'), JSON.stringify({
  url, bytes: length, sha256, work: 'Sintel trailer', attribution: 'Blender Foundation, 2010',
  license: 'Creative Commons Attribution 3.0', licenseSource: 'https://durian.blender.org/about/',
  downloadedAt: new Date().toISOString(), transformation: 'none; original MP4 from the W3C sample mirror',
}, null, 2) + '\n', { flag: 'wx' })
console.log(JSON.stringify({ file, sha256, bytes: length }))
