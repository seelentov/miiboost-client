// Desktop build of the tunnel module: the Rust side (apps/desktop/src-tauri) relays to the privileged
// mii-helper (apps/desktop/helper), which runs AmneziaWG as root / a Windows service.
import { invoke } from '@tauri-apps/api/core';

import { TunnelStatus } from './src/AwgTunnel.types';

export * from './src/AwgTunnel.types';

const Tunnel = {
  /** macOS installs the helper here on the first connect (asks for the admin password once). */
  prepare: () => invoke<boolean>('tunnel_prepare'),
  connect: (config: string) => invoke<void>('tunnel_up', { config }),
  disconnect: () => invoke<void>('tunnel_down'),
  forget: () => invoke<void>('tunnel_down'),
  status: () => invoke<TunnelStatus>('tunnel_status'),
  openVpnSettings: () => {},
  // Connect polls status every 2 s, so no push events here
  addListener: (_event: string, _fn: (p: { connected: boolean }) => void) => ({ remove() {} }),
};

export default Tunnel;
