// Design system: the miiboost.ru landing is the reference (public/css/redesign.css) — its colour tokens,
// light/dark by system theme, Unbounded / Golos Text / IBM Plex Mono, and the cut-corner shapes.
import { ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  KeyboardAvoidingView,
  Pressable as RNPressable,
  PressableProps,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  useColorScheme,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Path, Polygon, RadialGradient, Stop } from 'react-native-svg';

import { store } from './platform';

const LIGHT = {
  mist: '#F2F6FC',
  paper: '#FFFFFF',
  ink: '#0E1729',
  soft: '#4C5A72',
  line: 'rgba(14,23,41,0.11)',
  signal: '#2C8CE0',
  signalDeep: '#175FA6',
  tint: 'rgba(44,140,224,0.10)',
  ok: '#1F9D55',
  okTint: 'rgba(31,157,85,0.12)',
  warn: '#C9861A',
  warnTint: 'rgba(201,134,26,0.12)',
  bad: '#D64545',
  badTint: 'rgba(214,69,69,0.12)',
  cardLine: 'rgba(14,23,41,0.09)',
  // power button when connected: the site's green gradient
  go: ['#2BC46F', '#1E9E58'] as [string, string],
};
const DARK: typeof LIGHT = {
  mist: '#0A1220',
  paper: '#101C30',
  ink: '#EAF1FC',
  soft: '#93A3BE',
  line: 'rgba(234,241,252,0.12)',
  signal: '#58ABF5',
  signalDeep: '#9BD0FF',
  tint: 'rgba(88,171,245,0.14)',
  ok: '#3FBF6F',
  okTint: 'rgba(63,191,111,0.14)',
  warn: '#E0A83C',
  warnTint: 'rgba(224,168,60,0.14)',
  bad: '#E0625C',
  badTint: 'rgba(224,98,92,0.16)',
  cardLine: 'rgba(234,241,252,0.10)',
  go: ['#3FD27F', '#1E9E58'] as [string, string],
};
export type Palette = typeof LIGHT;

// Embedded by the expo-font plugin (app.json); on Android the family is the file name.
export const F = {
  display: 'Unbounded_700Bold',
  body: 'GolosText_400Regular',
  medium: 'GolosText_500Medium',
  semi: 'GolosText_600SemiBold',
  mono: 'IBMPlexMono_500Medium',
  monoBold: 'IBMPlexMono_600SemiBold',
};

function makeStyles(C: Palette) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: C.mist },
    // centered column: landscape TV/tablet would otherwise stretch the phone layout
    body: { padding: 20, gap: 14, flexGrow: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
    topbar: {
      flexDirection: 'row',
      width: '100%',
      maxWidth: 560,
      alignSelf: 'center',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      minHeight: 56,
      borderBottomWidth: 1,
      borderBottomColor: C.line,
    },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    brandText: { fontFamily: F.display, fontSize: 15, color: C.ink },
    back: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, paddingRight: 8 },
    backText: { fontFamily: F.semi, fontSize: 15, color: C.signal },
    title: { fontFamily: F.display, fontSize: 15, color: C.ink },
    h1: { fontFamily: F.display, fontSize: 30, lineHeight: 34, color: C.ink, letterSpacing: -0.3 },
    h2: { fontFamily: F.display, fontSize: 16, lineHeight: 22, color: C.ink },
    p: { fontFamily: F.body, fontSize: 15.5, lineHeight: 22, color: C.ink },
    strong: { fontFamily: F.semi, fontSize: 15.5, lineHeight: 22, color: C.ink },
    soft: { fontFamily: F.body, fontSize: 14.5, lineHeight: 21, color: C.soft },
    mono: { fontFamily: F.mono, fontSize: 13, lineHeight: 19, color: C.soft },
    btn: { minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, flexDirection: 'row', gap: 8 },
    btnText: { fontFamily: F.semi, fontSize: 15.5, color: '#FFFFFF' },
    link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    linkText: { fontFamily: F.semi, fontSize: 14.5, color: C.signal },
    card: { padding: 16, gap: 12, borderRadius: 16, borderWidth: 1, borderColor: C.cardLine, backgroundColor: C.paper },
    input: {
      backgroundColor: C.paper,
      borderWidth: 1.5,
      borderColor: C.line,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontFamily: F.body,
      fontSize: 15.5,
      color: C.ink,
    },
    error: { fontFamily: F.medium, fontSize: 14.5, lineHeight: 21, color: C.bad },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  });
}

