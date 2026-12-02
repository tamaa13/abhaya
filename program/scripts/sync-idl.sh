#!/bin/sh
# Copy the generated IDL + TS types into the committed client package.
set -e
cd "$(dirname "$0")/.."
cp target/idl/abhaya.json client/src/idl/abhaya.json
cp target/types/abhaya.ts client/src/idl/abhaya.ts
echo "synced IDL ($(wc -c < client/src/idl/abhaya.json) bytes) into client/src/idl/"
