#!/bin/bash
# 题库 · TeacherDB 启动器
# 双击「题库.app」即可启动服务并自动打开浏览器

APP_DIR="${JIANTI_APP_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
WEB_PORT=3050
URL="http://localhost:$WEB_PORT"
LOG="$APP_DIR/.runtime/app-launcher.log"

mkdir -p "$APP_DIR/.runtime"
cd "$APP_DIR" || exit 1

notify() {
  osascript -e "display notification \"$1\" with title \"题库\"" 2>/dev/null
}

fail() {
  osascript -e "display dialog \"$1\" buttons {\"好\"} default button 1 with title \"题库\" with icon caution" 2>/dev/null
  exit 1
}

# --- 已有服务在跑：直接打开 ---
if lsof -nP -iTCP:$WEB_PORT -sTCP:LISTEN >/dev/null 2>&1; then
  open "$URL"
  notify "服务已在运行，已打开浏览器"
  exit 0
fi

# --- 检查 Node ---
if ! command -v node >/dev/null 2>&1; then
  fail "未找到 Node.js。请先安装 Node.js 22（https://nodejs.org），然后重新打开。"
fi

NODE_MAJOR=$(node -v | sed 's/v//' | cut -d. -f1)
if [ "$NODE_MAJOR" -lt 22 ]; then
  fail "需要 Node.js 22 或更高版本，当前为 $(node -v)。"
fi

notify "正在启动，请稍候…"

# --- 首次运行装依赖 ---
if [ ! -d "$APP_DIR/node_modules" ]; then
  npm install --registry=https://registry.npmmirror.com --no-audit --no-fund >> "$LOG" 2>&1
  if [ $? -ne 0 ]; then
    fail "依赖安装失败，请检查网络后重试。日志：$LOG"
  fi
fi

# --- 后台启动服务 ---
nohup npm run local >> "$LOG" 2>&1 &
LAUNCHER_PID=$!

# --- 等待就绪（最多 180 秒）---
READY=0
for i in $(seq 1 180); do
  if curl -s -o /dev/null --max-time 2 "$URL/api/health" 2>/dev/null; then
    READY=1
    break
  fi
  if ! kill -0 $LAUNCHER_PID 2>/dev/null; then
    break
  fi
  sleep 1
done

if [ "$READY" -ne 1 ]; then
  fail "启动失败。请查看日志：$LOG"
fi

open "$URL"
notify "题库已启动，浏览器已打开"
