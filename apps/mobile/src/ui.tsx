import { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const C = {
  bg: '#F4F6FA',
  card: '#FFFFFF',
  ink: '#121826',
  soft: '#5B6577',
  line: '#E3E7EF',
  brand: '#2C8CE0',
  ok: '#1F9D55',
  warn: '#D97706',
  bad: '#D64545',
};

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      {scroll ? (
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[s.body, { flex: 1 }]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Header({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <View style={s.header}>
      {onBack ? (
        <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" accessibilityLabel="Назад">
          <Text style={s.back}>‹ Назад</Text>
        </Pressable>
      ) : (
        <View />
      )}
      <Text style={s.headerTitle}>{title}</Text>
      <View style={{ minWidth: 60, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

export function Btn({
  title,
  onPress,
  kind = 'primary',
  busy,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'link' | 'danger';
  busy?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={({ pressed }) => [s.btn, s[kind], pressed && { opacity: 0.75 }, off && { opacity: 0.5 }, style]}
    >
      {busy ? (
        <ActivityIndicator color={kind === 'primary' ? '#fff' : C.brand} />
      ) : (
        <Text style={[s.btnText, kind !== 'primary' && { color: kind === 'danger' ? C.bad : C.brand }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Input(props: TextInputProps) {
  return <TextInput placeholderTextColor={C.soft} {...props} style={[s.input, props.style]} />;
}

export function Hint({ children }: { children: ReactNode }) {
  return <Text style={s.hint}>{children}</Text>;
}

export function ErrorText({ text }: { text?: string }) {
  return text ? (
    <Text style={s.error} accessibilityLiveRegion="polite">
      {text}
    </Text>
  ) : null;
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  body: { padding: 20, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: C.ink },
  back: { fontSize: 16, color: C.brand, minWidth: 60 },
  h1: { fontSize: 28, fontWeight: '800', color: C.ink },
  h2: { fontSize: 18, fontWeight: '700', color: C.ink },
  p: { fontSize: 15, lineHeight: 21, color: C.ink },
  soft: { fontSize: 14, lineHeight: 20, color: C.soft },
  btn: { minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  primary: { backgroundColor: C.brand },
  secondary: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  link: { backgroundColor: 'transparent', minHeight: 44 },
  danger: { backgroundColor: 'transparent', minHeight: 44 },
  btnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 16, gap: 10 },
  input: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    color: C.ink,
  },
  hint: { fontSize: 14, lineHeight: 20, color: C.soft },
  error: { fontSize: 14, lineHeight: 20, color: C.bad },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
});
