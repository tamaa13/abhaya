#!/usr/bin/env bash
# Mac-side relay for the VPS-hosted services (PM, 5 Dec 2026):
#  - pulls new lines of the VPS alert file (watchdog ALERT/RECOVERED, keeper low-SOL) every
#    RELAY_EVERY_SEC (30) and appends them to the PM inbox on this Mac, exactly once: the batch and the
#    new cursor are staged in a pending file first, so a restart mid-way neither drops nor repeats lines
#  - mirrors the VPS logs and state files into bots/logs-vps/ every RELAY_MIRROR_SEC (60)
# Run under the supervisor: scripts/svc.sh start relay
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
KEY=${VPS_KEY:-$HOME/.ssh/abhaya_vps_ed25519}
HOST=${VPS_HOST:-abhaya@103.103.20.202}
REMOTE_FILE=${VPS_INBOX:-abhaya/bots/logs/pm-inbox.lines}
REMOTE_LOGS=${VPS_LOGS:-abhaya/bots/logs/}
INBOX=${PM_INBOX:-$HOME/projects/abhaya/.pm-inbox}
state=$here/logs/relay
mkdir -p "$state" "$here/logs-vps"
cursor=$state/cursor pending=$state/pending
ssh_() { ${RELAY_SSH:-ssh} -i "$KEY" -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 "$HOST" "$@"; }
log() { printf '{"ts":"%s","svc":"relay","level":"%s","msg":"%s"%s}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$2" "${3:-}"; }

# Finish a batch left by a restart: append it unless the inbox already ends with it, then commit.
recover() {
  [ -f "$pending" ] || return 0
  local n; n=$(head -1 "$pending")
  local body; body=$(tail -n +2 "$pending")
  if [ -n "$body" ] && [ "$(tail -n "$(printf '%s\n' "$body" | wc -l)" "$INBOX" 2>/dev/null)" != "$body" ]; then printf '%s\n' "$body" >> "$INBOX"; fi
  echo "$n" > "$cursor"; rm -f "$pending"
}

recover
last_mirror=0
while :; do
  n=$(cat "$cursor" 2>/dev/null || echo 0)
  if new=$(ssh_ "tail -n +$((n + 1)) $REMOTE_FILE 2>/dev/null"); then
    if [ -n "$new" ]; then
      k=$(printf '%s\n' "$new" | wc -l | tr -d ' ')
      { echo $((n + k)); printf '%s\n' "$new"; } > "$pending.tmp" && mv "$pending.tmp" "$pending"
      recover
      log info "relayed" ",\"lines\":$k,\"cursor\":$((n + k))"
    fi
  else
    log warn "vps unreachable (retrying)"
  fi
  if [ "${RELAY_NO_MIRROR:-0}" != 1 ] && [ $(( $(date +%s) - last_mirror )) -ge "${RELAY_MIRROR_SEC:-60}" ]; then
    rsync -a --timeout=30 -e "ssh -i $KEY -o BatchMode=yes -o ConnectTimeout=15" "$HOST:$REMOTE_LOGS" "$here/logs-vps/" 2>/dev/null && last_mirror=$(date +%s)
  fi
  [ "${RELAY_ONCE:-0}" = 1 ] && break
  sleep "${RELAY_EVERY_SEC:-30}"
done
