// Desktop build of the tunnel module: the Rust side (apps/desktop/src-tauri) relays to the privileged
// mii-helper (apps/desktop/helper), which runs AmneziaWG as root / a Windows service.
import { UserError } from '@miiboost/core';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { AppInfo, SiteSplit, Split, SplitMode, TunnelStatus } from './src/AwgTunnel.types';

export * from './src/AwgTunnel.types';

const SITES_KEY = 'mii_sites';
const APPS_KEY = 'mii_apps';
const saved = (key: string) => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '');
  } catch {}
};
const savedSites = (): SiteSplit => {
  const v = saved(SITES_KEY);
  return Array.isArray(v?.sites) ? v : { mode: 'off', sites: [] };
};
const savedApps = (): Split => {
  const v = saved(APPS_KEY);
  return Array.isArray(v?.apps) ? v : { mode: 'off', apps: [] };
};
const fromPath = (pkg: string): AppInfo => ({ pkg, label: pkg.slice(pkg.lastIndexOf('\\') + 1).replace(/\.exe$/i, '') });
// the helper resolves and routes the sites (helper/sites.go); kept to reconnect when they change
let lastConfig = '';
const up = async (config: string) => {
  lastConfig = config;
  const { mode, sites } = savedSites();
  const a = savedApps();
  try {
    await invoke<void>('tunnel_up', { config, sitesMode: mode === 'off' ? '' : mode, sites, appsMode: a.mode === 'off' ? '' : a.mode, apps: a.apps });
  } catch (e) {
    // helper/split_windows.go: the driver did not load, most often because another VPN holds the same one
    const reason = String(e).match(/^split: (.*)/s)?.[1];
    const owner = reason?.match(/^busy: (.+)/)?.[1];
    if (owner) {
      throw new UserError(`Выбор приложений занят программой ${owner}, даже если она закрыта. Удалите ${owner} или отключите службу этой программы в Windows, затем перезагрузите компьютер. Либо выберите «Все приложения через VPN» в настройках раздельного туннеля`);
    }
    if (reason) {
      throw new UserError(`Не удалось включить выбор приложений. Закройте другие VPN-программы, перезагрузите компьютер и попробуйте ещё раз или выберите «Все приложения через VPN» в настройках раздельного туннеля. Код для поддержки: ${reason}`);
    }
    throw e;
  }
};
const reconnect = async () => {
  if (lastConfig && (await invoke<TunnelStatus>('tunnel_status')).connected) await up(lastConfig);
};

const Tunnel = {
  /** macOS installs the helper here on the first connect (asks for the admin password once). */
  prepare: () => invoke<boolean>('tunnel_prepare'),
  // shortcut: no VLESS fallback on desktop yet (the helper runs AWG only), the vless config is ignored
  connect: (config: string, _vless?: string) => up(config),
  disconnect: () => invoke<void>('tunnel_down'),
  forget: () => invoke<void>('tunnel_down'),
  status: () => invoke<TunnelStatus>('tunnel_status'),
  openVpnSettings: () => {},
  getSites: async () => savedSites(),
  setSites: async (mode: SplitMode, sites: string[]) => {
    localStorage.setItem(SITES_KEY, JSON.stringify({ mode, sites }));
    await reconnect();
  },
  getSplit: async () => savedApps(),
  setSplit: async (mode: SplitMode, apps: string[]) => {
    localStorage.setItem(APPS_KEY, JSON.stringify({ mode, apps }));
    await reconnect();
  },
  /** With the saved picks the list doesn't have: chosen as a file, or a Store app that is closed now. */
  listApps: async (): Promise<AppInfo[]> => {
    const list = await invoke<AppInfo[]>('list_apps');
    const known = new Set(list.map((a) => a.pkg));
    return [...list, ...savedApps().apps.filter((p) => !known.has(p)).map(fromPath)];
  },
  pickApp: async (): Promise<AppInfo | null> => {
    const path = await invoke<string | null>('pick_app');
    return path ? fromPath(path) : null;
  },
  // Android only: the app opens the download link instead
  lastCrash: async () => null,
  ackCrash: async (_timestamp: number) => {},
  installUpdate: async (_url: string): Promise<'permission' | 'started'> => {
    throw new Error('not on desktop');
  },
  // events from the Rust tray (apps/desktop/src-tauri/src/lib.rs): onStateChange, onTrayConnect
  addListener: (event: string, fn: (p: any) => void) => {
    const off = listen(event, (e) => fn(e.payload));
    return { remove: () => void off.then((u) => u()) };
  },
};

export default Tunnel;
