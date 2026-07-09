@echo off
setlocal
set "ROOT_DIR=%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%voicecake-call-console\launch_voicecake.ps1"
if errorlevel 1 (
  echo.
  echo VoiceCake launch failed. Check the message above or VoiceCake_Data\runtime\server.err.log.
  echo.
  pause
)
endlocal
