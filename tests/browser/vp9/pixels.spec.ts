import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { configureVp9ChromePriority } from './chrome-priority'

test.beforeEach(async ({ page }) => { await configureVp9ChromePriority(page) })

for (const isolated of [false, true]) for (const profile of [0, 2] as const) test(`VP9 p${profile} actual VideoFrame pixels equal Chrome software reference isolated=${isolated}`, async ({ page }) => {
  await page.goto(isolated ? '/?isolated=1' : '/')
  const result = await page.evaluate(value => window.__vp9PixelAcceptance.run(value), profile)
  await writeFile(test.info().outputPath('vp9-pixel-evidence.json'), `${JSON.stringify({ isolated, browser: page.context().browser()?.version(), result }, null, 2)}\n`)
  expect(result).toMatchObject({ mismatches: [], errors: [] })
  const arrays = result as { native: unknown[]; wasm: unknown[] }
  expect(arrays.wasm.length).toBeGreaterThan(20)
  expect(arrays.native.length).toBe(arrays.wasm.length)
})
