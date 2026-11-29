import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { assertWorkspaceDataPath, createWindowsChromePaths, windowsChromeLaunchOptions } from '../windows-chrome-paths.mjs'

const workspace = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const temporary = path.join(workspace, '.release-tmp/chrome-windows/temp')
mkdirSync(temporary, { recursive: true })

function fixture(action) {
  const root = mkdtempSync(path.join(temporary, 'path-contract-'))
  try { action(root) } finally {
    assertWorkspaceDataPath(workspace, root)
    rmSync(root, { recursive: true, force: true })
  }
}

test('Chrome child processes put temp, profiles, downloads, caches and reports in the workspace', () => fixture((root) => {
  const input = { TEMP: 'C:\\outside', Temp: 'C:\\outside', LOCALAPPDATA: 'C:\\outside', unchanged: 'keep' }
  const paths = createWindowsChromePaths(root, input)
  for (const [key, value] of Object.entries(paths.environment)) {
    if (key === 'unchanged' || key.endsWith('OPTOUT') || key === 'PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD' || key === 'COREPACK_ENABLE_DOWNLOAD_PROMPT') continue
    assert.equal(assertWorkspaceDataPath(root, value), value)
  }
  assert.equal(paths.environment.unchanged, 'keep')
  assert.equal(paths.environment.Temp, undefined)
  assert.equal(input.TEMP, 'C:\\outside')
}))

test('Chrome data paths reject absolute escapes, parent traversal and the workspace itself', () => fixture((root) => {
  for (const candidate of [root, '..', path.dirname(root), path.parse(root).root]) {
    assert.throws(() => assertWorkspaceDataPath(root, candidate), /inside the workspace/)
  }
}))

test('Chrome data paths reject an existing junction pointing outside the workspace', () => fixture((root) => {
  symlinkSync(path.dirname(root), path.join(root, 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => assertWorkspaceDataPath(root, path.join(root, 'escape/new-cache')), /link outside/)
}))

test('Chrome output override cannot write outside the workspace', () => fixture((root) => {
  assert.throws(() => createWindowsChromePaths(root, { MXP_CHROME_OUTPUT_DIR: path.dirname(root) }), /inside the workspace/)
}))

test('Chrome launch keeps the installed channel when no snapshot is selected', () => fixture((root) => {
  const paths = createWindowsChromePaths(root, {})
  assert.equal(paths.executablePath, undefined)
  assert.equal(windowsChromeLaunchOptions(paths).executablePath, undefined)
  assert.equal(paths.environment.MXP_CHROME_EXECUTABLE, undefined)
}))

test('Chrome snapshot selection reaches launch options and child environments', () => fixture((root) => {
  const executable = path.join(root, 'frozen-chrome.exe')
  writeFileSync(executable, 'local executable fixture')
  const input = { MXP_CHROME_EXECUTABLE: 'frozen-chrome.exe', MXP_CHROME_BACKGROUND: '1' }
  const paths = createWindowsChromePaths(root, input)
  assert.equal(paths.executablePath, executable)
  assert.equal(paths.environment.MXP_CHROME_EXECUTABLE, executable)
  assert.equal(windowsChromeLaunchOptions(paths).executablePath, executable)
  assert.equal(windowsChromeLaunchOptions(paths).headless, true)
  assert.equal(input.MXP_CHROME_EXECUTABLE, 'frozen-chrome.exe')
}))

test('Chrome snapshot selection rejects missing files, directories and other extensions', () => fixture((root) => {
  writeFileSync(path.join(root, 'chrome.txt'), 'fixture')
  mkdirSync(path.join(root, 'directory.exe'))
  for (const candidate of ['missing.exe', 'chrome.txt', 'directory.exe']) {
    assert.throws(() => createWindowsChromePaths(root, { MXP_CHROME_EXECUTABLE: candidate }), /existing.*\.exe file/)
  }
}))

test('Chrome snapshot selection rejects parent and absolute executable escapes', () => fixture((root) => {
  for (const candidate of ['../chrome.exe', path.join(path.dirname(root), 'chrome.exe')]) {
    assert.throws(() => createWindowsChromePaths(root, { MXP_CHROME_EXECUTABLE: candidate }), /inside the workspace/)
  }
}))

test('Chrome snapshot selection rejects an executable reached through an outside junction', () => fixture((root) => {
  symlinkSync(path.dirname(root), path.join(root, 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => createWindowsChromePaths(root, { MXP_CHROME_EXECUTABLE: 'escape/chrome.exe' }), /link outside/)
}))

test('Chrome snapshot selection normalizes Windows environment casing and rejects aliases', () => fixture((root) => {
  const executable = path.join(root, 'chrome.exe')
  writeFileSync(executable, 'fixture')
  const paths = createWindowsChromePaths(root, { mxp_chrome_executable: executable })
  assert.equal(paths.environment.MXP_CHROME_EXECUTABLE, executable)
  assert.equal(paths.environment.mxp_chrome_executable, undefined)
  assert.equal(windowsChromeLaunchOptions(paths).executablePath, executable)
  assert.throws(() => createWindowsChromePaths(root, { MXP_CHROME_EXECUTABLE: executable, mxp_chrome_executable: executable }), /Ambiguous Chrome executable/)
}))
