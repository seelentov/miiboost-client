// Desktop build of the tunnel module: the Rust side (apps/desktop/src-tauri) relays to the privileged
// mii-helper (apps/desktop/helper), which runs AmneziaWG as root / a Windows service.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { TunnelStatus } from './src/AwgTunnel.types';

export * from './src/AwgTunnel.types';

const Tunnel = {
  /** macOS installs the helper here on the first connect (asks for the admin password once). */
  prepare: () => invoke<boolean>('tunnel_prepare'),
  // shortcut: no VLESS fallback on desktop yet (the helper runs AWG only), the vless config is ignored
  connect: (config: string, _vless?: string) => invoke<void>('tunnel_up', { config }),
  disconnect: () => invoke<void>('tunnel_down'),
  forget: () => invoke<void>('tunnel_down'),
  status: () => invoke<TunnelStatus>('tunnel_status'),
  openVpnSettings: () => {},
  // Android only: the app opens the download link instead
  listApps: async () => [],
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
