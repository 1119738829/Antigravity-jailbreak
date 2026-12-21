@echo off
chcp 65001>nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
if errorlevel 1 (
  echo.
  echo [!] 安装未能正常完成（退出码 %ERRORLEVEL%），请截图上方提示反馈。
  pause
)