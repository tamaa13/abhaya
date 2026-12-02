#!/bin/sh
# LOCALNET ONLY: start solana-test-validator with the Abhaya program and synthetic Pyth accounts.
#   scripts/localnet/start-validator.sh <workDir> <program.so> [publishTimeUnix]
# workDir gets the ledger and the oracle account files. Uses the Agave 4.1.2 binaries pinned by
# ab-program (program/scripts/env.sh). RPC: http://127.0.0.1:8899
set -eu
work=$1
so=$2
publish=${3:-$(( $(date +%s) / 600 * 600 + 1200 ))}   # default: the 10-minute boundary 20-30 min ahead
bin="$HOME/.local/share/solana/install/releases/4.1.2/solana-release/bin"
here=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$work"
node "$here/scripts/localnet/oracle-accounts.ts" "$work" "$publish"
echo "publish_time=$publish" > "$work/oracle.env"
extra=""
for a in sol btc; do
  if [ -f "$work/pyth-$a-crash.json" ]; then
    extra="$extra --account $(node -e "console.log(JSON.parse(require('fs').readFileSync('$work/pyth-$a-crash.json','utf8')).pubkey)") $work/pyth-$a-crash.json"
  fi
done
# shellcheck disable=SC2086
exec "$bin/solana-test-validator" --reset --quiet --ledger "$work/ledger" $extra \
  --rpc-port 8899 --faucet-port 9900 \
  --bpf-program VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK "$so" \
  --account 7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE "$work/pyth-sol.json" \
  --account 4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo "$work/pyth-btc.json"
