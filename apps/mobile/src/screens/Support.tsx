import { SupportTicket } from '@miiboost/core';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useState } from 'react';
import { Image, Linking, Platform, Pressable, Text, View } from 'react-native';

import { api } from '../session';
import { Btn, C, Card, ErrorText, Header, Hint, Input, Screen, s } from '../ui';

type Pick = { uri: string; name: string; type: string };

export function Support({ onBack }: { onBack: () => void }) {
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [text, setText] = useState('');
  const [file, setFile] = useState<Pick | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setTicket(await api.supportTicket());
    } catch {
      // offline: the form still works when the network comes back
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);

  const attach = async () => {
    const res = await File.pickFileAsync({ mimeTypes: ['image/*'] } as any);
    if (res.canceled) return;
    const f = res.result;
    setFile({ uri: f.uri, name: f.name || 'screenshot.jpg', type: f.type || 'image/jpeg' });
  };

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('text', text);
      form.append('platform', Platform.OS === 'android' ? 'Android app' : 'iOS app');
      if (!ticket) form.append('email', email.trim());
      if (file) form.append('file', file as any);
      setTicket(await api.supportSend(form, ticket?.token));
      setText('');
      setFile(null);
    } catch (e: any) {
      setError(e?.message || 'Не получилось отправить. Попробуйте ещё раз');
    } finally {
      setBusy(false);
    }
  };

  const canSend = (text.trim() || file) && (ticket || /\S+@\S+\.\S+/.test(email));

  return (
    <Screen>
      <Header title="Поддержка" onBack={onBack} />
      {loading ? (
        <Hint>Загружаем переписку…</Hint>
      ) : ticket ? (
        <>
          <Hint>Обращение №{ticket.id}. Ответ придёт сюда и на {ticket.email}.</Hint>
          {ticket.messages.map((m) => (
            <View
              key={m.id}
              style={{
                alignSelf: m.from_admin ? 'flex-start' : 'flex-end',
                maxWidth: '85%',
                backgroundColor: m.from_admin ? C.card : '#DCEBFA',
                borderRadius: 14,
                padding: 12,
                gap: 6,
              }}
            >
              {m.from_admin && <Text style={[s.soft, { fontWeight: '700' }]}>Поддержка</Text>}
              {!!m.text && (
                <Text style={s.p} selectable>
                  {m.text}
                </Text>
              )}
              {m.file_url && (
                <Pressable onPress={() => Linking.openURL(api.absolute(m.file_url!))}>
                  <Image source={{ uri: api.absolute(m.file_url) }} style={{ width: 180, height: 180, borderRadius: 8 }} resizeMode="cover" />
                </Pressable>
              )}
              <Text style={[s.soft, { fontSize: 12 }]}>{new Date(m.created_at).toLocaleString('ru-RU')}</Text>
            </View>
          ))}
        </>
      ) : (
        <Hint>Опишите, что случилось. Мы ответим здесь и на вашу почту, обычно в течение дня.</Hint>
      )}

      <Card>
        {!ticket && !loading && (
          <Input value={email} onChangeText={setEmail} placeholder="Ваша почта" keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
        )}
        <Input value={text} onChangeText={setText} placeholder="Сообщение" multiline style={{ minHeight: 90, textAlignVertical: 'top' }} />
        {file && <Hint>Приложен скриншот: {file.name}</Hint>}
        <View style={s.row}>
          <Btn title={file ? 'Убрать фото' : 'Скриншот'} kind="secondary" style={{ flex: 1 }} onPress={() => (file ? setFile(null) : attach())} />
          <Btn title="Отправить" style={{ flex: 1 }} busy={busy} disabled={!canSend} onPress={send} />
        </View>
        <ErrorText text={error} />
      </Card>
    </Screen>
  );
}
