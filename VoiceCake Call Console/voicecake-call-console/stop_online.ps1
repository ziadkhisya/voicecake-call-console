$ErrorActionPreference = "Stop"
. "$PSScriptRoot\hosting_common.ps1"

$result = Stop-VoiceCakeOnline
Remove-Item -LiteralPath $LinkFile -Force -ErrorAction SilentlyContinue
if ($result.Server -or $result.Tunnel) {
  Write-Host "VoiceCake is offline. The old link no longer works."
} else {
  Write-Host "VoiceCake was not running."
}
