# 无限N代-反重力 · 静默确保代理在跑（开机自启用，无窗口）
$ErrorActionPreference = 'SilentlyContinue'
$Kit = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$Cli = Join-Path $Kit 'bin\agarmor.mjs'

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node -or -not (Test-Path $Cli)) { exit 0 }

$st = & node $Cli divert status --json 2>$null | Out-String
if ($st -match '"listening":\s*true') {
  Start-Process -FilePath $node.Source -ArgumentList @($Cli, 'divert', 'watchdog') -WorkingDirectory $Kit -WindowStyle Hidden
  exit 0
}

$log = Join-Path $Kit 'logs\autostart.log'
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null
"$(Get-Date -Format s) 代理未在跑，重新拉起" | Add-Content $log
& node $Cli divert start --watchdog *>> $log
