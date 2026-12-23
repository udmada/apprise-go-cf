#!/bin/sh
# Build the apprise-go shim to GOOS=js GOARCH=wasm and refresh the matching
# wasm_exec.js glue from the active Go toolchain (the two must come from the same
# Go version). Outputs land in src/ where the Worker imports them.
#
# This is also the wrangler `build.command` (see wrangler.toml), so it runs in
# Cloudflare's build runner for the "Deploy to Cloudflare" button. That runner
# has Node but not Go, so we bootstrap a pinned Go toolchain when one isn't on
# PATH. Locally, an existing `go` is used as-is.
set -eu

cd "$(dirname "$0")/.."

GO_VERSION="${GO_VERSION:-go1.27.5}"

if ! command -v go >/dev/null 2>&1; then
  echo "Go not found on PATH; bootstrapping ${GO_VERSION} (linux-amd64)..."
  mkdir -p .gosdk
  if [ ! -x ".gosdk/go/bin/go" ]; then
    # Download to a file first: POSIX sh has no pipefail, and a failed curl must
    # not leave tar to unpack a truncated toolchain.
    curl -fsSL -o .gosdk/go.tar.gz "https://go.dev/dl/${GO_VERSION}.linux-amd64.tar.gz"
    tar -C .gosdk -xzf .gosdk/go.tar.gz
    rm -f .gosdk/go.tar.gz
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

raw=$(wc -c < src/apprise.wasm)
gz=$(gzip -9 -c src/apprise.wasm | wc -c)
awk -v raw="$raw" -v gz="$gz" \
  'BEGIN { printf "built src/apprise.wasm: %.1f MB raw, %.2f MB gzip\n", raw / 1048576, gz / 1048576 }'
