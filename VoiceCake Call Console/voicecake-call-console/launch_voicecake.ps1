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
$FrontendBuild = Join-Path $AppDir "frontend\build_frontend.ps1"
$Port = 8765
$Url = "http://127.0.0.1:$Port"

$FrontendMode = if ($env:VOICECAKE_FRONTEND) { $env:VOICECAKE_FRONTEND.ToLowerInvariant() } else { "react" }
if ($FrontendMode -notin @("react", "legacy")) {
  throw "VOICECAKE_FRONTEND must be 'react' or 'legacy'."
}
$env:VOICECAKE_FRONTEND = $FrontendMode
$env:VOICECAKE_DATA_DIR = $DataRoot
$env:VOICECAKE_HOST = "127.0.0.1"
$env:VOICECAKE_PORT = "$Port"
$env:VOICECAKE_LOCAL_DEV = "1"
$LocalDevRole = $env:VOICECAKE_LOCAL_DEV_ROLE
if ($LocalDevRole -notin @("owner", "manager")) {
  $LocalDevRole = "owner"
}
$env:VOICECAKE_LOCAL_DEV_ROLE = $LocalDevRole
New-Item -ItemType Directory -Force -Path $DataDir, $RuntimeDir, $ProfileDir | Out-Null

if ($FrontendMode -eq "react") {
  & $FrontendBuild
}

function Test-VoiceCakeListener {
  param([int]$ProcessId)

  try {
    Invoke-RestMethod "$Url/api/config" -TimeoutSec 2 | Out-Null
    return $true
  } catch {
    return $false
  }
}

function Stop-VoiceCakeServers {
  $stopped = @{}

  if (Test-Path $PidFile) {
    $savedPid = [int](Get-Content -LiteralPath $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($savedPid -and -not $stopped.ContainsKey($savedPid)) {
      $process = Get-Process -Id $savedPid -ErrorAction SilentlyContinue
      if ($process) {
        Stop-Process -Id $savedPid -Force
        $stopped[$savedPid] = $true
      }
    }
  }

  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { [string]($_.CommandLine) -like "*voicecake-call-console*app.py*" } |
    ForEach-Object {
      if (-not $stopped.ContainsKey([int]$_.ProcessId)) {
        Stop-Process -Id $_.ProcessId -Force
        $stopped[[int]$_.ProcessId] = $true
      }
    }

  $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $listener) {
    if ($stopped.Count -gt 0) {
      Start-Sleep -Milliseconds 700
    }
    return
  }

  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
  $commandLine = [string]($process.CommandLine)
  if (($process -and $commandLine -like "*voicecake-call-console*app.py*") -or (Test-VoiceCakeListener -ProcessId ([int]$listener.OwningProcess))) {
    Stop-Process -Id $listener.OwningProcess -Force
    Start-Sleep -Milliseconds 700
    return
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

Stop-VoiceCakeServers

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

$browser = Resolve-Browser
Open-VoiceCakeBrowser -Browser $browser -TargetUrl $Url -UserDataDir $ProfileDir
