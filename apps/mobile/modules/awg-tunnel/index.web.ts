// Desktop build of the tunnel module: the Rust side (apps/desktop/src-tauri) relays to the privileged
// mii-helper (apps/desktop/helper), which runs AmneziaWG as root / a Windows service.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { SiteSplit, SplitMode, TunnelStatus } from './src/AwgTunnel.types';

export * from './src/AwgTunnel.types';

const SITES_KEY = 'mii_sites';
const savedSites = (): SiteSplit => {
  try {
    const v = JSON.parse(localStorage.getItem(SITES_KEY) ?? '');
    if (v && Array.isArray(v.sites)) return v;
  } catch {}
  return { mode: 'off', sites: [] };
};
// the helper resolves and routes the sites (helper/sites.go); kept to reconnect when they change
let lastConfig = '';
const up = (config: string) => {
  lastConfig = config;
  const { mode, sites } = savedSites();
  return invoke<void>('tunnel_up', { config, sitesMode: mode === 'off' ? '' : mode, sites });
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
    if (lastConfig && (await invoke<TunnelStatus>('tunnel_status')).connected) await up(lastConfig);
  },
  // Android only: the app opens the download link instead
  listApps: async () => [],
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
