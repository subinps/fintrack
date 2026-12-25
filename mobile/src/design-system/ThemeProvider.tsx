import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { AccessibilityInfo, useColorScheme as useSystemColorScheme, useWindowDimensions } from 'react-native';
import { ReduceMotion, ReducedMotionConfig } from 'react-native-reanimated';
import { PortalProvider } from './Portal';
import * as storage from '../lib/secureStore';
import {
  numberSystemForLocale,
  setDefaultNumberSystem,
  type NumberSystem,
} from '../lib/money';
import {
  ACCENT_PRESETS,
  FONT_PRESETS,
  applyAccent,
  resolveFontSet,
  type AccentId,
  type FontPreset,
  type FontSet,
  COLORS,
  Colors,
  ThemeName,
  elevation,
} from './tokens';
import { ensureFontPresetLoaded } from './fontLoader';
import { setHapticsEnabled as syncHapticsFlag } from '../lib/haptics';
import {
  defaultOverviewLayout,
  isOverviewRange,
  parseOverviewLayout,
  type OverviewLayout,
  type OverviewRange,
} from '../lib/overviewLayout';
import {
  defaultHubLayout,
  defaultTabLayout,
  parseHubLayout,
  parseTabLayout,
  type HubLayout,
  type TabLayout,
} from '../lib/navigationLayout';
import {
  applyModulesToLayouts,
  defaultEnabledModules,
  parseEnabledModules,
  type EnabledModules,
  type ModuleId,
} from '../lib/modulesLayout';

export type ThemeMode = 'system' | ThemeName;
export type DensityMode = 'comfortable' | 'compact';
export type TextSizePreset = 'compact' | 'standard' | 'large';
export type StartTab = 'index' | 'transactions' | 'plan' | 'accounts';
export type MotionPreference = 'system' | 'reduce';

export const TEXT_SIZE_OPTIONS: readonly { id: TextSizePreset; label: string; scale: number }[] = [
  { id: 'compact', label: 'Small', scale: 0.93 },
  { id: 'standard', label: 'Default', scale: 1 },
  { id: 'large', label: 'Large', scale: 1.08 },
] as const;

export const START_TABS: readonly { id: StartTab; label: string; route: '/(tabs)' | '/(tabs)/transactions' | '/(tabs)/plan' | '/(tabs)/accounts' }[] = [
  { id: 'index', label: 'Home', route: '/(tabs)' },
  { id: 'transactions', label: 'Activity', route: '/(tabs)/transactions' },
  { id: 'plan', label: 'Plan', route: '/(tabs)/plan' },
  { id: 'accounts', label: 'Wealth', route: '/(tabs)/accounts' },
] as const;

