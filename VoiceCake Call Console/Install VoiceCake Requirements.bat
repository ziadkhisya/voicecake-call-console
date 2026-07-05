@echo off
setlocal
set "ROOT_DIR=%~dp0"
set "REQ_FILE=%ROOT_DIR%voicecake-call-console\requirements.txt"

where py >nul 2>nul
if %errorlevel%==0 (
  py -3 -m pip install --user -r "%REQ_FILE%"
  goto done
)

where python >nul 2>nul
if %errorlevel%==0 (
  python -m pip install --user -r "%REQ_FILE%"
  goto done
)

echo Python was not found.
echo Install Python from https://www.python.org/downloads/windows/ and tick "Add python.exe to PATH".

:done
echo.
echo Requirement setup finished. If errors appeared above, send them to the team.
pause
endlocal
