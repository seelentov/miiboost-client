// Account and connection state that survives app restarts (token, slot, last config).
import { Api, ApiError, LoginResult, LoginType, normalizeConfig, vipKeyHash } from '@miiboost/core';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { PermissionsAndroid, Platform } from 'react-native';

import Tunnel from '../modules/awg-tunnel';

/** Tried in order; add mirror domains here when the main one gets blocked. */
export const BASE_URLS = ['https://miiboost.ru'];
export const PAY_URL = 'https://miiboost.ru/payments';

export const api = new Api({ baseUrls: BASE_URLS });

const K = { token: 'token', userId: 'user_id', slot: 'slot' } as const;
// The last config and whose it is ("<user_id>:<slot>"). Kept across "Выйти": logging back in within a few
// minutes, the server still sees the old tunnel online and won't hand the config out again.
const CONFIG = 'config';
const CONFIG_OWNER = 'config_owner';

async function saveConfig(a: Account, config: string) {
  await SecureStore.setItemAsync(CONFIG, config);
  await SecureStore.setItemAsync(CONFIG_OWNER, `${a.userId}:${a.slot}`);
}

async function cachedConfig(a: Account): Promise<string | null> {
  return (await SecureStore.getItemAsync(CONFIG_OWNER)) === `${a.userId}:${a.slot}` ? SecureStore.getItemAsync(CONFIG) : null;
}

export type Account = { token: string; userId: string; slot: number };

/** "Android app 0.2.1 · Pixel 7 · Android 14" for support tickets. */
export function deviceLabel(): string {
  const k = Platform.constants as any;
  const os = Platform.OS === 'android' ? `Android ${k.Release ?? Platform.Version}` : `iOS ${Platform.Version}`;
  const model = [k.Manufacturer, k.Model].filter(Boolean).join(' ');
  return [`${Platform.OS === 'android' ? 'Android' : 'iOS'} app ${Application.nativeApplicationVersion ?? ''}`.trim(), model, os].filter(Boolean).join(' · ');
}

export function deviceId(): string {
  // ANDROID_ID: stable across reinstalls for the same signing key, so the login comes back
  return Platform.OS === 'android' ? Application.getAndroidId() : (Application.applicationId ?? 'unknown');
}

async function save(r: LoginResult, config?: string): Promise<Account> {
  await SecureStore.setItemAsync(K.token, r.token);
  await SecureStore.setItemAsync(K.userId, r.user_id);
  await SecureStore.setItemAsync(K.slot, String(r.slot));
  api.token = r.token;
  const account = { token: r.token, userId: r.user_id, slot: r.slot };
  if (config) await saveConfig(account, config);
  return account;
}

/** The saved account, or the one this device was logged into before a reinstall, or null. */
export async function loadAccount(): Promise<Account | null> {
  const token = await SecureStore.getItemAsync(K.token);
  if (token) {
    api.token = token;
    return {
      token,
      userId: (await SecureStore.getItemAsync(K.userId)) ?? '',
      slot: Number((await SecureStore.getItemAsync(K.slot)) ?? '1'),
    };
  }
  try {
    return await save(await api.login(deviceId(), Platform.OS, 'restore'));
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
    r = await api.login(deviceId(), Platform.OS, 'vip', { key_hash: hash });
  } else if (type === 'key') {
    r = await api.login(deviceId(), Platform.OS, 'key', { key: input.trim() });
  } else {
    r = await api.login(deviceId(), Platform.OS, 'new');
  }
  return { account: await save(r, config), noTrial: r.no_trial };
}

export async function logout(): Promise<void> {
  await Tunnel.forget().catch(() => {});
  await api.logout(deviceId()).catch(() => {}); // offline logout still clears this phone
  for (const k of Object.values(K)) await SecureStore.deleteItemAsync(k);
  api.token = '';
}

/**
 * Connects the tunnel: asks for the VPN permission, takes this device's config from the server
 * (automatic server choice) and falls back to the last one when the server can't be reached.
 */
export async function connect(account: Account): Promise<void> {
  // the "Mii Boost подключён" notification with the "Отключить" button needs this on Android 13+;
  // a refusal only hides the notification
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => {});
  }
  if (!(await Tunnel.prepare())) {
    throw new Error('Разрешите приложению подключение: без этого защищённый канал не включится');
  }
  let config: string;
  try {
    const srv = await api.bestServer();
    config = await api.config(srv.id, account.slot, deviceId());
    await saveConfig(account, config);
  } catch (e) {
    const cached = await cachedConfig(account);
    // offline or our own config is "online" (e.g. reconnecting): the saved config is still ours
    if (!cached || !(e instanceof ApiError) || (e.status !== 0 && e.status !== 409)) throw e;
    config = cached;
  }
  await Tunnel.connect(config);
}
