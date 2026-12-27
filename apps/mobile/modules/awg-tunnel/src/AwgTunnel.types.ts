export type AwgTunnelModuleEvents = {
  onStateChange: (params: { connected: boolean }) => void;
  /** desktop only: "Подключить" in the tray menu */
  onTrayConnect: () => void;
};

export type TunnelStatus = {
  connected: boolean;
  rxBytes: number;
  txBytes: number;
  /** 0 until the first handshake with the server */
  lastHandshakeMs: number;
  /** 'vless' after the automatic switch to the fallback channel (Android) */
  via?: 'awg' | 'vless';
};

/** Split tunneling by app: off, only the picked apps use the VPN, or all apps except the picked ones. */
export type SplitMode = 'off' | 'only' | 'except';
export type Split = { mode: SplitMode; apps: string[] };
export type SiteSplit = { mode: SplitMode; sites: string[] };
/** A crash found in Android's exit history on the next launch; log = the crashed process's logcat tail. */
export type CrashReport = { kind: 'java' | 'native' | 'anr'; description: string; timestamp: number; log: string };
export type AppInfo = { pkg: string; label: string; icon?: string }; // pkg: package name, on Windows the path of the .exe; icon: PNG data URI
