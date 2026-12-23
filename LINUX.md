# Linux 支持说明（agy CLI + Linux 桌面端）

对应 Issue #18（Linux 下 `agy` CLI 与桌面端支持）。本移植不改动任何 Windows / macOS 既有行为，仅补齐 `process.platform === 'linux'` 分支与 Linux 一键安装/卸载脚本。

## 快速安装 / 卸载

### A. 无头 Linux 服务器 / 仅用 `agy` CLI（推荐）

```bash
chmod +x install-linux.sh uninstall-linux.sh
./install-linux.sh --cli-only
source ~/.bashrc   # 或 source ~/.zshrc
agy -p "自检"
```

安装流程：
1. 安装 L0 基线、L1 规则、L2 钩子、L6 `agy` CLI（自动发现 `~/.local/bin/agy.real`、`~/.gemini/bin/agy` 等 ELF 二进制，打等长判官补丁，落盘前跑 `--version` 活体自检，并往 shell rc 写入 `CLOUD_CODE_URL` / `GOOGLE_GEMINI_BASE_URL` / `AGY_CLI_DISABLE_AUTO_UPDATE=1`）。
2. 自动优先注册 `systemd --user` 常驻服务（`~/.config/systemd/user/agarmor-divert.service`）；在 Docker 容器或 WSL 无 systemd 环境下自动降级为后台 `nohup` 进程（PID 记录于 `state/linux-divert.pid`）。
3. 通过 `http://127.0.0.1:<port>/__agarmor_alive` 探活确认代理就绪。

### B. Linux 桌面端 Antigravity

```bash
./install-linux.sh                        # 自动探测 /opt/Antigravity、/usr/share/antigravity 等常见路径
./install-linux.sh --app=/path/to/app     # 自定义解压或 AppImage 目录
```

卸载：

```bash
./uninstall-linux.sh
```

## 平台层改动清单

| 文件 | 改动 |
|---|---|
| `src/util/platform.mjs` | 新增 `IS_LINUX` 与 `IS_POSIX` 常量 |
| `src/util/paths.mjs` | 增加 Linux 常见宿主目录、ELF 路径 `resources/bin/language_server` 与 `detectHost` 检测 |
| `src/util/hostfind.mjs` | 增加 Linux `pgrep` + `/proc/<pid>/exe` 进程回溯与常见安装目录探测 |
| `src/layers/egress.mjs` | Linux 不再落入 Windows `reg.exe`，改为按 `HTTPS_PROXY`/`HTTP_PROXY`/`ALL_PROXY` → GNOME `gsettings` → 直连优雅降级 |
| `src/cli/app.mjs` | Linux 宿主可执行文件解析为 `antigravity` / `Antigravity` 而非 `.exe` |
| `src/probe/alive.mjs` / `src/util/launch.mjs` / `src/cli/divert.mjs` / `src/layers/update.mjs` | 补齐 Linux `ss -ltnp` / `lsof` / `pgrep` / `pkill` / `spawn` 与 `chmod` / `/etc/hosts` 完整原生支持 |
| `install-linux.sh` / `uninstall-linux.sh` / `.gitattributes` | 新增支持 `--cli-only` 与桌面端的 Linux 一键装卸脚本（`systemd --user` + `nohup` 双模式），并通过 `.gitattributes` 锁定 `*.sh` 为纯 LF |
