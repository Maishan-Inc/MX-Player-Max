param([int[]]$ProcessIds)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AiChromePowerPolicy {
  [StructLayout(LayoutKind.Sequential)] public struct State { public uint Version, ControlMask, StateMask; }
  [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetProcessInformation(IntPtr handle, int kind, ref State state, uint size);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  public static bool PreserveTimers(int id) {
    var handle = OpenProcess(0x0200 | 0x1000, false, id);
    if (handle == IntPtr.Zero) return false;
    try { var state = new State { Version=1, ControlMask=5, StateMask=0 }; return SetProcessInformation(handle, 4, ref state, 12); }
    finally { CloseHandle(handle); }
  }
}
'@
$taskKnownIds = [System.Collections.Generic.HashSet[int]]::new()
foreach ($taskProcessId in $ProcessIds) { [void]$taskKnownIds.Add($taskProcessId) }
$taskProcessTree = @(Get-CimInstance Win32_Process)
do {
  $taskAdded = $false
  foreach ($taskChild in $taskProcessTree) {
    if ($taskKnownIds.Contains([int]$taskChild.ParentProcessId) -and $taskChild.Name -eq 'chrome.exe' -and $taskKnownIds.Add([int]$taskChild.ProcessId)) { $taskAdded = $true }
  }
} while ($taskAdded)
foreach ($taskProcessId in $taskKnownIds) {
  try {
    (Get-Process -Id $taskProcessId -ErrorAction Stop).PriorityClass = 'BelowNormal'
    [pscustomobject]@{ id=$taskProcessId; belowNormal=$true; preserveTimers=[AiChromePowerPolicy]::PreserveTimers($taskProcessId) } | ConvertTo-Json -Compress
  } catch { [pscustomobject]@{id=$taskProcessId;error=$_.Exception.Message} | ConvertTo-Json -Compress }
}
