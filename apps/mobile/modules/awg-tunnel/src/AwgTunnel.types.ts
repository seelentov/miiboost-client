export type AwgTunnelModuleEvents = {
  onStateChange: (params: { connected: boolean }) => void;
};

export type TunnelStatus = {
  connected: boolean;
  rxBytes: number;
  txBytes: number;
  /** 0 until the first handshake with the server */
  lastHandshakeMs: number;
};
