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

  try {
    Invoke-RestMethod "$Url/api/config" -TimeoutSec 2 | Out-Null
    return [int]$listener.OwningProcess
  } catch {
    # The port is occupied, but it is not a responsive VoiceCake server.
  }

  throw "Port $Port is already in use by another process. Close that app or change VOICECAKE_PORT."
}

function Resolve-PythonLaunchSpec {
  $candidates = @()

  if ($env:CODEX_PYTHON) {
    $candidates += $env:CODEX_PYTHON
  }

  if ($env:USERPROFILE) {
    $candidates += (Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe')
  }

  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path $candidate)) {
      return @{ FilePath = $candidate; PrefixArgs = @() }
    }
  }

  $python = Get-Command python -ErrorAction SilentlyContinue
  if ($python) {
    return @{ FilePath = $python.Source; PrefixArgs = @() }
  }

  $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
  if ($pyLauncher) {
    return @{ FilePath = $pyLauncher.Source; PrefixArgs = @('-3') }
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

function Open-VoiceCakeBrowser {
  param(
    [string]$Browser,
    [string]$TargetUrl,
    [string]$UserDataDir
  )

  if ($Browser) {
    try {
      $browserArgs = @(
        "--app=`"$TargetUrl`"",
        "--user-data-dir=`"$UserDataDir`"",
        "--window-size=1440,980",
        "--no-first-run",
        "--disable-application-cache",
        "--disk-cache-size=1"
      )
      Start-Process -FilePath $Browser -ArgumentList $browserArgs -ErrorAction Stop
      return
    } catch {
      Write-Warning "Could not open VoiceCake app window with $Browser. Falling back to default browser. $($_.Exception.Message)"
    }
  }

  Start-Process $TargetUrl
}

$listenerPid = Get-VoiceCakeListenerPid
if (-not $listenerPid) {
  $pythonSpec = Resolve-PythonLaunchSpec
  $pythonArgs = @($pythonSpec.PrefixArgs + @("`"$AppPy`""))
  $server = Start-Process -FilePath $pythonSpec.FilePath `
    -ArgumentList $pythonArgs `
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
Open-VoiceCakeBrowser -Browser $browser -TargetUrl $Url -UserDataDir $ProfileDir
