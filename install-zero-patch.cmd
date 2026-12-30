@echo off
chcp 65001>nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" -ZeroPatch
if errorlevel 1 (
  echo.
  echo [!] Zero-Disk-Patch installation failed with exit code %ERRORLEVEL%. Please review the output above.
  pause
)
