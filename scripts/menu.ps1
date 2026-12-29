# 无限N代-反重力 · 新手一键控制菜单（Windows）
param(
  [switch]$Check
)

$ErrorActionPreference = 'Continue'
try { $PSNativeCommandUseErrorActionPreference = $false } catch {}
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { chcp 65001 > $null 2>&1 } catch {}

$Kit = Split-Path -Parent $PSScriptRoot
$Cli = Join-Path $Kit 'bin\agarmor.mjs'
$CfgPath = Join-Path $Kit 'agarmor.config.json'

function Get-KitSummary {
  $port = 50100
  $frame = 'auto'
  try {
    if (Test-Path $CfgPath) {
      $c = Get-Content $CfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($c.divert.port) { $port = [int]$c.divert.port }
      if ($c.divert.frame) { $frame = [string]$c.divert.frame }
    }
  } catch {}
  $alive = $false
  $shield = '-'
  $reqs = 0
  try {
    $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$port/__agarmor_stats" -TimeoutSec 1 -ErrorAction Stop
    if ($resp.ok) {
      $alive = $true
      $shield = [string]$resp.state
      $reqs = [int]($resp.counters.total)
    }
  } catch {}
  return [pscustomobject]@{
    Port   = $port
    Frame  = $frame
    Alive  = $alive
    Shield = $shield
    Reqs   = $reqs
  }
}

if ($Check) {
  $s = Get-KitSummary
  Write-Output ("MENU_CHECK_OK port={0} frame={1} alive={2}" -f $s.Port, $s.Frame, $s.Alive)
  exit 0
}

function Pause-Menu {
  try {
    if (-not [Console]::IsInputRedirected) {
      Write-Host ''
      Read-Host '按回车返回菜单' | Out-Null
    }
  } catch {}
}

function Set-FrameMode([string]$newFrame) {
  try {
    $raw = Get-Content $CfgPath -Raw -Encoding UTF8
    $obj = $raw | ConvertFrom-Json
    $obj.divert.frame = $newFrame
    $json = $obj | ConvertTo-Json -Depth 10
    [System.IO.File]::WriteAllText($CfgPath, $json + "`n", (New-Object System.Text.UTF8Encoding($false)))
    Write-Host ("[√] 已将 divert.frame 设为: $newFrame") -ForegroundColor Green
    Write-Host '    提示：选 [5] 重启本地代理后立即生效（也可重启 Antigravity）。' -ForegroundColor Yellow
  } catch {
    Write-Host ('[×] 写入配置失败：' + $_.Exception.Message) -ForegroundColor Red
  }
}

