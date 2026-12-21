import { userMessage } from '@miiboost/core';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Connect } from './src/screens/Connect';
import { Help } from './src/screens/Help';
import { Settings } from './src/screens/Settings';
import { SplitTunnel } from './src/screens/SplitTunnel';
import { Support } from './src/screens/Support';
import { Welcome } from './src/screens/Welcome';
import { loadFonts } from './src/fonts';
import { ready } from './src/platform';
import { Account, loadAccount, reportCrash } from './src/session';
import { Btn, ErrorText, Logo, Screen, TopBar, loadThemePref, useTheme } from './src/ui';

// Two main screens (Connect, Settings) plus Help and Support on top; no router needed for that.
type View_ = { name: 'connect' } | { name: 'settings' } | { name: 'split' } | { name: 'help'; topic: string; back: View_ } | { name: 'support' };

export default function App() {
  const { C, dark } = useTheme();
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [noTrial, setNoTrial] = useState(false);
  const [view, setView] = useState<View_>({ name: 'connect' });
  const [bootError, setBootError] = useState('');

  const boot = useCallback(async () => {
    setBootError('');
    try {
      // fonts: a missing one only falls back to the system font
      await ready;
      const [a] = await Promise.all([loadAccount(), loadFonts().catch(() => {}), loadThemePref()]);
      setAccount(a);
      reportCrash().catch(() => {}); // after login: the ticket is tied to the account
    } catch (e: any) {
      setBootError(userMessage(e, 'Нет связи с сервером'));
    }
  }, []);

  useEffect(() => {
    boot();
  }, [boot]);

  const back = useCallback((): boolean => {
    if (view.name === 'help') return setView(view.back), true;
    if (view.name === 'split') return setView({ name: 'settings' }), true;
    if (view.name !== 'connect') return setView({ name: 'connect' }), true;
    return false;
  }, [view]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', back);
    return () => sub.remove();
  }, [back]);

  const help = (topic: string) => setView({ name: 'help', topic, back: view });
  const loggedOut = () => {
    setAccount(null);
    setView({ name: 'connect' });
  };

  let body;
  if (bootError) {
    body = (
      <Screen top={<TopBar />}>
        <View style={{ marginTop: 80, gap: 14 }}>
          <ErrorText text={bootError} />
          <Btn title="Повторить" onPress={boot} />
        </View>
      </Screen>
    );
  } else if (account === undefined) {
    body = (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 24, backgroundColor: C.mist }}>
        <Logo size={72} />
        <ActivityIndicator color={C.signal} />
      </View>
    );
  } else if (view.name === 'help') {
    body = <Help topic={view.topic} onBack={back} />;
  } else if (view.name === 'support') {
    body = <Support onBack={back} />;
  } else if (!account) {
    body = (
      <Welcome
        onHelp={help}
        onSupport={() => setView({ name: 'support' })}
        onLogin={(a, nt) => {
          setNoTrial(nt);
          setAccount(a);
        }}
      />
    );
  } else if (view.name === 'split') {
    body = <SplitTunnel onBack={back} />;
  } else if (view.name === 'settings') {
    body = (
      <Settings
        account={account}
        onBack={back}
        onHelp={help}
        onSupport={() => setView({ name: 'support' })}
        onSplit={() => setView({ name: 'split' })}
        onLoggedOut={loggedOut}
      />
    );
  } else {
    body = <Connect account={account} noTrial={noTrial} onSettings={() => setView({ name: 'settings' })} onHelp={help} onLoggedOut={loggedOut} />;
  }

  return (
    <SafeAreaProvider>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {body}
    </SafeAreaProvider>
  );
}
