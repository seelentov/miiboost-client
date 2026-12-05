import { ApiError, Me, versionLess } from '@miiboost/core';
import * as Application from 'expo-application';
import { useEventListener } from 'expo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import Tunnel from '../../modules/awg-tunnel';
import { Account, PAY_URL, api, connect } from '../session';
import { Btn, C, Card, ErrorText, Header, Hint, Screen, s } from '../ui';

type Phase = 'off' | 'connecting' | 'on' | 'stuck';

const HANDSHAKE_FRESH_MS = 3 * 60 * 1000;
const STUCK_AFTER_MS = 20 * 1000;

function subscriptionText(me: Me): string {
  const until = new Date(me.expires_at);
  if (until.getFullYear() > 2900) return 'Подписка бессрочная';
  if (me.expired) return 'Подписка закончилась';
  return `Подписка до ${until.toLocaleDateString('ru-RU')} · осталось ${me.remaining_text}`;
}

export function Connect({
  account,
  noTrial,
  onSettings,
  onHelp,
  onLoggedOut,
}: {
  account: Account;
  noTrial: boolean;
  onSettings: () => void;
  onHelp: (topic: string) => void;
  onLoggedOut: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('off');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [me, setMe] = useState<Me | null>(null);
  const [update, setUpdate] = useState<{ url: string; required: boolean } | null>(null);
  const startedAt = useRef(0);

  const refreshStatus = useCallback(async () => {
    const st = await Tunnel.status();
    if (!st.connected) return setPhase('off');
    const fresh = st.lastHandshakeMs > 0 && Date.now() - st.lastHandshakeMs < HANDSHAKE_FRESH_MS;
    if (fresh) return setPhase('on');
    setPhase(startedAt.current && Date.now() - startedAt.current > STUCK_AFTER_MS ? 'stuck' : 'connecting');
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      setMe(await api.me());
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onLoggedOut();
    }
  }, [onLoggedOut]);

  useEffect(() => {
    refreshStatus();
    refreshMe();
    const current = Application.nativeApplicationVersion ?? '0.0.0';
    api
      .version(Platform.OS)
      .then((v) => v && versionLess(current, v.latest) && setUpdate({ url: v.url, required: versionLess(current, v.min) }))
      .catch(() => {});
    const poll = setInterval(refreshStatus, 2000);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && (refreshStatus(), refreshMe()));
    return () => {
      clearInterval(poll);
      sub.remove();
    };
  }, [refreshStatus, refreshMe]);

  useEventListener(Tunnel, 'onStateChange', () => refreshStatus());

  const toggle = async () => {
    setError('');
    setBusy(true);
    try {
      if (phase === 'off') {
        startedAt.current = Date.now();
        setPhase('connecting');
        await connect(account);
      } else {
        startedAt.current = 0;
        await Tunnel.disconnect();
      }
    } catch (e: any) {
      setError(e?.message || 'Не удалось подключиться. Попробуйте ещё раз');
      if (e instanceof ApiError && e.status === 403) refreshMe();
    } finally {
      setBusy(false);
      refreshStatus();
    }
  };

  const look = {
    off: { color: C.soft, label: 'Отключено', hint: 'Нажмите, чтобы подключиться' },
    connecting: { color: C.warn, label: 'Подключаемся…', hint: 'Обычно это занимает пару секунд' },
    stuck: { color: C.warn, label: 'Нет связи с сервером', hint: 'Проверьте интернет. Если не поможет — отключитесь и подключитесь снова' },
    on: { color: C.ok, label: 'Подключено', hint: 'Интернет работает через защищённый канал' },
  }[phase];
  const expired = me?.expired && me.expires_at && new Date(me.expires_at).getFullYear() < 2900;

  if (update?.required) {
    return (
      <Screen>
        <Card style={{ marginTop: 40 }}>
          <Text style={s.h2}>Нужно обновить приложение</Text>
          <Hint>Эта версия больше не работает. Скачайте новую — вход сохранится.</Hint>
          <Btn title="Скачать обновление" onPress={() => Linking.openURL(update.url)} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title="Miiboost" right={<Btn title="Настройки" kind="link" onPress={onSettings} />} />

      {update && (
        <Pressable onPress={() => Linking.openURL(update.url)} accessibilityRole="button">
          <Card style={{ backgroundColor: '#EAF3FC' }}>
            <Text style={s.p}>Вышла новая версия приложения. Нажмите, чтобы скачать.</Text>
          </Card>
        </Pressable>
      )}

      <View style={st.center}>
        <Pressable
          onPress={toggle}
          disabled={busy || (phase === 'off' && !!expired)}
          accessibilityRole="button"
          accessibilityLabel={phase === 'off' ? 'Подключить' : 'Отключить'}
          style={({ pressed }) => [st.power, { borderColor: look.color }, pressed && { transform: [{ scale: 0.97 }] }]}
        >
          <View style={[st.powerInner, { backgroundColor: look.color }]}>
            <Text style={st.powerText}>{phase === 'off' ? 'Подключить' : 'Отключить'}</Text>
          </View>
        </Pressable>
        <Text style={[st.status, { color: look.color }]}>{look.label}</Text>
        <Hint>{look.hint}</Hint>
      </View>

      <ErrorText text={error} />

      <Card>
        <Text style={s.p}>{me ? subscriptionText(me) : 'Загружаем данные аккаунта…'}</Text>
        {noTrial && expired && <Hint>Бесплатный час уже использован на этом устройстве или в этой сети.</Hint>}
        {/* iOS: App Store rules forbid pointing to outside payment */}
        {Platform.OS !== 'ios' && me && new Date(me.expires_at).getFullYear() < 2900 && (
          <Btn title="Продлить подписку" kind={expired ? 'primary' : 'secondary'} onPress={() => Linking.openURL(`${PAY_URL}/?token=${account.token}`)} />
        )}
      </Card>

      <Btn title="Как это работает?" kind="link" onPress={() => onHelp('start')} />
    </Screen>
  );
}

const st = StyleSheet.create({
  center: { alignItems: 'center', gap: 10, marginVertical: 24 },
  power: { width: 200, height: 200, borderRadius: 100, borderWidth: 6, padding: 10 },
  powerInner: { flex: 1, borderRadius: 100, alignItems: 'center', justifyContent: 'center' },
  powerText: { color: '#fff', fontSize: 20, fontWeight: '800' },
  status: { fontSize: 20, fontWeight: '700', marginTop: 8 },
});