const THEMES = {
  light: { C: LIGHT, s: makeStyles(LIGHT), dark: false },
  dark: { C: DARK, s: makeStyles(DARK), dark: true },
};

export type ThemePref = 'system' | 'light' | 'dark';
let themePref: ThemePref = 'system';
const themeListeners = new Set<() => void>();
const subscribeTheme = (f: () => void) => (themeListeners.add(f), () => void themeListeners.delete(f));

/** Loads the saved choice (call once at boot). */
export async function loadThemePref() {
  const v = await store.get('theme').catch(() => null);
  if (v === 'light' || v === 'dark') setThemePref(v, false);
}

export function setThemePref(p: ThemePref, save = true) {
  themePref = p;
  if (save) store.set('theme', p).catch(() => {});
  themeListeners.forEach((f) => f());
}

export function useThemePref() {
  return useSyncExternalStore(subscribeTheme, () => themePref);
}

/** Colours and styles: the user's choice in Settings, or the system theme (light or dark, like the site). */
export function useTheme() {
  const pref = useThemePref();
  const system = useColorScheme();
  return THEMES[(pref === 'system' ? system : pref) === 'dark' ? 'dark' : 'light'];
}

/**
 * A box with the site's cut corners (top-left and bottom-right), drawn with SVG because
 * React Native has no clip-path. Don't give it a backgroundColor: pass fill/stroke instead.
 */
const AnimatedPolygon = Animated.createAnimatedComponent(Polygon);

export function Cut({
  cut = 10,
  fill,
  stroke,
  strokeWidth = 1.5,
  comet,
  gradient,
  style,
  children,
}: {
  cut?: number;
  fill?: string;
  /** top-left → bottom-right gradient instead of fill */
  gradient?: [string, string];
  stroke?: string;
  strokeWidth?: number;
  /** colour of a light that runs around the border (a loader); the stroke stays as a dim track */
  comet?: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const [{ w, h }, setSize] = useState({ w: 0, h: 0 });
  // inset by the full stroke width: the SVG canvas rounds to whole pixels and clips a half-pixel line
  const i = stroke || comet ? strokeWidth : 0;
  const c = Math.min(cut, w / 2, h / 2);
  const points = `${c},${i} ${w - i},${i} ${w - i},${h - c} ${w - c},${h - i} ${i},${h - i} ${i},${c}`;
  const run = useComet(!!comet);
  // perimeter: four straight sides minus the two cut corners, plus the two diagonals
  const p = 2 * (w - 2 * i) + 2 * (h - 2 * i) - 4 * (c - i) + 2 * Math.SQRT2 * (c - i);
  const tail = p * 0.3;
  const head = p * 0.1;
  const offset = run.interpolate({ inputRange: [0, 1], outputRange: [0, -p] });
  const gid = 'g' + useId().replace(/[^a-zA-Z0-9]/g, ''); // svg ids are global on web
  return (
    <View style={style} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {w > 0 && (
        <Svg width={w} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
          {gradient && (
            <Defs>
              <LinearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={gradient[0]} />
                <Stop offset="1" stopColor={gradient[1]} />
              </LinearGradient>
            </Defs>
          )}
          <Polygon points={points} fill={gradient ? `url(#${gid})` : fill ?? 'none'} stroke={stroke} strokeWidth={stroke ? strokeWidth : 0} />
          {comet && (
            <>
              <AnimatedPolygon points={points} fill="none" stroke={comet} strokeOpacity={0.35} strokeWidth={strokeWidth} strokeDasharray={[tail, p - tail]} strokeDashoffset={offset} />
              {/* the bright head sits at the leading end of the tail */}
              <AnimatedPolygon points={points} fill="none" stroke={comet} strokeWidth={strokeWidth} strokeLinecap="round" strokeDasharray={[0, tail - head, head, p - tail]} strokeDashoffset={offset} />
            </>
          )}
        </Svg>
      )}
      {children}
    </View>
  );
}

// 0→1 every 1.4 s while on; stays at 0 when the system asks to reduce motion (the comet then just sits still)
function useComet(on: boolean) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!on) return;
    let loop: Animated.CompositeAnimation | undefined;
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live || reduce) return;
      v.setValue(0);
      // SVG props cannot use the native driver
      loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver: false }));
      loop.start();
    });
    return () => {
      live = false;
      loop?.stop();
    };
  }, [on, v]);
  return v;
}

