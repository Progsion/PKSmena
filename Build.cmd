@echo off
setlocal
cd /d "%~dp0"
where go >nul 2>nul
if errorlevel 1 (
  echo Install Go 1.24 or newer from https://go.dev/dl/ and restart Build.cmd
  pause
  exit /b 1
)
go run -buildvcs=false ./cmd/build
if errorlevel 1 (
  echo Build failed.
  pause
  exit /b 1
)
echo Done. Open the dist folder.
pause
