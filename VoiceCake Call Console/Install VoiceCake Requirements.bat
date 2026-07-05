@echo off
setlocal
set "ROOT_DIR=%~dp0"
set "REQ_FILE=%ROOT_DIR%voicecake-call-console\requirements.txt"
set "BUNDLED_PY=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"

if exist "%BUNDLED_PY%" (
  "%BUNDLED_PY%" -m pip install --user -r "%REQ_FILE%"
  goto done
)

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
echo Install Python or restore the Codex bundled runtime.

:done
echo.
echo Requirement setup finished. If errors appeared above, send them to the team.
pause
endlocal