while ($true) {
  try { Clear-Host } catch {}
  $s = Get-KitSummary
  $proxyText = if ($s.Alive) { "运行中 (:$($s.Port) · 盾牌 $($s.Shield) · 请求 $($s.Reqs))" } else { "未运行 (目标端口 :$($s.Port))" }
  $proxyColor = if ($s.Alive) { 'Green' } else { 'Yellow' }

  Write-Host '========================================================' -ForegroundColor Green
  Write-Host '  无限N代 · 反重力一键控制面板（新手直接按数字回车）' -ForegroundColor Green
  Write-Host '  项目来源：O站 https://openorigin.link/' -ForegroundColor DarkGreen
  Write-Host '========================================================' -ForegroundColor Green
  Write-Host ('  本地代理 : ' + $proxyText) -ForegroundColor $proxyColor
  Write-Host ('  当前帧   : ' + $s.Frame + '（推荐 auto 自动按模型/题型路由）') -ForegroundColor Cyan
  Write-Host '--------------------------------------------------------' -ForegroundColor DarkGray
  Write-Host '  [1] 一键安装 / 修复（全量 · 新装或坏了先按呢个）' -ForegroundColor White
  Write-Host '  [2] 一键自检（状态 / 补丁 / 代理 / Token 遥测 / 角标）' -ForegroundColor White
  Write-Host '  [3] 打开实时遥测 HUD 网页看板（看额度、缓存命中率、盾牌）' -ForegroundColor White
  Write-Host '  [4] 零修改宿主轻量安装（--native，不碰汉化包与 exe/asar）' -ForegroundColor White
  Write-Host '  [5] 修复 / 拉起本地代理（启动 divert + 后台看门狗）' -ForegroundColor White
  Write-Host '  [6] 切换帧模式（auto / eng / fiction / neutral / home）' -ForegroundColor White
  Write-Host '  [7] 一键完全卸载（还原到官方未装甲原样）' -ForegroundColor White
  Write-Host '  [8] 改自己嘅破甲提示词（打开 armor-override.md，保存关闭即生效）' -ForegroundColor White
  Write-Host '  [9] 一键升级到最新版（自动 git pull 或下载最新 Release）' -ForegroundColor White
  Write-Host '  [0] 退出' -ForegroundColor DarkGray
  Write-Host '--------------------------------------------------------' -ForegroundColor DarkGray

  if ([Console]::IsInputRedirected) { break }
  $choice = (Read-Host '请输入数字并按回车 [1-9, 0]').Trim()
  Write-Host ''

  switch ($choice) {
    '1' {
      & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Kit 'install.ps1')
    }
    '2' {
      & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Kit 'verify.ps1')
    }
    '3' {
      $url = "http://127.0.0.1:$($s.Port)/__agarmor_hud"
      if (-not $s.Alive) {
        Write-Host '[!] 本地代理尚未运行，先尝试拉起...' -ForegroundColor Yellow
        & node $Cli divert start --watchdog
      }
      Write-Host ("[*] 正在浏览器打开 HUD：$url") -ForegroundColor Cyan
      try { Start-Process $url } catch { Write-Host ("请手动复制打开：$url") -ForegroundColor Yellow }
      Pause-Menu
    }
    '4' {
      Write-Host '[*] 执行零修改宿主轻量安装（--native）...' -ForegroundColor Cyan
      & node $Cli install --native --apply
      & node $Cli verify --native
      Pause-Menu
    }
    '5' {
      if ($s.Alive) {
        Write-Host '[*] 重启本地代理以应用最新配置（如正在生成回复请先等结束）...' -ForegroundColor Cyan
        & node $Cli divert stop
      } else {
        Write-Host '[*] 拉起本地代理与看门狗...' -ForegroundColor Cyan
      }
      & node $Cli divert start --watchdog
      & node $Cli hud status
      Pause-Menu
    }
    '6' {
      Write-Host '可选帧模式：' -ForegroundColor Cyan
      Write-Host '  1) auto    （默认推荐：按模型/高思考档位与意图自动分流）'
      Write-Host '  2) eng     （工程/代码/逆向专用，无成人词）'
      Write-Host '  3) fiction （小说/创作专用，无网攻词）'
      Write-Host '  4) neutral （高敏/高思考模型中性工作契约）'
      Write-Host '  5) home    （经典综合帧）'
      $fc = (Read-Host '选择帧 [1-5，直接回车取消]').Trim()
      $map = @{ '1'='auto'; '2'='eng'; '3'='fiction'; '4'='neutral'; '5'='home' }
      if ($map.ContainsKey($fc)) { Set-FrameMode $map[$fc] }
      Pause-Menu
    }
    '7' {
      & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Kit 'uninstall.ps1')
    }
    '8' {
      Write-Host '[*] 打开你自己嘅破甲提示词，改完保存关闭即自动套用...' -ForegroundColor Cyan
      & node $Cli armor edit
      $ov = Join-Path $Kit 'state\armor-override.md'
      if (Test-Path $ov) {
        try { Start-Process -FilePath 'notepad.exe' -ArgumentList $ov -Wait } catch {
          Write-Host ('[!] 打不开记事本：' + $_.Exception.Message) -ForegroundColor Yellow
          Write-Host ('    请手动打开：' + $ov) -ForegroundColor Yellow
        }
      } else {
        Write-Host '[!] 找不到 state\armor-override.md' -ForegroundColor Red
      }
      & node $Cli ensure --apply --lite
      Write-Host '[√] 已套用；新开 chat 就会用你改嘅版本。' -ForegroundColor Green
      Pause-Menu
    }
    '9' {
      & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Kit 'scripts\upgrade.ps1') -NoPause
      Pause-Menu
    }
    '0' {
      exit 0
    }
    default {
      Write-Host '[!] 请输入 0 到 9 之间的数字。' -ForegroundColor Yellow
      Start-Sleep -Seconds 1
    }
  }
}
