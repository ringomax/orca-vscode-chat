#!/bin/sh
set -eu
if [ "$#" -ne 2 ]; then
  printf '%s\n' 'Usage: build-local.sh /absolute/orca-v1.4.284 /absolute/output-dir' >&2
  exit 2
fi
orca_source=$1
output=$2
companion=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
esbuild="$companion/../node_modules/.bin/esbuild"
mkdir -p "$output"
cd "$orca_source"
tmp_entry=$(mktemp "$orca_source/.orca-native-chat-XXXXXX")
trap 'test ! -f "$tmp_entry" || unlink "$tmp_entry"' EXIT HUP INT TERM
cat "$companion/native-chat.ts" > "$tmp_entry"
"$esbuild" --bundle --platform=node --format=esm --sourcefile="$tmp_entry" --loader=ts \
  '--banner:js=import {createRequire as probeRequire} from "node:module";import {fileURLToPath as probePath} from "node:url";const require=probeRequire(import.meta.url),__filename=probePath(import.meta.url),__dirname=probePath(new URL(".",import.meta.url));' \
  --external:electron --external:node-pty --outfile="$output/native-chat.mjs" < "$tmp_entry"
"$esbuild" "$orca_source/src/shared/remote-runtime/host-store/runtime-environment-store-worker-entry.ts" \
  --bundle --platform=node --format=cjs --external:electron --external:node-pty \
  --outfile="$output/runtime-environment-store-worker-entry.js"
cp "$orca_source/LICENSE" "$output/LICENSE-Orca.txt"
