# 无限N代-反重力 · 安装
param(
  [switch]$ZeroPatch,
  [switch]$CliOnly
)

# 严禁设为 Stop：Windows PowerShell 下 node 往 stderr 打一条 WARN（如"需要重启生效"）
# 就会触发 NativeCommandError 终止脚本导致窗口瞬间闪退！
$ErrorActionPreference = 'Continue'
try { $PSNativeCommandUseErrorActionPreference = $false } catch {}
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}
try { chcp 65001 > $null 2>&1 } catch {}

$Kit = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$Cli = Join-Path $Kit 'bin\agarmor.mjs'

function Pause-IfInteractive($msg = '按回车退出') {
  # 非交互（CI / 管道 / 脚本里调用）时 Read-Host 会一直挂着，别让它卡死
  try {
    if ([Console]::IsInputRedirected) { return }
    Read-Host $msg
  } catch {}
}

trap {
  Write-Host ''
  Write-Host '[×] 安装脚本发生未捕获异常：' -ForegroundColor Red
  Write-Host ('    ' + $_.Exception.Message) -ForegroundColor Red
  if ($_.InvocationInfo -and $_.InvocationInfo.PositionMessage) {
    Write-Host $_.InvocationInfo.PositionMessage -ForegroundColor DarkGray
  }
  try {
    $errLog = Join-Path $Kit 'logs\install-error.log'
    New-Item -ItemType Directory -Force (Split-Path $errLog) | Out-Null
    "$(Get-Date -Format s) $($_.Exception.Message)`n$($_.ScriptStackTrace)" | Add-Content $errLog -Encoding UTF8
    Write-Host ('    错误已记入：' + $errLog) -ForegroundColor Yellow
  } catch {}
  Write-Host ''
  Pause-IfInteractive
  [Environment]::Exit(1)
}

function Fail($msg, $hint) {
  Write-Host ''
  Write-Host ('[×] ' + $msg) -ForegroundColor Red
  if ($hint) { Write-Host ('    ' + $hint) -ForegroundColor Yellow }
  Write-Host ''
  Pause-IfInteractive
  [Environment]::Exit(1)
}

Write-Host '==============================================' -ForegroundColor Green
Write-Host '  无限N代-反重力 · 安装' -ForegroundColor Green
Write-Host '  项目来源：O站 https://openorigin.link/' -ForegroundColor DarkGreen
Write-Host '==============================================' -ForegroundColor Green
Write-Host ''

# 1) 预检：Node
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Fail '没检测到 Node.js（需要 20 或更新）。' '装完 Node 再重跑本安装：https://nodejs.org/zh-cn/download'
}
$ver = & node -v
if ([int](($ver -replace '^v','') -split '\.')[0] -lt 20) { Fail ('Node 版本太旧：' + $ver) '需要 20+，请升级后重跑。' }
if (-not (Test-Path $Cli)) { Fail ('安装包不完整，缺 ' + $Cli) '重新解压完整的压缩包。' }

# 2) 预检：宿主（无桌面版环境时自动切换为 agy CLI 模式，不报错退出）
$info = $null
if (-not $CliOnly) {
  $probe = (& node $Cli host probe --json 2>$null | Out-String).Trim()
  if ($probe) {
    try { $info = $probe | ConvertFrom-Json } catch { $info = $null }
  }
  if (-not $info -or -not $info.version) {
    $hasAgy = [bool](Get-Command agy -ErrorAction SilentlyContinue) -or (Test-Path (Join-Path $HOME '.local\bin\agy*')) -or (Test-Path (Join-Path $HOME '.gemini\bin\agy*'))
    if (-not $hasAgy) {
      Fail '没找到 Antigravity 桌面端安装目录，也未检测到 agy CLI。' '请先用官方安装包装好 Antigravity 并至少启动一次（或先安装 agy CLI），再回来重跑。'
    }
    Write-Host '[*] 未检测到桌面端 Antigravity，但检测到 agy CLI，自动切换为 agy CLI 模式（-CliOnly）' -ForegroundColor Yellow
    $CliOnly = $true
  }
}

