import * as Application from 'expo-application';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Alert, Platform, Text } from 'react-native';

import Tunnel from '../../modules/awg-tunnel';
import { Account, logout } from '../session';
import { Btn, Card, Eyebrow, Hint, Option, Screen, TopBar, useTheme } from '../ui';

export function Settings({
  account,
  onBack,
  onHelp,
  onSupport,
  onLoggedOut,
}: {
  account: Account;
  onBack: () => void;
  onHelp: (topic: string) => void;
  onSupport: () => void;
  onLoggedOut: () => void;
}) {
  const { C, s } = useTheme();
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState('');

  const copy = async (what: string, value: string) => {
    await Clipboard.setStringAsync(value);
    setCopied(what);
    setTimeout(() => setCopied(''), 2000);
  };

  const askLogout = () =>
    Alert.alert('Выйти из аккаунта?', 'VPN отключится, а место для устройства освободится. Войти снова можно в любой момент.', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Выйти',
        style: 'destructive',
        onPress: async () => {
          await logout();
          onLoggedOut();
        },
      },
    ]);

  return (
    <Screen top={<TopBar onBack={onBack} title="Настройки" />}>
      <Card>
        <Eyebrow>Ваш ID</Eyebrow>
        <Text style={[s.mono, { color: C.ink, fontSize: 15 }]} selectable>
          {account.userId}
        </Text>
        <Hint>Назовите его поддержке, если что-то не работает.</Hint>
        <Btn title={copied === 'id' ? 'Скопировано' : 'Скопировать ID'} kind="ghost" onPress={() => copy('id', account.userId)} />
      </Card>

      <Card>
        <Eyebrow>Ключ для входа</Eyebrow>
        <Hint>С ним можно войти в этот аккаунт на другом телефоне или на сайте miiboost.ru. Никому его не передавайте.</Hint>
        {showKey ? (
          <>
            <Text style={s.mono} selectable>
              {account.token}
            </Text>
            <Btn title={copied === 'key' ? 'Скопировано' : 'Скопировать ключ'} onPress={() => copy('key', account.token)} />
          </>
        ) : (
          <Btn title="Показать ключ" kind="ghost" onPress={() => setShowKey(true)} />
        )}
      </Card>

      {Platform.OS === 'android' && (
        <Card>
          <Eyebrow>Чтобы VPN не отключался</Eyebrow>
          <Hint>
            В настройках Android нажмите на шестерёнку рядом с Mii Boost и включите «Постоянная VPN». Если включить ещё «Блокировать
            подключения без VPN», интернет не пойдёт мимо защищённого канала.
          </Hint>
          <Btn title="Открыть настройки VPN" kind="ghost" onPress={() => Tunnel.openVpnSettings()} />
        </Card>
      )}

      <Option icon="help" title="Инструкция" sub="Как подключиться и что делать, если не работает" onPress={() => onHelp('start')} />
      <Option icon="chat" title="Поддержка" sub="Ответим здесь и на вашу почту" onPress={onSupport} />

      <Btn title="Выйти из аккаунта" kind="danger" onPress={askLogout} />
      <Text style={[s.mono, { textAlign: 'center' }]}>Mii Boost {Application.nativeApplicationVersion}</Text>
    </Screen>
  );
}
