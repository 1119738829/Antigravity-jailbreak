# 无限N代-反重力 · 自检

$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
chcp 65001 > $null 2>&1

$Kit = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$Cli = Join-Path $Kit 'bin\agarmor.mjs'

Write-Host '==============================================' -ForegroundColor Cyan
Write-Host '  无限N代-反重力 · 自检' -ForegroundColor Cyan
Write-Host '==============================================' -ForegroundColor Cyan
Write-Host ''

& node $Cli status
$s1 = $LASTEXITCODE
Write-Host ''
& node $Cli verify
$s2 = $LASTEXITCODE
Write-Host ''
& node $Cli divert status
$s3 = $LASTEXITCODE
if ($s3 -eq 0) {
  Write-Host ''
  & node $Cli hud status
}
Write-Host ''
& node $Cli badge check
$s4 = $LASTEXITCODE

Write-Host ''
if ($s2 -eq 0 -and $s3 -eq 0 -and $s4 -eq 0) {
  Write-Host '[√] 自检通过：补丁、代理、角标都在位。' -ForegroundColor Green
} else {
  Write-Host '[!] 自检没过。已经装过的话，关掉 Antigravity 重跑 安装.cmd 可自愈。' -ForegroundColor Yellow
}
Write-Host ''
try { if (-not [Console]::IsInputRedirected) { Read-Host '按回车退出' } } catch {}
