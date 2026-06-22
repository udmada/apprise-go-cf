#!/usr/bin/env bash
# Build the apprise-go shim to GOOS=js GOARCH=wasm and refresh the matching
# wasm_exec.js glue from the active Go toolchain (the two must come from the
# same Go version). Outputs land in src/ where the Worker imports them.
set -euo pipefail

cd "$(dirname "$0")/.."

GOROOT="$(go env GOROOT)"
WASM_EXEC="$GOROOT/lib/wasm/wasm_exec.js"
[ -f "$WASM_EXEC" ] || WASM_EXEC="$GOROOT/misc/wasm/wasm_exec.js" # older layout

echo "Go:        $(go version)"
echo "wasm_exec: $WASM_EXEC"

cp "$WASM_EXEC" src/wasm_exec.js
GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o src/apprise.wasm ./shim

raw=$(stat -c%s src/apprise.wasm 2>/dev/null || stat -f%z src/apprise.wasm)
gz=$(gzip -9 -c src/apprise.wasm | wc -c | tr -d ' ')
printf "built src/apprise.wasm: %s MB raw, %s MB gzip\n" \
  "$(awk "BEGIN{printf \"%.1f\", $raw/1048576}")" \
  "$(awk "BEGIN{printf \"%.2f\", $gz/1048576}")"
