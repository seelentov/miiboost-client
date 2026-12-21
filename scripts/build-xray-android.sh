#!/usr/bin/env bash
# Builds the Xray bridge (apps/mobile/modules/awg-tunnel/go, Xray-core MPL-2.0) with gomobile on the
# build host and unpacks it into the Expo module like the AWG library: classes.jar -> libs/, .so -> jniLibs/.
# Runs on BUILD_HOST (default builder: Go + Android SDK + NDK 27.1 in $HOME there); the Mac only gets the result.
set -euo pipefail
XRAY_COMMIT=676eaf66f8f05d4d558ee7a74b4736623d3feeb9 # tag v26.11.9 (the relay runs the same)
GO_TOOLCHAIN=go1.27.3
HOST=${BUILD_HOST:-builder}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
MOD=$ROOT/apps/mobile/modules/awg-tunnel
rsync -az --delete --exclude '*.aar' "$MOD/go/" "$HOST:xraybridge/"
ssh "$HOST" "set -e; cd xraybridge
export ANDROID_HOME=\$HOME/android-sdk ANDROID_NDK_HOME=\$HOME/android-sdk/ndk/27.1.12297006
export GOTOOLCHAIN=$GO_TOOLCHAIN PATH=\$HOME/go/bin:/usr/local/go/bin:\$PATH GOFLAGS=-mod=mod
go get github.com/xtls/xray-core@$XRAY_COMMIT golang.org/x/mobile/bind@latest >/dev/null
go mod tidy
go install golang.org/x/mobile/cmd/gomobile@latest golang.org/x/mobile/cmd/gobind@latest
gomobile init
# max-page-size=16384: 16 KB page kernels (Android 15+ phones, e.g. realme P4) crash on 4 KB-aligned .so
# -checklinkname=0: wlynxg/anet (Android interface list) links to net internals, as in 2dust/AndroidLibXrayLite
gomobile bind -target=android/arm64,android/arm,android/amd64 -androidapi 24 -javapkg ru.miiboost.xray \
  -trimpath -ldflags='-s -w -buildid= -checklinkname=0 -extldflags=-Wl,-z,max-page-size=16384' -o xraybridge.aar .
ls -la xraybridge.aar"
scp -q "$HOST:xraybridge/xraybridge.aar" "$HOST:xraybridge/go.mod" "$HOST:xraybridge/go.sum" "$MOD/go/" 2>/dev/null || \
  scp -q "$HOST:xraybridge/xraybridge.aar" "$HOST:xraybridge/go.mod" "$MOD/go/"
TMP=$(mktemp -d)
unzip -q "$MOD/go/xraybridge.aar" -d "$TMP"
cp "$TMP/classes.jar" "$MOD/android/libs/xraybridge.jar"
for abi in "$TMP"/jni/*; do mkdir -p "$MOD/android/src/main/jniLibs/$(basename "$abi")"; cp "$abi"/*.so "$MOD/android/src/main/jniLibs/$(basename "$abi")/"; done
rm -rf "$TMP" "$MOD/go/xraybridge.aar"
echo "$XRAY_COMMIT" > "$MOD/android/libs/XRAY_VERSION"
ls -la "$MOD"/android/src/main/jniLibs/*/libgojni.so
