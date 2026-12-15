#!/bin/bash
# 拣题 TeacherDB - macOS 一键启动器（双击运行）

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR" || exit 1

WEB_PORT=3050
URL="http://localhost:$WEB_PORT"

clear
echo "========================================"
echo "   拣题 · TeacherDB 智能题库"
echo "========================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未找到 Node.js 22，请先安装：https://nodejs.org"
  echo ""
  read -r -p "按回车键退出..."
  exit 1
fi

NODE_VER=$(node -v | sed 's/v//')
NODE_MAJOR=${NODE_VER%%.*}
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "[错误] 需要 Node.js 22 以上，当前为 v$NODE_VER"
  read -r -p "按回车键退出..."
  exit 1
fi
echo "[OK] Node.js v$NODE_VER"

if [ ! -d "$APP_DIR/node_modules" ]; then
  echo ""
  echo "[设置] 首次运行，正在安装依赖..."
  npm install --registry=https://registry.npmmirror.com --no-audit --no-fund
  if [ $? -ne 0 ]; then
    echo "[错误] 依赖安装失败，请检查网络"
    read -r -p "按回车键退出..."
    exit 1
  fi
fi

if lsof -nP -iTCP:$WEB_PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "[提示] 服务已在运行，直接打开浏览器"
  open "$URL"
  echo ""
  echo "题库地址：$URL"
  echo "停止服务：lsof -ti:$WEB_PORT | xargs kill"
  exit 0
fi

mkdir -p "$APP_DIR/.runtime"
echo ""
echo "[启动] 正在启动题库服务，首次启动约需 1 分钟..."
npm run local > "$APP_DIR/.runtime/launcher.log" 2>&1 &
LAUNCHER_PID=$!

printf "[等待] 服务就绪中"
READY=0
for i in $(seq 1 180); do
  if curl -s -o /dev/null --max-time 2 "$URL/api/health" 2>/dev/null; then
    READY=1
    break
  fi
  if ! kill -0 $LAUNCHER_PID 2>/dev/null; then
    break
  fi
  printf "."
  sleep 1
done
echo ""

if [ "$READY" -ne 1 ]; then
  echo ""
  echo "[错误] 启动失败，日志如下："
  echo "----------------------------------------"
  tail -30 "$APP_DIR/.runtime/launcher.log" 2>/dev/null
  echo "----------------------------------------"
  read -r -p "按回车键退出..."
  exit 1
fi

echo "[OK] 服务已就绪"
open "$URL"

echo ""
echo "========================================"
echo "  题库已启动：$URL"
echo ""
echo "  · 浏览器已自动打开"
echo "  · 关闭本窗口 = 停止服务"
echo "  · 数据目录：$APP_DIR/data"
echo "========================================"
echo ""

trap 'echo ""; echo "[停止] 正在关闭服务..."; lsof -ti:$WEB_PORT | xargs kill -9 2>/dev/null; exit 0' INT TERM EXIT
wait $LAUNCHER_PID
