import { NativeModule, requireNativeModule } from 'expo';

import { AwgTunnelModuleEvents, TunnelStatus } from './AwgTunnel.types';

declare class AwgTunnelModule extends NativeModule<AwgTunnelModuleEvents> {
  /** Shows the Android VPN permission dialog if needed; false = the user declined. */
  prepare(): Promise<boolean>;
  /** vless: the slot's Xray config, used when AWG gets no handshake ('' keeps the saved one). */
  connect(config: string, vless?: string): Promise<void>;
  disconnect(): Promise<void>;
  /** Disconnects and drops the saved config (logout). */
  forget(): Promise<void>;
  status(): Promise<TunnelStatus>;
  openVpnSettings(): void;
}

export default requireNativeModule<AwgTunnelModule>('AwgTunnel');
