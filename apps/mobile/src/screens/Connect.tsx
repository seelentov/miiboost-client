import { ApiError, Me, versionLess } from '@miiboost/core';
import * as Application from 'expo-application';
import * as SecureStore from 'expo-secure-store';
import { useEventListener } from 'expo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import Tunnel from '../../modules/awg-tunnel';
import { Account, PAY_URL, api, connect } from '../session';
import { Btn, Card, Cut, ErrorText, Eyebrow, F, Hint, Icon, IconBtn, Screen, TopBar, useTheme } from '../ui';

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
  const { C, s } = useTheme();
  const [phase, setPhase] = useState<Phase>('off');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [me, setMe] = useState<Me | null>(null);
  const [update, setUpdate] = useState<{ url: string; required: boolean } | null>(null);
  // the ID and key are the only way support can find the account: ask to save them until the user says it is done
  const [saveNote, setSaveNote] = useState(false);
  useEffect(() => {
    SecureStore.getItemAsync('save_note_ok').then((v) => setSaveNote(v !== '1'));
  }, []);
  const startedAt = useRef(0);
  // true from the tap until connect() returns: the tunnel isn't up yet while we ask for permissions
  // and fetch the config, and the 2 s poll must not show "Отключено" in between
  const pending = useRef(false);

  const refreshStatus = useCallback(async () => {
    const st = await Tunnel.status();
    if (!st.connected) return setPhase(pending.current ? 'connecting' : 'off');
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
        pending.current = true;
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
      pending.current = false;
      setBusy(false);
      refreshStatus();
    }
  };

  const look = {
    off: { color: C.signal, label: 'Отключено', hint: 'Нажмите, чтобы подключиться', eyebrow: undefined },
    connecting: { color: C.warn, label: 'Подключаемся…', hint: 'Обычно это занимает пару секунд', eyebrow: 'warn' as const },
    stuck: { color: C.warn, label: 'Нет связи с сервером', hint: 'Проверьте интернет. Если не поможет — отключитесь и подключитесь снова', eyebrow: 'warn' as const },
    on: { color: C.ok, label: 'Подключено', hint: 'Интернет идёт через защищённый канал', eyebrow: 'ok' as const },
  }[phase];
  const expired = me?.expired && me.expires_at && new Date(me.expires_at).getFullYear() < 2900;
  const endless = me && new Date(me.expires_at).getFullYear() > 2900;

  if (update?.required) {
    return (
      <Screen top={<TopBar />}>
        <Card style={{ marginTop: 40 }}>
          <Text style={s.h2}>Нужно обновить приложение</Text>
          <Hint>Эта версия больше не работает. Скачайте новую — вход сохранится.</Hint>
          <Btn title="Скачать обновление" onPress={() => Linking.openURL(update.url)} />
        </Card>
      </Screen>
    );
  }

  const filled = phase === 'off' || phase === 'on';
  return (
    <Screen top={<TopBar right={<IconBtn name="settings" label="Настройки" onPress={onSettings} />} />}>
      {update && (
        <Pressable onPress={() => Linking.openURL(update.url)} accessibilityRole="button">
          <Card tint>
            <Text style={s.strong}>Вышла новая версия приложения</Text>
            <Text style={[s.soft, { color: C.signal }]}>Нажмите, чтобы скачать</Text>
          </Card>
        </Pressable>
      )}

      <View style={st.center}>
        <Pressable
          onPress={toggle}
          disabled={busy || (phase === 'off' && !!expired)}
          accessibilityRole="button"
          accessibilityLabel={phase === 'off' ? 'Подключить' : 'Отключить'}
          style={({ pressed }) => [pressed && { transform: [{ scale: 0.97 }] }, phase === 'off' && expired && { opacity: 0.5 }]}
        >
          <Cut
            cut={44}
            fill={filled ? look.color : phase === 'connecting' || phase === 'stuck' ? C.warnTint : undefined}
            stroke={filled ? undefined : phase === 'connecting' ? C.warnTint : look.color}
            strokeWidth={phase === 'connecting' ? 5 : 3}
            comet={phase === 'connecting' ? look.color : undefined}
            style={st.power}
          >
            <Icon name="power" size={56} color={filled ? '#FFFFFF' : look.color} />
            <Text style={[st.powerText, { color: filled ? '#FFFFFF' : look.color }]}>{phase === 'off' ? 'Подключить' : 'Отключить'}</Text>
          </Cut>
        </Pressable>
        <Text style={[s.h2, { color: look.color, fontSize: 20, marginTop: 8 }]} accessibilityLiveRegion="polite">
          {look.label}
        </Text>
        <Text style={[s.soft, { textAlign: 'center' }]}>{look.hint}</Text>
      </View>

      <ErrorText text={error} />

      <Card>
        <Eyebrow color={expired ? 'warn' : endless ? 'ok' : undefined}>Подписка</Eyebrow>
        <Text style={s.p}>{me ? subscriptionText(me) : 'Загружаем данные аккаунта…'}</Text>
        {noTrial && expired && <Hint>Бесплатный час уже использован на этом устройстве или в этой сети.</Hint>}
        {/* iOS: App Store rules forbid pointing to outside payment */}
        {Platform.OS !== 'ios' && me && !endless && (
          <Btn title="Продлить подписку" kind={expired ? 'primary' : 'ghost'} onPress={() => Linking.openURL(`${PAY_URL}/?token=${account.token}`)} />
        )}
      </Card>

      {saveNote && (
        <Card tint>
          <Text style={s.p}>
            Сохраните ID и ключ для входа из настроек, например в заметках. Мы не спрашиваем телефон и почту, поэтому по ним найдём ваш аккаунт, если понадобится помощь или вы смените телефон.
          </Text>
          <View style={s.row}>
            <Btn title="Открыть" kind="ghost" style={{ flex: 1 }} onPress={onSettings} />
            <Btn
              title="Сохранил"
              kind="ghost"
              style={{ flex: 1 }}
              onPress={() => {
                setSaveNote(false);
                SecureStore.setItemAsync('save_note_ok', '1');
              }}
            />
          </View>
        </Card>
      )}

      <Btn title="Как это работает?" kind="link" onPress={() => onHelp('start')} />
    </Screen>
  );
}

const st = StyleSheet.create({
  center: { alignItems: 'center', gap: 8, marginVertical: 20 },
  power: { width: 210, height: 210, alignItems: 'center', justifyContent: 'center', gap: 10 },
  powerText: { fontFamily: F.semi, fontSize: 17 },
});