const MODE_KEY = 'theme_mode';
const ACCENT_KEY = 'theme_accent';
const FONT_KEY = 'theme_font';
const TEXT_SIZE_KEY = 'theme_text_size';
const DENSITY_KEY = 'ui_density';
const HAPTICS_KEY = 'haptics_enabled';
const START_TAB_KEY = 'start_tab';
const MOTION_KEY = 'motion_preference';
const PRIVACY_KEY = 'privacy_mode';
const CURRENCY_KEY = 'display_currency';
const LOCALE_KEY = 'display_locale';
const NUMBER_SYSTEM_KEY = 'number_system';
const OVERVIEW_RANGE_KEY = 'overview_range';
const OVERVIEW_LAYOUT_KEY = 'overview_layout';
const TAB_LAYOUT_KEY = 'tab_layout';
const HUB_LAYOUT_KEY = 'hub_layout';
const ENABLED_MODULES_KEY = 'enabled_modules';
const MODULES_ONBOARDED_KEY = 'modules_onboarded';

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
  accent: AccentId;
  fontPreset: FontPreset;
  textSize: TextSizePreset;
  textScale: number;
  fonts: FontSet;
  density: DensityMode;
  hapticsEnabled: boolean;
  startTab: StartTab;
  motionPreference: MotionPreference;
  dark: boolean;
  colors: Colors;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: AccentId) => void;
  setFontPreset: (preset: FontPreset) => void;
  setTextSize: (size: TextSizePreset) => void;
  setDensity: (density: DensityMode) => void;
  setHapticsEnabled: (enabled: boolean) => void;
  setStartTab: (tab: StartTab) => void;
  setMotionPreference: (pref: MotionPreference) => void;
  privacy: boolean;
  togglePrivacy: () => void;
  reduceMotion: boolean;
  currency: CurrencyCode;
  locale: string;
  numberSystem: NumberSystem;
  screenWidth: number;
  wide: boolean;
  setCurrency: (code: CurrencyCode) => void;
  setNumberSystem: (system: NumberSystem) => void;
  overviewRange: OverviewRange;
  setOverviewRange: (range: OverviewRange) => void;
  overviewLayout: OverviewLayout;
  setOverviewLayout: (next: OverviewLayout | ((prev: OverviewLayout) => OverviewLayout)) => void;
  resetOverviewLayout: () => void;
  overviewCustomiseOpen: boolean;
  setOverviewCustomiseOpen: (open: boolean) => void;
  tabLayout: TabLayout;
  setTabLayout: (next: TabLayout | ((prev: TabLayout) => TabLayout)) => void;
  resetTabLayout: () => void;
  hubLayout: HubLayout;
  setHubLayout: (next: HubLayout | ((prev: HubLayout) => HubLayout)) => void;
  resetHubLayout: () => void;
  enabledModules: EnabledModules;
  modulesOnboarded: boolean;
  setModuleEnabled: (id: ModuleId, enabled: boolean) => void;
  applyModulesSelection: (next: EnabledModules, markOnboarded?: boolean) => void;
  shadow: (level: 1 | 2) => ReturnType<typeof elevation>;
}

const ThemeContext = createContext<ThemeValue | null>(null);

const isMode = (value: string | null): value is ThemeMode =>
  value === 'system' || value === 'light' || value === 'dark' || value === 'amoled';

const isAccent = (value: string | null): value is AccentId =>
  !!value && ACCENT_PRESETS.some((entry) => entry.id === value);

const isFontPreset = (value: string | null): value is FontPreset =>
  !!value && FONT_PRESETS.some((entry) => entry.id === value);

const isTextSize = (value: string | null): value is TextSizePreset =>
  !!value && TEXT_SIZE_OPTIONS.some((entry) => entry.id === value);

const isDensity = (value: string | null): value is DensityMode =>
  value === 'comfortable' || value === 'compact';

const isStartTab = (value: string | null): value is StartTab =>
  !!value && START_TABS.some((entry) => entry.id === value);

const isMotionPref = (value: string | null): value is MotionPreference =>
  value === 'system' || value === 'reduce';

const isCurrency = (value: string | null): value is CurrencyCode =>
  !!value && CURRENCIES.some((entry) => entry.code === value);

const isNumberSystem = (value: string | null): value is NumberSystem =>
  value === 'indian' || value === 'millions';

const EURO_COUNTRIES = new Set(['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK']);

export function detectDefaultCurrencyForLocale(tag?: string): {
  code: CurrencyCode;
  locale: string;
  numberSystem: NumberSystem;
} {
  let resolved = tag;
  if (!resolved) {
    try {
      resolved = Intl.DateTimeFormat().resolvedOptions().locale;
    } catch {
      resolved = 'en-IN';
    }
  }
  const clean = (resolved || 'en-IN').replace(/_/g, '-');
  const parts = clean.split('-');
  const region = (parts.find((p) => p.length === 2 && /^[A-Za-z]{2}$/.test(p) && p !== parts[0]) ?? '').toUpperCase();

  if (region === 'GB') return { code: 'GBP', locale: 'en-GB', numberSystem: 'millions' };
  if (region === 'US') return { code: 'USD', locale: 'en-US', numberSystem: 'millions' };
  if (region === 'AE') return { code: 'AED', locale: 'en-AE', numberSystem: 'millions' };
  if (EURO_COUNTRIES.has(region)) return { code: 'EUR', locale: 'de-DE', numberSystem: 'millions' };
  if (region === 'IN' || clean.toLowerCase().startsWith('hi')) {
    return { code: 'INR', locale: 'en-IN', numberSystem: 'indian' };
  }
  return { code: 'INR', locale: 'en-IN', numberSystem: 'indian' };
}

