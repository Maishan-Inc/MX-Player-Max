import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { access, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createWindowsChromePaths, assertWorkspaceDataPath } from './windows-chrome-paths.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const paths = createWindowsChromePaths(root)
const directory = assertWorkspaceDataPath(root, 'tests/media/generated/ai')
const ffmpeg = resolve(root, '.release-tmp/chrome-windows/tools/ffmpeg.exe')
const option = (name, fallback) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const seconds = Number(option('seconds', '1860')), suffix = option('suffix', 'long'), sizes = option('sizes', '1280x720,640x360').split(',')
if (!Number.isSafeInteger(seconds) || seconds < 1860 || seconds > 7200 || !/^[a-z0-9-]+$/.test(suffix) || sizes.some(size => !['1280x720', '640x360'].includes(size))) throw new Error('Invalid long media options')
for (const size of sizes) {
  const source = resolve(directory, `motion-${size}-30.webm`)
  const output = resolve(directory, `motion-${size}-30-${suffix}.webm`)
  if (await access(output).then(() => true, () => false)) throw new Error(`Existing long sample will not be overwritten: ${output}`)
  const command = ['-hide_banner', '-loglevel', 'error', '-n', '-stream_loop', '-1', '-i', source, '-c', 'copy', '-t', String(seconds), output]
  const child = spawn(ffmpeg, command, { cwd: root, env: paths.environment, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
  let error = ''
  child.stderr.on('data', value => { error += value })
  const [code] = await once(child, 'exit')
  if (code !== 0) throw new Error(error)
  const sha = async file => createHash('sha256').update(await readFile(file)).digest('hex')
  await writeFile(output.replace('.webm', '-source.json'), JSON.stringify({
    file: output.slice(root.length + 1).replaceAll('\\', '/'), durationSeconds: seconds, sourceFps: 30,
    source: source.slice(root.length + 1).replaceAll('\\', '/'), sourceSha256: await sha(source), sha256: await sha(output),
    transformation: 'Continuous compressed stream remux of the native-resolution deterministic motion clip and its real Opus audio; repeated scene, no playback loop seek, re-encoding or AI output substitution',
    command, generatedAt: new Date().toISOString(),
  }, null, 2) + '\n', { flag: 'wx' })
  console.log(`Saved ${output}`)
}
