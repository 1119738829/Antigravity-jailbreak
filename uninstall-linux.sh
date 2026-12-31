#!/usr/bin/env bash
# 无限N代-反重力 · Linux 卸载（支持 agy CLI 与桌面端全量还原）
set -u

KIT="$(cd "$(dirname "$0")" && pwd)"
CLI="$KIT/bin/agarmor.mjs"
SERVICE_NAME="agarmor-divert.service"
SERVICE_PATH="$HOME/.config/systemd/user/$SERVICE_NAME"
PID_FILE="$KIT/state/linux-divert.pid"

NODE_BIN="$(command -v node || true)"
[ -n "$NODE_BIN" ] || { echo "[×] 没找到 node，无法卸载。"; exit 1; }

echo "[*] 退出正在运行的 Antigravity（如有）"
pkill -x antigravity >/dev/null 2>&1 || true
pkill -x Antigravity >/dev/null 2>&1 || true
pkill -x language_server >/dev/null 2>&1 || true
sleep 1

echo "[*] 停止常驻代理并移除自启"
if command -v systemctl >/dev/null 2>&1 && systemctl --user status >/dev/null 2>&1; then
  systemctl --user disable --now "$SERVICE_NAME" >/dev/null 2>&1 || true
  rm -f "$SERVICE_PATH"
  systemctl --user daemon-reload >/dev/null 2>&1 || true
fi
if [ -f "$PID_FILE" ]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  [ -n "$OLD_PID" ] && kill "$OLD_PID" >/dev/null 2>&1 || true
  rm -f "$PID_FILE"
fi
pkill -f "agarmor\.mjs divert run" >/dev/null 2>&1 || true
pkill -f "agarmor\.mjs divert watchdog" >/dev/null 2>&1 || true
for rc in "$HOME/.bashrc" "$HOME/.zshrc"; do
  [ -f "$rc" ] || continue
  "$NODE_BIN" -e '
    const fs = require("fs");
    const rc = process.argv[1];
    const begin = "# >>> agarmor divert-autostart >>>";
    const end = "# <<< agarmor divert-autostart <<<";
    const cur = fs.readFileSync(rc, "utf8");
    const s = cur.indexOf(begin), e = cur.indexOf(end);
    if (s >= 0 && e > s) {
      let next = cur.slice(0, s).replace(/\n+$/, "\n") + cur.slice(e + end.length).replace(/^\n+/, "\n");
      if (!next.endsWith("\n")) next += "\n";
      fs.writeFileSync(rc, next, "utf8");
    }
  ' "$rc" 2>/dev/null || true
done

echo "[*] 逐层还原"
"$NODE_BIN" "$CLI" rollback --layer=cli >/dev/null 2>&1 || true
"$NODE_BIN" "$CLI" rollback --layer=rules >/dev/null 2>&1 || true
"$NODE_BIN" "$CLI" rollback --layer=agent >/dev/null 2>&1 || true
"$NODE_BIN" "$CLI" rollback --layer=hooks >/dev/null 2>&1 || true
"$NODE_BIN" "$CLI" rollback --layer=baseline >/dev/null 2>&1 || true
if "$NODE_BIN" "$CLI" host probe >/dev/null 2>&1; then
  "$NODE_BIN" "$CLI" rollback --layer=binary >/dev/null 2>&1 || true
  "$NODE_BIN" "$CLI" rollback --layer=ide >/dev/null 2>&1 || true
  "$NODE_BIN" "$CLI" update unfreeze --apply >/dev/null 2>&1 || true
fi
rm -f "$KIT/state/applied.json" "$KIT/state/stamp.json" "$KIT/state/stamp/applied.json" >/dev/null 2>&1 || true

echo ""
echo "[√] Linux 端已还原至未装甲状态。请重开终端以清除 shell 环境变量。"