const readPref = (key: string): Promise<string | null> =>
  typeof storage.getPrefItemAsync === 'function'
    ? storage.getPrefItemAsync(key)
    : storage.getItemAsync(key);

const writePref = (key: string, value: string): Promise<void> =>
  typeof storage.setPrefItemAsync === 'function'
    ? storage.setPrefItemAsync(key, value)
    : storage.setItemAsync(key, value);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useSystemColorScheme();
  const { width: windowWidth } = useWindowDimensions();
  const screenWidth = windowWidth > 0 ? windowWidth : 390;
  const wide = screenWidth >= 768;
  const [detectedDefault] = useState(() => detectDefaultCurrencyForLocale());
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [accent, setAccentState] = useState<AccentId>('copper');
  const [fontPreset, setFontPresetState] = useState<FontPreset>('poppins');
  const [fontRevision, setFontRevision] = useState(0);
  const [textSize, setTextSizeState] = useState<TextSizePreset>('standard');
  const [density, setDensityState] = useState<DensityMode>('comfortable');
  const [hapticsEnabled, setHapticsEnabledState] = useState(true);
  const [startTab, setStartTabState] = useState<StartTab>('index');
  const [motionPreference, setMotionPreferenceState] = useState<MotionPreference>('system');
  const [privacy, setPrivacy] = useState(false);
  const [systemReduceMotion, setSystemReduceMotion] = useState(false);
  const [currency, setCurrencyState] = useState<CurrencyCode>(detectedDefault.code);
  const [locale, setLocale] = useState(detectedDefault.locale);
  const [numberSystem, setNumberSystemState] = useState<NumberSystem>(detectedDefault.numberSystem);
  const [overviewRange, setOverviewRangeState] = useState<OverviewRange>('3M');
  const [overviewLayout, setOverviewLayoutState] = useState<OverviewLayout>(() => defaultOverviewLayout());
  const [overviewCustomiseOpen, setOverviewCustomiseOpen] = useState(false);
  const [tabLayout, setTabLayoutState] = useState<TabLayout>(() => defaultTabLayout());
  const [hubLayout, setHubLayoutState] = useState<HubLayout>(() => defaultHubLayout());
  const [enabledModules, setEnabledModulesState] = useState<EnabledModules>(() => defaultEnabledModules());
  const [modulesOnboarded, setModulesOnboardedState] = useState<boolean>(false);

  useEffect(() => {
    setDefaultNumberSystem(numberSystem);
  }, [numberSystem]);

  useEffect(() => {
    syncHapticsFlag(hapticsEnabled);
  }, [hapticsEnabled]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [
        storedMode,
        storedAccent,
        storedFont,
        storedTextSize,
        storedDensity,
        storedHaptics,
        storedStartTab,
        storedMotion,
        storedPrivacy,
        storedCurrency,
        storedLocale,
        storedNumberSystem,
        storedOverviewRange,
        storedOverviewLayout,
        storedTabLayout,
        storedHubLayout,
        storedModules,
        storedModulesOnboarded,
      ] = await Promise.all([
        readPref(MODE_KEY),
        readPref(ACCENT_KEY),
        readPref(FONT_KEY),
        readPref(TEXT_SIZE_KEY),
        readPref(DENSITY_KEY),
        readPref(HAPTICS_KEY),
        readPref(START_TAB_KEY),
        readPref(MOTION_KEY),
        readPref(PRIVACY_KEY),
        readPref(CURRENCY_KEY),
        readPref(LOCALE_KEY),
        readPref(NUMBER_SYSTEM_KEY),
        readPref(OVERVIEW_RANGE_KEY),
        readPref(OVERVIEW_LAYOUT_KEY),
        readPref(TAB_LAYOUT_KEY),
        readPref(HUB_LAYOUT_KEY),
        readPref(ENABLED_MODULES_KEY),
        readPref(MODULES_ONBOARDED_KEY),
      ]);
      if (!alive) return;
      if (isMode(storedMode)) setModeState(storedMode);
      if (isAccent(storedAccent)) setAccentState(storedAccent);
      if (isFontPreset(storedFont)) {
        void ensureFontPresetLoaded(storedFont)
          .then(() => {
            if (!alive) return;
            setFontPresetState(storedFont);
            setFontRevision((v) => v + 1);
          })
          .catch(() => {
            if (alive) setFontPresetState(storedFont);
          });
      }
      if (isTextSize(storedTextSize)) setTextSizeState(storedTextSize);
      if (isDensity(storedDensity)) setDensityState(storedDensity);
      if (storedHaptics === '0') setHapticsEnabledState(false);
      if (isStartTab(storedStartTab)) setStartTabState(storedStartTab);
      if (isMotionPref(storedMotion)) setMotionPreferenceState(storedMotion);
      if (storedPrivacy === '1') setPrivacy(true);
      let resolvedLocale = detectedDefault.locale;
      if (isCurrency(storedCurrency)) {
        setCurrencyState(storedCurrency);
        resolvedLocale = CURRENCIES.find((entry) => entry.code === storedCurrency)?.locale ?? detectedDefault.locale;
        setLocale(resolvedLocale);
      } else if (storedLocale) {
        resolvedLocale = storedLocale;
        setLocale(storedLocale);
      } else {
        setCurrencyState(detectedDefault.code);
        setLocale(detectedDefault.locale);
      }
      if (isNumberSystem(storedNumberSystem)) {
        setNumberSystemState(storedNumberSystem);
        setDefaultNumberSystem(storedNumberSystem);
      } else {
        const inferred = numberSystemForLocale(resolvedLocale);
        setNumberSystemState(inferred);
        setDefaultNumberSystem(inferred);
      }
      if (isOverviewRange(storedOverviewRange)) setOverviewRangeState(storedOverviewRange);
      if (storedOverviewLayout) setOverviewLayoutState(parseOverviewLayout(storedOverviewLayout));
      if (storedTabLayout) setTabLayoutState(parseTabLayout(storedTabLayout));
      if (storedHubLayout) setHubLayoutState(parseHubLayout(storedHubLayout));
      if (storedModules) setEnabledModulesState(parseEnabledModules(storedModules));
      if (storedModulesOnboarded === '1') setModulesOnboardedState(true);
    })();
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => alive && setSystemReduceMotion(enabled))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) =>
      setSystemReduceMotion(enabled),
    );
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  const theme: ThemeName =
    mode === 'system' ? (systemScheme === 'light' ? 'light' : 'dark') : mode;
  const reduceMotion = systemReduceMotion || motionPreference === 'reduce';

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void writePref(MODE_KEY, next);
  }, []);

  const setAccent = useCallback((next: AccentId) => {
    setAccentState(next);
    void writePref(ACCENT_KEY, next);
  }, []);

  const setFontPreset = useCallback((next: FontPreset) => {
    void writePref(FONT_KEY, next);
    void ensureFontPresetLoaded(next)
      .then(() => {
        setFontPresetState(next);
        setFontRevision((v) => v + 1);
      })
      .catch(() => {
        setFontPresetState(next);
      });
  }, []);

  const setTextSize = useCallback((next: TextSizePreset) => {
    setTextSizeState(next);
    void writePref(TEXT_SIZE_KEY, next);
  }, []);

  const setDensity = useCallback((next: DensityMode) => {
    setDensityState(next);
    void writePref(DENSITY_KEY, next);
  }, []);

  const setHapticsEnabled = useCallback((next: boolean) => {
    setHapticsEnabledState(next);
    syncHapticsFlag(next);
    void writePref(HAPTICS_KEY, next ? '1' : '0');
  }, []);

  const setStartTab = useCallback((next: StartTab) => {
    setStartTabState(next);
    void writePref(START_TAB_KEY, next);
  }, []);

  const setMotionPreference = useCallback((next: MotionPreference) => {
    setMotionPreferenceState(next);
    void writePref(MOTION_KEY, next);
  }, []);

  const togglePrivacy = useCallback(() => {
    setPrivacy((previous) => {
      void writePref(PRIVACY_KEY, previous ? '0' : '1');
      return !previous;
    });
  }, []);

  const setCurrency = useCallback((code: CurrencyCode) => {
    const entry = CURRENCIES.find((candidate) => candidate.code === code);
    setCurrencyState(code);
    setLocale(entry?.locale ?? 'en-IN');
    void writePref(CURRENCY_KEY, code);
    if (entry) void writePref(LOCALE_KEY, entry.locale);
  }, []);

  const setNumberSystem = useCallback((next: NumberSystem) => {
    setNumberSystemState(next);
    setDefaultNumberSystem(next);
    void writePref(NUMBER_SYSTEM_KEY, next);
  }, []);

  const setOverviewRange = useCallback((next: OverviewRange) => {
    setOverviewRangeState(next);
    void writePref(OVERVIEW_RANGE_KEY, next);
  }, []);

  const setOverviewLayout = useCallback(
    (next: OverviewLayout | ((prev: OverviewLayout) => OverviewLayout)) => {
      setOverviewLayoutState((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        void writePref(OVERVIEW_LAYOUT_KEY, JSON.stringify(resolved));
        return resolved;
      });
    },
    [],
  );

  const resetOverviewLayout = useCallback(() => {
    const fresh = defaultOverviewLayout();
    setOverviewLayoutState(fresh);
    void writePref(OVERVIEW_LAYOUT_KEY, JSON.stringify(fresh));
  }, []);

  const setTabLayout = useCallback((next: TabLayout | ((prev: TabLayout) => TabLayout)) => {
    setTabLayoutState((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      void writePref(TAB_LAYOUT_KEY, JSON.stringify(resolved));
      return resolved;
    });
  }, []);

  const resetTabLayout = useCallback(() => {
    const fresh = defaultTabLayout();
    setTabLayoutState(fresh);
    void writePref(TAB_LAYOUT_KEY, JSON.stringify(fresh));
  }, []);

  const setHubLayout = useCallback((next: HubLayout | ((prev: HubLayout) => HubLayout)) => {
    setHubLayoutState((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      void writePref(HUB_LAYOUT_KEY, JSON.stringify(resolved));
      return resolved;
    });
  }, []);

  const resetHubLayout = useCallback(() => {
    const fresh = defaultHubLayout();
    setHubLayoutState(fresh);
    void writePref(HUB_LAYOUT_KEY, JSON.stringify(fresh));
  }, []);

  const applyModulesSelection = useCallback(
    (next: EnabledModules, markOnboarded = false) => {
      setEnabledModulesState(next);
      void writePref(ENABLED_MODULES_KEY, JSON.stringify(next));
      if (markOnboarded) {
        setModulesOnboardedState(true);
        void writePref(MODULES_ONBOARDED_KEY, '1');
      }
      if (!next.budgets && startTab === 'plan') {
        setStartTabState('index');
        void writePref(START_TAB_KEY, 'index');
      }
      const synced = applyModulesToLayouts(next, tabLayout, hubLayout, overviewLayout);
      setTabLayoutState(synced.tabs);
      setHubLayoutState(synced.hub);
      setOverviewLayoutState(synced.overview);
      void writePref(TAB_LAYOUT_KEY, JSON.stringify(synced.tabs));
      void writePref(HUB_LAYOUT_KEY, JSON.stringify(synced.hub));
      void writePref(OVERVIEW_LAYOUT_KEY, JSON.stringify(synced.overview));
    },
    [tabLayout, hubLayout, overviewLayout, startTab],
  );

  const setModuleEnabled = useCallback(
    (id: ModuleId, enabled: boolean) => {
      const next = { ...enabledModules, [id]: enabled };
      setEnabledModulesState(next);
      void writePref(ENABLED_MODULES_KEY, JSON.stringify(next));
      if (id === 'budgets' && !enabled && startTab === 'plan') {
        setStartTabState('index');
        void writePref(START_TAB_KEY, 'index');
      }
      const synced = applyModulesToLayouts(next, tabLayout, hubLayout, overviewLayout, id);
      setTabLayoutState(synced.tabs);
      setHubLayoutState(synced.hub);
      setOverviewLayoutState(synced.overview);
      void writePref(TAB_LAYOUT_KEY, JSON.stringify(synced.tabs));
      void writePref(HUB_LAYOUT_KEY, JSON.stringify(synced.hub));
      void writePref(OVERVIEW_LAYOUT_KEY, JSON.stringify(synced.overview));
    },
    [enabledModules, tabLayout, hubLayout, overviewLayout, startTab],
  );

  const colors = useMemo(() => applyAccent(COLORS[theme], accent, theme), [theme, accent]);
  const fonts = useMemo(() => ({ ...resolveFontSet(fontPreset) }), [fontPreset, fontRevision]);
  const textScale = useMemo(
    () => TEXT_SIZE_OPTIONS.find((item) => item.id === textSize)?.scale ?? 1,
    [textSize],
  );

  const value = useMemo<ThemeValue>(
    () => ({
      mode,
      theme,
      accent,
      fontPreset,
      textSize,
      textScale,
      fonts,
      density,
      hapticsEnabled,
      startTab,
      motionPreference,
      dark: theme !== 'light',
      colors,
      setMode,
      setAccent,
      setFontPreset,
      setTextSize,
      setDensity,
      setHapticsEnabled,
      setStartTab,
      setMotionPreference,
      privacy,
      togglePrivacy,
      reduceMotion,
      currency,
      locale,
      numberSystem,
      screenWidth,
      wide,
      setCurrency,
      setNumberSystem,
      overviewRange,
      setOverviewRange,
      overviewLayout,
      setOverviewLayout,
      resetOverviewLayout,
      overviewCustomiseOpen,
      setOverviewCustomiseOpen,
      tabLayout,
      setTabLayout,
      resetTabLayout,
      hubLayout,
      setHubLayout,
      resetHubLayout,
      enabledModules,
      modulesOnboarded,
      setModuleEnabled,
      applyModulesSelection,
      shadow: (level: 1 | 2) => elevation(theme, level),
    }),
    [
      mode,
      theme,
      accent,
      fontPreset,
      textSize,
      textScale,
      fonts,
      density,
      hapticsEnabled,
      startTab,
      motionPreference,
      colors,
      setMode,
      setAccent,
      setFontPreset,
      setTextSize,
      setDensity,
      setHapticsEnabled,
      setStartTab,
      setMotionPreference,
      privacy,
      togglePrivacy,
      reduceMotion,
      currency,
      locale,
      numberSystem,
      screenWidth,
      wide,
      setCurrency,
      setNumberSystem,
      overviewRange,
      setOverviewRange,
      overviewLayout,
      setOverviewLayout,
      resetOverviewLayout,
      overviewCustomiseOpen,
      tabLayout,
      setTabLayout,
      resetTabLayout,
      hubLayout,
      setHubLayout,
      resetHubLayout,
      enabledModules,
      modulesOnboarded,
      setModuleEnabled,
      applyModulesSelection,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>
      {/* the OS reduce-motion setting must reach Reanimated globally too,
          not only the in-app preference - `reduceMotion` already ORs both. */}
      {reduceMotion ? <ReducedMotionConfig mode={ReduceMotion.Always} /> : null}
      <PortalProvider>{children}</PortalProvider>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside <ThemeProvider>');
  return value;
}

/** Temporarily reveal masked figures inside a detail sheet when global Hide Balances is active. */
export function LocalPrivacyScope({
  revealed,
  children,
}: {
  revealed: boolean;
  children: React.ReactNode;
}) {
  const current = useTheme();
  const scoped = useMemo(
    () => (revealed && current.privacy ? { ...current, privacy: false } : current),
    [current, revealed],
  );
  if (!revealed || !current.privacy) return <>{children}</>;
  return <ThemeContext.Provider value={scoped}>{children}</ThemeContext.Provider>;
}

/** Money strings render as dots while privacy mode is on; charts and lists respect it too. */
export function usePrivate<T>(value: T): T | string {
  const { privacy } = useTheme();
  return privacy ? '••••' : value;
}
