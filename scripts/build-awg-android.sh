#!/usr/bin/env bash
# Builds the AmneziaWG tunnel library (Apache-2.0, github.com/amnezia-vpn/amneziawg-android) from a
# pinned tag and unpacks it into the Expo module: classes.jar -> libs/, .so -> src/main/jniLibs/.
# A library module can't depend on a local .aar, so we ship its parts instead.
# Needs: JDK 17+, Android SDK with ndk;27.1.12297006 and cmake;3.22.1, flock (brew install flock).
set -euo pipefail

TAG=v3.1.20260814
PKG=ru.miiboost.client
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SRC=$ROOT/.build/amneziawg-android
OUT=$ROOT/apps/mobile/modules/awg-tunnel/android
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}

# the Go toolchain download checks `sha256sum -c` on stdin, which macOS's sha256sum rejects
if [ "$(uname)" = Darwin ]; then
  mkdir -p "$ROOT/.build/bin"
  printf '#!/bin/sh\nexec shasum -a 256 "$@"\n' > "$ROOT/.build/bin/sha256sum"
  chmod +x "$ROOT/.build/bin/sha256sum"
  export PATH="$ROOT/.build/bin:/opt/homebrew/bin:$PATH"
fi

if [ ! -d "$SRC/.git" ]; then
  git clone --depth 1 --branch "$TAG" --recurse-submodules --shallow-submodules \
    https://github.com/amnezia-vpn/amneziawg-android "$SRC"
fi
test "$(git -C "$SRC" describe --tags)" = "$TAG"

# use the NDK React Native already needs instead of a second one
sed -i.bak 's/ndkVersion = "[^"]*"/ndkVersion = "27.1.12297006"/' "$SRC/settings.gradle.kts"
echo "sdk.dir=$ANDROID_HOME" > "$SRC/local.properties"

(cd "$SRC" && ANDROID_PACKAGE_NAME=$PKG ./gradlew --no-daemon -q :tunnel:assembleRelease)

AAR=$SRC/tunnel/build/outputs/aar/tunnel-release.aar
TMP=$(mktemp -d)
unzip -q "$AAR" -d "$TMP"
rm -rf "$OUT/libs" "$OUT/src/main/jniLibs"
mkdir -p "$OUT/libs" "$OUT/src/main/jniLibs"
cp "$TMP/classes.jar" "$OUT/libs/amneziawg-tunnel.jar"
cp -R "$TMP/jni/." "$OUT/src/main/jniLibs/"
rm -rf "$TMP"
echo "$TAG" > "$OUT/libs/AMNEZIAWG_VERSION"
find "$OUT/libs" "$OUT/src/main/jniLibs" -type f | sed "s|$ROOT/||"
