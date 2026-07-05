@echo off
setlocal
set "ROOT_DIR=%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%voicecake-call-console\install_desktop_shortcut.ps1"
echo.
echo You can now open VoiceCake from the Desktop shortcut.
pause
endlocal
