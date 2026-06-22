#!/usr/bin/env bash
# Build the apprise-go shim to GOOS=js GOARCH=wasm and refresh the matching
# wasm_exec.js glue from the active Go toolchain (the two must come from the same
# Go version). Outputs land in src/ where the Worker imports them.
#
# This is also the wrangler `build.command` (see wrangler.jsonc), so it runs in
# Cloudflare's build runner for the "Deploy to Cloudflare" button. That runner
# has Node but not Go, so we bootstrap a pinned Go toolchain when one isn't on
# PATH. Locally, an existing `go` is used as-is.
set -euo pipefail

cd "$(dirname "$0")/.."

GO_VERSION="${GO_VERSION:-go1.26.4}"

if ! command -v go >/dev/null 2>&1; then
  echo "Go not found on PATH; bootstrapping ${GO_VERSION} (linux-amd64)..."
  mkdir -p .gosdk
  if [ ! -x ".gosdk/go/bin/go" ]; then
    curl -fsSL "https://go.dev/dl/${GO_VERSION}.linux-amd64.tar.gz" | tar -C .gosdk -xz
  fi
  export PATH="$PWD/.gosdk/go/bin:$PATH"
fi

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
