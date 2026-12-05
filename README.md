# Miiboost client

The Miiboost apps: Android and iOS (`apps/mobile`, Expo / React Native), and later desktop for
Windows, macOS and Linux (`apps/desktop`). The shared TypeScript code is in `packages/core`:
the miiboost.ru API client and parsing of `.conf` files and `vpn://` links.

The tunnel is AmneziaWG. On Android it is the `tunnel` library from
[amneziawg-android](https://github.com/amnezia-vpn/amneziawg-android) (Apache-2.0), built from a
pinned tag and wrapped by the local Expo module `apps/mobile/modules/awg-tunnel`.

## How the app talks to the server

- `POST /api/app/login`: `restore` (the account this device was logged into, after a reinstall),
  `new` (the device's own account, with one free trial hour), `vip` (`key_hash` = sha256 of the
  PrivateKey of a `.conf` or `vpn://` link the user got from us), `key` (the chat key from the site).
  The device is identified by ANDROID_ID, which survives reinstalls as long as the APK is signed
  with the same key. **Never lose `keystore/`.**
- After login the app uses the site chat API with the same token: `/api/chat/me`,
  `/api/chat/best-server`, `/api/chat/dl/:server?slot=N`. Support uses `/api/support/*`.
- `POST /api/app/logout` frees the device slot.
- Self-update: `https://miiboost.ru/app/version` (no .json: nginx blocks .json URIs) (`latest`, `min`, `url` per platform).
- Mirror domains go into `BASE_URLS` in `apps/mobile/src/session.ts`.

There is no analytics and no crash reporting.

## Setup (macOS)

```sh
npm install
brew install flock
brew install --cask android-commandlinetools
sdkmanager --sdk_root=$HOME/Library/Android/sdk "platform-tools" "platforms;android-36" \
  "platforms;android-37.0" "build-tools;36.0.0" "build-tools;37.0.0" "ndk;27.1.12297006" "cmake;3.22.1"
./scripts/build-awg-android.sh        # builds the AmneziaWG tunnel into the Expo module (Go is downloaded)
```

## Build the Android APK

```sh
cd apps/mobile
npx expo prebuild -p android --clean   # android/ is generated, never edit it by hand
cd android && ./gradlew assembleRelease
# -> apps/mobile/android/app/build/outputs/apk/release/app-release.apk
```

Release builds are signed with `keystore/miiboost-release.jks` (password in
`keystore/keystore.properties`). Both files are gitignored; keep a backup outside this repo.

## Release

1. Bump `expo.version` and `expo.android.versionCode` in `apps/mobile/app.json`.
2. Build the APK, then upload it to the site as `public/app/miiboost.apk`.
3. Update `public/app/version` (no .json: nginx blocks .json URIs): `latest` (and `min` to force an update).

## Tests

```sh
npm test -w @miiboost/core
cd apps/mobile && npx tsc --noEmit
```
