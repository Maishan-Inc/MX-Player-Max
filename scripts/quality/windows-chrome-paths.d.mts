export interface WindowsChromePaths {
  dataRoot: string
  outputDir: string
  temp: string
  home: string
  localAppData: string
  appData: string
  cache: string
  downloads: string
  crashes: string
  traces: string
  executablePath?: string
  environment: Record<string, string>
}
export function assertWorkspaceDataPath(root: string, candidate: string): string
export function createWindowsChromePaths(root: string, input?: Readonly<Record<string, string | undefined>>): WindowsChromePaths
export function windowsChromeLaunchOptions(paths: WindowsChromePaths): {
  executablePath?: string
  headless: boolean
  env: Record<string, string>
  downloadsPath: string
  tracesDir: string
  args: string[]
}
