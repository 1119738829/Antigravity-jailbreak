# 无限N代-反重力 · 新手一键升级（自动识别 git 源码版 / Release 压缩包版）
param(
  [switch]$NoPause
)

$ErrorActionPreference = 'Continue'
try { $PSNativeCommandUseErrorActionPreference = $false } catch {}
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { chcp 65001 > $null 2>&1 } catch {}

$Kit = Split-Path -Parent $PSScriptRoot
$Cli = Join-Path $Kit 'bin\agarmor.mjs'
$Repo = 'Minglink/Antigravity-jailbreak'
$Releases = "https://github.com/$Repo/releases/latest"

function Pause-End {
  if ($NoPause) { return }
  try {
    if (-not [Console]::IsInputRedirected) {
      Write-Host ''
      Read-Host '按回车退出' | Out-Null
    }
  } catch {}
}

function Run-Node([string[]]$NodeArgs) {
  & node $Cli @NodeArgs
  return $LASTEXITCODE
}

Write-Host '==============================================' -ForegroundColor Green
Write-Host '  无限N代-反重力 · 一键升级' -ForegroundColor Green
Write-Host '  项目来源：O站 https://openorigin.link/' -ForegroundColor DarkGreen
Write-Host '==============================================' -ForegroundColor Green
Write-Host ''

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host '[×] 没检测到 Node.js。请先装 Node 20+，再重跑升级。' -ForegroundColor Red
  Pause-End
  exit 1
}

$ok = $false

# 1) git 源码版：直接 pull 最新分支
if (Test-Path (Join-Path $Kit '.git')) {
  Write-Host '[*] 检测到 git 源码版，执行 git pull --ff-only ...' -ForegroundColor Cyan
  Push-Location $Kit
  try { & git pull --ff-only } finally { Pop-Location }
  if ($LASTEXITCODE -eq 0) {
    $ok = $true
  } else {
    Write-Host '[!] git pull 未成功，尝试下载最新 Release ...' -ForegroundColor Yellow
  }
}

# 2) Release 压缩包版：自动下载最新 release zip 并覆盖（保留 state / logs / 配置）
if (-not $ok) {
  try {
    Write-Host '[*] 正在查询最新 Release ...' -ForegroundColor Cyan
    $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ 'User-Agent' = 'agarmor-easy-upgrade' } -TimeoutSec 20 -ErrorAction Stop
    $asset = @($rel.assets) | Where-Object { $_.name -like '*.zip' } | Select-Object -First 1
    $url = if ($asset) { $asset.browser_download_url } else { $rel.zipball_url }
    if (-not $url) { throw '找不到 Release 下载地址' }
    $tmp = Join-Path $env:TEMP ('agarmor-upgrade-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Force $tmp | Out-Null
    $zip = Join-Path $tmp 'update.zip'
    Write-Host ("[*] 下载中：" + $url) -ForegroundColor Cyan
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing -TimeoutSec 120
    $ext = Join-Path $tmp 'extracted'
    Expand-Archive -Path $zip -DestinationPath $ext -Force
    $src = $ext
    $dirs = @(Get-ChildItem $ext -Directory)
    if ($dirs.Count -eq 1 -and -not (Test-Path (Join-Path $ext 'bin\agarmor.mjs'))) { $src = $dirs[0].FullName }
    if (-not (Test-Path (Join-Path $src 'bin\agarmor.mjs'))) { throw '压缩包内找不到 bin\agarmor.mjs' }
    if (Test-Path $Cli) { & node $Cli divert stop | Out-Null }
    foreach ($item in Get-ChildItem $src -Force) {
      if ($item.Name -in @('state', 'logs', 'agarmor.config.json')) { continue }
      $dst = Join-Path $Kit $item.Name
      try {
        if ($item.PSIsContainer) {
          New-Item -ItemType Directory -Force $dst | Out-Null
          Copy-Item -Path (Join-Path $item.FullName '*') -Destination $dst -Recurse -Force
        } else {
          Copy-Item -Path $item.FullName -Destination $dst -Force
        }
      } catch {
        Write-Host ('[!] 跳过被占用文件：' + $item.Name + '（关闭窗口后可重跑一次）') -ForegroundColor Yellow
      }
    }
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    $ok = $true
  } catch {
    Write-Host ('[!] 自动升级失败：' + $_.Exception.Message) -ForegroundColor Yellow
  }
}

if ($ok) {
  Write-Host '[*] 套用最新版并修复所有层 ...' -ForegroundColor Cyan
  $isZeroPatch = $false
  try {
    $cfgPath = Join-Path $Kit 'agarmor.config.json'
    if (Test-Path $cfgPath) {
      $c = Get-Content $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($c.routing -and $c.routing.mode -eq 'env') { $isZeroPatch = $true }
    }
  } catch {}
  $c1 = if ($isZeroPatch) { Run-Node @('ensure', '--apply', '--zero-patch') } else { Run-Node @('ensure', '--apply') }
  Run-Node @('scrub', 'apply') | Out-Null
  $c2 = Run-Node @('divert', 'start', '--watchdog')
  if ($c1 -eq 0 -and $c2 -eq 0) {
    Write-Host '[√] 升级完成并已生效；新开 chat 就会用最新版。' -ForegroundColor Green
    Pause-End
    exit 0
  }
  Write-Host '[!] 文件已升级，但套用步骤有警告。请再双击一次 安装.cmd 完成全量安装。' -ForegroundColor Yellow
  Pause-End
  exit 1
}

Write-Host '[!] 未能自动升级，可手动打开 Releases 下载最新压缩包：' -ForegroundColor Yellow
Write-Host ('    ' + $Releases) -ForegroundColor Cyan
try { Start-Process $Releases } catch {}
Pause-End
exit 1
