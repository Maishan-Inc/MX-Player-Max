import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createWindowsChromePaths, assertWorkspaceDataPath } from './windows-chrome-paths.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const paths = createWindowsChromePaths(root)
const directory = assertWorkspaceDataPath(root, 'tests/media/generated/ai/profile-motion-720p-round2')
await mkdir(directory) // Refuse to replace any previously decoded samples.
const source = resolve(root, 'tests/media/generated/ai/motion-1280x720-30.webm')
const tool = resolve(root, '.release-tmp/chrome-windows/tools/ffmpeg.exe')
const command = ['-hide_banner', '-loglevel', 'error', '-n', '-ss', '1', '-i', source, '-vsync', '0', '-frames:v', '48', '-threads', '2', resolve(directory, 'frame-%03d.png')]
const sha = async file => createHash('sha256').update(await readFile(file)).digest('hex')
await promisify(execFile)(tool, command, { cwd: root, env: paths.environment, windowsHide: true })
await writeFile(resolve(directory, 'provenance.json'), JSON.stringify({ generatedAt: new Date().toISOString(), source, sourceSha256: await sha(source),
  tool, toolSha256: await sha(tool), command, sourceFps: 30, firstSourceFrame: 30, frames: 48, width: 1280, height: 720,
  origin: 'Existing deterministic native-resolution motion clip; PNG decode only, no resize or re-encoding. This motion clip has no synthetic middle-time ground truth.' }, null, 2) + '\n', { flag: 'wx' })
console.log(directory)