// Icon paths after Feather icons (MIT, feathericons.com), 24x24, stroked.
const ICONS: Record<string, string[]> = {
  back: ['M15 18l-6-6 6-6'],
  next: ['M9 18l6-6-6-6'],
  settings: [
    'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z',
  ],
  power: ['M18.36 6.64a9 9 0 1 1-12.73 0', 'M12 2v10'],
  clip: ['M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48'],
  send: ['M22 2L11 13', 'M22 2l-7 20-4-9-9-4 20-7z'],
  close: ['M18 6L6 18', 'M6 6l12 12'],
  link: ['M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'],
  file: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6'],
  key: ['M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4'],
  help: ['M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3', 'M12 17h.01'],
  chat: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'],
  split: ['M6 3v12', 'M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M18 9a9 9 0 0 1-9 9'],
};

export function Icon({ name, size = 22, color }: { name: keyof typeof ICONS; size?: number; color: string }) {
  return (
    // position relative: on web the absolutely positioned background of Cut would otherwise paint over the icon
    <Svg width={size} height={size} style={{ position: 'relative' }} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {name === 'settings' && <Circle cx={12} cy={12} r={3} />}
      {name === 'help' && <Circle cx={12} cy={12} r={10} />}
      {ICONS[name].map((d) => (
        <Path key={d} d={d} />
      ))}
    </Svg>
  );
}