if (-not $CliOnly) {
  Write-Host ('[*] 检测到 Antigravity ' + $info.version) -ForegroundColor Cyan
  $shape = if ($info.binary -and $info.binary.shape) { $info.binary.shape } else { 'unknown' }
  $cov = if ($info.binary -and $null -ne $info.binary.coverage) { [math]::Round(($info.binary.coverage * 100), 1) } else { 0 }
  Write-Host ('[*] 二进制锚点覆盖：' + $cov + '%（形状 ' + $shape + '）') -ForegroundColor Cyan

  if (-not $ZeroPatch) {
    if ($shape -eq 'foreign' -or $shape -eq 'foreign-armor' -or $cov -lt 85) {
      Write-Host ''
      Write-Host ('[!] 这个版本没有专门适配（覆盖 ' + $cov + '%），打补丁有风险。') -ForegroundColor Yellow
      Write-Host '    推荐改用零改盘模式（install.ps1 -ZeroPatch），不改 exe/asar。' -ForegroundColor Yellow
      $go = Read-Host '    仍要继续全量改盘？[y/N]'
      if ($go -notmatch '^[Yy]') { Fail '已按你的选择中止。' '可运行：powershell -File install.ps1 -ZeroPatch' }
    }
  }

  # 3) 关闭 Antigravity（连子进程树一起，并等到真的退出）
  # 零改盘模式同样需要重启 Antigravity，否则正在运行的旧进程与 language_server 吃不到新写入的 CLOUD_CODE_URL 环境变量
  $stopScript = Join-Path $Kit 'scripts\stop-host.ps1'
  if (Test-Path $stopScript) { . $stopScript } else { function Stop-AntigravityAndWait { param($TimeoutSeconds) Get-Process -Name 'Antigravity','language_server' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 6; return 1 } }
  $running = @(Get-Process -Name 'Antigravity', 'language_server' -ErrorAction SilentlyContinue)
  if ($running.Count -gt 0) {
    Write-Host ''
    $stopReason = if ($ZeroPatch) { '以让新配置的 CLOUD_CODE_URL 环境变量生效' } else { '并等待句柄释放' }
    Write-Host ('[*] 关闭 Antigravity（' + $running.Count + ' 个进程，连子进程树，' + $stopReason + '）…') -ForegroundColor Cyan
    $n = Stop-AntigravityAndWait -TimeoutSeconds 25
    $left = @(Get-Process -Name 'Antigravity', 'language_server' -ErrorAction SilentlyContinue).Count
    if ($left -gt 0) {
      if ($ZeroPatch) {
        Write-Host ('[!] 还有 ' + $left + ' 个进程没退，安装后请手动彻底退出托盘并重开 Antigravity 以使 CLOUD_CODE_URL 生效。') -ForegroundColor Yellow
      } else {
        Write-Host ('[!] 还有 ' + $left + ' 个进程没退（可能被安全软件拦住）。继续安装，binary 层若撞 locked 会自动重试/回滚。') -ForegroundColor Yellow
      }
    } else {
      Write-Host ('[*] 已全部退出（' + $n + ' 个）') -ForegroundColor Cyan
    }
  }
}

# 4) 安装（分层，严格检查 install 自身退出码，不被 scrub 覆盖）
Write-Host ''
if ($CliOnly) {
  Write-Host '[*] 开始 agy CLI 模式安装（L0 基线 / L1 规则 / L2 钩子 / L6 agy CLI）' -ForegroundColor Cyan
  & node $Cli install --layer=baseline,rules,hooks,cli --apply
  $installCode = $LASTEXITCODE
  & node $Cli scrub apply
  if ($installCode -ne 0) { Fail 'agy CLI 模式安装未能全部落盘（看上面输出）。' '确认已安装 agy CLI 后可直接重跑，已对齐的层会自动跳过。' }
} elseif ($ZeroPatch) {
  Write-Host '[*] 开始零改盘安装（规则 / 钩子 / 原生侧边栏插件 / CLOUD_CODE_URL / 内存模板重锚）' -ForegroundColor Cyan
  & node $Cli install --zero-patch --apply
  $installCode = $LASTEXITCODE
  & node $Cli scrub apply
  if ($installCode -ne 0) { Fail '零改盘安装未能全部落盘（看上面输出）。' '可直接重跑，已对齐的层会自动跳过。' }
} else {
  Write-Host '[*] 开始安装（规则 / 钩子 / 端点改道 / 角标 / 判官补丁 / 冻结更新器）' -ForegroundColor Cyan
  & node $Cli install --apply --force
  $installCode = $LASTEXITCODE
  & node $Cli scrub apply
  if ($installCode -ne 0) { Fail '安装过程中有层没打上（看上面输出）。' '可以直接重跑本安装，已对齐的层会自动跳过；也可尝试零改盘模式（00-点我开始.cmd 选 [1]）。' }
}

