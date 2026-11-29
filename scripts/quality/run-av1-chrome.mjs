import { spawn, execFileSync } from 'node:child_process'
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve, join } from 'node:path'
import { sourceFingerprint } from './source-fingerprint.mjs'
const root = process.cwd()
const before = await sourceFingerprint(root)
const evidence = resolve(root, 'docs/development/evidence/rife-vp9-av1-2026-11-15', `av1-${Date.now()}`)
await mkdir(evidence)
const processes = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "chrome.exe" -and $_.CommandLine -match "--headless" } | Select-Object ProcessId,CommandLine | ConvertTo-Json'], { windowsHide: true, encoding: 'utf8', env: process.env })
if (processes.trim()) throw new Error(`Another headless Chrome is running: ${processes}`)
const sha = async file => createHash('sha256').update(await readFile(resolve(root, file))).digest('hex')
const identity = { before, createdAt: new Date().toISOString(), driver: await sha('scripts/quality/run-av1-chrome.mjs'), files: {} }
for (const file of ['packages/decoder-wasm-dav1d/wasm/dav1d-av1-v2-single.wasm', 'packages/decoder-wasm-dav1d/wasm/dav1d-av1-v2-simd.wasm', 'tests/media/fixtures/mp4-av1-main-8bit-aac.mp4', 'tests/media/generated/av1/av1-main8-video-only.mp4', 'tests/media/generated/av1/av1-main8-opus.webm', 'tests/media/generated/av1/av1-main8-video-only.webm', 'tests/media/generated/av1/av1-main8-641x359.webm', 'tests/media/generated/av1/av1-main8-opus-continuous-40s.webm', 'tests/browser/av1/sdk-harness.ts', 'tests/browser/av1/pixels-harness.ts', 'tests/browser/av1/worker-entry.ts', 'apps/demo/vite.av1-acceptance.config.ts']) identity.files[file] = await sha(file)
await writeFile(join(evidence, 'identity.json'), JSON.stringify(identity, null, 2) + '\n', { flag: 'wx' })
const cli = resolve(root, '.release-tmp/chrome-windows/cache/corepack/v1/pnpm/10.14.0/bin/pnpm.cjs')
console.log(`AV1 starting ${before}; evidence ${evidence}`)
const child = spawn(process.execPath, [cli, 'exec', 'playwright', 'test', '--config=tests/browser/av1/playwright.config.ts', '--workers=1', ...process.argv.slice(2)], { cwd: root, env: { ...process.env, MXP_CHROME_OUTPUT_DIR: evidence }, windowsHide: true, stdio: 'inherit' })
const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', code => resolve(code ?? 1)) })
const after = await sourceFingerprint(root)
const records = []
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name)
    if (entry.isDirectory()) await walk(file)
    else if (/av1-.*evidence\.json$/.test(entry.name) || entry.name === 'av1-production-evidence.json') records.push({ file, sha256: await sha(file), report: JSON.parse(await readFile(file, 'utf8')) })
  }
}
await walk(join(evidence, 'test-results'))
await writeFile(join(evidence, 'report.json'), JSON.stringify({ identity, after, unchanged: before === after, exitCode: code, records, meaning: 'Headless actual canvas submission and real AudioWorklet PCM consumption; no physical output claim. Restricted binary review is unchanged; threaded excluded.' }, null, 2) + '\n', { flag: 'wx' })
console.log(`AV1 ended unchanged=${before === after} exit=${code}; ${evidence}`)
if (code !== 0 || before !== after) process.exitCode = 1
