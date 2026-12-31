#!/usr/bin/env bash
# 无限N代-反重力 · 新手一键控制菜单（macOS / Linux）
set -u

KIT="$(cd "$(dirname "$0")" && pwd)"
CLI="$KIT/bin/agarmor.mjs"
OS="$(uname -s)"

port_of() {
  node -e "const fs=require('fs');try{const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8').replace(/^\uFEFF/,''));console.log(c?.divert?.port||50100)}catch{console.log(50100)}" "$KIT/agarmor.config.json" 2>/dev/null || echo 50100
}

frame_of() {
  node -e "const fs=require('fs');try{const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8').replace(/^\uFEFF/,''));console.log(c?.divert?.frame||'auto')}catch{console.log('auto')}" "$KIT/agarmor.config.json" 2>/dev/null || echo auto
}

if [ "${1:-}" = "--check" ]; then
  echo "MENU_CHECK_OK os=$OS port=$(port_of) frame=$(frame_of)"
  exit 0
fi

pause_menu() {
  echo ""
  read -r -p "按回车返回菜单..." _ || true
}

while true; do
  PORT="$(port_of)"
  FRAME="$(frame_of)"
  ALIVE="未运行"
  if command -v curl >/dev/null 2>&1 && curl -fsS --noproxy '*' "http://127.0.0.1:$PORT/__agarmor_alive" >/dev/null 2>&1; then
    ALIVE="运行中 (:$PORT)"
  fi

  echo "========================================================"
  echo "  无限N代 · 反重力一键控制面板 ($OS)"
  echo "  项目来源：O站 https://openorigin.link/"
  echo "========================================================"
  echo "  本地代理 : $ALIVE"
  echo "  当前帧   : ${FRAME}（推荐 auto）"
  echo "--------------------------------------------------------"
  echo "  [1] 一键安装 / 升级修复（全量 · 新手首选）"
  echo "  [2] 一键自检（status + verify + hud status）"
  echo "  [3] 打开实时遥测 HUD 网页看板"
  echo "  [4] 零修改宿主轻量安装（--native）"
  echo "  [5] 修复 / 拉起本地代理"
  echo "  [6] 一键完全卸载"
  echo "  [0] 退出"
  echo "--------------------------------------------------------"
  read -r -p "请输入数字并按回车 [1-6, 0]: " CHOICE || exit 0
  echo ""

  case "$CHOICE" in
    1)
      if [ "$OS" = "Darwin" ]; then bash "$KIT/install.sh"; else bash "$KIT/install-linux.sh"; fi
      pause_menu
      ;;
    2)
      node "$CLI" status || true
      echo ""
      node "$CLI" verify || true
      echo ""
      node "$CLI" hud status || true
      pause_menu
      ;;
    3)
      if [ "$ALIVE" = "未运行" ]; then
        echo "[!] 本地代理尚未运行，先尝试拉起..."
        node "$CLI" divert start || true
      fi
      URL="http://127.0.0.1:$PORT/__agarmor_hud"
      echo "[*] HUD 地址：$URL"
      if [ "$OS" = "Darwin" ]; then open "$URL" >/dev/null 2>&1 || true
      elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1 || true
      fi
      pause_menu
      ;;
    4)
      node "$CLI" install --native --apply
      node "$CLI" verify --native
      pause_menu
      ;;
    5)
      if [ "$ALIVE" != "未运行" ]; then
        node "$CLI" divert stop || true
      fi
      node "$CLI" divert start
      node "$CLI" hud status || true
      pause_menu
      ;;
    6)
      if [ "$OS" = "Darwin" ]; then bash "$KIT/uninstall.sh"; else bash "$KIT/uninstall-linux.sh"; fi
      pause_menu
      ;;
    0)
      exit 0
      ;;
    *)
      echo "[!] 请输入 0 到 6 之间的数字。"
      ;;
  esac
done
