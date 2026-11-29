import { existsSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'

/** Reject paths and existing links that would put generated data outside the workspace. */
export function assertWorkspaceDataPath(root, candidate) {
  const workspace = realpathSync(root)
  const target = path.resolve(root, candidate)
  const within = (value) => {
    const relative = path.relative(workspace, value)
    return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
  }
  if (!within(target)) throw new Error(`Generated Chrome data must stay inside the workspace: ${target}`)
  let ancestor = target
  while (!existsSync(ancestor)) ancestor = path.dirname(ancestor)
  const actualAncestor = realpathSync(ancestor)
  if (actualAncestor !== workspace && !within(actualAncestor)) throw new Error(`Chrome data path follows a link outside the workspace: ${target}`)
  return target
}

/** Build a child-process environment without changing the user's system or browser profile. */
export function createWindowsChromePaths(root, input = process.env) {
  const executableEntries = Object.entries(input).filter(([key]) => key.toUpperCase() === 'MXP_CHROME_EXECUTABLE')
  if (executableEntries.length > 1) throw new Error('Ambiguous Chrome executable environment aliases')
  const requestedExecutable = executableEntries[0]?.[1]
  const executablePath = requestedExecutable === undefined ? undefined : assertWorkspaceDataPath(root, requestedExecutable)
  if (executablePath !== undefined && (path.extname(executablePath).toLowerCase() !== '.exe' || !existsSync(executablePath) || !statSync(executablePath).isFile())) {
    throw new Error('Chrome snapshot must be an existing local .exe file')
  }
  const dataRoot = assertWorkspaceDataPath(root, input.MXP_CHROME_DATA_ROOT ?? '.release-tmp/chrome-windows')
  const outputDir = assertWorkspaceDataPath(root, input.MXP_CHROME_OUTPUT_DIR ?? path.join(dataRoot, 'reports'))
  const directories = {
    dataRoot, outputDir, temp: path.join(dataRoot, 'temp'), home: path.join(dataRoot, 'home'),
    localAppData: path.join(dataRoot, 'home/AppData/Local'), appData: path.join(dataRoot, 'home/AppData/Roaming'),
    cache: path.join(dataRoot, 'cache'), downloads: path.join(dataRoot, 'downloads'),
    crashes: path.join(dataRoot, 'crashes'), traces: path.join(outputDir, 'traces'),
  }
  for (const directory of Object.values(directories)) {
    assertWorkspaceDataPath(root, directory)
    mkdirSync(directory, { recursive: true })
  }
  const controlled = {
    TEMP: directories.temp, TMP: directories.temp, TMPDIR: directories.temp,
    USERPROFILE: directories.home, LOCALAPPDATA: directories.localAppData, APPDATA: directories.appData,
    XDG_CACHE_HOME: directories.cache, XDG_CONFIG_HOME: path.join(directories.home, 'config'),
    npm_config_cache: path.join(directories.cache, 'npm'), npm_config_store_dir: path.join(directories.cache, 'pnpm-store'),
    PLAYWRIGHT_BROWSERS_PATH: path.join(directories.cache, 'ms-playwright'), PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
    COREPACK_HOME: path.join(directories.cache, 'corepack'), COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
    PYTHONPYCACHEPREFIX: path.join(directories.cache, 'python'), DOTNET_CLI_HOME: directories.home,
    DOTNET_CLI_TELEMETRY_OPTOUT: '1', POWERSHELL_TELEMETRY_OPTOUT: '1',
    CHROME_LOG_FILE: path.join(outputDir, 'chrome.log'),
    MXP_CHROME_DATA_ROOT: dataRoot, MXP_CHROME_OUTPUT_DIR: outputDir,
    ...(executablePath === undefined ? {} : { MXP_CHROME_EXECUTABLE: executablePath }),
  }
  const controlledKeys = new Set([...Object.keys(controlled).map((key) => key.toUpperCase()), 'MXP_CHROME_EXECUTABLE'])
  const environment = Object.fromEntries(Object.entries(input).filter(([key, value]) => typeof value === 'string' && !controlledKeys.has(key.toUpperCase())))
  Object.assign(environment, controlled)
  return { ...directories, ...(executablePath === undefined ? {} : { executablePath }), environment }
}

export function windowsChromeLaunchOptions(paths) {
  return {
    ...(paths.executablePath === undefined ? {} : { executablePath: paths.executablePath }),
    headless: paths.environment.MXP_CHROME_BACKGROUND !== '0',
    env: paths.environment, downloadsPath: paths.downloads, tracesDir: paths.traces,
    args: [`--disk-cache-dir=${path.join(paths.cache, 'chrome')}`, `--crash-dumps-dir=${paths.crashes}`, '--disable-crash-reporter', '--disable-breakpad'],
  }
}
