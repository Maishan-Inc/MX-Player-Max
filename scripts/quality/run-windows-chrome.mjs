import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createWindowsChromePaths, windowsChromeLaunchOptions } from './windows-chrome-paths.mjs'

if (process.platform !== 'win32') throw new Error('Windows Google Chrome acceptance requires Windows')
const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
const suite = process.argv.find((argument) => argument.startsWith('--suite='))?.slice(8) ?? 'all'
if (!['all', 'ui', 'functional', 'performance', 'vp9', 'ai'].includes(suite)) throw new Error('Use --suite=all|ui|functional|performance|vp9|ai')
const pnpmCli = process.env.npm_execpath
if (!pnpmCli) throw new Error('Run this command through pnpm test:chrome')
const runId = new Date().toISOString().replaceAll(':', '-')
const base = createWindowsChromePaths(root)
const runRoot = path.join(base.dataRoot, 'runs', runId)
const suites = suite === 'all' ? ['functional', 'vp9', 'performance'] : [suite]
const results = []
for (const current of suites) {
  const paths = createWindowsChromePaths(root, { ...base.environment, MXP_CHROME_SUITE: current, MXP_CHROME_OUTPUT_DIR: path.join(runRoot, current) })
  await writeFile(path.join(paths.outputDir, 'data-paths.json'), `${JSON.stringify({ ...paths, environment: undefined }, null, 2)}\n`)
  const projects = current === 'ai' ? ['ai-chrome'] : current === 'functional' ? ['chromium-desktop', 'chromium-mobile', 'media-chromium'] : current === 'ui' ? ['chromium-desktop', 'chromium-mobile'] : current === 'performance' ? ['performance-chromium'] : ['chrome-stable']
  const args = [pnpmCli, 'exec', 'playwright', 'test', '--config=playwright.chrome.config.ts', '--no-deps', '--workers=1', ...projects.map((project) => `--project=${project}`)]
  if (process.argv.includes('--update-snapshots')) args.push('--update-snapshots')
  const exitCode = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, env: paths.environment, stdio: 'inherit', windowsHide: true })
    child.once('error', reject)
    child.once('exit', (code) => resolve(code ?? 1))
  })
  results.push({ suite: current, exitCode, report: path.relative(root, path.join(paths.outputDir, 'playwright.json')) })
}
await writeFile(path.join(runRoot, 'summary.json'), `${JSON.stringify({ collectedAt: new Date().toISOString(), browserChannel: 'chrome', headless: windowsChromeLaunchOptions(base).headless, processPriority: process.env.MXP_CHROME_PRIORITY ?? 'normal', results }, null, 2)}\n`)
console.log(`Windows Chrome reports: ${runRoot}`)
if (results.some((result) => result.exitCode !== 0)) process.exitCode = 1
