#!/usr/bin/env bash
# Builds mii-helper as the Tauri sidecar for a Rust target: apps/desktop/src-tauri/binaries/mii-helper-<target>[.exe]
# Usage: scripts/build-helper.sh <rust target> <version>
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TARGET=$1 VERSION=$2
OUT="$ROOT/apps/desktop/src-tauri/binaries"
mkdir -p "$OUT"
cd "$ROOT/apps/desktop/helper"
build() { CGO_ENABLED=0 GOOS=$1 GOARCH=$2 go build -trimpath -ldflags "-s -w -X main.version=$VERSION" -o "$3" .; }
case "$TARGET" in
  x86_64-pc-windows-msvc) build windows amd64 "$OUT/mii-helper-$TARGET.exe" ;;
  x86_64-unknown-linux-gnu) build linux amd64 "$OUT/mii-helper-$TARGET" ;;
  universal-apple-darwin)
    # tauri builds each arch with its own sidecar, then bundles the universal one
    build darwin arm64 "$OUT/mii-helper-aarch64-apple-darwin"
    build darwin amd64 "$OUT/mii-helper-x86_64-apple-darwin"
    lipo -create -output "$OUT/mii-helper-$TARGET" "$OUT/mii-helper-aarch64-apple-darwin" "$OUT/mii-helper-x86_64-apple-darwin"
    for f in "$OUT"/mii-helper-*darwin; do codesign --force -s - "$f"; done ;;
  *) echo "unknown target $TARGET" >&2; exit 1 ;;
esac
ls -la "$OUT"
