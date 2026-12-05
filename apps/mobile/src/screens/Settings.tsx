import * as Application from 'expo-application';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Alert, Platform, Text } from 'react-native';

import Tunnel from '../../modules/awg-tunnel';
import { Account, logout } from '../session';
import { Btn, Card, Header, Hint, Screen, s } from '../ui';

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
    <Screen>
      <Header title="Настройки" onBack={onBack} />

      <Card>
        <Text style={s.h2}>Ваш ID</Text>
        <Text style={s.p} selectable>
          {account.userId}
        </Text>
        <Btn title={copied === 'id' ? 'Скопировано' : 'Скопировать ID'} kind="secondary" onPress={() => copy('id', account.userId)} />
        <Hint>Назовите его поддержке, если что-то не работает.</Hint>
      </Card>

      <Card>
        <Text style={s.h2}>Ключ для входа</Text>
        <Hint>С ним можно войти в этот аккаунт на другом телефоне или на сайте miiboost.ru. Никому его не передавайте.</Hint>
        {showKey ? (
          <>
            <Text style={[s.soft, { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }]} selectable>
              {account.token}
            </Text>
            <Btn title={copied === 'key' ? 'Скопировано' : 'Скопировать ключ'} onPress={() => copy('key', account.token)} />
          </>
        ) : (
          <Btn title="Показать ключ" kind="secondary" onPress={() => setShowKey(true)} />
        )}
      </Card>

      {Platform.OS === 'android' && (
        <Card>
          <Text style={s.h2}>Чтобы VPN не отключался</Text>
          <Hint>
            В настройках Android нажмите на шестерёнку рядом с Miiboost и включите «Постоянная VPN». Если включить ещё «Блокировать
            подключения без VPN», интернет не пойдёт мимо защищённого канала.
          </Hint>
          <Btn title="Открыть настройки VPN" kind="secondary" onPress={() => Tunnel.openVpnSettings()} />
        </Card>
      )}

      <Card>
        <Btn title="Инструкция" kind="secondary" onPress={() => onHelp('start')} />
        <Btn title="Написать в поддержку" kind="secondary" onPress={onSupport} />
      </Card>

      <Btn title="Выйти из аккаунта" kind="danger" onPress={askLogout} />
      <Hint>Версия {Application.nativeApplicationVersion}</Hint>
    </Screen>
  );
}
