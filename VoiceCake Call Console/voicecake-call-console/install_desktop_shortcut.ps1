$ErrorActionPreference = "Stop"

$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $AppDir
$Launcher = Join-Path $AppDir "launch_voicecake.ps1"
$Desktop = [Environment]::GetFolderPath("Desktop")
$ShortcutPath = Join-Path $Desktop "VoiceCake Call Console.lnk"
$PowerShell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$IconLocation = Join-Path $env:SystemRoot "System32\shell32.dll"

if (-not (Test-Path -LiteralPath $Launcher)) {
  throw "Launcher was not found: $Launcher"
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($ShortcutPath)
$shortcut.TargetPath = $PowerShell
$shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Launcher`""
$shortcut.WorkingDirectory = $RootDir
$shortcut.Description = "Open the VoiceCake Call Console"
$shortcut.IconLocation = "$IconLocation,220"
$shortcut.Save()

Write-Host "Desktop shortcut created:"
Write-Host $ShortcutPath
