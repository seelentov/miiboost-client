import { File } from 'expo-file-system';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Account, login } from '../session';
import { Btn, Card, ErrorText, Header, Hint, Input, Screen, s } from '../ui';

type Mode = 'start' | 'file' | 'key';

export function Welcome({
  onLogin,
  onHelp,
  onSupport,
}: {
  onLogin: (a: Account, noTrial: boolean) => void;
  onHelp: (topic: string) => void;
  onSupport: () => void;
}) {
  const [mode, setMode] = useState<Mode>('start');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (type: 'new' | 'vip' | 'key', input = '') => {
    setBusy(true);
    setError('');
    try {
      const r = await login(type, input);
      onLogin(r.account, r.noTrial);
    } catch (e: any) {
      setError(e?.message || 'Не получилось. Попробуйте ещё раз');
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async () => {
    setError('');
    try {
      const res = await File.pickFileAsync();
      if (res.canceled) return;
      await run('vip', await res.result.text());
    } catch (e: any) {
      setError(e?.message || 'Не удалось открыть файл');
    }
  };

  const go = (m: Mode) => {
    setMode(m);
    setText('');
    setError('');
  };

  if (mode === 'file') {
    return (
      <Screen>
        <Header title="Вход по файлу или ссылке" onBack={() => go('start')} />
        <Card>
          <Text style={s.h2}>Файл .conf</Text>
          <Hint>Выберите файл, который мы вам прислали. Обычно он лежит в «Загрузках» или в Telegram.</Hint>
          <Btn title="Выбрать файл" onPress={pickFile} busy={busy} />
        </Card>
        <Card>
          <Text style={s.h2}>Ссылка vpn://</Text>
          <Hint>Скопируйте ссылку целиком и вставьте сюда.</Hint>
          <Input value={text} onChangeText={setText} placeholder="vpn://…" autoCapitalize="none" autoCorrect={false} multiline />
          <View style={s.row}>
            <Btn title="Вставить" kind="secondary" style={{ flex: 1 }} onPress={async () => setText(await Clipboard.getStringAsync())} />
            <Btn title="Войти" style={{ flex: 1 }} busy={busy} disabled={!text.trim()} onPress={() => run('vip', text)} />
          </View>
        </Card>
        <ErrorText text={error} />
        <Btn title="Где найти файл или ссылку?" kind="link" onPress={() => onHelp('vip')} />
      </Screen>
    );
  }

  if (mode === 'key') {
    return (
      <Screen>
        <Header title="Вход по ключу" onBack={() => go('start')} />
        <Card>
          <Hint>Откройте miiboost.ru/chat, нажмите «Показать ключ для входа с другого устройства», затем «Скопировать» и вставьте ключ сюда.</Hint>
          <Input value={text} onChangeText={setText} placeholder="Ключ" autoCapitalize="none" autoCorrect={false} multiline />
          <View style={s.row}>
            <Btn title="Вставить" kind="secondary" style={{ flex: 1 }} onPress={async () => setText(await Clipboard.getStringAsync())} />
            <Btn title="Войти" style={{ flex: 1 }} busy={busy} disabled={!text.trim()} onPress={() => run('key', text)} />
          </View>
        </Card>
        <ErrorText text={error} />
        <Btn title="Как получить ключ?" kind="link" onPress={() => onHelp('key')} />
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={{ marginTop: 32, marginBottom: 12, gap: 8 }}>
        <Text style={s.h1}>Miiboost</Text>
        <Text style={s.soft}>Быстрый и стабильный интернет в одну кнопку.</Text>
      </View>
      <Card>
        <Text style={s.h2}>Я здесь впервые</Text>
        <Hint>Первый час бесплатно, без регистрации и карты.</Hint>
        <Btn title="Начать" onPress={() => run('new')} busy={busy} />
      </Card>
      <Card>
        <Text style={s.h2}>У меня уже есть доступ</Text>
        <Btn title="Файл .conf или ссылка vpn://" kind="secondary" onPress={() => go('file')} />
        <Btn title="Ключ с сайта" kind="secondary" onPress={() => go('key')} />
      </Card>
      <ErrorText text={error} />
      <Btn title="Инструкция" kind="link" onPress={() => onHelp('start')} />
      <Btn title="Написать в поддержку" kind="link" onPress={onSupport} />
    </Screen>
  );
}
