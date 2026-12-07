// Split tunneling by app (Android), like AmneziaVPN: all apps, all but the picked ones, or only the picked ones.
import { userMessage } from '@miiboost/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Text, View } from 'react-native';

import Tunnel, { AppInfo, SplitMode } from '../../modules/awg-tunnel';
import { Btn, Card, ErrorText, Eyebrow, F, Hint, Input, Pressable, Screen, TopBar, useTheme } from '../ui';

const MODES: [SplitMode, string, string][] = [
  ['off', 'Все приложения через VPN', 'Как обычно'],
  ['except', 'Все, кроме выбранных', 'Выбранные приложения работают без VPN, например банки или Госуслуги'],
  ['only', 'Только выбранные', 'Через VPN идут только отмеченные приложения, остальные — напрямую'],
];

export function SplitTunnel({ onBack }: { onBack: () => void }) {
  const { C, s } = useTheme();
  const [apps, setApps] = useState<AppInfo[] | null>(null);
  const [mode, setMode] = useState<SplitMode>('off');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const saved = useRef({ mode: 'off' as SplitMode, apps: '' });
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    Promise.all([Tunnel.listApps(), Tunnel.getSplit()])
      .then(([list, sp]) => {
        // picked apps first, once: re-sorting on every tick would move the focused row away from a TV remote
        const was = new Set(sp.apps);
        setApps([...list.filter((a) => was.has(a.pkg)), ...list.filter((a) => !was.has(a.pkg))]);
        setMode(sp.mode);
        setPicked(new Set(sp.apps));
        saved.current = { mode: sp.mode, apps: [...sp.apps].sort().join(',') };
      })
      .catch((e) => setError(userMessage(e, 'Не удалось получить список приложений')));
  }, []);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = apps ?? [];
    return t ? list.filter((a) => a.label.toLowerCase().includes(t) || a.pkg.includes(t)) : list;
  }, [apps, q]);

  const pickedNow = [...picked].sort().join(',');
  const dirty = mode !== saved.current.mode || (mode !== 'off' && pickedNow !== saved.current.apps);
  const emptyOnly = mode === 'only' && picked.size === 0;

  const toggle = (pkg: string) => {
    setDone(false);
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(pkg)) n.delete(pkg);
      else n.add(pkg);
      return n;
    });
  };

  const save = async () => {
    if (busy || !dirty || emptyOnly) return;
    setBusy(true);
    setError('');
    try {
      const list = mode === 'off' ? [] : [...picked];
      await Tunnel.setSplit(mode, list);
      saved.current = { mode, apps: [...list].sort().join(',') };
      setDone(true);
    } catch (e) {
      setError(userMessage(e, 'Не удалось сохранить. Попробуйте ещё раз'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen top={<TopBar onBack={onBack} title="Раздельный туннель" />}>
      <Card>
        <Eyebrow>Какие приложения идут через VPN</Eyebrow>
        {MODES.map(([value, title, sub]) => {
          const on = mode === value;
          return (
            <Pressable
              key={value}
              onPress={() => (setMode(value), setDone(false))}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={{ flexDirection: 'row', gap: 12, alignItems: 'center', padding: 12, borderRadius: 10, borderWidth: 1, borderColor: on ? C.signal : C.line, backgroundColor: on ? C.tint : 'transparent' }}
            >
              <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? C.signal : C.soft, alignItems: 'center', justifyContent: 'center' }}>
                {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.signal }} />}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.strong}>{title}</Text>
                <Text style={s.soft}>{sub}</Text>
              </View>
            </Pressable>
          );
        })}
      </Card>

      {mode !== 'off' && (
        <Card>
          <Eyebrow>{mode === 'except' ? 'Без VPN' : 'Через VPN'}</Eyebrow>
          <Hint>{picked.size ? `Выбрано: ${picked.size}` : 'Отметьте приложения в списке'}</Hint>
          <Input value={q} onChangeText={setQ} placeholder="Поиск приложения" autoCapitalize="none" autoCorrect={false} />
          {apps === null && !error ? (
            <ActivityIndicator color={C.signal} />
          ) : (
            shown.map((a) => {
              const on = picked.has(a.pkg);
              return (
                // the whole row is one target: OK on a TV remote toggles it
                <Pressable
                  key={a.pkg}
                  onPress={() => toggle(a.pkg)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={a.label}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 4 }}
                >
                  <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: on ? C.signal : C.soft, backgroundColor: on ? C.signal : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                    {on && <Text style={{ color: C.paper, fontFamily: F.semi, fontSize: 14, lineHeight: 16 }}>✓</Text>}
                  </View>
                  {a.icon ? <Image source={{ uri: a.icon }} style={{ width: 32, height: 32 }} /> : <View style={{ width: 32 }} />}
                  <View style={{ flex: 1 }}>
                    <Text style={s.strong} numberOfLines={1}>
                      {a.label}
                    </Text>
                    <Text style={[s.soft, { fontSize: 12 }]} numberOfLines={1}>
                      {a.pkg}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </Card>
      )}

      <ErrorText text={error} />
      {emptyOnly && <Hint>Выберите хотя бы одно приложение, которое пойдёт через VPN.</Hint>}
      {done && !dirty ? <Hint>Сохранено. Если VPN был включён, он переподключился с новыми настройками.</Hint> : null}
      <Btn title="Сохранить" busy={busy} disabled={!dirty || emptyOnly} onPress={save} />
      <Hint>Если VPN включён, при сохранении он переподключится на пару секунд.</Hint>
    </Screen>
  );
}
