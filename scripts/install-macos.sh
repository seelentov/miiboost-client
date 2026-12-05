#!/bin/bash
# Mii Boost for macOS without the Gatekeeper warning, until the app is notarized:
#   curl -fsSL https://raw.githubusercontent.com/seelentov/miiboost-client/main/scripts/install-macos.sh | bash
# Downloads the latest release dmg, checks it against SHA256SUMS of the same release and copies the
# app to /Applications. curl does not set the "downloaded from the internet" mark, so macOS opens it.
set -euo pipefail
REL=https://github.com/seelentov/miiboost-client/releases/latest/download
DEST=${MIIBOOST_DEST:-/Applications}

TMP=$(mktemp -d)
trap 'hdiutil detach -quiet "$TMP/mnt" 2>/dev/null || true; rm -rf "$TMP"' EXIT

echo "Скачиваю Mii Boost…"
curl -fL --progress-bar -o "$TMP/miiboost.dmg" "$REL/miiboost-macos.dmg"
curl -fsSL -o "$TMP/SHA256SUMS" "$REL/SHA256SUMS"
want=$(awk '$2 == "miiboost-macos.dmg" { print $1 }' "$TMP/SHA256SUMS")
got=$(shasum -a 256 "$TMP/miiboost.dmg" | awk '{ print $1 }')
if [ -z "$want" ] || [ "$want" != "$got" ]; then
  echo "Файл повреждён (контрольная сумма не совпала). Установка отменена, попробуйте ещё раз." >&2
  exit 1
fi

hdiutil attach -quiet -nobrowse -readonly -mountpoint "$TMP/mnt" "$TMP/miiboost.dmg"
SUDO=
[ -w "$DEST" ] || { echo "Нужен пароль администратора Mac, чтобы положить приложение в «Программы»."; SUDO=sudo; }
$SUDO rm -rf "$DEST/Mii Boost.app"
$SUDO ditto "$TMP/mnt/Mii Boost.app" "$DEST/Mii Boost.app"
$SUDO xattr -dr com.apple.quarantine "$DEST/Mii Boost.app" 2>/dev/null || true

echo "Готово: Mii Boost в папке «Программы»."
[ -n "${MIIBOOST_DEST:-}" ] || open "$DEST/Mii Boost.app"
