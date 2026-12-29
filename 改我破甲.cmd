@echo off
chcp 65001>nul
cd /d "%~dp0"
node bin\agarmor.mjs easy edit
echo.
echo [√] 改完保存并关闭记事本后会自动套用；之后新开 chat 才生效。
pause
