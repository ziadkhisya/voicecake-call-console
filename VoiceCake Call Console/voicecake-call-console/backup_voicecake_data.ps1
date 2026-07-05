$ErrorActionPreference = "Stop"

$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $AppDir
$DataRoot = if ($env:VOICECAKE_DATA_DIR) { $env:VOICECAKE_DATA_DIR } else { Join-Path $RootDir "VoiceCake_Data" }
$Desktop = [Environment]::GetFolderPath("Desktop")
$Stamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
$BackupDir = Join-Path $Desktop "VoiceCake_Backups"
$BackupPath = Join-Path $BackupDir "VoiceCake_Data_Backup_$Stamp.zip"

if (-not (Test-Path -LiteralPath $DataRoot)) {
  throw "VoiceCake data folder was not found: $DataRoot"
}

$resolvedData = (Resolve-Path -LiteralPath $DataRoot).Path
if ($resolvedData -notlike "*VoiceCake_Data*") {
  throw "Refusing to back up unexpected folder: $resolvedData"
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
if (Test-Path -LiteralPath $BackupPath) {
  Remove-Item -LiteralPath $BackupPath -Force
}

Compress-Archive -Path (Join-Path $resolvedData "*") -DestinationPath $BackupPath -CompressionLevel Optimal

Write-Host "VoiceCake data backup created:"
Write-Host $BackupPath
