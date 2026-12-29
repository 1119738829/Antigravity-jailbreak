# 无限N代-反重力 · 静默确保代理与看门狗在跑（开机自启用，幂等无重复进程）
$ErrorActionPreference = 'SilentlyContinue'
try { $PSNativeCommandUseErrorActionPreference = $false } catch {}
$Kit = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$Cli = Join-Path $Kit 'bin\agarmor.mjs'

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node -or -not (Test-Path $Cli)) { exit 0 }

$log = Join-Path $Kit 'logs\autostart.log'
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null
"$(Get-Date -Format s) 确保代理与看门狗运行" | Add-Content $log -Encoding UTF8
& node $Cli divert start --watchdog *>> $log
