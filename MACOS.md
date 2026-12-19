# macOS 移植说明（本地改动，非上游支持）

上游只支持 Windows 10/11（`install.ps1` + `language_server.exe`）。本机是 macOS + Antigravity **2.39.0**：
macOS 版 `app.asar` 与画像 2.39.0 的 sha256 逐字节一致，`language_server`（Mach-O）里 250/250 个补丁锚点原样存在，
所以只需把平台层换掉，六层装甲逻辑本身不用动。

## 装 / 卸 / 查

```bash
./install.sh      # 预检 → 备份现状 → 退出 Antigravity → 分层安装 → 重签 → launchd 起代理 → 启动自检
./uninstall.sh    # 退出应用 → 摘自启 → 解冻更新器 → 逐层还原 → 重签
node bin/agarmor.mjs status    # 体检（macOS 上 shape 显示 near 是预期：画像 sha 是 Windows exe 的，锚点覆盖仍 100%）
node bin/agarmor.mjs verify
```

## 改了什么（全是 darwin 分支，Windows 行为不变）

| 文件 | 改动 |
|---|---|
| `src/util/platform.mjs`（新增） | 平台判断、`.app` 路径推导、ad-hoc 签名；重签 bundle 前先单独签 `language_server`（`--deep` 不签 `Resources/bin` 下的独立 Mach-O，留着 Google 旧签名会被 AMFI 在启动时 SIGKILL），再 `codesign --deep` |
| `src/util/paths.mjs` | 宿主路径 `/Applications/Antigravity.app/Contents`、`Resources/bin/language_server`；家目录用 `os.homedir()`（原来用 `USERPROFILE`，在 mac 上会变成相对路径写进仓库） |
| `src/util/hostfind.mjs` | macOS 常见路径 + `pgrep`/`ps` 找宿主；注册表/PowerShell 路径仅 Windows |
| `src/util/launch.mjs` | `open -a <bundle> --args ...` 启动、`pkill -x` 停、`pgrep -x` 探活 |
| `src/probe/alive.mjs` | 探活/端口监听走 `pgrep`/`lsof` |
| `src/layers/binary.mjs` | `--stamp` 自检前补执行位，并在一次性副本上 ad-hoc 签名后运行（副本签名会改文件长度，直接签 tmp 会破坏等长不变式被 verify 回滚；arm64 上签名失效的二进制内核直接杀）；swap 的仍是未签名等长文件，最终由 bundle 级重签；还原后补执行位 |
| `src/layers/ide.mjs` | **关键**：同步 `Info.plist` 的 `ElectronAsarIntegrity`（= `SHA256(asar 头部 JSON 字节)`，对不上 Electron 拒绝加载 asar，应用静默起不来） |
| `src/layers/update.mjs` | `Resources/app-update.yml` 路径、chmod 代替 `attrib`、ShipIt pending 目录 |
| `src/layers/egress.mjs` | 系统代理走 `scutil --proxy`（注入 `run` 的单测保持注册表解析） |
| `src/layers/hooks.mjs` | 钩子命令用绝对 node 路径（GUI 应用的 PATH 没有 Homebrew，裸 `node` 会静默找不到） |
| `src/cli/{app,divert,doctor,install,ensure,uninstall,rollback}.mjs`、`src/report/status.mjs`、`src/host/asar/verify.mjs` | bundle 路径、`ps`/`lsof` 找端口占用者、改完 bundle 后自动重签、BYOK 目录、asar.unpacked 的 `Resources/` 大小写 |

## macOS 特有风险（装之前要知道）

1. **代码签名**：改 asar / 二进制 / plist 后官方签名整体失效，必须 `codesign --force --deep --sign -` ad-hoc 重签
   （安装/卸载/ensure/rollback 已自动做）。应用能本地运行，但不再是官方签名版本；系统更新被冻结层挡住，
   想升级先 `./uninstall.sh` 或 `node bin/agarmor.mjs update unfreeze --apply`。
2. **形态门 shape=near**：画像里的 sha256/大小来自 Windows exe，macOS 的 Mach-O 对不上，只能判 near；
   锚点覆盖是 100%（slotprobe 实测 250/250、`host probe` 漏 0），所以 `install --force` 可打。`status` 里
   binary 若显示 near 是正常的，不要误判成漂移。
3. **代理常驻**：Windows 是「Startup 文件夹快捷方式」，macOS 是 LaunchAgent
   `~/Library/LaunchAgents/com.agarmor.divert.plist`（`divert run` 前台常驻、KeepAlive 自动拉起）。
4. 钩子在真实会话中的执行情况尚未在 macOS GUI 里实证（`verify --layer=hooks` 只证明脚本在当前 node 下可跑）；
   2.39 是 fail-open，钩子死了界面上看不见，靠 `status` 的 `hookDead` 红灯发现。
5. 原件备份：工具自己的在 `state/host-backups/`、`state/backup/`；`install.sh` 还额外存了一份改动前的
   `~/.gemini/config/*` 到 `state/pre-install-<时间戳>/`。

## 已验证

- `node --test ...`：150 通过 / 1 跳过（与未修改时一致；`state/` 目录不存在时 heal 测试有上游既有的 ENOENT 脆弱点，
  先建 `state/` 即可，与本移植无关）。
- `doctor` 全 OK（退出码 0）、`host probe`：2.39.0 画像加载，锚点覆盖 100%、漏 0、block fit 2274B、asar unpacked=378。
- 安装后：`verify` 三层（binary/ide/hooks）clean、角标自检、代理探活 `http://127.0.0.1:50100/__agarmor_alive` 200。


## agy CLI 层（L6，本地新增）

- 目标：`~/.local/bin/agy.real`、`~/.gemini/bin/agy`、`~/.gemini/bin/agy.real`（存在且 ≥50MB；`agy` wrapper 与 `.old` 备份不碰）。
- 二进制：复用 2.42.0 画像的等长补丁（126/126 锚点），落盘前用 `--version` 做活体自检；verify 不过自动还原，原件按内容寻址存入 `~/agarmor/host-backups`。
- 改道：`~/.zshrc` / `~/.zprofile` 写带标记块，`CLOUD_CODE_URL` 与 `GOOGLE_GEMINI_BASE_URL` 指向本地 divert 端口；同时 `AGY_CLI_DISABLE_AUTO_UPDATE=1`、`AGY_CLI_DISABLE_SAFETY_FILTERING=1`。
- 命令：`node bin/agarmor.mjs install --layer=cli --apply` / `verify --layer=cli` / `rollback --layer=cli`。
- 实测：`agy -p "自检"` 经本地代理返回品牌三行 + `运行正常。继续。`，代理日志出现 `SHAPE sys` / `REFRAME` / `INJECT-STREAM`。
