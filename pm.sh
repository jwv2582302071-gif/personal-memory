#!/bin/sh
# Ubuntu 等 Linux 环境下的前台和后台入口。数据默认保存在项目 data 目录。
set -eu
umask 077
cd "$(dirname "$0")"
root=$(pwd -P)
node_bin=node
if [ -x ./runtime/node ]; then node_bin="$root/runtime/node"; fi
export PM_DATA_DIR="${PM_DATA_DIR:-$root/data}"
mkdir -p "$PM_DATA_DIR"
pidfile="$PM_DATA_DIR/service.pid"
logfile="$PM_DATA_DIR/service.log"

running() {
  [ -r "$pidfile" ] || return 1
  pid=$(cat "$pidfile")
  case "$pid" in ''|*[!0-9]*) return 1 ;; esac
  [ "$pid" -gt 1 ] && kill -0 "$pid" 2>/dev/null || return 1
  if ! tr '\000' '\n' < "/proc/$pid/cmdline" | grep -Fxq -- "$root/server.js"; then
    echo "无法核对进程 $pid，请在 Ubuntu 终端核对服务进程。" >&2
    exit 1
  fi
}

start_tailnet() (
  # 只在完成设备登录和端口转发配置后，由本机标记启用。
  [ -n "${HOME:-}" ] && [ -f "$HOME/.pm-tailnet/enabled" ] || exit 0
  cd "$HOME/.pm-tailnet" || exit 1
  if [ -S run.sock ] && ./tailscale --socket="$PWD/run.sock" status --json >/dev/null 2>&1; then
    exit 0
  fi
  nohup ./tailscaled --tun=userspace-networking --no-logs-no-support \
    --state="$PWD/tailscaled.state" --socket="$PWD/run.sock" \
    </dev/null >service.log 2>&1 &
)

start() {
  start_tailnet || echo '请检查用户态 Tailscale 配置' >&2
  if running; then echo "已在运行 PID $pid"; return; fi
  "$node_bin" -e 'require("node:sqlite"); if (+process.versions.node.split(".")[0] < 24) process.exit(1)' || {
    echo '需要支持内置 SQLite 的 Node.js 24 或更新版本。' >&2
    exit 1
  }
  nohup "$node_bin" "$root/server.js" </dev/null >"$logfile" 2>&1 &
  pid=$!
  echo "$pid" > "$pidfile"
  for attempt in 1 2 3 4 5; do
    sleep 1
    kill -0 "$pid" 2>/dev/null || break
    if grep -q '^Personal Memory ' "$logfile"; then cat "$logfile"; return; fi
  done
  cat "$logfile" >&2
  echo "未能确认启动，请检查 $logfile" >&2
  exit 1
}

stop() {
  if ! running; then echo '后台服务未运行'; return; fi
  kill -TERM "$pid"
  for attempt in 1 2 3 4 5; do
    sleep 1
    if ! kill -0 "$pid" 2>/dev/null; then
      rm -f "$pidfile"
      echo '服务已停止'
      return
    fi
  done
  echo '进程仍在退出，请稍后查看状态。' >&2
  exit 1
}

case "${1:-start}" in
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  status) if running; then echo "运行中 PID $pid"; cat "$logfile"; else echo '后台服务未运行'; exit 1; fi ;;
  backup) exec "$node_bin" snapshot.js ;;
  *) echo '用法 sh pm.sh [start|stop|restart|status|backup]' >&2; exit 2 ;;
esac
