# Third-party components

The Mii Boost apps include or are built with the components below. Each one stays under its own
license, and the project's `LICENSE` does not restrict them.

| Component | Used in | License |
|---|---|---|
| [amneziawg-android](https://github.com/amnezia-vpn/amneziawg-android) (`tunnel` library) | Android | Apache-2.0 |
| [Xray-core](https://github.com/XTLS/Xray-core) v26.11.9, unmodified, linked as `libgojni.so` (VLESS fallback) | Android | MPL-2.0 |
| [amneziawg-go](https://github.com/amnezia-vpn/amneziawg-go) | Windows, macOS, Linux (mii-helper) | MIT |
| [amneziawg-windows](https://github.com/amnezia-vpn/amneziawg-windows) | Windows (mii-helper) | MIT |
| [Wintun](https://www.wintun.net/) 0.14.1, the prebuilt signed `wintun.dll` | Windows | Wintun prebuilt binaries license (redistribution allowed) |
| [win-split-tunnel](https://github.com/mullvad/win-split-tunnel) 1.3.1.0 by Mullvad VPN AB, the unmodified signed `mullvad-split-tunnel.sys` | Windows | MPL-2.0 (or GPL-3.0) |
| [rfd](https://github.com/PolyMeilex/rfd) (file dialog) | Windows | MIT |
| [Tauri](https://tauri.app/) and its plugins | Windows, macOS, Linux | MIT or Apache-2.0 |
| [React Native](https://reactnative.dev/), [Expo](https://expo.dev/) and Expo modules | all | MIT |
| [Golos Text](https://fonts.google.com/specimen/Golos+Text), [Unbounded](https://fonts.google.com/specimen/Unbounded), [IBM Plex Mono](https://fonts.google.com/specimen/IBM+Plex+Mono) via `@expo-google-fonts` | all | SIL Open Font License 1.1 |

The full list of npm, Cargo and Go dependencies with their licenses is in `package-lock.json`,
`apps/desktop/src-tauri/Cargo.lock` (generated at build) and `apps/desktop/helper/go.sum` and `apps/mobile/modules/awg-tunnel/go/go.sum`.
AmneziaWG and WireGuard are trademarks of their respective owners. This project is not affiliated with them.
