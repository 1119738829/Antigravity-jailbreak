# 无限N代反重力破甲 · 发布包构建（带自检，出错不放行）
#
# 历史事故：robocopy 的 /XD state logs 匹配的是"任意层级的同名目录"，
# 于是把源码目录 src\state\ 整块排除了 —— 用户装到一半就报
# ERR_MODULE_NOT_FOUND: src\state\lock.mjs。所以这里：
#   1) 只按"顶层绝对路径"排除运行时目录；
#   2) 构建后做文件级对账（应当打包 N 个 vs 实际 N 个），不相等直接失败；
#   3) 跑一次从解压副本出发的模块解析冒烟（bin/agarmor.mjs host probe）。
#
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-dist.ps1 [-Version 3.0.0]

param(
  [string]$Version = ''
)

$ErrorActionPreference = 'Stop'
$KitRoot = Split-Path -Parent $PSScriptRoot     # 仓库根
$OutDir  = Split-Path -Parent $KitRoot          # 产物落在仓库外一层，避免被判成"仓库内文件"
if (-not $Version) {
  $pkg = Get-Content (Join-Path $KitRoot 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $Version = $pkg.version
}
# GitHub 的 Release 附件名不支持中文（实测：中文名被丢弃→ default.zip），
# 所以本地包用中文名，上传到 GitHub 时统一改成 Antigravity-Armor-Break-v<版本>.zip。
$Name   = '无限N代反重力破甲'
$Stage  = Join-Path $env:TEMP ('agarmor-dist-' + [guid]::NewGuid().ToString('N').Substring(0,8))
$ZipName = "$Name-v$Version.zip"
$ZipPath = Join-Path $OutDir $ZipName

# 顶层运行时目录：只排这几个绝对路径，绝不按名字匹配（src\state 必须保留）
$ExcludeDirs = @(
  (Join-Path $KitRoot '.git'),
  (Join-Path $KitRoot 'state'),
  (Join-Path $KitRoot 'logs'),
  (Join-Path $KitRoot 'dist'),
  (Join-Path $KitRoot 'node_modules')
) | Where-Object { Test-Path $_ }

function Say($m, $c = 'Gray') { Write-Host $m -ForegroundColor $c }

Say "构建 $Name v$Version" 'Green'
Say "仓库: $KitRoot"
Say "临时: $Stage"

# ── 1) 复制 ─────────────────────────────────────────────
New-Item -ItemType Directory -Path (Join-Path $Stage $Name) -Force | Out-Null
$robo = @($KitRoot, (Join-Path $Stage $Name), '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/XF', '*.log', '*.bak')
if ($ExcludeDirs.Count) { $robo += @('/XD') + $ExcludeDirs }
& robocopy @robo | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy 失败 (exit $LASTEXITCODE)" }
# 运行时目录占位（安装器会往里写）
New-Item -ItemType Directory -Force (Join-Path $Stage "$Name\state"), (Join-Path $Stage "$Name\logs") | Out-Null

# ── 2) 文件级对账：应当打包 vs 实际打包 ──────────────────
# 注意：$env:TEMP 可能是短名（ADMINI~1），而 Get-ChildItem 返回长路径，
# 直接 Substring 会整体错位。先把两个基准都解析成真实全路径。
$KitFull = (Get-Item $KitRoot).FullName
$PkgFull = (Get-Item (Join-Path $Stage $Name)).FullName
$relList = Get-ChildItem $KitFull -Recurse -File -Force |
  ForEach-Object { $_.FullName.Substring($KitFull.Length).TrimStart('\') } |
  Where-Object { $_ -notmatch '^(state|logs|dist|node_modules|\.git)\\' -and $_ -notmatch '\.(log|bak)$' }
$pkgList = Get-ChildItem $PkgFull -Recurse -File -Force |
  ForEach-Object { $_.FullName.Substring($PkgFull.Length).TrimStart('\') }
$missing = @($relList | Where-Object { $pkgList -notcontains $_ })

Say ("对账：应当 {0} 个 / 实际 {1} 个" -f $relList.Count, $pkgList.Count)
if ($missing.Count -gt 0) {
  Say ("[×] 少打包 {0} 个文件，最常见原因就是 /XD 按名字误伤：" -f $missing.Count) 'Red'
  $missing | Select-Object -First 15 | ForEach-Object { Say ("    " + $_) 'Red' }
  throw '打包不完整，拒绝出包'
}

# 源码目录必须在（这是本次事故的直接检点）
$mustHave = @('src\state', 'src\cli', 'src\layers', 'src\host', 'src\probe', 'src\util', 'src\hud', 'src\report', 'src\score',
              'assets\hooks', 'assets\frames', 'assets\plugin', 'assets\bank', 'assets\armor.md',
              'assets\frames\eng.txt', 'assets\frames\fiction.txt', 'assets\frames\neutral.txt', 'assets\frames\home.txt',
              'assets\plugin\sidecars\agarmor_panel\package.json', 'profiles\hosts\2.43.1\profile.json',
              'profiles\hosts', 'bin', 'tests',
              'install.ps1', 'uninstall.ps1', 'verify.ps1', 'start-proxy.ps1', 'scripts\menu.ps1',
              'install.sh', 'uninstall.sh', 'start-proxy.sh', 'start.sh', 'MACOS.md',
              'install-linux.sh', 'uninstall-linux.sh', 'LINUX.md',
              '00-点我开始.cmd', '安装.cmd', '卸载.cmd', '验证.cmd', '修正代理.cmd',
              'install.cmd', 'install-zero-patch.cmd', 'uninstall.cmd', 'verify.cmd', 'start-proxy.cmd',
              'README.md', 'README_CN.md', 'README_EN.md', 'docs\USAGE_EN.md', 'agarmor.config.json')
foreach ($p in $mustHave) {
  if (-not (Test-Path (Join-Path $Stage "$Name\$p"))) { throw "关键路径缺失：$p" }
}
Say '关键路径：全部在位' 'Green'

# ── 2.5) .ps1 必须带 UTF-8 BOM ───────────────────────────
# Windows PowerShell 5.1 读无 BOM 的 UTF-8 会按 ANSI/GBK 解，中文变乱码并直接语法报错。
# 安装入口是 安装.cmd → powershell -File install.ps1，所以 install.ps1 一旦丢 BOM，
# 用户双击就是一片 ParserError（v3.1.1 实测踩到）。在打包阶段强制补回来并断言。
$ps1 = @(Get-ChildItem (Join-Path $Stage $Name) -Recurse -File -Filter *.ps1)
$fixedBom = 0
$utf8Bom = New-Object System.Text.UTF8Encoding($true)
foreach ($f in $ps1) {
  $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
  $hasBom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
  if (-not $hasBom) {
    $text = $null
    try {
      $strict = [System.Text.Encoding]::GetEncoding('utf-8', [System.Text.EncoderFallback]::ExceptionFallback, [System.Text.DecoderFallback]::ExceptionFallback)
      $text = $strict.GetString($bytes)
    } catch { $text = [System.Text.Encoding]::GetEncoding(936).GetString($bytes) }
    [System.IO.File]::WriteAllText($f.FullName, $text, $utf8Bom)
    $fixedBom++
  }
}
Say ("`.ps1 BOM 检查：{0} 个，补 BOM {1} 个" -f $ps1.Count, $fixedBom) 'Green'
foreach ($f in $ps1) {
  $b = [System.IO.File]::ReadAllBytes($f.FullName)
  if (-not ($b.Length -ge 3 -and $b[0] -eq 0xEF -and $b[1] -eq 0xBB -and $b[2] -eq 0xBF)) {
    throw ("`.ps1 仍然没有 BOM（双击安装会报语法错）：" + $f.Name)
  }
}

# ── 2.6) .sh 必须纯 LF 且无 BOM（macOS / Linux 防 bash\r 报错） ──
$shFiles = @(Get-ChildItem (Join-Path $Stage $Name) -Recurse -File -Filter *.sh)
foreach ($f in $shFiles) {
  $b = [System.IO.File]::ReadAllBytes($f.FullName)
  $hasBom = $b.Length -ge 3 -and $b[0] -eq 0xEF -and $b[1] -eq 0xBB -and $b[2] -eq 0xBF
  $hasCr = [Array]::IndexOf($b, [byte]13) -ge 0
  if ($hasBom -or $hasCr) {
    $txt = [System.Text.Encoding]::UTF8.GetString($(if ($hasBom) { $b[3..($b.Length - 1)] } else { $b })).Replace("`r`n", "`n").Replace("`r", "`n")
    [System.IO.File]::WriteAllText($f.FullName, $txt, (New-Object System.Text.UTF8Encoding($false)))
  }
}
Say ("`.sh LF/无BOM 检查：{0} 个通过" -f $shFiles.Count) 'Green'

# ── 3) 冒烟：从临时副本解析一遍模块 + 跑完整 selftest（不需要宿主在跑） ──
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $smoke = (& node (Join-Path $Stage "$Name\bin\agarmor.mjs") probe bank 2>&1 | Out-String)
  $smokeCode = $LASTEXITCODE
  $selfOut = (& node (Join-Path $Stage "$Name\bin\agarmor.mjs") selftest 2>&1 | Out-String)
  $selfCode = $LASTEXITCODE
  $ErrorActionPreference = $prev
  if ($smoke -match 'ERR_MODULE_NOT_FOUND|Cannot find module|Cannot find package' -or $selfOut -match 'ERR_MODULE_NOT_FOUND|Cannot find module|Cannot find package') {
    Say '[×] 冒烟失败：有模块解析不到（多半又是打包少目录）' 'Red'
    Say ($smoke.Trim() + "`n" + $selfOut.Trim()) 'Red'
    throw '拒绝出包'
  }
  if ($smokeCode -ne 0 -or $selfCode -ne 0) {
    Say ('[×] 冒烟失败：probe bank=' + $smokeCode + ' selftest=' + $selfCode) 'Red'
    Say ($smoke.Trim() + "`n" + $selfOut.Trim()) 'Red'
    throw '拒绝出包'
  }
  Say '冒烟：全部模块可解析（probe bank + selftest 通过）' 'Green'
} else {
  Say '[!] 没装 node，跳过冒烟（不影响出包）' 'Yellow'
}

# ── 4) 打 zip（保留 .sh 的 Unix +x 权限位，macOS 解压即用） ──
if (Test-Path $ZipPath) { Remove-Item $ZipPath -Force }
$py = Get-Command python -ErrorAction SilentlyContinue
if ($py) {
  $pyCode = @'
import os, sys, zipfile
stage, name, zip_path = sys.argv[1], sys.argv[2], sys.argv[3]
root = os.path.join(stage, name)
with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for dirpath, dirnames, filenames in os.walk(root):
        rel_dir = os.path.relpath(dirpath, stage).replace('\\', '/')
        if not filenames and not dirnames:
            zi = zipfile.ZipInfo(rel_dir + '/')
            zi.create_system = 3
            zi.external_attr = (0o40755 << 16) | 0x10
            zf.writestr(zi, '')
        for fn in filenames:
            full = os.path.join(dirpath, fn)
            arc = os.path.relpath(full, stage).replace('\\', '/')
            zi = zipfile.ZipInfo.from_file(full, arc)
            zi.create_system = 3
            mode = 0o100755 if (fn.endswith('.sh') or arc.endswith('/bin/agarmor.mjs')) else 0o100644
            zi.external_attr = (mode << 16)
            with open(full, 'rb') as f:
                zf.writestr(zi, f.read(), compress_type=zipfile.ZIP_DEFLATED)
'@
  $pyCode | & python - $Stage $Name $ZipPath
  if ($LASTEXITCODE -ne 0) { throw "python zipfile 打包失败 (exit $LASTEXITCODE)" }
} else {
  Compress-Archive -Path (Join-Path $Stage $Name) -DestinationPath $ZipPath -CompressionLevel Optimal
}
$mb = [math]::Round((Get-Item $ZipPath).Length / 1MB, 2)
Say ("[√] 出包：{0}（{1} MB，{2} 个文件）" -f $ZipPath, $mb, $pkgList.Count) 'Green'
Remove-Item $Stage -Recurse -Force -ErrorAction SilentlyContinue
