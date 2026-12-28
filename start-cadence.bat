@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 18+ is required to run Cadence.
  echo Download it from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

if "%PORT%"=="" set PORT=4173

if not exist "dist\index.html" (
  if not exist "node_modules" (
    echo Installing dependencies...
    call npm install
    if errorlevel 1 (
      echo Failed to install dependencies.
      pause
      exit /b 1
    )
  )
  echo Building Cadence...
  call npm run build
  if errorlevel 1 (
    echo Build failed.
    pause
    exit /b 1
  )
)

echo Starting Cadence on http://localhost:%PORT% ...
start "" /b cmd /c "timeout /t 1 /nobreak >nul & start http://localhost:%PORT%"
node server\standalone.mjs
if errorlevel 1 pause
