@echo off
setlocal
cd /d "%~dp0"
title elets Content Multiplier

echo ==================================================
echo    elets Content Multiplier - starting up...
echo ==================================================
echo.

REM Docker Desktop must be running. This starts the app
REM (does nothing extra if it is already running).
docker compose up -d
if errorlevel 1 (
  echo.
  echo  Could not start the app. Is Docker Desktop running?
  echo  Please start Docker Desktop, then double-click this again.
  echo.
  pause
  exit /b 1
)

echo.
echo  Waiting for the app to be ready...
set /a tries=0
:wait
curl -s -o nul http://localhost:3100/login
if not errorlevel 1 goto ready
set /a tries+=1
if %tries% geq 40 goto ready
timeout /t 1 /nobreak >nul
goto wait

:ready
echo  Opening http://localhost:3100 ...
start "" "http://localhost:3100"
exit /b 0
