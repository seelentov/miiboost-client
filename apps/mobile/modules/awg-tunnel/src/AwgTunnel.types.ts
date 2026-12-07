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
