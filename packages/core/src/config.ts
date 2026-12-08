// Parsing of what a VIP client brings: an AmneziaWG/WireGuard .conf or a vpn:// link.
import { inflate } from 'pako';

/** An error whose message is written for the user. Anything else (native modules, JS internals) is shown
 * as a plain fallback text instead of "Call to function … has been rejected". */
export class UserError extends Error {
  readonly userFacing = true;
}

export class ConfigError extends UserError {}

export function userMessage(e: unknown, fallback: string): string {
  return (e as any)?.userFacing === true && (e as Error).message ? (e as Error).message : fallback;
}

export const NOT_A_CONFIG = 'Это не файл подключения. Нужен файл .conf, который вы получили от нас';
/** Our .conf files are under 1 KB; anything this big is the wrong file and must not be read into memory. */
export const MAX_CONFIG_BYTES = 64 * 1024;

/** Returns the PrivateKey of a .conf, or throws ConfigError when the text is not a usable config. */
export function configPrivateKey(conf: string): string {
  let key = '';
  let hasPeer = false;
  let hasEndpoint = false;
  for (const raw of conf.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^\[peer\]$/i.test(line)) hasPeer = true;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim();
    if (k === 'PrivateKey') key = v;
    if (k === 'Endpoint' && v) hasEndpoint = true;
  }
  if (!/^[A-Za-z0-9+/]{43}=$/.test(key) || !hasPeer || !hasEndpoint) {
    throw new ConfigError(NOT_A_CONFIG);
  }
  return key;
}

function base64UrlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Decodes an Amnezia "vpn://" link to the .conf text inside it.
 * Format: "vpn://" + base64url(4-byte big-endian length + zlib(JSON)); the config is
 * JSON.parse(containers[0].awg.last_config).config.
 */
export function decodeVpnLink(link: string): string {
  const fail = () => new ConfigError('Ссылка не распознана. Скопируйте её целиком, начиная с vpn://');
  const body = link.trim().replace(/^vpn:\/\//i, '');
  if (!body || body === link.trim()) throw fail();
  try {
    const raw = base64UrlToBytes(body);
    const json = JSON.parse(new TextDecoder().decode(inflate(raw.subarray(4))));
    const container = (json.containers ?? []).find((c: any) => c?.awg?.last_config) ?? json.containers?.[0];
    const conf: string = JSON.parse(container.awg.last_config).config;
    configPrivateKey(conf);
    return conf;
  } catch (e) {
    if (e instanceof ConfigError) throw e;
    throw fail();
  }
}

/** Accepts either a .conf text or a vpn:// link and returns the .conf text. */
export function normalizeConfig(input: string): string {
  const t = input.trim();
  if (/^vpn:\/\//i.test(t)) return decodeVpnLink(t);
  configPrivateKey(t);
  return t;
}

/** hex sha256 of the PrivateKey string: what /api/app/login type=vip expects (the key never leaves the device). */
export async function vipKeyHash(conf: string, sha256Hex: (s: string) => Promise<string>): Promise<string> {
  return sha256Hex(configPrivateKey(conf));
}

/** A site key (JWT) as people copy it: maybe with spaces, line breaks or a "Bearer " prefix; '' if it is not one. */
export function siteKeyFrom(text: string): string {
  const k = text.trim().replace(/^bearer\s+/i, '').replace(/\s+/g, '');
  return /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(k) ? k : '';
}

/** Most sites people add for split tunneling; a longer list only slows down connecting. */
export const MAX_SITES = 50;

/**
 * A site as people paste it ("https://www.Wikipedia.org/path", "vk.com:443", "пример.рф") → its host name
 * without "www.", lower case; an IPv4 address or network ("203.0.113.5", "203.0.113.0/24") as it is;
 * '' if it is neither. The native side adds "www." back and punycodes names.
 */
export function siteFrom(text: string): string {
  const ip = text.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/);
  if (ip) {
    const o = ip.slice(1, 5).map(Number);
    const bits = ip[5] === undefined ? 32 : Number(ip[5]);
    // wider than /8 would take most of the internet out of (or into) the tunnel by a typo
    return o.every((x) => x <= 255) && bits >= 8 && bits <= 32 ? o.join('.') + (bits < 32 ? '/' + bits : '') : '';
  }
  let h = text.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  h = h.split(/[/?#\s]/)[0].replace(/:\d+$/, '').replace(/\.$/, '').replace(/^www\./, '');
  return /^(?=.{3,253}$)([\p{L}\p{N}]([\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+[\p{L}]{2,63}$/u.test(h) ? h : '';
}
