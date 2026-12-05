import { SupportTicket } from '@miiboost/core';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, Text, View } from 'react-native';

import { api, deviceId, deviceLabel } from '../session';
import { Cut, ErrorText, Eyebrow, Hint, Icon, IconBtn, Input, Screen, TopBar, useTheme } from '../ui';

type Pick = { uri: string; name: string; type: string };

export function Support({ onBack }: { onBack: () => void }) {
  const { C, s } = useTheme();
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
    const res = await File.pickFileAsync({ mimeTypes: ['image/*'] } as any); // the server takes images only
    if (res.canceled) return;
    const f = res.result;
    setFile({ uri: f.uri, name: f.name || 'image.jpg', type: f.type || 'image/jpeg' });
  };

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('text', text);
      // the same device id the login uses: support sees which accounts this phone was in, even before login
      form.append('device_id', deviceId());
      form.append('platform', deviceLabel());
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
    <Screen top={<TopBar onBack={onBack} title="Поддержка" />}>
      {loading ? (
        <Hint>Загружаем переписку…</Hint>
      ) : ticket ? (
        <>
          <Eyebrow>{`Обращение №${ticket.id}`}</Eyebrow>
          <Hint>Ответ придёт сюда и на {ticket.email}.</Hint>
          {ticket.messages.map((m) => (
            <Cut
              key={m.id}
              cut={10}
              fill={m.from_admin ? C.paper : C.tint}
              stroke={m.from_admin ? C.line : undefined}
              strokeWidth={1}
              style={{ alignSelf: m.from_admin ? 'flex-start' : 'flex-end', maxWidth: '85%', padding: 12, gap: 6 }}
            >
              {m.from_admin && <Text style={[s.mono, { color: C.signal }]}>Поддержка</Text>}
              {!!m.text && (
                <Text style={s.p} selectable>
                  {m.text}
                </Text>
              )}
              {m.file_url && (
                <Pressable onPress={() => Linking.openURL(api.absolute(m.file_url!))} accessibilityRole="imagebutton" accessibilityLabel="Открыть вложение">
                  <Image source={{ uri: api.absolute(m.file_url) }} style={{ width: 180, height: 180 }} resizeMode="cover" />
                </Pressable>
              )}
              <Text style={[s.mono, { fontSize: 11.5 }]}>{new Date(m.created_at).toLocaleString('ru-RU')}</Text>
            </Cut>
          ))}
        </>
      ) : (
        <>
          <Text style={s.h1}>Чем помочь?</Text>
          <Hint>Опишите, что случилось. Мы ответим здесь и на вашу почту, обычно в течение дня.</Hint>
        </>
      )}

      <View style={{ gap: 10, marginTop: 'auto' }}>
        {!ticket && !loading && (
          <Input value={email} onChangeText={setEmail} placeholder="Ваша почта" keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
        )}
        {file && (
          <Cut cut={7} fill={C.tint} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, alignSelf: 'flex-start', maxWidth: '100%' }}>
            <Icon name="clip" size={16} color={C.signal} />
            <Text style={[s.soft, { flexShrink: 1, color: C.ink }]} numberOfLines={1}>
              {file.name}
            </Text>
            <IconBtn name="close" label="Убрать вложение" onPress={() => setFile(null)} />
          </Cut>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
          <IconBtn name="clip" label="Прикрепить картинку" onPress={attach} color={file ? C.signal : C.soft} />
          <Input value={text} onChangeText={setText} placeholder="Сообщение" multiline style={{ flex: 1, minHeight: 48, maxHeight: 160, textAlignVertical: 'top' }} />
          <Pressable
            onPress={send}
            disabled={!canSend || busy}
            accessibilityRole="button"
            accessibilityLabel="Отправить"
            accessibilityState={{ disabled: !canSend || busy, busy }}
            style={{ opacity: !canSend || busy ? 0.45 : 1 }}
          >
            {({ pressed }) => (
              <Cut cut={8} fill={pressed ? C.signalDeep : C.signal} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
                {busy ? <ActivityIndicator color="#FFFFFF" /> : <Icon name="send" size={20} color="#FFFFFF" />}
              </Cut>
            )}
          </Pressable>
        </View>
        <ErrorText text={error} />
      </View>
    </Screen>
  );
}