/** Full-height screen: an optional top bar (like the chat's) and scrollable content. */
export function Screen({ children, top, scroll = true }: { children: ReactNode; top?: ReactNode; scroll?: boolean }) {
  const { s } = useTheme();
  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      {top}
      {/* edge-to-edge Android doesn't resize the window for the keyboard, so lift the content ourselves */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {scroll ? (
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        ) : (
          <View style={[s.body, { flex: 1 }]}>{children}</View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return <Image source={require('../assets/logo.png')} style={{ width: size, height: size }} resizeMode="contain" accessibilityIgnoresInvertColors />;
}

/** Top bar: the brand (or a back button and a title) on the left, an action on the right. */
export function TopBar({ title, onBack, right }: { title?: string; onBack?: () => void; right?: ReactNode }) {
  const { C, s } = useTheme();
  return (
    <View style={s.topbar}>
      {onBack ? (
        <View style={[s.brand, { flex: 1 }]}>
          <Pressable onPress={onBack} hitSlop={10} style={s.back} accessibilityRole="button" accessibilityLabel="Назад">
            <Icon name="back" color={C.signal} size={22} />
            <Text style={s.backText}>Назад</Text>
          </Pressable>
          {title && (
            <Text style={[s.title, { flex: 1, textAlign: 'right' }]} numberOfLines={1}>
              {title}
            </Text>
          )}
        </View>
      ) : (
        <View style={s.brand}>
          <Logo />
          <Text style={s.brandText}>Mii Boost</Text>
        </View>
      )}
      {right}
    </View>
  );
}

/** Round-free icon button for top bars and the chat composer. */
export function IconBtn({ name, onPress, label, color }: { name: keyof typeof ICONS; onPress: () => void; label: string; color?: string }) {
  const { C } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
    >
      <Icon name={name} color={color ?? C.soft} />
    </Pressable>
  );
}

export function Btn({
  title,
  onPress,
  kind = 'primary',
  icon,
  busy,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'ghost' | 'link' | 'danger';
  icon?: keyof typeof ICONS;
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { C, s } = useTheme();
  const off = disabled || busy;
  const textColor = kind === 'primary' ? '#FFFFFF' : kind === 'danger' ? C.bad : kind === 'link' ? C.signal : C.ink;
  return (
    <Pressable
      onPress={() => !busy && onPress()}
      // busy stays enabled so the TV-remote focus stays on the button
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      style={[off && { opacity: 0.5 }, style]}
    >
      {({ pressed }) =>
        kind === 'link' || kind === 'danger' ? (
          <View style={[s.link, pressed && { opacity: 0.6 }]}>
            <Text style={[s.linkText, { color: textColor }]}>{title}</Text>
          </View>
        ) : (
          <Cut
            fill={kind === 'primary' ? (pressed ? C.signalDeep : C.signal) : pressed ? C.tint : undefined}
            stroke={kind === 'ghost' ? (pressed ? C.signal : C.line) : undefined}
            style={s.btn}
          >
            {busy ? (
              <ActivityIndicator color={kind === 'primary' ? '#FFFFFF' : C.signal} />
            ) : (
              <>
                {icon && <Icon name={icon} size={19} color={textColor} />}
                <Text style={[s.btnText, { color: textColor }]}>{title}</Text>
              </>
            )}
          </Cut>
        )
      }
    </Pressable>
  );
}

export function Card({ children, style, tint }: { children: ReactNode; style?: StyleProp<ViewStyle>; tint?: boolean }) {
  const { C, s } = useTheme();
  return <View style={[s.card, tint && { backgroundColor: C.tint, borderColor: C.signal }, style]}>{children}</View>;
}

/** Section label: a small tinted pill, like «ПОДПИСКА» on the site's app mockup. */
export function Eyebrow({ children, color }: { children: string; color?: 'signal' | 'ok' | 'warn' | 'bad' }) {
  const { C } = useTheme();
  const fg = color === 'ok' ? C.ok : color === 'warn' ? C.warn : color === 'bad' ? C.bad : C.signalDeep;
  const bg = color === 'ok' ? C.okTint : color === 'warn' ? C.warnTint : color === 'bad' ? C.badTint : C.tint;
  return (
    <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: bg }}>
      <Text style={{ fontFamily: F.semi, fontSize: 11, letterSpacing: 0.44, color: fg }}>{children.toUpperCase()}</Text>
    </View>
  );
}

/** A tappable card row: icon, title and a short description, chevron on the right. */
export function Option({ icon, title, sub, onPress }: { icon: keyof typeof ICONS; title: string; sub: string; onPress: () => void }) {
  const { C, s } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title}>
      {({ pressed }) => (
        <View style={[s.card, { flexDirection: 'row', alignItems: 'center', gap: 14 }, pressed && { backgroundColor: C.tint, borderColor: C.signal }]}>
          <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: C.tint, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={icon} color={C.signal} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.strong}>{title}</Text>
            <Text style={s.soft}>{sub}</Text>
          </View>
          <Icon name="next" color={C.soft} size={20} />
        </View>
      )}
    </Pressable>
  );
}

/** RN Pressable plus a visible focus ring: a TV remote or keyboard moves focus, and RN draws nothing for it. */
export function Pressable({ style, onFocus, onBlur, ...p }: PressableProps) {
  const { C } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <RNPressable
      {...p}
      onFocus={(e) => (setFocused(true), onFocus?.(e))}
      onBlur={(e) => (setFocused(false), onBlur?.(e))}
      style={(st) => [
        typeof style === 'function' ? style(st) : style,
        focused && { outlineColor: C.signal, outlineWidth: 3, outlineOffset: 2, outlineStyle: 'solid' },
      ]}
    />
  );
}

export function Input(props: TextInputProps) {
  const { C, s } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <TextInput
      placeholderTextColor={C.soft}
      selectionColor={C.signal}
      {...props}
      onFocus={(e) => (setFocus(true), props.onFocus?.(e))}
      onBlur={(e) => (setFocus(false), props.onBlur?.(e))}
      style={[s.input, focus && { borderColor: C.signal }, props.style]}
    />
  );
}

export function Hint({ children }: { children: ReactNode }) {
  const { s } = useTheme();
  return <Text style={s.soft}>{children}</Text>;
}

export function ErrorText({ text }: { text?: string }) {
  const { s } = useTheme();
  return text ? (
    <Text style={s.error} accessibilityLiveRegion="polite">
      {text}
    </Text>
  ) : null;
}
