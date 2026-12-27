import { NativeModule, requireNativeModule } from 'expo';

import { AppInfo, AwgTunnelModuleEvents, CrashReport, SiteSplit, Split, SplitMode, TunnelStatus } from './AwgTunnel.types';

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
  /** Android: apps with a launcher icon, Windows: programs with a shortcut or an open window; for split tunneling. */
  listApps(): Promise<AppInfo[]>;
  /** Windows only: a program picked as an .exe file; null = the dialog was closed. */
  pickApp(): Promise<AppInfo | null>;
  getSplit(): Promise<Split>;
  /** Saves split tunneling; a connected tunnel reconnects with it. */
  setSplit(mode: SplitMode, apps: string[]): Promise<void>;
  getSites(): Promise<SiteSplit>;
  /** Saves split tunneling by site (host names); a connected tunnel reconnects with it. */
  setSites(mode: SplitMode, sites: string[]): Promise<void>;
  /** Android: downloads the APK and opens the system installer; 'permission' = install permission screen opened instead. */
  installUpdate(url: string): Promise<'permission' | 'started'>;
  /** Android 11+: the last crash not sent to support yet, or null. */
  lastCrash(): Promise<CrashReport | null>;
  /** Marks the crash with this timestamp as sent. */
  ackCrash(timestamp: number): Promise<void>;
}

export default requireNativeModule<AwgTunnelModule>('AwgTunnel');
