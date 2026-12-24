# 无限N代-反重力 · 卸载（完整回到原样）

$ErrorActionPreference = 'Continue'
try { $PSNativeCommandUseErrorActionPreference = $false } catch {}
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { chcp 65001 > $null 2>&1 } catch {}

$Kit = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$Cli = Join-Path $Kit 'bin\agarmor.mjs'

Write-Host '==============================================' -ForegroundColor Yellow
Write-Host '  无限N代-反重力 · 卸载' -ForegroundColor Yellow
Write-Host '==============================================' -ForegroundColor Yellow
Write-Host ''

function Pause-IfInteractive($msg = '按回车退出') {
  try { if ([Console]::IsInputRedirected) { return }; Read-Host $msg } catch {}
}
function Confirm-OrProceed($msg) {
  # 非交互时 Read-Host 拿到空值会被当成"取消"，所以非交互默认继续
  try {
    if ([Console]::IsInputRedirected) { Write-Host $msg -ForegroundColor DarkGray; return $true }
    return ((Read-Host $msg) -match '^[Yy]')
  } catch { return $true }
}

if (-not (Test-Path $Cli)) { Write-Host '安装包不完整（缺 bin\agarmor.mjs）' -ForegroundColor Red; Pause-IfInteractive; exit 1 }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host '没检测到 Node.js' -ForegroundColor Red; Pause-IfInteractive; exit 1 }

if (-not (Confirm-OrProceed '会还原 exe / asar / 规则 / 钩子 / 设置，并停掉代理。继续？[y/N]')) { Write-Host '已取消'; exit 0 }

Write-Host ''
Write-Host '[*] 关闭 Antigravity（连子进程树，等到句柄释放）' -ForegroundColor Cyan
$stopScript = Join-Path $Kit 'scripts\stop-host.ps1'
if (Test-Path $stopScript) { . $stopScript } else { function Stop-AntigravityAndWait { param($TimeoutSeconds) Start-Sleep -Seconds 6; return 1 } }
Stop-AntigravityAndWait -TimeoutSeconds 25 | Out-Null
$left = @(Get-Process -Name 'Antigravity', 'language_server' -ErrorAction SilentlyContinue).Count
Write-Host ('[*] 剩余进程: ' + $left) -ForegroundColor DarkGray

Write-Host '[*] 逐层还原' -ForegroundColor Cyan
& node $Cli uninstall --apply
$code = $LASTEXITCODE

try {
  $removedAutoStart = $false
  $startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
  foreach ($name in @('agarmor-divert.lnk', '无限N代-反重力-代理.lnk')) {
    $lnk = Join-Path $startup $name
    if (Test-Path $lnk) { Remove-Item $lnk -Force; $removedAutoStart = $true }
  }
  $runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
  if ((Test-Path $runKey) -and (Get-ItemProperty -Path $runKey -Name 'AgArmorDivert' -ErrorAction SilentlyContinue)) {
    Remove-ItemProperty -Path $runKey -Name 'AgArmorDivert' -ErrorAction SilentlyContinue
    $removedAutoStart = $true
  }
  if ($removedAutoStart) { Write-Host '[*] 已移除开机自启' -ForegroundColor Cyan }
} catch {}

Write-Host ''
Write-Host '[*] 重启 Antigravity' -ForegroundColor Cyan
& node $Cli app start | Out-Null

Write-Host ''
if ($code -eq 0) { Write-Host '[√] 已卸载，宿主回到未装甲状态。' -ForegroundColor Green }
else { Write-Host '[!] 有层没还原成功（看上面输出）；可重跑或手动核对。' -ForegroundColor Yellow }
Write-Host ''
Pause-IfInteractive
