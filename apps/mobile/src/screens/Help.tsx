import { useState } from 'react';
import { Image, ImageSourcePropType, Pressable, Text, View } from 'react-native';

import { Btn, C, Card, Header, Hint, Screen, s } from '../ui';

type Topic = { id: string; title: string; steps: { text: string; image?: ImageSourcePropType; aspect?: number }[] };

const TOPICS: Topic[] = [
  {
    id: 'start',
    title: 'Как подключиться',
    steps: [
      { text: 'Нажмите большую кнопку «Подключить».' },
      { text: 'В первый раз Android спросит разрешение на подключение — нажмите «ОК». Без этого защищённый канал не включится.' },
      { text: 'Когда кружок станет зелёным и появится «Подключено» — всё работает. Значок ключа в строке состояния показывает, что VPN включён.' },
      { text: 'Сервер выбирается автоматически, ничего настраивать не нужно.' },
    ],
  },
  {
    id: 'vip',
    title: 'Вход по файлу или ссылке',
    steps: [
      { text: 'Если мы прислали вам файл с расширением .conf: на первом экране нажмите «Файл .conf или ссылка vpn://», затем «Выбрать файл».' },
      { text: 'Файл обычно лежит в папке «Загрузки». Если он пришёл в Telegram — сначала нажмите на него в чате и сохраните в «Загрузки».' },
      { text: 'Если мы прислали ссылку, которая начинается с vpn:// — скопируйте её целиком, нажмите «Вставить», затем «Войти».' },
      { text: 'Подписка по файлу или ссылке бессрочная, продлевать её не нужно.' },
    ],
  },
  {
    id: 'key',
    title: 'Вход по ключу с сайта',
    steps: [
      { text: 'Откройте miiboost.ru/chat в браузере и войдите в свой аккаунт.' },
      { text: 'Нажмите «Показать ключ для входа с другого устройства».', image: require('../../assets/help/key-1.png'), aspect: 780 / 600 },
      { text: 'Нажмите «Скопировать».', image: require('../../assets/help/key-2.png'), aspect: 780 / 760 },
      { text: 'В приложении на первом экране выберите «Ключ с сайта», нажмите «Вставить», затем «Войти». Подписка будет та же, что на сайте.' },
    ],
  },
  {
    id: 'always',
    title: 'Чтобы VPN не отключался',
    steps: [
      { text: 'Откройте «Настройки» в приложении и нажмите «Открыть настройки VPN».' },
      { text: 'Нажмите на шестерёнку рядом с Miiboost и включите «Постоянная VPN». Тогда VPN включится сам даже после перезагрузки телефона.' },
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
      { text: 'Не помогло — откройте «Настройки» → «Написать в поддержку». Мы ответим здесь и на вашу почту.' },
    ],
  },
];

export function Help({ topic, onBack }: { topic: string; onBack: () => void }) {
  const [open, setOpen] = useState(topic);
  return (
    <Screen>
      <Header title="Инструкция" onBack={onBack} />
      {TOPICS.map((t) => (
        <Card key={t.id}>
          <Pressable onPress={() => setOpen(open === t.id ? '' : t.id)} accessibilityRole="button" accessibilityState={{ expanded: open === t.id }}>
            <View style={s.row}>
              <Text style={s.h2}>{t.title}</Text>
              <Text style={[s.h2, { color: C.brand }]}>{open === t.id ? '−' : '+'}</Text>
            </View>
          </Pressable>
          {open === t.id &&
            t.steps.map((step, i) => (
              <View key={i} style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Text style={[s.p, { color: C.brand, fontWeight: '700' }]}>{i + 1}.</Text>
                  <Text style={[s.p, { flex: 1 }]}>{step.text}</Text>
                </View>
                {step.image && (
                  <Image
                    source={step.image}
                    style={{ width: '100%', aspectRatio: step.aspect ?? 0.75, borderRadius: 12, borderWidth: 1, borderColor: C.line }}
                    resizeMode="contain"
                  />
                )}
              </View>
            ))}
        </Card>
      ))}
      <Hint>Остались вопросы — напишите в поддержку из настроек приложения.</Hint>
      <Btn title="Готово" kind="secondary" onPress={onBack} />
    </Screen>
  );
}
