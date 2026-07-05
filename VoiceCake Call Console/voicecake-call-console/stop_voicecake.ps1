$ErrorActionPreference = "Stop"

$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $AppDir
$DataRoot = if ($env:VOICECAKE_DATA_DIR) { $env:VOICECAKE_DATA_DIR } else { Join-Path $RootDir "VoiceCake_Data" }
$DataDir = $DataRoot
$RuntimeDir = Join-Path $DataRoot "runtime"
$ProfileDir = Join-Path $DataRoot "chrome-profile"
$PidFile = Join-Path $RuntimeDir "server.pid"
$Port = 8765
$Url = "http://127.0.0.1:$Port"

$env:VOICECAKE_DATA_DIR = $DataRoot

Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class VcWin32 {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern IntPtr SendMessage(IntPtr hWnd, int Msg, IntPtr wParam, IntPtr lParam);
}
"@

function Stop-VoiceCakePid {
  param([int]$ProcessId)

  $processInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction SilentlyContinue
  if (-not $processInfo) {
    return $false
  }

  if ($processInfo.CommandLine -notlike "*voicecake-call-console*app.py*") {
    return $false
  }

  Stop-Process -Id $ProcessId -Force
  return $true
}

function Stop-VoiceCakeBrowser {
  $escapedProfile = $ProfileDir.Replace("\", "\\")
  $browserProcesses = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object {
      ($_.Name -eq "chrome.exe" -or $_.Name -eq "msedge.exe") -and
      ($_.CommandLine -like "*$ProfileDir*" -or $_.CommandLine -like "*$escapedProfile*" -or $_.CommandLine -like "*--app=$Url*")
    }

  $closed = 0
  foreach ($browserProcess in $browserProcesses) {
    Stop-Process -Id $browserProcess.ProcessId -Force -ErrorAction SilentlyContinue
    $closed += 1
  }

  return $closed
}

function Close-VoiceCakeWindows {
  $closed = 0
  $WM_CLOSE = 0x0010
  $script:closedVoiceCakeWindows = 0
  [VcWin32]::EnumWindows({
    param([IntPtr]$hWnd, [IntPtr]$lParam)
    if (-not [VcWin32]::IsWindowVisible($hWnd)) {
      return $true
    }
    $titleBuilder = New-Object System.Text.StringBuilder 512
    [void][VcWin32]::GetWindowText($hWnd, $titleBuilder, $titleBuilder.Capacity)
    $title = $titleBuilder.ToString()
    if ($title -like "*VoiceCake Call Console*") {
      [void][VcWin32]::SendMessage($hWnd, $WM_CLOSE, [IntPtr]::Zero, [IntPtr]::Zero)
      $script:closedVoiceCakeWindows += 1
    }
    return $true
  }, [IntPtr]::Zero) | Out-Null
  $closed = [int]$script:closedVoiceCakeWindows
  $script:closedVoiceCakeWindows = 0
  return $closed
}

$stopped = $false

if (Test-Path $PidFile) {
  $pidText = Get-Content -LiteralPath $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($pidText -match "^\d+$") {
    $stopped = Stop-VoiceCakePid -ProcessId ([int]$pidText)
  }
}

if (-not $stopped) {
  $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($listener) {
    $stopped = Stop-VoiceCakePid -ProcessId ([int]$listener.OwningProcess)
  }
}

Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
$closedWindows = Close-VoiceCakeWindows
Start-Sleep -Milliseconds 500
$closedBrowsers = Stop-VoiceCakeBrowser

if ($stopped) {
  Write-Host "VoiceCake Call Console server stopped. Closed $closedWindows window(s), $closedBrowsers app process(es)."
} else {
  Write-Host "No VoiceCake Call Console server was running. Closed $closedWindows window(s), $closedBrowsers app process(es)."
}
