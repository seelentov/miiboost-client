// Client for the miiboost.ru API. The app uses the site chat endpoints with the token it gets
// from /api/app/login, so app and site always show the same account.

export class ApiError extends Error {
  readonly userFacing = true; // see userMessage in config.ts
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type LoginType = 'restore' | 'new' | 'vip' | 'key';

export interface LoginResult {
  token: string;
  user_id: string;
  slot: number;
  no_trial: boolean;
}

export interface Me {
  user_id: string;
  banned: boolean;
  active: boolean;
  expired: boolean;
  expires_at: string;
  remaining_text: string;
  /** on the free trial hour (servers older than 2026-12-05 don't send it) */
  trial?: boolean;
  endless?: boolean;
}

export interface BestServer {
  id: number;
  name: string;
  region_name: string;
  type: string;
}

export interface SupportMessage {
  id: number;
  from_admin: boolean;
  text: string;
  file_url?: string;
  created_at: string;
}

export interface SupportTicket {
  id: number;
  token: string;
  email: string;
  closed: boolean;
  messages: SupportMessage[];
}

export interface VersionInfo {
  latest: string;
  min: string;
  url: string;
}

export interface ApiOptions {
  /** Tried in order; the first that answers wins and is tried first next time. */
  baseUrls: string[];
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** The update manifest lives in the client repo (version.json); the site serves the same file at /app/version.
 * Read directly from GitHub when the site is unreachable, so apps can still update if the site gets blocked. */
export const VERSION_URL = 'https://raw.githubusercontent.com/seelentov/miiboost-client/main/version.json';

const NETWORK_ERROR = 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз';

export class Api {
  private urls: string[];
  private fetch: typeof fetch;
  private timeoutMs: number;
  token = '';

  constructor(opts: ApiOptions) {
    this.urls = [...opts.baseUrls];
    this.fetch = opts.fetch ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 20000;
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.token) headers.set('Authorization', `Bearer ${this.token}`);
    // a mobile network often drops the first request after a switch; repeat what is safe to repeat
    // (reads and the device login, which returns the same account twice) but never a support message
    const tries = !init.method || init.method === 'GET' || path.startsWith('/api/app/') ? 2 : 1;
    let reason = '';
    for (let i = 0; i < this.urls.length; i++) {
      const base = this.urls[i];
      for (let t = 0; t < tries; t++) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
        try {
          const res = await this.fetch(base + path, { ...init, headers, signal: ctrl.signal });
          // the backend behind this domain is down: try the next domain
          if (res.status >= 500 && i < this.urls.length - 1) break;
          if (i > 0) this.urls = [base, ...this.urls.filter((u) => u !== base)];
          return res;
        } catch (e: any) {
          reason = ctrl.signal.aborted ? 'сервер не ответил' : String(e?.message || e);
        } finally {
          clearTimeout(timer);
        }
      }
    }
    throw new ApiError(0, reason ? `${NETWORK_ERROR} (${reason})` : NETWORK_ERROR);
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await this.request(path, init);
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      throw new ApiError(res.status, NETWORK_ERROR);
    }
    if (!res.ok) throw new ApiError(res.status, body?.error || 'Что-то пошло не так. Попробуйте ещё раз');
    return body as T;
  }

  private post<T>(path: string, data: unknown): Promise<T> {
    return this.json<T>(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  }

  login(deviceId: string, platform: string, type: LoginType, extra: { key_hash?: string; key?: string } = {}) {
    return this.post<LoginResult>('/api/app/login', { device_id: deviceId, platform, type, ...extra });
  }

  logout(deviceId: string) {
    return this.post<{ ok: boolean }>('/api/app/logout', { device_id: deviceId });
  }

  me() {
    return this.json<Me>('/api/chat/me');
  }

  bestServer() {
    return this.json<BestServer>('/api/chat/best-server');
  }

  /** Xray JSON for the VLESS fallback of the same slot (used when AWG gets no handshake); null if the server has it off. */
  async vlessConfig(serverId: number, slot: number, deviceId: string): Promise<string | null> {
    const res = await this.request(`/api/app/tunnel/${serverId}?slot=${slot}&device_id=${encodeURIComponent(deviceId)}&fmt=vless`);
    return res.ok ? res.text() : null;
  }

  /** The device's config on a server. 409 = this config is online on another device right now
   * (the server lets the device that holds the slot through: the online peer is its own old tunnel). */
  async config(serverId: number, slot: number, deviceId: string): Promise<string> {
    const res = await this.request(`/api/app/tunnel/${serverId}?slot=${slot}&device_id=${encodeURIComponent(deviceId)}`);
    const text = await res.text();
    if (!res.ok) {
      let msg = 'Не удалось получить настройки подключения';
      try {
        msg = JSON.parse(text).error || msg;
      } catch {}
      if (res.status === 409) msg = 'Этот аккаунт сейчас подключён с другого устройства на этом же месте';
      throw new ApiError(res.status, msg);
    }
    return text;
  }

  /** The user's latest support ticket (found by the login token), or null. */
  async supportTicket(): Promise<SupportTicket | null> {
    try {
      return await this.json<SupportTicket>('/api/support/ticket');
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  }

  /** New ticket (form: email, text, file?) or a message to an existing one (form: token, text, file?). */
  supportSend(form: FormData, ticketToken?: string): Promise<SupportTicket> {
    if (ticketToken) form.append('token', ticketToken);
    else form.append('source', 'app');
    return this.json<SupportTicket>(ticketToken ? '/api/support/message' : '/api/support/ticket', { method: 'POST', body: form });
  }

  /** Absolute URL for a support attachment (file_url from the API is a path). */
  absolute(path: string): string {
    return this.urls[0] + path;
  }

  async version(platform: string): Promise<VersionInfo | null> {
    let all: Record<string, VersionInfo>;
    try {
      all = await this.json<Record<string, VersionInfo>>('/app/version');
    } catch {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
      try {
        const res = await this.fetch(VERSION_URL, { signal: ctrl.signal });
        if (!res.ok) return null;
        all = await res.json();
      } finally {
        clearTimeout(timer);
      }
    }
    return all[platform] ?? null;
  }
}

/** "1.2.10" > "1.2.9" */
export function versionLess(a: string, b: string): boolean {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0;
  }
  return false;
}
