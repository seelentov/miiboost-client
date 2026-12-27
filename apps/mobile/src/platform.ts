// Everything that differs between the phone and the desktop (platform.web.ts, Tauri) build.
import { ConfigError, MAX_CONFIG_BYTES, NOT_A_CONFIG } from '@miiboost/core';
import * as Application from 'expo-application';
import { File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Alert, Linking, PermissionsAndroid, Platform } from 'react-native';

/** Sent to /api/app/login and used as the key in /app/version. */
export const platformName: string = Platform.OS;
/** Payment links are allowed everywhere but iOS (App Store rules). */
export const canPay = Platform.OS !== 'ios';
export const isAndroid = Platform.OS === 'android';
/** Split tunneling by app works here. */
export const canSplitApps = isAndroid;

export const store = {
  get: (k: string) => SecureStore.getItemAsync(k),
  set: (k: string, v: string) => SecureStore.setItemAsync(k, v),
  del: (k: string) => SecureStore.deleteItemAsync(k),
};

export function appVersion(): string {
  return Application.nativeApplicationVersion ?? '0.0.0';
}

/** Resolves when the values above are final (they are from the start on the phone). */
export const ready = Promise.resolve();

/** The server's device id rule: [A-Za-z0-9_-]{8,128}. */
export async function deviceId(): Promise<string> {
  // ANDROID_ID: stable across reinstalls for the same signing key, so the login comes back
  if (Platform.OS === 'android') return Application.getAndroidId();
  // iOS: the vendor id changes after all our apps are removed, so the first one is kept in the Keychain,
  // which survives a reinstall
  let id = await SecureStore.getItemAsync('ios_device_id');
  if (!id) {
    id = 'ios-' + ((await Application.getIosIdForVendorAsync()) ?? Math.random().toString(36).slice(2) + Date.now().toString(36));
    await SecureStore.setItemAsync('ios_device_id', id);
  }
  return id;
}

/** "Android app 0.2.1 · Pixel 7 · Android 14" for support tickets. */
export async function deviceLabel(): Promise<string> {
  const k = Platform.constants as any;
  const os = Platform.OS === 'android' ? `Android ${k.Release ?? Platform.Version}` : `iOS ${Platform.Version}`;
  const model = [k.Manufacturer, k.Model].filter(Boolean).join(' ');
  return [`${Platform.OS === 'android' ? 'Android' : 'iOS'} app ${appVersion()}`, model, os].filter(Boolean).join(' · ');
}

/** Android: none, Connect times a request on a warm OkHttp connection instead. */
export const tcpPing: ((host: string) => Promise<number>) | null = null;

/** fetch for the API client (the desktop one goes through Rust: no CORS there). */
export const httpFetch: typeof fetch = (...a) => fetch(...a);

/** A yes/no question; resolves true on yes. */
export function confirmAsk(title: string, message: string, yes: string): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Отмена', style: 'cancel', onPress: () => resolve(false) },
      { text: yes, style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }),
  );
}

export function openUrl(url: string) {
  Linking.openURL(url);
}

/** blob: set on desktop, where FormData needs the file itself */
export type Picked = { uri: string; name: string; type: string; text: () => Promise<string>; blob?: Blob };

export async function pickFile(images = false): Promise<Picked | null> {
  const res = await File.pickFileAsync(images ? ({ mimeTypes: ['image/*'] } as any) : undefined);
  if (res.canceled) return null;
  const f = res.result;
  const text = async () => {
    if ((f.size ?? 0) > MAX_CONFIG_BYTES) throw new ConfigError(NOT_A_CONFIG); // a video picked by mistake ran out of memory
    return f.text();
  };
  return { uri: f.uri, name: f.name || 'image.jpg', type: f.type || 'image/jpeg', text };
}

/** The "Mii Boost подключён" notification with "Отключить" needs this on Android 13+; a refusal only hides it. */
export async function askNotifications() {
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => {});
  }
}
