import { useState } from 'react';
import { Image, ImageSourcePropType, Text, useWindowDimensions, View } from 'react-native';

import { isAndroid } from '../platform';
import { Pressable, Btn, Card, Hint, Icon, Screen, TopBar, useTheme } from '../ui';

type Topic = { id: string; title: string; steps: { text: string; image?: ImageSourcePropType; aspect?: number }[] };

const TOPICS: Topic[] = [
  {
    id: 'start',
    title: 'Как подключиться',
    steps: [
      { text: 'Нажмите большую кнопку «Подключить».' },
      ...(isAndroid
        ? [
            { text: 'Пока VPN включён, в шторке уведомлений висит «Mii Boost подключён» — оттуда же можно отключиться.' },
            { text: 'В первый раз Android спросит разрешение на подключение — нажмите «ОК». Без этого защищённый канал не включится.' },
            { text: 'Когда кнопка станет зелёной и появится «Подключено» — всё работает. Значок ключа в строке состояния показывает, что VPN включён.' },
          ]
        : [
            { text: 'На Mac при первом подключении система попросит пароль администратора — это нужно один раз, чтобы установить службу подключения.' },
            { text: 'Когда кнопка станет зелёной и появится «Подключено» — всё работает. Окно можно закрыть: VPN останется включённым, пока вы не нажмёте «Отключить».' },
          ]),
      { text: 'Сервер выбирается автоматически, ничего настраивать не нужно.' },
    ],
  },
  {
    id: 'vip',
    title: 'Вход по файлу или ссылке',
    steps: [
      { text: 'Если мы прислали файл с расширением .conf: на первом экране нажмите «У меня уже есть доступ», затем «Файл .conf» и выберите его.' },
      { text: 'Файл обычно лежит в папке «Загрузки». Если он пришёл в Telegram — сначала сохраните его из чата в «Загрузки».' },
      { text: 'Если мы прислали ссылку, которая начинается с vpn:// — скопируйте её целиком, нажмите «У меня уже есть доступ» → «Ссылка подключения» → «Вставить» → «Войти».' },
      { text: 'Подписка по файлу или ссылке бессрочная, продлевать её не нужно.' },
    ],
  },
  {
    id: 'key',
    title: 'Вход по ключу с сайта',
    steps: [
      { text: 'Если вы уже пользуетесь VPN через чат на сайте — переходить заново не нужно: в приложении будет та же подписка и те же дни.' },
      { text: 'Откройте miiboost.ru/chat в браузере, где вы обычно подключаетесь.' },
      { text: 'Нажмите «Показать ключ для входа с другого устройства».', image: require('../../assets/help/key-1.png'), aspect: 780 / 600 },
      { text: 'Нажмите «Скопировать».', image: require('../../assets/help/key-2.png'), aspect: 780 / 760 },
      { text: 'В приложении нажмите «У меня уже есть доступ» → «Ключ с сайта» → «Вставить» → «Войти». Подписка будет та же, что на сайте.' },
    ],
  },
  {
    id: 'always',
    title: 'Чтобы VPN не отключался',
    steps: [
      { text: 'Откройте настройки приложения (шестерёнка вверху) и нажмите «Открыть настройки VPN».' },
      { text: 'Нажмите на шестерёнку рядом с Mii Boost и включите «Постоянная VPN». Тогда VPN включится сам даже после перезагрузки телефона.' },
      { text: 'Если включить «Блокировать подключения без VPN», интернет не пойдёт мимо защищённого канала, когда VPN выключен.' },
    ],
  },
  {
    id: 'trouble',
    title: 'Если не подключается',
    steps: [
      { text: 'Проверьте, что интернет работает без VPN: откройте любой сайт.' },
      { text: 'Нажмите «Отключить», подождите пару секунд и снова «Подключить».' },
      { text: 'Если написано «Подписка закончилась» — нажмите «Продлить подписку».' },
      { text: 'Не помогло — откройте настройки (шестерёнка вверху) → «Поддержка». Мы ответим в приложении и на вашу почту.' },
    ],
  },
];

// the screenshots are tall phone captures: keep each one within the card and below half the screen
const MAX_IMAGE_SHARE = 0.5;

export function Help({ topic, onBack }: { topic: string; onBack: () => void }) {
  const { C, s } = useTheme();
  const { width, height } = useWindowDimensions();
  const [open, setOpen] = useState(topic);
  const cardInner = width - 2 * 20 - 2 * 18; // screen padding and card padding (ui.tsx)
  return (
    <Screen top={<TopBar onBack={onBack} title="Инструкция" />}>
      {TOPICS.map((t) => (
        <Card key={t.id}>
          <Pressable onPress={() => setOpen(open === t.id ? '' : t.id)} accessibilityRole="button" accessibilityState={{ expanded: open === t.id }}>
            <View style={s.row}>
              <Text style={[s.h2, { flex: 1 }]}>{t.title}</Text>
              <View style={{ transform: [{ rotate: open === t.id ? '90deg' : '0deg' }] }}>
                <Icon name="next" color={C.signal} size={20} />
              </View>
            </View>
          </Pressable>
          {open === t.id &&
            t.steps.map((step, i) => {
              const aspect = step.aspect ?? 0.75;
              const h = Math.min(cardInner / aspect, height * MAX_IMAGE_SHARE);
              return (
                <View key={i} style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <Text style={[s.mono, { color: C.signal, fontSize: 14, lineHeight: 22 }]}>{String(i + 1).padStart(2, '0')}</Text>
                    <Text style={[s.p, { flex: 1 }]}>{step.text}</Text>
                  </View>
                  {step.image && (
                    <Image
                      source={step.image}
                      style={{ width: h * aspect, height: h, alignSelf: 'center', borderWidth: 1, borderColor: C.line }}
                      resizeMode="contain"
                    />
                  )}
                </View>
              );
            })}
        </Card>
      ))}
      <Hint>Остались вопросы — напишите в поддержку из настроек приложения.</Hint>
      <Btn title="Готово" kind="ghost" onPress={onBack} />
    </Screen>
  );
}
