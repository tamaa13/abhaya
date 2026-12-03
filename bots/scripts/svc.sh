#!/usr/bin/env bash
# Devnet services (keeper, mm, vol, twins health logger) under a dedicated tmux session, each in
# a restart loop (scripts/svc-run.sh), so they keep running when the shell or agent that started
# them goes away. Works on macOS and Linux (needs bash, tmux, node).
#
#   scripts/svc.sh start            start every service not already running
#   scripts/svc.sh stop             stop all (graceful SIGINT, then the session is closed)
#   scripts/svc.sh restart [svc]    restart one service (or all)
#   scripts/svc.sh status           per service: up/down, uptime, restarts, last tx and its age; keeper SOL
#   scripts/svc.sh logs <svc>       follow one service's log
#   scripts/svc.sh attach           attach to the tmux session (detach: Ctrl-b d)
#
# Only the session named exactly "abhaya-svc" is ever touched.
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
SESSION=abhaya-svc
T="=$SESSION" # exact-match target (no prefix matching onto other sessions)
SERVICES=(keeper mm vol watchdog) # 'health' (liquidation-run-1 twins logger) retired 3 Dec 21:3xZ: run finished, twins flat; still runnable: svc.sh start health
logs=${SVC_LOG_DIR:-$here/logs}
command -v tmux >/dev/null || { echo "tmux not found" >&2; exit 1; }
command -v node >/dev/null || { echo "node not found" >&2; exit 1; }

has_session() { tmux has-session -t "$T" 2>/dev/null; }
has_window() { tmux list-windows -t "$T" -F '#{window_name}' 2>/dev/null | grep -qx "$1"; }

start_one() {
  local svc=$1
  if has_session && has_window "$svc"; then echo "$svc: already running"; return; fi
  rm -f "$logs/$svc.stop"
  if has_session; then
    tmux new-window -d -t "$T" -n "$svc" -c "$here" -e "PATH=$PATH" "scripts/svc-run.sh $svc"
  else
    tmux new-session -d -s "$SESSION" -n "$svc" -c "$here" -e "PATH=$PATH" "scripts/svc-run.sh $svc"
  fi
  echo "$svc: started"
}

stop_all() {
  has_session || { echo "not running"; return; }
  mkdir -p "$logs"
  for s in "${SERVICES[@]}"; do touch "$logs/$s.stop"; done
  # SIGINT lets each service shut down cleanly (the MM cancels its quotes); the loops then exit.
  for s in "${SERVICES[@]}"; do has_window "$s" && tmux send-keys -t "$T:$s" C-c; done
  for _ in $(seq 1 ${SVC_STOP_TIMEOUT_SEC:-45}); do
    has_session || { echo "stopped"; return; }
    sleep 1
  done
  tmux kill-session -t "$T" && echo "stopped (session closed after ${SVC_STOP_TIMEOUT_SEC:-45} s; any quotes left resting are replaced on the next start)"
}

restart_one() {
  local svc=$1
  if has_session && has_window "$svc"; then
    touch "$logs/$svc.stop"
    tmux send-keys -t "$T:$svc" C-c
    for _ in $(seq 1 ${SVC_STOP_TIMEOUT_SEC:-45}); do has_window "$svc" || break; sleep 1; done
    has_window "$svc" && tmux kill-window -t "$T:$svc"
  fi
  start_one "$svc"
}

case ${1:-status} in
  start)
    mkdir -p "$logs"
    for s in "${SERVICES[@]}"; do start_one "$s"; done
    echo "session: tmux attach -t $SESSION    logs: $logs/<svc>.log    status: scripts/svc.sh status"
    ;;
  stop) stop_all ;;
  restart)
    if [ -n "${2:-}" ]; then restart_one "$2"; else for s in "${SERVICES[@]}"; do restart_one "$s"; done; fi
    ;;
  status)
    windows=$(tmux list-windows -t "$T" -F '#{window_name}' 2>/dev/null | tr '\n' ' ')
    SVC_WINDOWS="$windows" SVC_LOG_DIR="$logs" node "$here/scripts/svc-status.ts"
    ;;
  logs) tail -n 50 -F "$logs/${2:?usage: svc.sh logs <svc>}.log" ;;
  attach) exec tmux attach -t "$T" ;;
  *) echo "usage: $0 start|stop|restart [svc]|status|logs <svc>|attach" >&2; exit 2 ;;
esac
