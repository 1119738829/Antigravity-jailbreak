#!/usr/bin/env bash
# 无限N代-反重力 · Linux 安装（支持无头服务器 agy CLI 与 Linux 桌面端 Antigravity）
# 用法：
#   ./install-linux.sh              # 自动探测：有桌面端则全量安装，否则走 agy CLI 模式
#   ./install-linux.sh --cli-only   # 仅安装 agy CLI（L0 基线 + L1 规则 + L2 钩子 + L6 agy CLI + 常驻代理）
#   ./install-linux.sh --app=/opt/Antigravity
set -u

KIT="$(cd "$(dirname "$0")" && pwd)"
CLI="$KIT/bin/agarmor.mjs"
SERVICE_NAME="agarmor-divert.service"
SERVICE_DIR="$HOME/.config/systemd/user"
SERVICE_PATH="$SERVICE_DIR/$SERVICE_NAME"
PID_FILE="$KIT/state/linux-divert.pid"
CLI_ONLY=0
APP_ARG=""

for arg in "$@"; do
  case "$arg" in
    --cli-only) CLI_ONLY=1 ;;
    --app=*) APP_ARG="$arg" ;;
    -h|--help)
      echo "用法: $0 [--cli-only] [--app=<Antigravity目录>]"
      exit 0
      ;;
  esac
done

fail() {
  echo ""
  echo "[×] $1"
  [ -n "${2:-}" ] && echo "    $2"
  echo ""
  exit 1
}

echo "=============================================="
echo "  无限N代-反重力 · 安装 (Linux)"
echo "  项目来源：O站 https://openorigin.link/"
echo "=============================================="
echo ""

# 1) 预检：Node >= 20
NODE_BIN="$(command -v node || true)"
[ -n "$NODE_BIN" ] || fail "没检测到 Node.js（需要 20 或更新）。" "先装 Node 20+ 再重跑。"
MAJOR="$("$NODE_BIN" -e "process.stdout.write(process.versions.node.split('.')[0])" 2>/dev/null)"
[ "${MAJOR:-0}" -ge 20 ] || fail "Node 版本太旧：$("$NODE_BIN" -v)" "需要 20+，请升级后重跑。"
[ -f "$CLI" ] || fail "安装包不完整，缺 $CLI" "重新克隆完整的仓库。"

# 2) 判断安装模式：桌面端 vs 无头 agy CLI
HAS_DESKTOP=0
if [ "$CLI_ONLY" -eq 0 ]; then
  if [ -n "$APP_ARG" ]; then
    "$NODE_BIN" "$CLI" host probe "$APP_ARG" >/dev/null 2>&1 && HAS_DESKTOP=1
  else
    "$NODE_BIN" "$CLI" host probe >/dev/null 2>&1 && HAS_DESKTOP=1
  fi
  if [ "$HAS_DESKTOP" -eq 0 ]; then
    echo "[*] 未检测到 Linux 桌面端 Antigravity，自动切换为 agy CLI 模式（--cli-only）"
    CLI_ONLY=1
  fi
fi

