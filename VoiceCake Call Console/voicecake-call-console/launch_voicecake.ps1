$ErrorActionPreference = "Stop"

$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $AppDir
$DataRoot = if ($env:VOICECAKE_DATA_DIR) { $env:VOICECAKE_DATA_DIR } else { Join-Path $RootDir "VoiceCake_Data" }
$DataDir = $DataRoot
$RuntimeDir = Join-Path $DataRoot "runtime"
$ProfileDir = Join-Path $DataRoot "chrome-profile"
$PidFile = Join-Path $RuntimeDir "server.pid"
$StdoutLog = Join-Path $RuntimeDir "server.out.log"
$StderrLog = Join-Path $RuntimeDir "server.err.log"
$AppPy = Join-Path $AppDir "app.py"
$Port = 8765
$Url = "http://127.0.0.1:$Port"

$env:VOICECAKE_DATA_DIR = $DataRoot
New-Item -ItemType Directory -Force -Path $DataDir, $RuntimeDir, $ProfileDir | Out-Null

function Get-VoiceCakeListenerPid {
  $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $listener) {
    return $null
  }

  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
  $commandLine = [string]($process.CommandLine)
  $appPath = [string]$AppPy

  if ($process -and $commandLine -like "*$appPath*") {
    return [int]$listener.OwningProcess
  }

  if ($process -and $commandLine -like "*voicecake-call-console*app.py*") {
    Stop-Process -Id $listener.OwningProcess -Force
    Start-Sleep -Milliseconds 700
    return $null
  }

  throw "Port $Port is already in use by another process. Close that app or change VOICECAKE_PORT."
}

function Resolve-Python {
  $bundled = "C:\Users\SETUP GAME\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
  if (Test-Path $bundled) {
    return $bundled
  }

  $cmd = Get-Command python -ErrorAction SilentlyContinue
  if ($cmd) {
    return $cmd.Source
  }

  throw "Python was not found. Install Python or restore the Codex bundled runtime."
}

function Resolve-Browser {
  $candidates = @(
    "C:\Program Files\Google\Chrome\Application\chrome.exe",
    "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    "C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
  )

  foreach ($candidate in $candidates) {
    if (Test-Path $candidate) {
      return $candidate
    }
  }

  $chrome = Get-Command chrome -ErrorAction SilentlyContinue
  if ($chrome) {
    return $chrome.Source
  }

  $edge = Get-Command msedge -ErrorAction SilentlyContinue
  if ($edge) {
    return $edge.Source
  }

  return $null
}

$listenerPid = Get-VoiceCakeListenerPid
if (-not $listenerPid) {
  $python = Resolve-Python
  $server = Start-Process -FilePath $python `
    -ArgumentList @("`"$AppPy`"") `
    -WorkingDirectory $AppDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $StdoutLog `
    -RedirectStandardError $StderrLog `
    -PassThru

  Set-Content -LiteralPath $PidFile -Value $server.Id -Encoding ASCII

  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    try {
      Invoke-RestMethod "$Url/api/config" -TimeoutSec 1 | Out-Null
      $ready = $true
      break
    } catch {
      Start-Sleep -Milliseconds 500
    }
  }

  if (-not $ready) {
    throw "VoiceCake server did not become ready. Check $StderrLog."
  }
} else {
  Set-Content -LiteralPath $PidFile -Value $listenerPid -Encoding ASCII
}

$browser = Resolve-Browser
if ($browser) {
  $browserArgs = @(
    "--app=`"$Url`"",
    "--user-data-dir=`"$ProfileDir`"",
    "--window-size=1440,980",
    "--no-first-run",
    "--disable-application-cache",
    "--disk-cache-size=1"
  )
  Start-Process -FilePath $browser -ArgumentList $browserArgs
} else {
  Start-Process $Url
}
