@echo off
setlocal
set "ROOT_DIR=%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%voicecake-call-console\backup_voicecake_data.ps1"
echo.
pause
endlocal