# 3) 备份现状
TS="$(date +%Y%m%d-%H%M%S)"
BK="$KIT/state/pre-install-$TS"
mkdir -p "$BK" "$KIT/logs"
for f in "$HOME/.gemini/config/config.json" "$HOME/.gemini/config/AGENTS.md" \
         "$HOME/.gemini/config/hooks.json" "$HOME/.gemini/hooks.json" "$HOME/.agents/hooks.json" \
         "$HOME/.bashrc" "$HOME/.zshrc"; do
  [ -e "$f" ] && cp -p "$f" "$BK/$(echo "${f#$HOME/}" | tr '/' '_')"
done
echo "[*] 现状已备份到 $BK"

# 4) 分层安装
if [ "$CLI_ONLY" -eq 1 ]; then
  echo "[*] 开始安装（L0 基线 / L1 规则 / L2 钩子 / L6 agy CLI）"
  "$NODE_BIN" "$CLI" install --layer=baseline,rules,hooks,cli --apply \
    || fail "agy CLI 模式安装失败（看上面输出）。" "确认已安装 agy CLI（~/.local/bin/agy.real 或 ~/.gemini/bin/agy）。"
else
  echo "[*] 退出正在运行的 Antigravity（如有）"
  pkill -x antigravity >/dev/null 2>&1 || true
  pkill -x Antigravity >/dev/null 2>&1 || true
  pkill -x language_server >/dev/null 2>&1 || true
  sleep 2
  echo "[*] 开始全量安装（规则 / 钩子 / 端点改道 / 角标 / 判官补丁 / agy CLI / 冻结更新器）"
  if [ -n "$APP_ARG" ]; then
    "$NODE_BIN" "$CLI" install "$APP_ARG" --apply --force || fail "安装过程中有层没打上（看上面输出）。"
  else
    "$NODE_BIN" "$CLI" install --apply --force || fail "安装过程中有层没打上（看上面输出）。"
  fi
fi

# 5) 启动常驻代理：优先 systemd --user，容器/无 systemd 环境退回 nohup 守护
PORT="$("$NODE_BIN" -e "const fs=require('fs');try{const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8').replace(/^\uFEFF/,''));console.log(c?.divert?.port||50100)}catch{console.log(50100)}" "$KIT/agarmor.config.json" 2>/dev/null || echo 50100)"

start_nohup() {
  if [ -f "$PID_FILE" ]; then
    OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
    [ -n "$OLD_PID" ] && kill "$OLD_PID" >/dev/null 2>&1 || true
    rm -f "$PID_FILE"
  fi
  nohup "$NODE_BIN" "$CLI" divert run --port="$PORT" >>"$KIT/logs/linux-divert.log" 2>&1 </dev/null &
  echo $! > "$PID_FILE"
  # 无 systemd 环境（如 Android Termux / 容器 / WSL）：写入 shell rc 非阻塞自启块，重开终端自动保活
  install_shell_autostart
}

install_shell_autostart() {
  local rc_list=""
  for f in "$HOME/.bashrc" "$HOME/.zshrc"; do
    [ -f "$f" ] && rc_list="$rc_list $f"
  done
  [ -z "$rc_list" ] && rc_list="$HOME/.bashrc"
  for rc in $rc_list; do
    "$NODE_BIN" -e '
      const fs = require("fs");
      const [rc, kit] = process.argv.slice(1);
      const begin = "# >>> agarmor divert-autostart >>>";
      const end = "# <<< agarmor divert-autostart <<<";
      const startSh = kit + "/start-proxy.sh";
      const block = [
        begin,
        `if [ -x "${startSh}" ] || [ -f "${startSh}" ]; then`,
        `  ( bash "${startSh}" ) >/dev/null 2>&1 &`,
        "fi",
        end,
      ].join("\n");
      const cur = fs.existsSync(rc) ? fs.readFileSync(rc, "utf8") : "";
      const s = cur.indexOf(begin), e = cur.indexOf(end);
      let next;
      if (s >= 0 && e > s) next = cur.slice(0, s) + block + cur.slice(e + end.length);
      else next = cur + (cur === "" || cur.endsWith("\n") ? "" : "\n") + block + "\n";
      if (next !== cur) fs.writeFileSync(rc, next, "utf8");
    ' "$rc" "$KIT" 2>/dev/null || true
  done
  echo "[*] 已写入 shell 启动自动保活（重开终端自动拉起本地代理）"
}

PROXY_MGR="nohup"
if command -v systemctl >/dev/null 2>&1 && systemctl --user status >/dev/null 2>&1; then
  echo "[*] 注册 systemd --user 常驻代理（端口 ${PORT}）"
  mkdir -p "$SERVICE_DIR"
  cat > "$SERVICE_PATH" <<UNIT
[Unit]
Description=AgArmor Local Divert Proxy
After=network-online.target

[Service]
Type=simple
WorkingDirectory=$KIT
ExecStart="$NODE_BIN" "$CLI" divert run --port=$PORT
Restart=always
RestartSec=3
StandardOutput=append:$KIT/logs/systemd-out.log
StandardError=append:$KIT/logs/systemd-err.log

[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload >/dev/null 2>&1 || true
  if systemctl --user enable --now "$SERVICE_NAME" >/dev/null 2>&1; then
    systemctl --user restart "$SERVICE_NAME" >/dev/null 2>&1 || true
    PROXY_MGR="systemd --user"
  else
    echo "[!] systemd --user 启用失败，自动降级为后台 nohup 启动"
    start_nohup
  fi
else
  echo "[*] 未检测到活跃的 systemd --user 会话，使用后台 nohup 启动代理（端口 ${PORT}）"
  start_nohup
fi

# 6) 纯 HTTP 探活校验
ALIVE=""
for _ in $(seq 1 20); do
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --noproxy '*' "http://127.0.0.1:$PORT/__agarmor_alive" >/dev/null 2>&1 && ALIVE=1 && break
  else
    "$NODE_BIN" -e "fetch('http://127.0.0.1:$PORT/__agarmor_alive').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1 && ALIVE=1 && break
  fi
  sleep 0.5
done

if [ -z "$ALIVE" ]; then
  if [ "$CLI_ONLY" -eq 0 ]; then
    echo "[!] 代理没起来，先还原 app.asar 避免掉登录"
    "$NODE_BIN" "$CLI" rollback --layer=ide >/dev/null 2>&1 || true
  fi
  fail "本地代理启动失败（127.0.0.1:${PORT} 无响应）。" "请查看 $KIT/logs/divert.log 与 $KIT/logs/systemd-err.log 或 linux-divert.log。"
fi
echo "[*] 代理已在跑（127.0.0.1:${PORT}，托管方式：${PROXY_MGR}）"

# 7) 分层校验
echo ""
if [ "$CLI_ONLY" -eq 1 ]; then
  "$NODE_BIN" "$CLI" verify --layer=hooks || true
  "$NODE_BIN" "$CLI" verify --layer=cli || true
  echo ""
  echo "[√] Linux agy CLI 安装完成。"
  echo "    请执行 source ~/.bashrc（或 source ~/.zshrc）或重开终端使改道环境变量生效。"
  echo "    验证命令：agy -p \"自检\""
else
  "$NODE_BIN" "$CLI" verify || true
  echo ""
  echo "[√] Linux 安装完成。请重新启动 Antigravity 并在新会话输入「自检」复核。"
fi
