#!/usr/bin/env bash
# Builds the APK on a remote host (default `aggregate-build`, keeps the Mac free) and signs it here:
# the release key never leaves this machine. Output: dist/miiboost-<version>.apk
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
HOST=${BUILD_HOST:-aggregate-build}
VERSION=$(node -p "require('$ROOT/apps/mobile/app.json').expo.version")
rsync -az --delete --exclude node_modules --exclude /apps/mobile/android --exclude /apps/mobile/ios \
  --exclude /dist --exclude /keystore --exclude /.git --exclude /.build \
  "$ROOT/" "$HOST:miiboost-client/"
ssh "$HOST" 'cd miiboost-client && export ANDROID_HOME=$HOME/android-sdk && npm ci --no-audit --no-fund >/dev/null && bash scripts/build-apk.sh'
mkdir -p "$ROOT/dist"
OUT="$ROOT/dist/miiboost-$VERSION.apk"
scp -q "$HOST:miiboost-client/dist/miiboost-$VERSION.apk" "$OUT.debug"
# the remote build is debug-signed (no keystore there); re-sign with the release key
prop() { grep "^$1=" "$ROOT/keystore/keystore.properties" | cut -d= -f2-; }
SIGNER=$(ls -d "${ANDROID_HOME:-$HOME/Library/Android/sdk}"/build-tools/*/apksigner | tail -1)
KS_PASS=$(prop storePassword) KEY_PASS=$(prop keyPassword) "$SIGNER" sign \
  --ks "$ROOT/keystore/$(prop storeFile)" --ks-key-alias "$(prop keyAlias)" \
  --ks-pass env:KS_PASS --key-pass env:KEY_PASS --out "$OUT" "$OUT.debug"
rm -f "$OUT.debug" "$OUT.idsig"
"$SIGNER" verify --print-certs "$OUT" | grep -m1 "SHA-256"
echo "$OUT"
