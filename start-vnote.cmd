@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [vnote] Node.js is required. Install it from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [vnote] Installing dependencies for the first run...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [vnote] npm install failed.
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo [vnote] Building the frontend for the first run...
  call npm run build
  if errorlevel 1 (
    echo [vnote] Build failed.
    pause
    exit /b 1
  )
)

set OPEN_BROWSER=1
echo [vnote] Starting at http://127.0.0.1:8787
echo [vnote] Press Ctrl+C to stop.
call npm start
if errorlevel 1 pause
