# 无限N代-反重力 · 自检

$ErrorActionPreference = 'Continue'
try { $PSNativeCommandUseErrorActionPreference = $false } catch {}
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { chcp 65001 > $null 2>&1 } catch {}

$Kit = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$Cli = Join-Path $Kit 'bin\agarmor.mjs'
$CfgPath = Join-Path $Kit 'agarmor.config.json'

$isZeroPatch = $false
try {
  if (Test-Path $CfgPath) {
    $c = Get-Content $CfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($c.routing -and $c.routing.mode -eq 'env') { $isZeroPatch = $true }
  }
} catch {}

Write-Host '==============================================' -ForegroundColor Cyan
Write-Host ('  无限N代-反重力 · 自检' + $(if ($isZeroPatch) { '（零改盘模式）' } else { '' })) -ForegroundColor Cyan
Write-Host '==============================================' -ForegroundColor Cyan
Write-Host ''

& node $Cli status
$s1 = $LASTEXITCODE
Write-Host ''
if ($isZeroPatch) {
  & node $Cli verify --zero-patch
} else {
  & node $Cli verify
}
$s2 = $LASTEXITCODE
Write-Host ''
& node $Cli divert status
$s3 = $LASTEXITCODE
if ($s3 -eq 0) {
  Write-Host ''
  & node $Cli hud status
}
$s4 = 0
if ($isZeroPatch) {
  Write-Host ''
  & node $Cli memembed status
} else {
  Write-Host ''
  & node $Cli badge check
  $s4 = $LASTEXITCODE
}

Write-Host ''
if ($s2 -eq 0 -and $s3 -eq 0 -and $s4 -eq 0) {
  Write-Host '[√] 自检通过：全部组件在位。' -ForegroundColor Green
} else {
  Write-Host '[!] 自检没过。请重跑 安装.cmd 或 00-点我开始.cmd 自愈。' -ForegroundColor Yellow
}
Write-Host ''
try { if (-not [Console]::IsInputRedirected) { Read-Host '按回车退出' } } catch {}
