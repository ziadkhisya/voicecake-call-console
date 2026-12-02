# Starts VoiceCake in hosted mode and opens a Cloudflare quick tunnel.
# Prints the public https link, copies it to the clipboard, and saves it to
# "VoiceCake Online Link.txt". The link changes each time this runs.

$ErrorActionPreference = "Stop"
. "$PSScriptRoot\hosting_common.ps1"

function Write-Step([string]$Text) { Write-Host "  - $Text" }

Write-Host ""
Write-Host "Starting VoiceCake online..." -ForegroundColor Cyan

# 1. Tools
$cloudflared = Resolve-Cloudflared
if (-not $cloudflared) {
  Write-Host ""
  Write-Host "cloudflared is not installed. Install it once with this command, then run this again:" -ForegroundColor Yellow
  Write-Host "    winget install Cloudflare.cloudflared"
  exit 1
}
$python = Resolve-VoiceCakePython

if (-not (Test-Path (Join-Path $AppDir "frontend\dist\index.html"))) {
  Write-Step "Building the web interface (first run only)..."
  & (Join-Path $AppDir "frontend\build_frontend.ps1")
}

# 2. There must be at least one login, or nobody can get in.
$countArgs = @($python.PrefixArgs + @("`"$(Join-Path $AppDir 'manage_logins.py')`"", "count"))
$accountCount = & $python.FilePath @countArgs
if ($LASTEXITCODE -ne 0) { throw "Could not read accounts from the database." }
if ([int]$accountCount -lt 1) {
  Write-Host ""
  Write-Host "No login accounts exist yet. Run 'Create VoiceCake Login.bat' first, then run this again." -ForegroundColor Yellow
  exit 1
}

# 3. Fresh start
$previous = Stop-VoiceCakeOnline
if ($previous.Server -or $previous.Tunnel) { Write-Step "Stopped the previous VoiceCake session." }

# 4. App server (local only; the tunnel is the only way in from outside)
Write-Step "Starting the app server..."
$serverArgs = @($python.PrefixArgs + @("`"$AppPy`""))
$server = Start-Process -FilePath $python.FilePath -ArgumentList $serverArgs -WorkingDirectory $AppDir `
  -WindowStyle Hidden -RedirectStandardOutput $ServerOutLog -RedirectStandardError $ServerErrLog -PassThru
Set-Content -LiteralPath $ServerPidFile -Value $server.Id -Encoding ASCII

$ready = $false
for ($i = 0; $i -lt 40; $i++) {
  try { Invoke-WebRequest "$LocalUrl/login" -UseBasicParsing -TimeoutSec 2 | Out-Null; $ready = $true; break }
  catch { Start-Sleep -Milliseconds 500 }
}
if (-not $ready) { throw "The app server did not start. See $ServerErrLog" }

# 5. Tunnel
Write-Step "Opening the public link (Cloudflare)..."
Remove-Item -LiteralPath $TunnelLog -Force -ErrorAction SilentlyContinue
$tunnelArgs = @("tunnel", "--no-autoupdate", "--url", $LocalUrl, "--logfile", "`"$TunnelLog`"")
$tunnel = Start-Process -FilePath $cloudflared -ArgumentList $tunnelArgs -WindowStyle Hidden -PassThru
Set-Content -LiteralPath $TunnelPidFile -Value $tunnel.Id -Encoding ASCII

$link = $null
for ($i = 0; $i -lt 60 -and -not $link; $i++) {
  Start-Sleep -Milliseconds 500
  if ($tunnel.HasExited) { break }
  if (Test-Path $TunnelLog) {
    $match = Select-String -LiteralPath $TunnelLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($match) { $link = $match.Matches[0].Value }
  }
}
if (-not $link) {
  Stop-VoiceCakeOnline | Out-Null
  throw "Cloudflare did not return a link. Check your internet connection and $TunnelLog"
}

# 6. Wait until the link actually answers (new links can take a few seconds).
Write-Step "Waiting for the link to come online..."
$online = $false
for ($i = 0; $i -lt 30; $i++) {
  try { Invoke-WebRequest "$link/login" -UseBasicParsing -TimeoutSec 5 | Out-Null; $online = $true; break }
  catch { Start-Sleep -Seconds 2 }
}

$stamp = Get-Date -Format "yyyy-MM-dd HH:mm"
Set-Content -LiteralPath $LinkFile -Value @(
  "VoiceCake online link (started $stamp)",
  $link,
  "",
  "This link changes every time 'Start VoiceCake Online.bat' runs or the PC restarts."
) -Encoding UTF8
try { Set-Clipboard -Value $link } catch {}

Write-Host ""
Write-Host "  VoiceCake is online:" -ForegroundColor Green
Write-Host ""
Write-Host "      $link" -ForegroundColor White
Write-Host ""
Write-Host "  Copied to the clipboard and saved to 'VoiceCake Online Link.txt'."
if (-not $online) {
  Write-Host "  The link is not answering yet. Give it a minute before sending it." -ForegroundColor Yellow
}
Write-Host "  Keep this PC on and awake. You can close this window; VoiceCake keeps running."
Write-Host "  To turn it off, run 'Stop VoiceCake Online.bat'."
Write-Host ""
