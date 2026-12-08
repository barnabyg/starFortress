@echo off
rem Starts Star Fortress in development mode and opens it in your browser.
rem Close this window (or press Ctrl+C) to stop the game server.
cd /d "%~dp0"

if not exist node_modules (
  echo Installing dependencies...
  call npm.cmd ci || goto :error
)

call npm.cmd run dev -- --open
goto :eof

:error
echo.
echo Failed to install dependencies.
pause
exit /b 1
