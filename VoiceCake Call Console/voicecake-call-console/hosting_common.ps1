# Shared settings and helpers for the online (hosted) VoiceCake scripts.
# Dot-source this file: . "$PSScriptRoot\hosting_common.ps1"

$AppDir = $PSScriptRoot
$RootDir = Split-Path -Parent $AppDir
$DataRoot = if ($env:VOICECAKE_DATA_DIR) { $env:VOICECAKE_DATA_DIR } else { Join-Path $RootDir "VoiceCake_Data" }
$RuntimeDir = Join-Path $DataRoot "runtime"
$AppPy = Join-Path $AppDir "app.py"
$Port = if ($env:VOICECAKE_PORT) { [int]$env:VOICECAKE_PORT } else { 8765 }
$LocalUrl = "http://127.0.0.1:$Port"

$ServerPidFile = Join-Path $RuntimeDir "server.pid"
$TunnelPidFile = Join-Path $RuntimeDir "tunnel.pid"
$ServerOutLog = Join-Path $RuntimeDir "server.out.log"
$ServerErrLog = Join-Path $RuntimeDir "server.err.log"
$TunnelLog = Join-Path $RuntimeDir "tunnel.log"
$LinkFile = Join-Path $RootDir "VoiceCake Online Link.txt"

# Hosted mode: everyone, including this desktop, must log in.
$env:VOICECAKE_DATA_DIR = $DataRoot
$env:VOICECAKE_HOST = "127.0.0.1"
$env:VOICECAKE_PORT = "$Port"
$env:VOICECAKE_LOCAL_DEV = "0"
$env:VOICECAKE_FRONTEND = "react"
if (-not $env:VOICECAKE_SESSION_IDLE_MINUTES) { $env:VOICECAKE_SESSION_IDLE_MINUTES = "30" }

New-Item -ItemType Directory -Force -Path $DataRoot, $RuntimeDir | Out-Null

function Resolve-VoiceCakePython {
  $candidates = @()
  if ($env:CODEX_PYTHON) { $candidates += $env:CODEX_PYTHON }
  if ($env:USERPROFILE) {
    $candidates += (Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe')
  }
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path $candidate)) { return @{ FilePath = $candidate; PrefixArgs = @() } }
  }
  $python = Get-Command python -ErrorAction SilentlyContinue
  if ($python) { return @{ FilePath = $python.Source; PrefixArgs = @() } }
  $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
  if ($pyLauncher) { return @{ FilePath = $pyLauncher.Source; PrefixArgs = @('-3') } }
  throw "Python was not found. Run 'Install VoiceCake Requirements.bat' or install Python 3."
}

function Resolve-Cloudflared {
  $onPath = Get-Command cloudflared -ErrorAction SilentlyContinue
  if ($onPath) { return $onPath.Source }
  foreach ($candidate in @(
      "C:\Program Files (x86)\cloudflared\cloudflared.exe",
      "C:\Program Files\cloudflared\cloudflared.exe",
      (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\cloudflared.exe")
    )) {
    if ($candidate -and (Test-Path $candidate)) { return $candidate }
  }
  return $null
}

function Stop-SavedProcess {
  param([string]$PidFile, [string]$CommandLineLike)
  if (-not (Test-Path $PidFile)) { return $false }
  $stopped = $false
  $pidText = Get-Content -LiteralPath $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($pidText -match '^\d+$') {
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$pidText" -ErrorAction SilentlyContinue
    if ($info -and [string]$info.CommandLine -like $CommandLineLike) {
      Stop-Process -Id ([int]$pidText) -Force -ErrorAction SilentlyContinue
      $stopped = $true
    }
  }
  Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
  return $stopped
}

function Stop-VoiceCakeOnline {
  $serverStopped = Stop-SavedProcess -PidFile $ServerPidFile -CommandLineLike "*app.py*"
  $tunnelStopped = Stop-SavedProcess -PidFile $TunnelPidFile -CommandLineLike "*cloudflared*$Port*"

  # Anything else still holding the port that is a VoiceCake server.
  $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($listener) {
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
    if ($info -and [string]$info.CommandLine -like "*voicecake-call-console*app.py*") {
      Stop-Process -Id $listener.OwningProcess -Force -ErrorAction SilentlyContinue
      $serverStopped = $true
    } else {
      throw "Port $Port is used by another program ($($info.Name)). Close it, then try again."
    }
  }
  if ($serverStopped -or $tunnelStopped) { Start-Sleep -Milliseconds 800 }
  return @{ Server = $serverStopped; Tunnel = $tunnelStopped }
}
