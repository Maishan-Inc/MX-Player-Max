import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertWorkspaceDataPath, createWindowsChromePaths } from './windows-chrome-paths.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const paths = createWindowsChromePaths(root)
const directory = assertWorkspaceDataPath(root, 'tests/media/generated/ai')
await mkdir(directory, { recursive: true })
const ffmpeg = resolve(root, '.release-tmp/chrome-windows/tools/ffmpeg.exe')
const clips = [[640,360,24],[1280,720,30],[1280,720,24],[1920,1080,30],[641,359,24]]
const manifest = []
for (const [width, height, fps] of clips) {
  const file = resolve(directory, `motion-${width}x${height}-${fps}.webm`)
  await run(['-hide_banner','-loglevel','error','-n','-f','lavfi','-i',`testsrc2=size=${width}x${height}:rate=${fps}`,'-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','60','-c:v','libvpx','-deadline','realtime','-cpu-used','6','-threads','2','-b:v','1500k','-g',String(fps * 2),'-c:a','libopus','-b:a','64k',file])
  manifest.push({ file: file.slice(root.length+1).replaceAll('\\','/'), width, height, fps, durationSeconds: 60, source: 'FFmpeg testsrc2 moving patterns and sine, generated locally; native encoded motion with audio; no external media downloaded', sha256: createHash('sha256').update(await readFile(file)).digest('hex') })
}
await writeFile(resolve(directory, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), command: 'node scripts/quality/generate-ai-media.mjs', clips: manifest }, null, 2)+'\n')
async function run(args) {
  const code = await new Promise((done, reject) => {
    const child = spawn(ffmpeg, args, { cwd: root, env: paths.environment, windowsHide: true, stdio: ['ignore','ignore','pipe'] })
    let error = ''
    child.stderr.on('data', d => { error += d })
    child.once('error', reject)
    child.once('exit', code => code === 0 || error.includes('already exists') ? done(0) : reject(new Error(error)))
  })
  return code
}
