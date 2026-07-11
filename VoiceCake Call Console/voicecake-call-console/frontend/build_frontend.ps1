param([switch]$Force)

$ErrorActionPreference = "Stop"

$FrontendDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$IndexPath = Join-Path $FrontendDir "dist\index.html"
$Inputs = @(
  Get-ChildItem -LiteralPath (Join-Path $FrontendDir "src") -Recurse -File
  Get-ChildItem -LiteralPath (Join-Path $FrontendDir "public") -Recurse -File -ErrorAction SilentlyContinue
  Get-Item -LiteralPath (Join-Path $FrontendDir "package.json")
  Get-Item -LiteralPath (Join-Path $FrontendDir "pnpm-lock.yaml")
  Get-Item -LiteralPath (Join-Path $FrontendDir "vite.config.ts")
)

if (-not $Force -and (Test-Path $IndexPath)) {
  $BuiltAt = (Get-Item -LiteralPath $IndexPath).LastWriteTimeUtc
  if (-not ($Inputs | Where-Object { $_.LastWriteTimeUtc -gt $BuiltAt })) {
    Write-Host "VoiceCake React build is current."
    exit 0
  }
}

$BundledRoot = if ($env:USERPROFILE) { Join-Path $env:USERPROFILE ".cache\codex-runtimes\codex-primary-runtime\dependencies" } else { "" }
$BundledNodeDir = if ($BundledRoot) { Join-Path $BundledRoot "node\bin" } else { "" }
$BundledPnpm = if ($BundledRoot) { Join-Path $BundledRoot "bin\fallback\pnpm.cmd" } else { "" }
if ($BundledNodeDir -and (Test-Path (Join-Path $BundledNodeDir "node.exe"))) {
  $env:PATH = "$BundledNodeDir;$env:PATH"
}
$PnpmPath = if ($BundledPnpm -and (Test-Path $BundledPnpm)) { $BundledPnpm } else { (Get-Command pnpm -ErrorAction SilentlyContinue).Source }
if (-not $PnpmPath) {
  throw "pnpm was not found. Install pnpm, or set VOICECAKE_FRONTEND=legacy for rollback."
}

Push-Location $FrontendDir
try {
  & $PnpmPath install --frozen-lockfile
  if ($LASTEXITCODE -ne 0) { throw "pnpm install failed with exit code $LASTEXITCODE." }
  & $PnpmPath build
  if ($LASTEXITCODE -ne 0) { throw "pnpm build failed with exit code $LASTEXITCODE." }
} finally {
  Pop-Location
}

if (-not (Test-Path $IndexPath)) {
  throw "React build completed without creating dist/index.html."
}
