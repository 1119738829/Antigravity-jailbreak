@echo off
chcp 65001>nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\upgrade.ps1"
if errorlevel 1 (
  echo.
  echo [!] 升级未完成，请截图上方提示反馈。
  pause
)