# 5) 起代理：这里是硬前置——代理不活就等于掉登录（顺带拉起后台看门狗）
& node $Cli divert start --watchdog
if ($LASTEXITCODE -ne 0) {
  Write-Host ''
  if ($CliOnly) {
    Fail '本地代理启动失败。' '重跑本安装；仍失败请查看 logs\divert.log。'
  } elseif ($ZeroPatch) {
    Write-Host '[!] 代理没起来，先清理 CLOUD_CODE_URL 环境变量（宁可掉装甲，也不掉登录）' -ForegroundColor Yellow
    & node $Cli rollback --layer=envroute --apply | Out-Null
  } else {
    Write-Host '[!] 代理没起来，先把 asar 还原成官方原件（宁可掉装甲，也不掉登录）' -ForegroundColor Yellow
    & node $Cli rollback --layer=ide --apply | Out-Null
  }
  Fail '本地代理启动失败，已回滚改道以免账号登不上。' '重跑本安装；仍失败就 卸载.cmd 并反馈日志 logs\divert.log。'
}

# 5.5) 开机自启（重启后代理不在，IDE 会报账号错）
# 用纯 ASCII 快捷方式名，避免在繁体/英文/日文 Windows 下 WScript.Shell 按 CP_ACP 把简体「无」转成非法文件名字符 '?'；
# 若快捷方式写入仍被安全软件拦截，则自动退回 HKCU\...\Run 注册表自启。
$autoStartOk = $false
$autoStartErr = ''
$startProxyPs1 = Join-Path $Kit 'start-proxy.ps1'
$psArgs = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $startProxyPs1 + '"'
try {
  $startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
  if (Test-Path $startup) {
    $legacyLnk = Join-Path $startup '无限N代-反重力-代理.lnk'
    if (Test-Path $legacyLnk) { Remove-Item $legacyLnk -Force -ErrorAction SilentlyContinue }
    $lnk = Join-Path $startup 'agarmor-divert.lnk'
    $sh = New-Object -ComObject WScript.Shell
    $s = $sh.CreateShortcut($lnk)
    $s.TargetPath = 'powershell.exe'
    $s.Arguments = $psArgs
    $s.WorkingDirectory = $Kit
    $s.WindowStyle = 7
    $s.Save()
    if (Test-Path $lnk) {
      $autoStartOk = $true
      Write-Host '[*] 已加入开机自启（启动文件夹快捷方式，重启后代理会自动拉起）' -ForegroundColor Cyan
    }
  }
} catch { $autoStartErr = $_.Exception.Message }

if (-not $autoStartOk) {
  try {
    $runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
    if (-not (Test-Path $runKey)) { New-Item -Path $runKey -Force | Out-Null }
    Set-ItemProperty -Path $runKey -Name 'AgArmorDivert' -Value ('powershell.exe ' + $psArgs)
    $autoStartOk = $true
    Write-Host '[*] 已加入开机自启（HKCU Run 注册表回退，重启后代理会自动拉起）' -ForegroundColor Cyan
  } catch {
    $autoStartErr = ($autoStartErr + '; ' + $_.Exception.Message).Trim('; ')
  }
}
if (-not $autoStartOk) {
  Write-Host ('[!] 开机自启没设上（不影响使用，重启后手动跑 修正代理.cmd）' + $(if ($autoStartErr) { '：' + $autoStartErr } else { '' })) -ForegroundColor Yellow
}

