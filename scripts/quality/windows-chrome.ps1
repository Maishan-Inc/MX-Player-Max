param([string[]]$TaskCommand = @('pnpm', 'test:chrome'))
$ErrorActionPreference = 'Stop'
$taskWorkspace = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$taskDataRoot = Join-Path $taskWorkspace '.release-tmp\chrome-windows'
if (-not $taskDataRoot.StartsWith($taskWorkspace + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Generated data must stay inside this workspace' }
foreach ($taskDirectory in @($taskDataRoot, "$taskDataRoot\temp", "$taskDataRoot\home", "$taskDataRoot\cache")) {
  if ((Test-Path -LiteralPath $taskDirectory) -and ((Get-Item -LiteralPath $taskDirectory).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Chrome data directory cannot be a reparse point' }
  New-Item -ItemType Directory -Force -Path $taskDirectory | Out-Null
}
$taskEnvironment = @{
  TEMP = "$taskDataRoot\temp"; TMP = "$taskDataRoot\temp"; TMPDIR = "$taskDataRoot\temp"
  USERPROFILE = "$taskDataRoot\home"; APPDATA = "$taskDataRoot\home\AppData\Roaming"
  LOCALAPPDATA = "$taskDataRoot\home\AppData\Local"
  XDG_CACHE_HOME = "$taskDataRoot\cache"; XDG_CONFIG_HOME = "$taskDataRoot\home\config"
  npm_config_cache = "$taskDataRoot\cache\npm"; npm_config_store_dir = "$taskDataRoot\cache\pnpm-store"
  COREPACK_HOME = "$taskDataRoot\cache\corepack"; COREPACK_ENABLE_DOWNLOAD_PROMPT = '0'
  PLAYWRIGHT_BROWSERS_PATH = "$taskDataRoot\cache\ms-playwright"; PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'
  PYTHONPYCACHEPREFIX = "$taskDataRoot\cache\python"; DOTNET_CLI_HOME = "$taskDataRoot\home"
  DOTNET_CLI_TELEMETRY_OPTOUT = '1'; POWERSHELL_TELEMETRY_OPTOUT = '1'
  MXP_CHROME_DATA_ROOT = $taskDataRoot
}
foreach ($taskEntry in $taskEnvironment.GetEnumerator()) { [Environment]::SetEnvironmentVariable($taskEntry.Key, $taskEntry.Value, 'Process') }
if ($env:MXP_CHROME_BACKGROUND -ne '0') {
  [System.Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'BelowNormal'
  $env:MXP_CHROME_PRIORITY = 'below-normal'
}
Set-Location -LiteralPath $taskWorkspace
if ($TaskCommand.Count -eq 0) { throw 'Provide a command and arguments' }
$taskExecutable = $TaskCommand[0]
[string[]]$taskArguments = @()
if ($TaskCommand.Count -gt 1) { $taskArguments = $TaskCommand[1..($TaskCommand.Count - 1)] }
& $taskExecutable @taskArguments
exit $LASTEXITCODE
