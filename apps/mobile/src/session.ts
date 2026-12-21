// Account and connection state that survives app restarts (token, slot, last config).
import { Api, ApiError, LoginResult, LoginType, normalizeConfig, UserError, vipKeyHash } from '@miiboost/core';
import * as Crypto from 'expo-crypto';

import Tunnel from '../modules/awg-tunnel';
import { askNotifications, deviceId, deviceLabel, httpFetch, platformName, store } from './platform';

export { deviceId, deviceLabel } from './platform';

/** Tried in order; add mirror domains here when the main one gets blocked. */
export const BASE_URLS = ['https://miiboost.ru'];
export const PAY_URL = 'https://miiboost.ru/payments';

export const api = new Api({ baseUrls: BASE_URLS, fetch: httpFetch });

const K = { token: 'token', userId: 'user_id', slot: 'slot' } as const;
// The last config and whose it is ("<user_id>:<slot>"). Kept across "Выйти": logging back in within a few
// minutes, the server still sees the old tunnel online and won't hand the config out again.
const CONFIG = 'config';
const CONFIG_OWNER = 'config_owner';

async function saveConfig(a: Account, config: string) {
  await store.set(CONFIG, config);
  await store.set(CONFIG_OWNER, `${a.userId}:${a.slot}`);
}

async function cachedConfig(a: Account): Promise<string | null> {
  return (await store.get(CONFIG_OWNER)) === `${a.userId}:${a.slot}` ? store.get(CONFIG) : null;
}

export type Account = { token: string; userId: string; slot: number };

async function save(r: LoginResult, config?: string): Promise<Account> {
  await store.set(K.token, r.token);
  await store.set(K.userId, r.user_id);
  await store.set(K.slot, String(r.slot));
  api.token = r.token;
  const account = { token: r.token, userId: r.user_id, slot: r.slot };
  if (config) await saveConfig(account, config);
  return account;
}

/** The saved account, or the one this device was logged into before a reinstall, or null. */
export async function loadAccount(): Promise<Account | null> {
  const token = await store.get(K.token);
  if (token) {
    api.token = token;
    return {
      token,
      userId: (await store.get(K.userId)) ?? '',
      slot: Number((await store.get(K.slot)) ?? '1'),
    };
  }
  try {
    return await save(await api.login(await deviceId(), platformName, 'restore'));
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** Returns the account and whether the free hour was refused (one per device, a few per network). */
export async function login(type: LoginType, input = ''): Promise<{ account: Account; noTrial: boolean }> {
  let r: LoginResult;
  let config: string | undefined;
  if (type === 'vip') {
    config = normalizeConfig(input);
    const hash = await vipKeyHash(config, (s) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, s));
    r = await api.login(await deviceId(), platformName, 'vip', { key_hash: hash });
  } else if (type === 'key') {
    r = await api.login(await deviceId(), platformName, 'key', { key: input.trim() });
  } else {
    r = await api.login(await deviceId(), platformName, 'new');
  }
  return { account: await save(r, config), noTrial: r.no_trial };
}

export async function logout(): Promise<void> {
  await Tunnel.forget().catch(() => {});
  await api.logout(await deviceId()).catch(() => {}); // offline logout still clears this phone
  for (const k of Object.values(K)) await store.del(k);
  api.token = '';
}

const CRASH_NAMES = { java: 'сбой приложения', native: 'сбой нативной части (AWG/Xray)', anr: 'зависание (ANR)' };
const CHUNK = 3900; // the server takes up to 4000 characters per message

/**
 * The last crash (found on this launch) goes to support as a new ticket: what happened first, then the log
 * in parts. Not marked sent when the network or the server refuses, so the next launch tries again.
 */
export async function reportCrash(): Promise<void> {
  const c = await Tunnel.lastCrash();
  if (!c) return;
  // a new ticket needs an email: the one from the user's last ticket, else ours (replies still show in the app)
  const email = (await api.supportTicket().catch(() => null))?.email || 'crash@miiboost.ru';
  const form = new FormData();
  form.append('email', email);
  form.append('text', `Автоотчёт: ${CRASH_NAMES[c.kind]}, ${new Date(c.timestamp).toISOString()}\n${c.description}`.slice(0, CHUNK));
  form.append('device_id', await deviceId());
  form.append('platform', await deviceLabel());
  const t = await api.supportSend(form);
  for (let i = 0; i < c.log.length; i += CHUNK) {
    const part = new FormData();
    part.append('text', c.log.slice(i, i + CHUNK));
    await api.supportSend(part, t.token);
  }
  await Tunnel.ackCrash(c.timestamp);
}

/**
 * Connects the tunnel: asks for the VPN permission, takes this device's config from the server
 * (automatic server choice) and falls back to the last one when the server can't be reached.
 */
export async function connect(account: Account): Promise<void> {
  await askNotifications();
  if (!(await Tunnel.prepare())) {
    throw new UserError('Разрешите приложению подключение: без этого защищённый канал не включится');
  }
  let config: string;
  let vless = ''; // empty: the tunnel keeps the fallback config it saved last time
  try {
    const srv = await api.bestServer();
    config = await api.config(srv.id, account.slot, await deviceId());
    await saveConfig(account, config);
    // fetched now, while the site is reachable: under a whitelist only the VLESS entries get through
    vless = (await api.vlessConfig(srv.id, account.slot, await deviceId()).catch(() => null)) ?? '';
  } catch (e) {
    const cached = await cachedConfig(account);
    // offline or our own config is "online" (e.g. reconnecting): the saved config is still ours
    if (!cached || !(e instanceof ApiError) || (e.status !== 0 && e.status !== 409)) throw e;
    config = cached;
  }
  await Tunnel.connect(config, vless);
}
