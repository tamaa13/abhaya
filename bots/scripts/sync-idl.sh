#!/bin/sh
# Copy the program IDL + types from ab-program's client package into bots (vendored snapshot).
# Usage: scripts/sync-idl.sh [path-to-program-client]   (default: ../program/client, else the ab-program worktree)
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
src=${1:-}
if [ -z "$src" ]; then
  if [ -d "$here/../program/client/src/idl" ]; then src="$here/../program/client"; else src="$HOME/projects/abhaya-program/program/client"; fi
fi
cp "$src/src/idl/abhaya.json" "$here/src/chain/idl/abhaya.json"
cp "$src/src/idl/abhaya.ts" "$here/src/chain/idl/abhaya.ts"
rev=$(git -C "$src" rev-parse --short HEAD 2>/dev/null || echo unknown)
printf '{ "source": "program/client/src/idl", "commit": "%s", "synced": "%s" }\n' "$rev" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$here/src/chain/idl/SOURCE.json"
echo "synced IDL from $src @ $rev"
