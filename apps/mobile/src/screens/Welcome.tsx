import { siteKeyFrom, userMessage } from '@miiboost/core';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { AppState, BackHandler, Platform, Text, View } from 'react-native';

import { pickFile as pickAny } from '../platform';
import { Account, login } from '../session';
import { Btn, ErrorText, Eyebrow, Hint, Input, Option, Screen, TopBar, useTheme } from '../ui';

// start: two buttons; access: the three ways to log in; link / key: paste and log in
type Mode = 'start' | 'access' | 'link' | 'key';

export function Welcome({
  onLogin,
  onHelp,
  onSupport,
}: {
  onLogin: (a: Account, noTrial: boolean) => void;
  onHelp: (topic: string) => void;
  onSupport: () => void;
}) {
  const { C, s } = useTheme();
  const [mode, setMode] = useState<Mode>('start');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // the chat tells paid users "copy the key and open the app": offer it right away. iOS shows a paste prompt
  // on every read, so there it is not read silently
  const [clipKey, setClipKey] = useState('');
  useEffect(() => {
    if (Platform.OS === 'ios') return;
    // Android 10+ lets only the focused window read the clipboard, and 'active' comes before the focus:
    // read a bit later, twice. An empty or denied read keeps a key already found.
    const check = () =>
      Clipboard.getStringAsync()
        .then((t) => {
          const k = siteKeyFrom(t ?? '');
          if (k) setClipKey(k);
        })
        .catch(() => {});
    const timers: ReturnType<typeof setTimeout>[] = [];
    const soon = () => [300, 1200].forEach((ms) => timers.push(setTimeout(check, ms)));
    soon();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && soon());
    return () => {
      sub.remove();
      timers.forEach(clearTimeout);
    };
  }, []);
  const clipBtn = clipKey ? <Btn title="Войти скопированным ключом" onPress={() => run('key', clipKey)} busy={busy} /> : null;

  const run = async (type: 'new' | 'vip' | 'key', input = '') => {
    setBusy(true);
    setError('');
    try {
      const r = await login(type, input);
      onLogin(r.account, r.noTrial);
    } catch (e: any) {
      setError(userMessage(e, 'Не получилось. Попробуйте ещё раз'));
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async () => {
    setError('');
    try {
      const f = await pickAny();
      if (f) await run('vip', await f.text());
    } catch (e: any) {
      setError(userMessage(e, 'Не удалось открыть файл. Выберите файл .conf, который вы получили от нас'));
    }
  };

  const go = (m: Mode) => {
    setMode(m);
    setText('');
    setError('');
  };

  // hardware / TV remote Back walks the steps back instead of closing the app
  useEffect(() => {
    if (mode === 'start') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => (go(mode === 'access' ? 'start' : 'access'), true));
    return () => sub.remove();
  }, [mode]);

  const paste = (
    title: string,
    eyebrow: string,
    hint: string,
    placeholder: string,
    type: 'vip' | 'key',
    helpTopic: string,
    helpTitle: string,
  ) => (
    <Screen top={<TopBar onBack={() => go('access')} title="Вход" />}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <Text style={s.h1}>{title}</Text>
      <Hint>{hint}</Hint>
      <Input value={text} onChangeText={setText} placeholder={placeholder} autoCapitalize="none" autoCorrect={false} multiline style={{ minHeight: 96, textAlignVertical: 'top' }} />
      <View style={s.row}>
        <Btn title="Вставить" kind="ghost" style={{ flex: 1 }} onPress={async () => setText(await Clipboard.getStringAsync().catch(() => text))} />
        <Btn title="Войти" style={{ flex: 1 }} busy={busy} disabled={!text.trim()} onPress={() => run(type, text)} />
      </View>
      <ErrorText text={error} />
      <Btn title={helpTitle} kind="link" onPress={() => onHelp(helpTopic)} />
    </Screen>
  );

  if (mode === 'link') {
    return paste(
      'Ссылка подключения',
      'Бессрочный доступ',
      'Скопируйте ссылку, которую мы прислали, целиком — она начинается с vpn:// — и вставьте сюда.',
      'vpn://…',
      'vip',
      'vip',
      'Где найти ссылку?',
    );
  }
  if (mode === 'key') {
    return paste(
      'Ключ с сайта',
      'Тот же аккаунт',
      'Откройте miiboost.ru/chat, нажмите «Показать ключ для входа с другого устройства», затем «Скопировать» и вставьте ключ сюда.',
      'Ключ',
      'key',
      'key',
      'Как получить ключ?',
    );
  }

  if (mode === 'access') {
    return (
      <Screen top={<TopBar onBack={() => go('start')} title="Вход" />}>
        <Text style={s.h1}>Как вы получили доступ?</Text>
        {clipBtn}
        <Option icon="key" title="Ключ с сайта" sub="Из личного кабинета на miiboost.ru — оплаченные дни сохранятся" onPress={() => go('key')} />
        <Option icon="file" title="Файл .conf" sub="Мы присылали его в Telegram или на почту" onPress={pickFile} />
        <Option icon="link" title="Ссылка подключения" sub="Начинается с vpn://" onPress={() => go('link')} />
        <ErrorText text={error} />
        <Btn title="Где это найти?" kind="link" onPress={() => onHelp('vip')} />
      </Screen>
    );
  }

  return (
    <Screen top={<TopBar right={<Btn title="Поддержка" kind="link" onPress={onSupport} />} />}>
      <View style={{ flex: 1, justifyContent: 'center', gap: 18, paddingVertical: 24 }}>
        <Eyebrow>Без регистрации</Eyebrow>
        <Text style={[s.h1, { fontSize: 34, lineHeight: 38 }]}>
          Интернет без тормозов и <Text style={{ color: C.signal }}>границ</Text>
        </Text>
        <Text style={s.soft}>Одна кнопка — и всё работает. Сервер выбирается автоматически.</Text>
      </View>
      <View style={{ gap: 12 }}>
        {clipBtn}
        <Btn title="Я здесь впервые" kind={clipKey ? 'ghost' : 'primary'} onPress={() => run('new')} busy={busy} />
        <Text style={[s.mono, { textAlign: 'center' }]}>1 час — бесплатно, без карты</Text>
        <Btn title="У меня уже есть доступ" kind="ghost" onPress={() => go('access')} />
        <Text style={[s.mono, { textAlign: 'center' }]}>оплатили подписку или уже подключались</Text>
        <ErrorText text={error} />
        <Btn title="Как это работает?" kind="link" onPress={() => onHelp('start')} />
      </View>
    </Screen>
  );
}
