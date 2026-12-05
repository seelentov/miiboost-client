import { NativeModule, requireNativeModule } from 'expo';

import { AwgTunnelModuleEvents, TunnelStatus } from './AwgTunnel.types';

declare class AwgTunnelModule extends NativeModule<AwgTunnelModuleEvents> {
  /** Shows the Android VPN permission dialog if needed; false = the user declined. */
  prepare(): Promise<boolean>;
  connect(config: string): Promise<void>;
  disconnect(): Promise<void>;
  /** Disconnects and drops the saved config (logout). */
  forget(): Promise<void>;
  status(): Promise<TunnelStatus>;
  openVpnSettings(): void;
}

export default requireNativeModule<AwgTunnelModule>('AwgTunnel');
