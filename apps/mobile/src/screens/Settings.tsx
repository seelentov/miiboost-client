import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Text, View } from 'react-native';

import Tunnel from '../../modules/awg-tunnel';
import { appVersion, canSplitApps, confirmAsk, isAndroid } from '../platform';
import { Account, logout } from '../session';
import { Pressable, Btn, Card, Eyebrow, F, Hint, Option, Screen, ThemePref, TopBar, setThemePref, useTheme, useThemePref } from '../ui';

export function Settings({
  account,
  onBack,
  onHelp,
  onSupport,
  onSplit,
  onLoggedOut,
}: {
  account: Account;
  onBack: () => void;
  onHelp: (topic: string) => void;
  onSupport: () => void;
  onSplit: () => void;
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

  const askLogout = async () => {
    if (!(await confirmAsk('Выйти из аккаунта?', 'VPN отключится, а место для устройства освободится. Войти снова можно в любой момент.', 'Выйти'))) return;
    await logout();
    onLoggedOut();
  };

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
        <Hint>С ним можно войти в этот аккаунт на другом устройстве или на сайте miiboost.ru. Никому его не передавайте.</Hint>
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

      {isAndroid && (
        <Card>
          <Eyebrow>Чтобы VPN не отключался</Eyebrow>
          <Hint>
            В настройках Android нажмите на шестерёнку рядом с Mii Boost и включите «Постоянная VPN». Если включить ещё «Блокировать
            подключения без VPN», интернет не пойдёт мимо защищённого канала.
          </Hint>
          <Btn title="Открыть настройки VPN" kind="ghost" onPress={() => Tunnel.openVpnSettings()} />
        </Card>
      )}

      <Option
        icon="split"
        title="Раздельный туннель"
        sub={canSplitApps ? 'Выбрать приложения и сайты, которые работают без VPN или только через него' : 'Выбрать сайты, которые работают без VPN или только через него'}
        onPress={onSplit}
      />

      <Card>
        <Eyebrow>Оформление</Eyebrow>
        <ThemeSwitch />
      </Card>

      <Option icon="help" title="Инструкция" sub="Как подключиться и что делать, если не работает" onPress={() => onHelp('start')} />
      <Option icon="chat" title="Поддержка" sub="Ответим здесь и на вашу почту" onPress={onSupport} />

      <Btn title="Выйти из аккаунта" kind="danger" onPress={askLogout} />
      <Text style={[s.mono, { textAlign: 'center' }]}>Mii Boost {appVersion()}</Text>
    </Screen>
  );
}

const THEME_OPTIONS: [ThemePref, string][] = [
  ['light', 'Светлая'],
  ['dark', 'Тёмная'],
  ['system', 'Как в системе'],
];

function ThemeSwitch() {
  const { C } = useTheme();
  const pref = useThemePref();
  return (
    <View style={{ flexDirection: 'row', gap: 6, padding: 4, borderRadius: 12, backgroundColor: C.mist }} accessibilityRole="radiogroup">
      {THEME_OPTIONS.map(([value, label]) => {
        const on = pref === value;
        return (
          <Pressable
            key={value}
            onPress={() => setThemePref(value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={{ flex: 1, minHeight: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.paper : 'transparent', borderWidth: 1, borderColor: on ? C.cardLine : 'transparent' }}
          >
            <Text style={{ fontFamily: on ? F.semi : F.body, fontSize: 13.5, color: on ? C.ink : C.soft }} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
