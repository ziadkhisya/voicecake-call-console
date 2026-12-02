# Menu for creating or resetting VoiceCake login accounts.
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\hosting_common.ps1"

$python = Resolve-VoiceCakePython
$script = Join-Path $AppDir "manage_logins.py"

function Invoke-Logins([string[]]$ToolArgs) {
  $allArgs = @($python.PrefixArgs + @($script) + $ToolArgs)
  & $python.FilePath @allArgs
}

Write-Host ""
Write-Host "VoiceCake login accounts" -ForegroundColor Cyan
Write-Host ""
Invoke-Logins @("list")
Write-Host ""
Write-Host "  1) Create a new login (full access)"
Write-Host "  2) Reset a password"
Write-Host "  3) Exit"
$choice = Read-Host "Choose 1, 2 or 3"

switch ($choice) {
  "1" {
    $username = Read-Host "Username (lowercase letters, numbers, dots, dashes)"
    $name = Read-Host "Display name (optional)"
    $createArgs = @("create", $username)
    # Windows PowerShell drops empty arguments, so only pass --name when given.
    if ($name.Trim()) { $createArgs += @("--name", $name.Trim()) }
    Invoke-Logins $createArgs
  }
  "2" {
    $username = Read-Host "Username to reset"
    Invoke-Logins @("reset", $username)
  }
  default { return }
}
