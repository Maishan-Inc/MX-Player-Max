import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'

export async function configureAv1ChromePriority(page: Page): Promise<void> {
  const cdp = await page.context().browser()?.newBrowserCDPSession()
  if (!cdp) return
  try {
    const ids = (await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(value => value.id).filter(Number.isSafeInteger)
    await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `& '${resolve('scripts/quality/configure-chrome-processes.ps1').replaceAll("'", "''")}' -ProcessIds @(${ids.join(',')})`], { windowsHide: true, env: process.env })
  } finally { await cdp.detach() }
}
