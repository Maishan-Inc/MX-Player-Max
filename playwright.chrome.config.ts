import { resolve } from 'node:path'
import { defineConfig } from '@playwright/test'
import base from './playwright.config'
import vp9 from './tests/browser/vp9/playwright.config'
import { createWindowsChromePaths, windowsChromeLaunchOptions } from './scripts/quality/windows-chrome-paths.mjs'

if (process.platform !== 'win32') throw new Error('This acceptance configuration requires Windows Google Chrome')
const paths = createWindowsChromePaths(resolve(__dirname))
Object.assign(process.env, paths.environment)
const vp9Suite = process.env.MXP_CHROME_SUITE === 'vp9'
const aiSuite = process.env.MXP_CHROME_SUITE === 'ai'
const executablePath = process.env.MXP_CHROME_EXECUTABLE
const use = {
  browserName: 'chromium' as const,
  headless: windowsChromeLaunchOptions(paths).headless,
  ...(executablePath ? {} : { channel: 'chrome' as const }),
  launchOptions: { ...windowsChromeLaunchOptions(paths), ...(executablePath ? { executablePath } : {}) },
}
const baseProjects = (base.projects ?? []).filter((project) => ['chromium-desktop', 'chromium-mobile', 'media-chromium', 'performance-chromium'].includes(project.name ?? ''))

export default defineConfig(vp9Suite ? vp9 : base, {
  ...(vp9Suite ? { testDir: resolve(__dirname, 'tests/browser/vp9'), testMatch: '*.spec.ts' } : {}),
  workers: 1,
  outputDir: resolve(paths.outputDir, 'test-results'),
  snapshotPathTemplate: `{testDir}/{testFilePath}-snapshots/{arg}-chrome-${use.headless ? 'background' : 'stable'}-{projectName}-{platform}{ext}`,
  reporter: [['list'], ['json', { outputFile: resolve(paths.outputDir, 'playwright.json') }]],
  use,
  projects: aiSuite
    ? [{ name: 'ai-chrome', testDir: resolve(__dirname, 'tests/browser/chrome'), testMatch: 'ai.spec.ts', timeout: 120_000, use: { ...use, viewport: { width: 1440, height: 900 } } }]
    : vp9Suite
    ? [{ name: 'chrome-stable', use }]
    : baseProjects.map((project) => ({
      ...project, use: { ...project.use, ...use },
      ...(project.name === 'performance-chromium' ? { dependencies: ['chromium-desktop', 'chromium-mobile', 'media-chromium'] } : {}),
    })),
})
