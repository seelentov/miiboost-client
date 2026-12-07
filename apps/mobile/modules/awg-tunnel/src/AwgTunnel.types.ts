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
};
