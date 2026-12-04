@echo off
setlocal
cd /d "%~dp0"
echo [vnote] Building Android APK...
call npm run apk
if errorlevel 1 (
  echo.
  echo [vnote] APK build failed. See the error output above.
  pause
  exit /b 1
)
echo.
echo [vnote] Done: %~dp0vnote.apk
pause
