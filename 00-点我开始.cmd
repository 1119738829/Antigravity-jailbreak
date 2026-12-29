@echo off
chcp 65001>nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\menu.ps1"
if errorlevel 1 (
  echo.
  echo [!] 启动菜单退出异常（退出码 %ERRORLEVEL%），可改用 安装.cmd / 验证.cmd。
  pause
)
