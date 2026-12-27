// Desktop (Tauri) build of platform.ts: Windows, macOS, Linux. The Rust side is apps/desktop/src-tauri.
import { ConfigError, MAX_CONFIG_BYTES, NOT_A_CONFIG } from '@miiboost/core';
import { invoke } from '@tauri-apps/api/core';
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { openUrl as tauriOpen } from '@tauri-apps/plugin-opener';

type Info = { os: 'windows' | 'macos' | 'linux'; os_version: string; arch: string; device_id: string; version: string };
let info: Info = { os: 'windows', os_version: '', arch: '', device_id: '', version: '0.0.0' };

const ua = navigator.userAgent;
/** Sent to /api/app/login and used as the key in /app/version. */
export const platformName = /Windows/.test(ua) ? 'windows' : /Mac OS X|Macintosh/.test(ua) ? 'macos' : 'linux';
export const canPay = true;
export const isAndroid = false;
/** Split tunneling by app works here (needs the Windows driver of the helper). */
export const canSplitApps = platformName === 'windows';

/** Resolves when appVersion() and the device id are known; App waits for it before the first screen. */
export const ready: Promise<void> = invoke<Info>('device_info').then((i) => {
  info = i;
});

// shortcut: the token lives in the webview's localStorage (app data dir, this OS user only); move to the OS keychain if needed
export const store = {
  get: async (k: string) => localStorage.getItem('mii_' + k),
  set: async (k: string, v: string) => localStorage.setItem('mii_' + k, v),
  del: async (k: string) => localStorage.removeItem('mii_' + k),
};

export function appVersion(): string {
  return info.version;
}

/** "win-<sha256 of the OS machine id>": stable across reinstalls, so the login comes back. */
export async function deviceId(): Promise<string> {
  await ready;
  return info.device_id;
}

const OS_NAME: Record<string, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };

/** "Windows app 0.3.0 · Windows 11 (26100) · x86_64" for support tickets; no computer name, it is often a person's name. */
export async function deviceLabel(): Promise<string> {
  await ready;
  const os = OS_NAME[info.os] ?? info.os;
  return [`${os} app ${info.version}`, `${os} ${info.os_version}`.trim(), info.arch].filter(Boolean).join(' · ');
}

/** TCP connect time to host:443 in ms, measured on the Rust side. */
export const tcpPing: ((host: string) => Promise<number>) | null = (host) => invoke<number>('ping', { host });

/** Through Rust: the webview's own fetch would need CORS on the server for tauri:// origins. */
export const httpFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set('User-Agent', `MiiBoost-desktop/${info.version} (${platformName})`);
  return tauriFetch(input, { ...init, headers });
};

export async function confirmAsk(title: string, message: string, _yes: string): Promise<boolean> {
  return window.confirm(`${title}\n\n${message}`);
}

export function openUrl(url: string) {
  tauriOpen(url).catch(() => window.open(url, '_blank'));
}

/** blob: set on desktop, where FormData needs the file itself */
export type Picked = { uri: string; name: string; type: string; text: () => Promise<string>; blob?: Blob };

/** A hidden <input type=file>; resolves null when the dialog is closed without a file. */
export function pickFile(images = false): Promise<Picked | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (images) input.accept = 'image/*';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      resolve({ uri: URL.createObjectURL(f), name: f.name, type: f.type || 'application/octet-stream', text: async () => {
        if (f.size > MAX_CONFIG_BYTES) throw new ConfigError(NOT_A_CONFIG);
        return f.text();
      }, blob: f });
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function askNotifications() {}
