// Split tunneling, like AmneziaVPN: by app (Android, Windows) and by site (everywhere): all, all but the picked ones, or only them.
import { MAX_SITES, siteFrom, userMessage } from '@miiboost/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Text, View } from 'react-native';

import Tunnel, { AppInfo, SplitMode } from '../../modules/awg-tunnel';
import { canSplitApps, isAndroid } from '../platform';
import { Btn, Card, ErrorText, Eyebrow, F, Hint, Input, Pressable, Screen, TopBar, useTheme } from '../ui';

const APP_MODES: [SplitMode, string, string][] = [
  ['off', 'Все приложения через VPN', 'Как обычно'],
  ['except', 'Все, кроме выбранных', 'Выбранные приложения работают без VPN, например банки'],
  ['only', 'Только выбранные', 'Через VPN идут только отмеченные приложения, остальные — напрямую'],
];
const SITE_MODES: [SplitMode, string, string][] = [
  ['off', 'Все сайты через VPN', 'Как обычно'],
  ['except', 'Все, кроме выбранных', 'Выбранные сайты открываются без VPN'],
  ['only', 'Только выбранные', 'Через VPN идут только эти сайты, остальные — напрямую'],
];

const key = (xs: Iterable<string>) => [...xs].sort().join(',');

export function SplitTunnel({ onBack }: { onBack: () => void }) {
  const { C, s } = useTheme();
  const [apps, setApps] = useState<AppInfo[] | null>(canSplitApps ? null : []);
  const [mode, setMode] = useState<SplitMode>('off');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [siteMode, setSiteMode] = useState<SplitMode>('off');
  // every site added on this screen; unticking keeps its row (and a TV remote's focus) until the next visit
  const [sites, setSites] = useState<string[]>([]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const onSites = sites.filter((x) => !off.has(x));
  const [siteText, setSiteText] = useState('');
  const [siteError, setSiteError] = useState('');
  const [siteQ, setSiteQ] = useState('');
  const saved = useRef({ mode: 'off' as SplitMode, apps: '', siteMode: 'off' as SplitMode, sites: '' });
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    Promise.all([
      canSplitApps ? Tunnel.listApps() : Promise.resolve([] as AppInfo[]),
      canSplitApps ? Tunnel.getSplit() : Promise.resolve({ mode: 'off' as SplitMode, apps: [] as string[] }),
      Tunnel.getSites(),
    ])
      .then(([list, sp, si]) => {
        // picked apps first, once: re-sorting on every tick would move the focused row away from a TV remote
        const was = new Set(sp.apps);
        setApps([...list.filter((a) => was.has(a.pkg)), ...list.filter((a) => !was.has(a.pkg))]);
        setMode(sp.mode);
        // picks the list no longer offers (system apps such as Settings, uninstalled apps) are dropped
        const offered = new Set(list.map((a) => a.pkg));
        setPicked(new Set(sp.apps.filter((p) => offered.has(p))));
        setSiteMode(si.mode);
        setSites(si.sites);
        saved.current = { mode: sp.mode, apps: key(sp.apps), siteMode: si.mode, sites: key(si.sites) };
      })
      .catch((e) => setError(userMessage(e, 'Не удалось загрузить настройки')));
  }, []);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = apps ?? [];
    return t ? list.filter((a) => a.label.toLowerCase().includes(t) || a.pkg.toLowerCase().includes(t)) : list;
  }, [apps, q]);

  const shownSites = useMemo(() => {
    const t = siteQ.trim().toLowerCase();
    return t ? sites.filter((x) => x.includes(t)) : sites;
  }, [sites, siteQ]);

  const appsDirty = mode !== saved.current.mode || (mode !== 'off' && key(picked) !== saved.current.apps);
  const sitesDirty = siteMode !== saved.current.siteMode || (siteMode !== 'off' && key(onSites) !== saved.current.sites);
  const dirty = appsDirty || sitesDirty;
  // Windows "only" works by program, not by address: helper/ipc.go ignores the sites
  const siteSplitOff = !isAndroid && mode === 'only';
  const emptyOnly = (mode === 'only' && picked.size === 0) || (siteMode === 'only' && onSites.length === 0);

  const toggle = (pkg: string) => {
    setDone(false);
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(pkg)) n.delete(pkg);
      else n.add(pkg);
      return n;
    });
  };

  const addApp = async () => {
    const app = await Tunnel.pickApp().catch(() => null);
    if (!app) return;
    setDone(false);
    setApps((list) => [app, ...(list ?? []).filter((a) => a.pkg !== app.pkg)]);
    setPicked((p) => new Set(p).add(app.pkg));
  };

  const addSite = () => {
    if (!siteText.trim()) return;
    const site = siteFrom(siteText);
    if (!site) return setSiteError('Не похоже на сайт или IP. Пример: wikipedia.org или 203.0.113.5');
    if (!sites.includes(site) && onSites.length >= MAX_SITES) return setSiteError(`Можно добавить до ${MAX_SITES} сайтов`);
    setSiteError('');
    setSiteText('');
    setDone(false);
    if (!sites.includes(site)) setSites([...sites, site]);
    setOff((o) => {
      const n = new Set(o);
      n.delete(site);
      return n;
    });
  };

  const save = async () => {
    if (busy || !dirty || emptyOnly) return;
    setBusy(true);
    setError('');
    try {
      if (appsDirty) {
        const list = mode === 'off' ? [] : [...picked];
        await Tunnel.setSplit(mode, list);
        saved.current = { ...saved.current, mode, apps: key(list) };
      }
      if (sitesDirty) {
        const list = siteMode === 'off' ? [] : onSites;
        await Tunnel.setSites(siteMode, list);
        saved.current = { ...saved.current, siteMode, sites: key(list) };
      }
      setDone(true);
    } catch (e) {
      setError(userMessage(e, 'Не удалось сохранить. Попробуйте ещё раз'));
    } finally {
      setBusy(false);
    }
  };

  const modes = (list: [SplitMode, string, string][], value: SplitMode, set: (m: SplitMode) => void) =>
    list.map(([v, title, sub]) => {
      const on = value === v;
      return (
        <Pressable
          key={v}
          onPress={() => (set(v), setDone(false))}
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
    });

  return (
    <Screen top={<TopBar onBack={onBack} title="Раздельный туннель" />}>
      {canSplitApps && (
        <Card>
          <Eyebrow>Приложения</Eyebrow>
          {modes(APP_MODES, mode, setMode)}
        </Card>
      )}

      {canSplitApps && mode !== 'off' && (
        <Card>
          <Eyebrow>{mode === 'except' ? 'Приложения без VPN' : 'Приложения через VPN'}</Eyebrow>
          <Hint>{picked.size ? `Выбрано: ${picked.size}` : 'Отметьте приложения в списке'}</Hint>
          <Input value={q} onChangeText={setQ} placeholder="Поиск приложения" autoCapitalize="none" autoCorrect={false} />
          {!isAndroid && <Btn title="Добавить программу (.exe)" kind="ghost" onPress={addApp} />}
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

      <Card>
        <Eyebrow>Сайты</Eyebrow>
        {siteSplitOff && <Hint>Не действует, пока для приложений выбрано «Только выбранные».</Hint>}
        {modes(SITE_MODES, siteMode, setSiteMode)}
      </Card>

      {siteMode !== 'off' && (
        <Card>
          <Eyebrow>{siteMode === 'except' ? 'Сайты без VPN' : 'Сайты через VPN'}</Eyebrow>
          {/* one control per line: a TV remote moves straight down through them */}
          <Input
            value={siteText}
            onChangeText={(t) => (setSiteText(t), setSiteError(''))}
            onSubmitEditing={addSite}
            placeholder="wikipedia.org или 203.0.113.5"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <Btn title="Добавить сайт" kind="ghost" onPress={addSite} />
          <ErrorText text={siteError} />
          {sites.length > 0 && <Input value={siteQ} onChangeText={setSiteQ} placeholder="Поиск по списку" autoCapitalize="none" autoCorrect={false} />}
          {siteQ.trim() !== '' && shownSites.length === 0 && <Hint>Ничего не найдено</Hint>}
          {shownSites.map((site) => {
            const on = !off.has(site);
            return (
              <Pressable
                key={site}
                onPress={() => {
                  setDone(false);
                  setOff((o) => {
                    const n = new Set(o);
                    if (n.has(site)) n.delete(site);
                    else n.add(site);
                    return n;
                  });
                }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={site}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 4 }}
              >
                <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: on ? C.signal : C.soft, backgroundColor: on ? C.signal : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                  {on && <Text style={{ color: C.paper, fontFamily: F.semi, fontSize: 14, lineHeight: 16 }}>✓</Text>}
                </View>
                <Text style={[s.strong, { flex: 1 }]} numberOfLines={1}>
                  {site}
                </Text>
              </Pressable>
            );
          })}
          {off.size > 0 && <Hint>Сайты без галочки не используются и пропадут из списка при следующем открытии.</Hint>}
          <Hint>Поддомены тоже учитываются: vk.com включает m.vk.com. Можно указать IP-адрес (203.0.113.5) или сеть (203.0.113.0/24). Если сайт открывается не так, как задано, переподключитесь.</Hint>
        </Card>
      )}

      <ErrorText text={error} />
      {emptyOnly && <Hint>В режиме «Только выбранные» добавьте хотя бы одно приложение или сайт.</Hint>}
      {done && !dirty ? <Hint>Сохранено. Если VPN был включён, он переподключился с новыми настройками.</Hint> : null}
      <Btn title="Сохранить" busy={busy} disabled={!dirty || emptyOnly} onPress={save} />
      <Hint>Если VPN включён, при сохранении он переподключится на пару секунд.</Hint>
    </Screen>
  );
}
