#!/usr/bin/env bash
# Release APK: regenerates android/ (CNG) and builds it. Output: dist/miiboost-<version>.apk
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
test -f "$ROOT/apps/mobile/modules/awg-tunnel/android/libs/amneziawg-tunnel.jar" || "$ROOT/scripts/build-awg-android.sh"
test -f "$ROOT/apps/mobile/modules/awg-tunnel/android/libs/xraybridge.jar" || { echo "run scripts/build-xray-android.sh first (from the Mac)"; exit 1; }
cd "$ROOT/apps/mobile"
CI=1 npx expo prebuild -p android --clean --no-install
(cd android && ./gradlew --no-daemon assembleRelease)
VERSION=$(node -p "require('./app.json').expo.version")
mkdir -p "$ROOT/dist"
cp android/app/build/outputs/apk/release/app-release.apk "$ROOT/dist/miiboost-$VERSION.apk"
echo "$ROOT/dist/miiboost-$VERSION.apk"
