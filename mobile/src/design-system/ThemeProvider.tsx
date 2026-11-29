import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { AccessibilityInfo, useColorScheme as useSystemColorScheme } from 'react-native';
import { useColorScheme as useNativeWindColorScheme } from 'nativewind';
import * as storage from '../lib/secureStore';
import { COLORS, Colors, ThemeName, elevation } from './tokens';

export type ThemeMode = 'system' | ThemeName;

const MODE_KEY = 'theme_mode';
const PRIVACY_KEY = 'privacy_mode';
const CURRENCY_KEY = 'display_currency';
const LOCALE_KEY = 'display_locale';

export const CURRENCIES = [
  { code: 'INR', locale: 'en-IN', label: 'Indian rupee' },
  { code: 'USD', locale: 'en-US', label: 'US dollar' },
  { code: 'EUR', locale: 'de-DE', label: 'Euro' },
  { code: 'GBP', locale: 'en-GB', label: 'Pound sterling' },
  { code: 'AED', locale: 'en-AE', label: 'UAE dirham' },
] as const;

export type CurrencyCode = (typeof CURRENCIES)[number]['code'];

interface ThemeValue {
  mode: ThemeMode;
  theme: ThemeName;
  dark: boolean;
  colors: Colors;
  setMode: (mode: ThemeMode) => void;
  privacy: boolean;
  togglePrivacy: () => void;
  reduceMotion: boolean;
  currency: CurrencyCode;
  locale: string;
  setCurrency: (code: CurrencyCode) => void;
  shadow: (level: 1 | 2) => ReturnType<typeof elevation>;
}

const ThemeContext = createContext<ThemeValue | null>(null);

const isMode = (value: string | null): value is ThemeMode =>
  value === 'system' || value === 'light' || value === 'dark' || value === 'amoled';

const isCurrency = (value: string | null): value is CurrencyCode =>
  !!value && CURRENCIES.some((entry) => entry.code === value);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useSystemColorScheme();
  const nativewind = useNativeWindColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [privacy, setPrivacy] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [currency, setCurrencyState] = useState<CurrencyCode>('INR');
  const [locale, setLocale] = useState('en-IN');

  useEffect(() => {
    let alive = true;
    (async () => {
      const [storedMode, storedPrivacy, storedCurrency, storedLocale] = await Promise.all([
        storage.getItemAsync(MODE_KEY),
        storage.getItemAsync(PRIVACY_KEY),
        storage.getItemAsync(CURRENCY_KEY),
        storage.getItemAsync(LOCALE_KEY),
      ]);
      if (!alive) return;
      if (isMode(storedMode)) setModeState(storedMode);
      if (storedPrivacy === '1') setPrivacy(true);
      if (isCurrency(storedCurrency)) {
        setCurrencyState(storedCurrency);
        setLocale(CURRENCIES.find((entry) => entry.code === storedCurrency)?.locale ?? 'en-IN');
      } else if (storedLocale) {
        setLocale(storedLocale);
      }
    })();
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => alive && setReduceMotion(enabled))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) =>
      setReduceMotion(enabled),
    );
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  const theme: ThemeName =
    mode === 'system' ? (systemScheme === 'light' ? 'light' : 'dark') : mode;

  useEffect(() => {
    // Legacy NativeWind screens follow the chosen theme too (amoled renders its dark values there).
    nativewind.setColorScheme(theme === 'light' ? 'light' : 'dark');
  }, [theme, nativewind]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void storage.setItemAsync(MODE_KEY, next);
  }, []);

  const togglePrivacy = useCallback(() => {
    setPrivacy((previous) => {
      void storage.setItemAsync(PRIVACY_KEY, previous ? '0' : '1');
      return !previous;
    });
  }, []);

  const setCurrency = useCallback((code: CurrencyCode) => {
    const entry = CURRENCIES.find((candidate) => candidate.code === code);
    setCurrencyState(code);
    setLocale(entry?.locale ?? 'en-IN');
    void storage.setItemAsync(CURRENCY_KEY, code);
    if (entry) void storage.setItemAsync(LOCALE_KEY, entry.locale);
  }, []);

  const value = useMemo<ThemeValue>(
    () => ({
      mode,
      theme,
      dark: theme !== 'light',
      colors: COLORS[theme],
      setMode,
      privacy,
      togglePrivacy,
      reduceMotion,
      currency,
      locale,
      setCurrency,
      shadow: (level: 1 | 2) => elevation(theme, level),
    }),
    [mode, theme, setMode, privacy, togglePrivacy, reduceMotion, currency, locale, setCurrency],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside <ThemeProvider>');
  return value;
}

/** Money strings render as dots while privacy mode is on; charts and lists respect it too. */
export function usePrivate<T>(value: T): T | string {
  const { privacy } = useTheme();
  return privacy ? '••••' : value;
}
