import { ApiError, Me, userMessage, versionLess } from '@miiboost/core';
import { useEventListener } from 'expo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import Tunnel from '../../modules/awg-tunnel';
import { appVersion, canPay, openUrl, platformName, store, tcpPing } from '../platform';
import { Account, BASE_URLS, PAY_URL, api, connect } from '../session';
import { Pressable, Btn, Card, Cut, ErrorText, Eyebrow, F, Hint, Icon, IconBtn, Screen, TopBar, useTheme } from '../ui';

type Phase = 'off' | 'connecting' | 'on' | 'stuck';

const HANDSHAKE_FRESH_MS = 3 * 60 * 1000;
const STUCK_AFTER_MS = 20 * 1000;

type Stats = { down: number; up: number; ping: number };

/** Mbit/s with one decimal below 10. */
const mbit = (bytesPerSec: number) => {
  const v = (bytesPerSec * 8) / 1e6;
  return v < 10 ? v.toFixed(1) : String(Math.round(v));
};

const clock = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(t / 3600))}:${two(Math.floor((t % 3600) / 60))}:${two(t % 60)}`;
};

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
  // Android installs the APK itself (no browser, works on TV); elsewhere, or if that fails, the browser
  const [updating, setUpdating] = useState('');
  const installUpdate = async () => {
    if (!update || updating === 'Скачиваем обновление…') return;
    if (Platform.OS !== 'android') return openUrl(update.url);
    setUpdating('Скачиваем обновление…');
    try {
      const r = await Tunnel.installUpdate(update.url);
      setUpdating(r === 'permission' ? 'Разрешите установку для Mii Boost и нажмите ещё раз' : '');
    } catch {
      setUpdating('');
      openUrl(update.url);
    }
  };
  // the ID and key are the only way support can find the account: ask to save them until the user says it is done
  const [saveNote, setSaveNote] = useState(false);
  useEffect(() => {
    store.get('save_note_ok').then((v) => setSaveNote(v !== '1'));
  }, []);
  const startedAt = useRef(0);
  // live speed: byte counters of the previous poll; ping: a small request through the tunnel
  const last = useRef<{ rx: number; tx: number; at: number } | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const pings = useRef<number[]>([]);
  // when this connection came up (kept across app restarts, so the timer doesn't reset)
  const [onSince, setOnSince] = useState(0);
  const [now, setNow] = useState(Date.now());
  // true from the tap until connect() returns: the tunnel isn't up yet while we ask for permissions
  // and fetch the config, and the 2 s poll must not show "Отключено" in between
  const pending = useRef(false);
  const [via, setVia] = useState<'awg' | 'vless' | undefined>();

  const refreshStatus = useCallback(async () => {
    const st = await Tunnel.status();
    setVia(st.via);
    if (!st.connected) {
      last.current = null;
      setStats(null);
      return setPhase(pending.current ? 'connecting' : 'off');
    }
    const t = Date.now();
    const prev = last.current;
    if (prev && t > prev.at && st.rxBytes >= prev.rx && st.txBytes >= prev.tx) {
      const dt = (t - prev.at) / 1000;
      setStats((s0) => ({ down: (st.rxBytes - prev.rx) / dt, up: (st.txBytes - prev.tx) / dt, ping: s0?.ping ?? 0 }));
    }
    last.current = { rx: st.rxBytes, tx: st.txBytes, at: t };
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
    const current = appVersion();
    api
      .version(platformName)
      .then((v) => v && versionLess(current, v.latest) && setUpdate({ url: v.url, required: versionLess(current, v.min) }))
      .catch(() => {});
    const poll = setInterval(refreshStatus, 2000);
    // the server counts the time left: without this "осталось 59 мин" stands still while the screen is open
    const mePoll = setInterval(refreshMe, 60000);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && (refreshStatus(), refreshMe()));
    return () => {
      clearInterval(poll);
      clearInterval(mePoll);
      sub.remove();
    };
  }, [refreshStatus, refreshMe]);

  useEventListener(Tunnel, 'onStateChange', () => refreshStatus());
  useEventListener(Tunnel, 'onTrayConnect', () => phase === 'off' && !busy && toggle());

  // session timer: the start is stored so it survives an app restart while the tunnel stays up
  useEffect(() => {
    if (phase === 'off') {
      setOnSince(0);
      store.del('on_since').catch(() => {});
      return;
    }
    if (phase !== 'on' || onSince) return;
    store.get('on_since').then((v) => {
      const saved = Number(v);
      const since = saved > 0 && saved <= Date.now() ? saved : Date.now();
      setOnSince(since);
      if (since !== saved) store.set('on_since', String(since)).catch(() => {});
    });
  }, [phase, onSince]);

  useEffect(() => {
    if (phase !== 'on') return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    // ping = one round trip to the site through the tunnel: a TCP connect on desktop, or a HEAD on the
    // connection the first HEAD left open (OkHttp keeps it); the best of the last 3 hides one-off stalls
    const measure = async () => {
      let ms: number;
      try {
        if (tcpPing) {
          ms = await tcpPing(new URL(BASE_URLS[0]).hostname);
        } else {
          const head = () => fetch(BASE_URLS[0] + '/robots.txt', { method: 'HEAD', cache: 'no-store' });
          await head();
          const t0 = Date.now();
          await head();
          ms = Date.now() - t0;
        }
      } catch {
        return;
      }
      pings.current = [...pings.current.slice(-2), ms];
      const best = Math.min(...pings.current);
      setStats((s0) => ({ down: s0?.down ?? 0, up: s0?.up ?? 0, ping: best }));
    };
    measure();
    const p = setInterval(measure, 10000);
    return () => {
      clearInterval(tick);
      clearInterval(p);
      pings.current = [];
    };
  }, [phase]);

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
      setError(userMessage(e, 'Не удалось подключиться. Попробуйте ещё раз'));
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
    on: { color: C.ok, label: 'Подключено', hint: via === 'vless' ? 'Защищено · резервный канал' : 'Защищено', eyebrow: 'ok' as const },
  }[phase];
  const expired = me?.expired && me.expires_at && new Date(me.expires_at).getFullYear() < 2900;
  const endless = me && (me.endless || new Date(me.expires_at).getFullYear() > 2900);

  if (update?.required) {
    return (
      <Screen top={<TopBar />}>
        <Card style={{ marginTop: 40 }}>
          <Text style={s.h2}>Нужно обновить приложение</Text>
          <Hint>Эта версия больше не работает. Скачайте новую — вход сохранится.</Hint>
          <Btn title="Скачать обновление" busy={updating === 'Скачиваем обновление…'} onPress={installUpdate} />
          {updating ? <Hint>{updating}</Hint> : null}
        </Card>
      </Screen>
    );
  }

  const filled = phase === 'off' || phase === 'on';
  return (
    <Screen top={<TopBar right={<IconBtn name="settings" label="Настройки" onPress={onSettings} />} />}>
      {update && (
        <Pressable onPress={installUpdate} accessibilityRole="button">
          <Card tint>
            <Text style={s.strong}>Вышла новая версия приложения</Text>
            <Text style={[s.soft, { color: C.signal }]}>{updating || (Platform.OS === 'android' ? 'Нажмите, чтобы обновить' : 'Нажмите, чтобы скачать')}</Text>
          </Card>
        </Pressable>
      )}

      <View style={st.center}>
        {phase === 'on' && (
          <Svg width={290} height={290} style={st.glow} pointerEvents="none">
            <Defs>
              <RadialGradient id="powerGlow" cx="50%" cy="50%" r="50%">
                <Stop offset="0.45" stopColor={C.go[0]} stopOpacity={0.3} />
                <Stop offset="1" stopColor={C.go[0]} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width={290} height={290} fill="url(#powerGlow)" />
          </Svg>
        )}
        <Pressable
          onPress={() => !busy && toggle()}
          // not disabled while busy: a disabled view drops the TV-remote focus
          disabled={phase === 'off' && !!expired}
          accessibilityRole="button"
          accessibilityLabel={phase === 'off' ? 'Подключить' : 'Отключить'}
          style={({ pressed }) => [pressed && { transform: [{ scale: 0.97 }] }, phase === 'off' && expired && { opacity: 0.5 }]}
        >
          <Cut
            cut={44}
            fill={filled ? look.color : phase === 'connecting' || phase === 'stuck' ? C.warnTint : undefined}
            gradient={phase === 'on' ? C.go : undefined}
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
        {phase === 'on' ? (
          <Text style={[s.soft, { textAlign: 'center' }]}>
            Защищено · <Text style={{ fontFamily: F.monoBold, color: C.ink }}>{clock(onSince ? now - onSince : 0)}</Text>
          </Text>
        ) : (
          <Text style={[s.soft, { textAlign: 'center' }]}>{look.hint}</Text>
        )}
      </View>

      {phase === 'on' && (
        <View style={st.stats}>
          <Stat label="Загрузка" value={stats ? mbit(stats.down) : '–'} unit="Мб/с" />
          <Stat label="Отдача" value={stats ? mbit(stats.up) : '–'} unit="Мб/с" />
          <Stat label="Пинг" value={stats?.ping ? String(stats.ping) : '–'} unit="мс" />
        </View>
      )}

      <ErrorText text={error} />

      <View style={s.card}>
        <View style={st.subRow}>
          <Eyebrow color={expired ? 'bad' : me?.trial ? 'warn' : endless ? 'ok' : undefined}>Подписка</Eyebrow>
          <Text style={[s.p, { fontSize: 14, flexShrink: 1, textAlign: 'right' }]}>
            {!me ? (
              'Загружаем…'
            ) : endless ? (
              'Бессрочная'
            ) : expired ? (
              <Text style={{ fontFamily: F.semi, color: C.bad }}>Истекла</Text>
            ) : me.trial ? (
              <>
                Пробный час · осталось <Text style={{ fontFamily: F.semi }}>{me.remaining_text}</Text>
              </>
            ) : (
              <>
                Активна · <Text style={{ fontFamily: F.semi }}>{me.remaining_text}</Text>
              </>
            )}
          </Text>
        </View>
        {me && !endless && !expired && (
          <Text style={[s.soft, { fontSize: 13, textAlign: 'right', marginTop: -8 }]}>до {new Date(me.expires_at).toLocaleDateString('ru-RU')}</Text>
        )}
        {noTrial && expired && <Hint>Бесплатный час уже использован на этом устройстве или в этой сети.</Hint>}
        {/* iOS: App Store rules forbid pointing to outside payment */}
        {canPay && me && !endless && (
          <Btn title="Продлить" kind={expired || me.trial ? 'primary' : 'ghost'} onPress={() => openUrl(`${PAY_URL}/?token=${account.token}`)} />
        )}
      </View>

      {saveNote && (
        <Card tint>
          <Text style={s.p}>
            Сохраните ID и ключ для входа из настроек, например в заметках. Мы не спрашиваем телефон и почту, поэтому по ним найдём ваш аккаунт, если понадобится помощь или вы смените устройство.
          </Text>
          <View style={s.row}>
            <Btn title="Открыть" kind="ghost" style={{ flex: 1 }} onPress={onSettings} />
            <Btn
              title="Сохранил"
              kind="ghost"
              style={{ flex: 1 }}
              onPress={() => {
                setSaveNote(false);
                store.set('save_note_ok', '1');
              }}
            />
          </View>
        </Card>
      )}

      <Btn title="Как это работает?" kind="link" onPress={() => onHelp('start')} />
    </Screen>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit: string }) {
  const { C, s } = useTheme();
  return (
    <View style={[s.card, st.stat]} accessible accessibilityLabel={`${label}: ${value} ${unit}`}>
      <Text style={{ fontFamily: F.body, fontSize: 11, color: C.soft }}>{label}</Text>
      <Text style={{ fontFamily: F.monoBold, fontSize: 18, color: C.ink }} numberOfLines={1}>
        {value}
        <Text style={{ fontFamily: F.body, fontSize: 11, color: C.soft }}> {unit}</Text>
      </Text>
    </View>
  );
}

const st = StyleSheet.create({
  center: { alignItems: 'center', gap: 8, marginVertical: 20 },
  glow: { position: 'absolute', top: -40, alignSelf: 'center' },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, padding: 10, gap: 2, borderRadius: 14 },
  subRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  power: { width: 210, height: 210, alignItems: 'center', justifyContent: 'center', gap: 10 },
  powerText: { fontFamily: F.semi, fontSize: 17 },
});
