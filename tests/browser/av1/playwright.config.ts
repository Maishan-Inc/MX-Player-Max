import { resolve } from 'node:path'
import { defineConfig } from '@playwright/test'
import { createWindowsChromePaths, windowsChromeLaunchOptions } from '../../../scripts/quality/windows-chrome-paths.mjs'

const root = resolve(__dirname, '../../..')
const paths = createWindowsChromePaths(root)
Object.assign(process.env, paths.environment)
const launch = windowsChromeLaunchOptions(paths)
export default defineConfig({
  testDir: '.', testMatch: '*.spec.ts', workers: 1, timeout: 120_000,
  outputDir: resolve(paths.outputDir, 'test-results'),
  reporter: [['list'], ['json', { outputFile: resolve(paths.outputDir, 'playwright.json') }]],
  use: { baseURL: 'http://127.0.0.1:4190', headless: true, channel: 'chrome', trace: 'retain-on-failure',
    launchOptions: { ...launch, args: [...launch.args, '--mute-audio'], headless: true } },
  webServer: { command: 'pnpm --dir apps/demo exec vite --config vite.av1-acceptance.config.ts --host 127.0.0.1 --port 4190 --strictPort', cwd: root, url: 'http://127.0.0.1:4190', reuseExistingServer: false },
})