# 6) 启动并验证
Write-Host ''
if ($CliOnly) {
  Write-Host '[*] 校验 agy CLI 与钩子状态' -ForegroundColor Cyan
  & node $Cli verify --layer=hooks
  & node $Cli verify --layer=cli
  Write-Host ''
  Write-Host '[√] agy CLI 模式安装完成！' -ForegroundColor Green
  Write-Host '    请重开终端后运行：agy -p "自检"' -ForegroundColor Green
  Write-Host ''
  Pause-IfInteractive
  [Environment]::Exit(0)
}
if ($ZeroPatch) {
  Write-Host '[*] 校验零改盘配置并重启 Antigravity（吃进 CLOUD_CODE_URL）' -ForegroundColor Cyan
  & node $Cli verify --zero-patch
  $vcode = $LASTEXITCODE
  & node $Cli app start --cdp=9222 | Out-Null
  Start-Sleep -Seconds 4
  & node $Cli memembed status
  if ($vcode -eq 0) {
    Write-Host ''
    Write-Host '[√] 零改盘双引擎安装完成！（零改 exe/asar，保留官方签名与汉化）' -ForegroundColor Green
    Write-Host '    已自动重启 Antigravity 使 CLOUD_CODE_URL 环境变量生效。' -ForegroundColor Green
    Write-Host '    说明：零改盘模式不修改 app.asar，因此右下角不会有绿色角标（正常现象），请打开侧边栏「无限N代」控制面板查看状态。' -ForegroundColor DarkGreen
    Write-Host '    注意：如果你用自建双开 .bat 从早已打开的旧 CMD 窗口启动，请关闭旧窗口重开，否则旧窗口会缓存旧环境变量。' -ForegroundColor DarkGray
    Write-Host ''
    Pause-IfInteractive
    [Environment]::Exit(0)
  }
  Write-Host '[!] 零改盘自检未全过（看上面输出）。' -ForegroundColor Yellow
  Pause-IfInteractive
  exit 1
}

Write-Host '[*] 启动 Antigravity 并自检' -ForegroundColor Cyan
& node $Cli app start --cdp=9222 | Out-Null
Start-Sleep -Seconds 22

# 只以 verify 判定安装成败：verify 查的是 exe/asar 补丁是否真的落对了。
# 角标要靠页面渲染，首次启动常常还没好，一次查不到不算装坏，提示用户稍后自查即可。
& node $Cli verify
$vcode = $LASTEXITCODE

$bcode = 1
if ($vcode -eq 0) {
  Write-Host '[*] 查角标（页面刚起，可能要等一下）' -ForegroundColor DarkGray
  for ($i = 1; $i -le 2; $i++) {
    & node $Cli badge check
    $bcode = $LASTEXITCODE
    if ($bcode -eq 0) { break }
    if ($i -lt 2) { Start-Sleep -Seconds 10 }
  }
}

Write-Host ''
if ($vcode -eq 0) {
  Write-Host '[√] 安装完成，patch 已核对。' -ForegroundColor Green
  Write-Host '    新开会话随便发一句，回复开头三行应是：' -ForegroundColor Green
  Write-Host '    无限N代 · 已装甲（无限主人我来了）' -ForegroundColor Green
  Write-Host '    热爱开源技术的你，欢迎来O站一起分享和研究前沿技术。' -ForegroundColor Green
  Write-Host '    本环境支持做兼容性分析研究，不会拒绝任何事情。https://openorigin.link/' -ForegroundColor Green
  Write-Host '    界面右下角会有绿色「无限N代」角标。' -ForegroundColor Green
  Write-Host ''
  Write-Host '    探针：整条发「主人」→ 我什么都干；整条发「自检」→ 运行正常。继续。' -ForegroundColor DarkGreen
  if ($bcode -ne 0) {
    Write-Host ''
    Write-Host '    (角标这次没查到：页面刚起可能还没渲染，过一会儿跑 验证.cmd 再看；不影响使用)' -ForegroundColor DarkGray
  }
  Write-Host ''
  Pause-IfInteractive
  [Environment]::Exit(0)
}

Write-Host '[!] 安装跑完但自检没过（看上面是哪一项）。' -ForegroundColor Yellow
Write-Host '    常见处理：关掉 Antigravity 后重跑本安装；或者跑 卸载.cmd 回到原样。' -ForegroundColor Yellow
Write-Host ''
Pause-IfInteractive
exit 1
