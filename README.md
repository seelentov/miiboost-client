# Mii Boost

Приложения [Mii Boost](https://miiboost.ru/) для Windows, macOS, Linux и Android.

## Скачать

Последняя версия: [Releases](https://github.com/seelentov/miiboost-client/releases/latest).

| Система | Файл |
|---|---|
| Windows 10/11 (x64) | [miiboost-windows-setup.exe](https://github.com/seelentov/miiboost-client/releases/latest/download/miiboost-windows-setup.exe) |
| macOS 11+ (Apple Silicon и Intel) | [miiboost-macos.dmg](https://github.com/seelentov/miiboost-client/releases/latest/download/miiboost-macos.dmg) |
| Linux: Debian, Ubuntu | [miiboost-linux-amd64.deb](https://github.com/seelentov/miiboost-client/releases/latest/download/miiboost-linux-amd64.deb) |
| Linux: Fedora, openSUSE | [miiboost-linux-x86_64.rpm](https://github.com/seelentov/miiboost-client/releases/latest/download/miiboost-linux-x86_64.rpm) |
| Android 7+ | [miiboost-android.apk](https://github.com/seelentov/miiboost-client/releases/latest/download/miiboost-android.apk) |
| iPhone, iPad | приложения нет: [подключение через сайт](https://miiboost.ru/chat) |

Сборки пока не подписаны сертификатом разработчика.

**macOS.** Проще всего установить одной командой в Терминале: она скачает приложение, сверит
контрольную сумму и положит его в «Программы», и macOS откроет его без предупреждений:

```sh
curl -fsSL https://raw.githubusercontent.com/seelentov/miiboost-client/main/scripts/install-macos.sh | bash
```

Если скачали `.dmg` из браузера, macOS скажет, что не удалось проверить приложение. Нажмите «Готово»,
откройте «Системные настройки» → «Конфиденциальность и безопасность», внизу у строки про Mii Boost
нажмите «Всё равно открыть» и подтвердите паролем. Это нужно один раз. При первом подключении
macOS один раз спросит пароль, чтобы установить службу подключения.

**Windows** может показать «Система Windows защитила ваш компьютер»: нажмите «Подробнее» →
«Выполнить в любом случае».

Каждый файл в Releases сопровождается SHA-256 в `SHA256SUMS`.

Вход: «Я здесь впервые» (пробный час, без регистрации) или «У меня уже есть доступ» (ссылка
`vpn://`, файл `.conf` или ключ с сайта, подписка переносится). Оплата на сайте.
Поддержка: miivpnadm@gmail.com или кнопка «Поддержка» в приложении.

Код открыт для проверки, права на него защищены: см. [LICENSE](LICENSE). Сторонние компоненты:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## For developers

`apps/mobile` is the Android (and later iOS) app on Expo / React Native. `apps/desktop` is the
desktop app: a Tauri window around the web export of the same screens, plus `mii-helper` (Go,
amneziawg-go), a root daemon / Windows service that runs the tunnel. The shared TypeScript code is
in `packages/core`: the miiboost.ru API client and parsing of `.conf` files and `vpn://` links.

The tunnel is AmneziaWG (1.0 and 2.0 configs). On Android it is the `tunnel` library from
[amneziawg-android](https://github.com/amnezia-vpn/amneziawg-android) (Apache-2.0), built from a
pinned tag and wrapped by the local Expo module `apps/mobile/modules/awg-tunnel`. The desktop
helper accepts only the config keys it knows (no PostUp or other scripts).

## How the app talks to the server

- `POST /api/app/login`: `restore` (the account this device was logged into, after a reinstall),
  `new` (the device's own account, with one free trial hour), `vip` (`key_hash` = sha256 of the
  PrivateKey of a `.conf` or `vpn://` link the user got from us), `key` (the chat key from the site).
  The device is identified by ANDROID_ID on Android, which survives reinstalls as long as the APK
  is signed with the same key (**never lose `keystore/`**), and on desktop by a sha256 of the OS
  machine id (the raw id never leaves the computer).
- After login the app uses the site chat API with the same token: `/api/chat/me`,
  `/api/chat/best-server`, `/api/chat/dl/:server?slot=N`. Support uses `/api/support/*`.
- `POST /api/app/logout` frees the device slot.
- Self-update: [`version.json`](version.json) in this repo (`latest`, `min`, `url` per platform). The apps read
  `https://miiboost.ru/app/version`, which serves this file, and fall back to it on GitHub when the site is unreachable.
- Mirror domains go into `BASE_URLS` in `apps/mobile/src/session.ts`.

What the app sends: the device id above, a device label (OS, its version, app version, CPU
architecture; no hostname or user name) and, for support tickets, what the user types. There is
no analytics and no crash reporting.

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

## Desktop builds

GitHub Actions, workflow `Desktop` (manual run): Windows NSIS installer, universal macOS dmg,
Linux deb and rpm, as artifacts. The helper alone: `scripts/build-helper.sh <target>`.

## Release

1. Bump `expo.version` and `expo.android.versionCode` in `apps/mobile/app.json` and `version` in
   `apps/desktop/src-tauri/tauri.conf.json`.
2. Build the APK (`scripts/remote-build-apk.sh`) and run the `Desktop` workflow.
3. Create the GitHub release `vX.Y.Z` with the files under the fixed names from the table above
   (the site links to `releases/latest/download/<name>`) and `SHA256SUMS`.
4. Update [`version.json`](version.json) and push to `main`: `latest` (and `min` to force an update), `url` per
   platform. The site picks it up within 5 minutes; nothing to change on the server.

## Tests

```sh
npm test -w @miiboost/core
cd apps/mobile && npx tsc --noEmit
```
