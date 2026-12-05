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

const K = { token: 'token', userId: 'user_id', slot: 'slot', config: 'config' } as const;

export type Account = { token: string; userId: string; slot: number };

function deviceId(): string {
  // ANDROID_ID: stable across reinstalls for the same signing key, so the login comes back
  return Platform.OS === 'android' ? Application.getAndroidId() : (Application.applicationId ?? 'unknown');
}

async function save(r: LoginResult, config?: string): Promise<Account> {
  await SecureStore.setItemAsync(K.token, r.token);
  await SecureStore.setItemAsync(K.userId, r.user_id);
  await SecureStore.setItemAsync(K.slot, String(r.slot));
  if (config) await SecureStore.setItemAsync(K.config, config);
  else await SecureStore.deleteItemAsync(K.config);
  api.token = r.token;
  return { token: r.token, userId: r.user_id, slot: r.slot };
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
    config = await api.config(srv.id, account.slot);
    await SecureStore.setItemAsync(K.config, config);
  } catch (e) {
    const cached = await SecureStore.getItemAsync(K.config);
    // offline or our own config is "online" (e.g. reconnecting): the saved config is still ours
    if (!cached || !(e instanceof ApiError) || (e.status !== 0 && e.status !== 409)) throw e;
    config = cached;
  }
  await Tunnel.connect(config);
}
