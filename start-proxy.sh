#!/usr/bin/env bash
# 无限N代-反重力 · 静默确保代理在跑（start-proxy.ps1 的等价物；macOS 上正常由 launchd 托管，这个只是手动兜底）
set -u

KIT="$(cd "$(dirname "$0")" && pwd)"
CLI="$KIT/bin/agarmor.mjs"

NODE_BIN="$(command -v node || true)"
[ -n "$NODE_BIN" ] && [ -f "$CLI" ] || exit 0

PORT=50100
if [ -f "$KIT/agarmor.config.json" ]; then
  P="$(sed -n 's/.*"port"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$KIT/agarmor.config.json" | head -n 1)"
  [ -n "$P" ] && PORT="$P"
fi

# 优先用 curl 极速探活（<10ms，避免每次开 Termux/shell 终端都冷启动一次 Node 进程）
if command -v curl >/dev/null 2>&1; then
  if [ "$(curl -fsS --noproxy '*' --max-time 1 "http://127.0.0.1:$PORT/__agarmor_alive" 2>/dev/null || true)" = "ok" ]; then
    exit 0
  fi
else
  ST="$("$NODE_BIN" "$CLI" divert status --json 2>/dev/null || true)"
  case "$ST" in
    *'"listening": true'*|*'"listening":true'*) exit 0 ;;
  esac
fi

mkdir -p "$KIT/logs"
echo "$(date '+%Y-%m-%dT%H:%M:%S') 代理未在跑，重新拉起" >>"$KIT/logs/autostart.log"
"$NODE_BIN" "$CLI" divert start --watchdog >>"$KIT/logs/autostart.log" 2>&1
