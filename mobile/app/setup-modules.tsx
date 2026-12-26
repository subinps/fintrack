import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import Animated, {
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ACCENT_PRESETS,
  CURRENCIES,
  FONT_PRESETS,
  START_TABS,
  TEXT_SIZE_OPTIONS,
  Text,
  effectiveFontScale,
  useSnackbar,
  useTheme,
  type AccentId,
  type DensityMode,
  type StartTab,
  type TextSizePreset,
  type ThemeMode,
} from '../src/design-system';
import { alpha, hex, motion, radius, space, switchColors } from '../src/design-system/tokens';
import { ensureAllFontPresetsLoaded } from '../src/design-system/fontLoader';
import { selectionHaptic } from '../src/lib/haptics';
import { formatPaise } from '../src/lib/money';
import api from '../src/lib/api';
import { writeLedgerOnboarded } from '../src/features/onboarding/starterData';
import { GuideCharacter } from '../src/components/GuideCharacter';
import {
  CLOUD_PROVIDER_PRESETS,
  getActiveAiEngine,
  getCloudProviderPreset,
  getProviderCredentials,
  listProviderModels,
  saveProviderCredentials,
  setActiveAiEngine,
  testCloudProviderConnection,
  type CloudProviderId,
  type ProviderModelInfo,
} from '../src/services/aiProviders';
import {
  MODULE_PRESETS,
  MODULES_META,
  detectModulePreset,
  type EnabledModules,
  type ModuleId,
} from '../src/lib/modulesLayout';

const STEPS = ['theme', 'comfort', 'accounts', 'budget', 'tools', 'ready'] as const;
type StepId = (typeof STEPS)[number];

const THEME_CHOICES: readonly {
  id: ThemeMode;
  label: string;
  bg: string;
  bar: string;
  line: string;
}[] = [
  { id: 'system', label: 'System', bg: '#1E293B', bar: '#60A5FA', line: '#475569' },
  { id: 'light', label: 'Light', bg: '#F8FAFC', bar: '#0EA5E9', line: '#CBD5E1' },
  { id: 'dark', label: 'Dark', bg: '#0A0F1A', bar: '#38BDF8', line: '#334155' },
  { id: 'amoled', label: 'AMOLED', bg: '#000000', bar: '#60A5FA', line: '#27272A' },
];

const STARTER_ACCOUNTS: readonly {
  key: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE';
  subType: string;
  icon: keyof typeof Ionicons.glyphMap;
  defaultOn: boolean;
}[] = [
  { key: 'bank', name: 'Savings bank', type: 'ASSET', subType: 'savings', icon: 'business-outline', defaultOn: true },
  { key: 'cash', name: 'Cash wallet', type: 'ASSET', subType: 'cash', icon: 'cash-outline', defaultOn: true },
  { key: 'card', name: 'Credit card', type: 'LIABILITY', subType: 'credit-card', icon: 'card-outline', defaultOn: false },
  { key: 'salary', name: 'Salary', type: 'INCOME', subType: 'salary', icon: 'trending-up-outline', defaultOn: true },
  { key: 'groceries', name: 'Groceries', type: 'EXPENSE', subType: 'groceries', icon: 'basket-outline', defaultOn: true },
  { key: 'dining', name: 'Dining', type: 'EXPENSE', subType: 'dining', icon: 'restaurant-outline', defaultOn: true },
  { key: 'rent', name: 'Rent', type: 'EXPENSE', subType: 'rent', icon: 'home-outline', defaultOn: true },
  { key: 'transport', name: 'Transport', type: 'EXPENSE', subType: 'transport', icon: 'car-outline', defaultOn: true },
  { key: 'utilities', name: 'Utilities', type: 'EXPENSE', subType: 'utilities', icon: 'flash-outline', defaultOn: false },
];

const BUDGET_PRESETS = [25000, 50000, 75000, 100000] as const;

const START_ROUTE_MAP: Record<StartTab, '/(tabs)' | '/(tabs)/transactions' | '/(tabs)/plan' | '/(tabs)/accounts'> = {
  index: '/(tabs)',
  transactions: '/(tabs)/transactions',
  plan: '/(tabs)/plan',
  accounts: '/(tabs)/accounts',
};

const START_ICONS: Record<StartTab, keyof typeof Ionicons.glyphMap> = {
  index: 'home-outline',
  transactions: 'receipt-outline',
  plan: 'compass-outline',
  accounts: '/(tabs)/accounts' as never,
};
void START_ICONS;

const START_TAB_ICON: Record<StartTab, keyof typeof Ionicons.glyphMap> = {
  index: 'home-outline',
  transactions: 'receipt-outline',
  plan: 'compass-outline',
  accounts: 'wallet-outline',
};

export default function SetupModulesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { fromSettings, step: initialStep } = useLocalSearchParams<{
    fromSettings?: string;
    wizard?: string;
    step?: string;
  }>();
  const isInitialSetup = fromSettings !== '1';
  const snackbar = useSnackbar();

  const {
    colors,
    dark,
    reduceMotion,
    mode,
    setMode,
    accent,
    setAccent,
    fontPreset,
    setFontPreset,
    textSize,
    setTextSize,
    textScale,
    density,
    setDensity,
    currency,
    setCurrency,
    locale,
    startTab,
    setStartTab,
    hapticsEnabled,
    setHapticsEnabled,
    motionPreference,
    setMotionPreference,
    enabledModules,
    applyModulesSelection,
  } = useTheme();

  const largeFont = effectiveFontScale(textScale) >= 1.5;

  const activeSteps = useMemo<readonly StepId[]>(
    () => (isInitialSetup ? STEPS : ['theme', 'comfort', 'tools', 'ready']),
    [isInitialSetup],
  );

  const [stepIdx, setStepIdx] = useState<number>(() => {
    if (initialStep === 'features' || initialStep === 'tools') return isInitialSetup ? 4 : 2;
    if (initialStep === 'finish' || initialStep === 'ready') return isInitialSetup ? 5 : 3;
    return 0;
  });
  const currentStep = activeSteps[Math.min(stepIdx, activeSteps.length - 1)];
  const isLastStep = stepIdx >= activeSteps.length - 1;

  const [firstName, setFirstName] = useState('');
  const [draft, setDraft] = useState<EnabledModules>(() => ({ ...enabledModules }));
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>(() =>
    STARTER_ACCOUNTS.filter((a) => a.defaultOn).map((a) => a.key),
  );
  const [budgetEnabled, setBudgetEnabled] = useState(true);
  const [budgetValue, setBudgetValue] = useState(50000);
  const [showCustomModules, setShowCustomModules] = useState(false);

  // Optional AI key setup (collapsed behind a clean toggle on Tools step)
  const [aiOpen, setAiOpen] = useState(false);
  const [aiProvider, setAiProvider] = useState<CloudProviderId>('gemini');
  const [aiApiKey, setAiApiKey] = useState('');
  const [aiBaseUrl, setAiBaseUrl] = useState('');
  const [aiModel, setAiModel] = useState(getCloudProviderPreset('gemini').defaultModel);
  const [aiVisionModel, setAiVisionModel] = useState(getCloudProviderPreset('gemini').defaultVisionModel);
  const [aiModels, setAiModels] = useState<ProviderModelInfo[]>([]);
  const [aiLoadingModels, setAiLoadingModels] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [showAiKey, setShowAiKey] = useState(false);

  const progressAnim = useSharedValue((stepIdx + 1) / activeSteps.length);
  useEffect(() => {
    const target = (stepIdx + 1) / activeSteps.length;
    progressAnim.value = reduceMotion ? target : withSpring(target, motion.navSpring);
  }, [stepIdx, activeSteps.length, reduceMotion, progressAnim]);

  const progressStyle = useAnimatedStyle(() => ({
    width: `${Math.round(progressAnim.value * 100)}%`,
  }));

  useEffect(() => {
    setDraft({ ...enabledModules });
  }, [enabledModules]);

  useEffect(() => {
    void SecureStore.getItemAsync('user')
      .then((raw) => {
        const parsed = raw ? (JSON.parse(raw) as { name?: string }) : null;
        const first = (parsed?.name ?? '').trim().split(/\s+/)[0] ?? '';
        if (first) setFirstName(first);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!aiOpen) return;
    let active = true;
    void (async () => {
      try {
        const saved = await getActiveAiEngine();
        const creds = await getProviderCredentials(saved);
        if (!active) return;
        setAiProvider(saved);
        setAiApiKey(creds.apiKey);
        setAiBaseUrl(creds.baseUrl);
        setAiModel(creds.model);
        setAiVisionModel(creds.visionModel);
      } catch {
        // Ignore empty SecureStore
      }
    })();
    return () => {
      active = false;
    };
  }, [aiOpen]);

  const fetchAiModels = useCallback(async (targetProvider: CloudProviderId, key: string, url: string) => {
    setAiLoadingModels(true);
    try {
      const res = await listProviderModels({ provider: targetProvider, apiKey: key, baseUrl: url });
      setAiModels(res.models);
      if (res.source === 'live' && res.models.length > 0) {
        const preset = getCloudProviderPreset(targetProvider);
        const ids = new Set(res.models.map((m) => m.id));
        const bestText = ids.has(preset.defaultModel) ? preset.defaultModel : res.models[0].id;
        const bestVision = ids.has(preset.defaultVisionModel)
          ? preset.defaultVisionModel
          : res.models.find((m) => m.supportsImage)?.id ?? bestText;
        setAiModel((prev) => (ids.has(prev) ? prev : bestText));
        setAiVisionModel((prev) => (ids.has(prev) ? prev : bestVision));
      }
    } finally {
      setAiLoadingModels(false);
    }
  }, []);

  useEffect(() => {
    if (!aiOpen) return;
    const cleanKey = aiApiKey.trim();
    const cleanUrl = aiBaseUrl.trim();
    const preset = getCloudProviderPreset(aiProvider);
    if (cleanKey.length < 16 && !(preset.supportsBaseUrl && cleanUrl.length > 0)) return;
    const timer = setTimeout(() => {
      void fetchAiModels(aiProvider, cleanKey, cleanUrl);
    }, 500);
    return () => clearTimeout(timer);
  }, [aiOpen, aiProvider, aiApiKey, aiBaseUrl, fetchAiModels]);

  const activeAiPreset = getCloudProviderPreset(aiProvider);
  const activePresetId = useMemo(() => detectModulePreset(draft), [draft]);

  const handleTestAiKey = async () => {
    setAiTesting(true);
    setAiStatus(null);
    try {
      const res = await testCloudProviderConnection({
        provider: aiProvider,
        apiKey: aiApiKey.trim(),
        model: aiModel,
        baseUrl: aiBaseUrl.trim(),
      });
      await saveProviderCredentials(aiProvider, {
        apiKey: aiApiKey.trim(),
        baseUrl: aiBaseUrl.trim(),
        model: aiModel,
        visionModel: aiVisionModel,
      });
      await setActiveAiEngine(aiProvider);
      setAiStatus({ ok: true, message: `Connected with ${res.model}` });
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : 'Could not verify key.';
      setAiStatus({
        ok: false,
        message: /401|403|unauthorized|invalid.*key/i.test(msg)
          ? 'API key rejected. Check your key and try again.'
          : msg,
      });
    } finally {
      setAiTesting(false);
    }
  };

  const toggleModule = (id: ModuleId, next: boolean) => {
    void selectionHaptic();
    setDraft((cur) => ({ ...cur, [id]: next }));
  };

  const finish = useCallback(
    (skipped = false) => {
      void selectionHaptic();
      applyModulesSelection(draft, true);
      void SecureStore.getItemAsync('user')
        .then((raw) => {
          const parsed = raw ? (JSON.parse(raw) as { id?: string | number }) : null;
          if (parsed?.id != null) {
            return SecureStore.setItemAsync(`modules_onboarded_${parsed.id}`, '1');
          }
          return undefined;
        })
        .catch(() => undefined);
      if (isInitialSetup) {
        void writeLedgerOnboarded(true).catch(() => undefined);
      }

      if (isInitialSetup && !skipped) {
        const picks = STARTER_ACCOUNTS.filter((a) => selectedAccounts.includes(a.key));
        const budgetAmt = budgetEnabled ? budgetValue : 0;
        void (async () => {
          try {
            const existingRes = await api.get('/accounts').catch(() => null);
            const existingList: { id?: number; name?: string; type?: string; subType?: string | null }[] =
              Array.isArray(existingRes?.data) ? existingRes.data : [];
            const existingNames = new Set(
              existingList.map((a) => (a.name ?? '').trim().toLowerCase()),
            );
            const expenseIds = new Set<number>();
            for (const acc of existingList) {
              if (acc.type === 'EXPENSE' && typeof acc.id === 'number') {
                expenseIds.add(acc.id);
              }
            }
            for (const item of picks) {
              if (existingNames.has(item.name.toLowerCase())) continue;
              const created = await api
                .post('/accounts', { name: item.name, type: item.type, subType: item.subType, balance: '0' })
                .catch(() => null);
              const createdId = (created?.data as { id?: number } | undefined)?.id;
              if (item.type === 'EXPENSE' && typeof createdId === 'number') {
                expenseIds.add(createdId);
              }
            }
            if (budgetAmt > 0) {
              const now = new Date();
              const startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
              const monthName = now.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
              const expenseCategoryKeys = picks
                .filter((p) => p.type === 'EXPENSE')
                .map((p) => p.subType);
              await api
                .post('/budgets', {
                  name: `${monthName} budget`,
                  period: 'MONTHLY',
                  type: 'FIXED',
                  startDate,
                  items: [
                    {
                      name: 'Monthly spending',
                      amountPaise: BigInt(Math.round(budgetAmt * 100)).toString(),
                      accountIds: [...expenseIds],
                      ...(expenseCategoryKeys.length > 0 ? { categoryKeys: expenseCategoryKeys } : {}),
                    },
                  ],
                })
                .catch(() => undefined);
            }
          } catch {
            // Optional starter setup; never block entry.
          }
        })();
      }

      if (skipped) {
        snackbar.show({
          message: 'Skipped setup. Using Match system theme and default tools. Change anytime in Settings.',
          tone: 'default',
        });
      }

      const resolvedStart: StartTab = !draft.budgets && startTab === 'plan' ? 'index' : startTab;
      if (isInitialSetup) {
        router.replace(START_ROUTE_MAP[resolvedStart] ?? '/(tabs)');
      } else {
        if (!skipped) snackbar.show({ message: 'Preferences saved', tone: 'income' });
        router.back();
      }
    },
    [draft, applyModulesSelection, isInitialSetup, selectedAccounts, budgetEnabled, budgetValue, locale, snackbar, startTab, router],
  );

  const goNext = () => {
    void selectionHaptic();
    if (isLastStep) finish(false);
    else setStepIdx((i) => Math.min(i + 1, activeSteps.length - 1));
  };

  const goBack = () => {
    void selectionHaptic();
    if (stepIdx > 0) setStepIdx((i) => i - 1);
    else if (!isInitialSetup && router.canGoBack()) router.back();
  };

  const surface = dark ? colors.card : colors.card;
  const mutedSurface = dark ? colors.surfaceStrong : colors.surface;

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Top minimal chrome: Back + single progress line + Skip */}
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, space.md) + space.xs }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={goBack}
          disabled={isInitialSetup && stepIdx === 0}
          style={[styles.topIconBtn, { opacity: isInitialSetup && stepIdx === 0 ? 0 : 1 }]}
        >
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </Pressable>

        <View style={[styles.progressTrack, { backgroundColor: colors.surfaceStrong }]}>
          <Animated.View style={[styles.progressFill, { backgroundColor: colors.primarySolid }, progressStyle]} />
        </View>

        {isInitialSetup ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Skip optional setup"
            onPress={() => finish(true)}
            style={styles.skipBtn}
          >
            <Text variant="label" tone="muted">
              Skip
            </Text>
          </Pressable>
        ) : (
          <View style={styles.topSpacer} />
        )}
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          key={currentStep}
          entering={reduceMotion ? undefined : FadeInDown.duration(220)}
          style={styles.stepBody}
        >
          {currentStep === 'theme' ? (
            <>
              <GuideCharacter
                mood="wave"
                message={firstName ? `Hi ${firstName}! Pick how fynd.money should look.` : 'Hi! Pick how fynd.money should look.'}
              />

              {/* Live preview phone strip */}
              <View style={[styles.previewCard, { backgroundColor: surface }]}>
                <View style={[styles.previewDot, { backgroundColor: alpha(colors.primary, 0.16) }]}>
                  <Ionicons name="wallet-outline" size={18} color={colors.primaryStrong} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text variant="label" numberOfLines={1}>
                    Evening groceries
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    Savings bank · Today
                  </Text>
                </View>
                <Text variant="label" color={colors.expense} tabular>
                  {formatPaise(-142500n, { currency, locale })}
                </Text>
              </View>

              <View style={styles.grid2}>
                {THEME_CHOICES.map((item) => {
                  const selected = mode === item.id;
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityLabel={item.label}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        void selectionHaptic();
                        setMode(item.id);
                      }}
                      style={({ pressed }) => [
                        styles.themeTile,
                        {
                          backgroundColor: selected ? colors.primarySoft : surface,
                          borderColor: selected ? colors.primary : 'transparent',
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}
                    >
                      <View style={[styles.miniScreen, { backgroundColor: item.bg }]}>
                        <View style={[styles.miniBar, { backgroundColor: item.bar }]} />
                        <View style={[styles.miniLine, { backgroundColor: item.line }]} />
                      </View>
                      <View style={styles.tileFooter}>
                        <Text variant="label" color={selected ? colors.primaryStrong : colors.foreground}>
                          {item.label}
                        </Text>
                        {selected ? <Ionicons name="checkmark-circle" size={18} color={colors.primary} /> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.accentRow}>
                {ACCENT_PRESETS.map((preset) => {
                  const selected = accent === preset.id;
                  const swatch = hex(dark ? preset.dark.primary : preset.light.primary);
                  return (
                    <Pressable
                      key={preset.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${preset.label} accent`}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        void selectionHaptic();
                        setAccent(preset.id as AccentId);
                      }}
                      style={[
                        styles.swatchBtn,
                        {
                          backgroundColor: selected ? alpha(swatch, 0.16) : mutedSurface,
                        },
                      ]}
                    >
                      <View style={[styles.swatchCircle, { backgroundColor: swatch }]} />
                      <Text variant="caption" color={selected ? colors.foreground : colors.mutedForeground} weight={selected ? '700' : '500'}>
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}

          {currentStep === 'comfort' ? (
            <>
              <GuideCharacter
                mood="smile"
                message="Tune spacing and text size so numbers are effortless to scan."
              />

              <View style={[styles.comfortPreview, { backgroundColor: surface, padding: density === 'compact' ? space.md : space.lg }]}>
                <Text variant="caption" tone="muted">
                  PREVIEW · {density.toUpperCase()} · {TEXT_SIZE_OPTIONS.find((t) => t.id === textSize)?.label.toUpperCase()}
                </Text>
                <Text variant="h2" tabular style={{ color: colors.foreground }}>
                  {formatPaise(8425000n, { currency, locale })}
                </Text>
                <Text variant="body" tone="muted">
                  Safe to spend this month after bills and goals.
                </Text>
              </View>

              <View style={styles.optionBlock}>
                <Text variant="caption" tone="muted">
                  SPACING
                </Text>
                <View style={styles.rowChoices}>
                  {(['comfortable', 'compact'] as DensityMode[]).map((d) => {
                    const selected = density === d;
                    return (
                      <Pressable
                        key={d}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          void selectionHaptic();
                          setDensity(d);
                        }}
                        style={[
                          styles.segmentTile,
                          { backgroundColor: selected ? colors.primarySoft : surface },
                        ]}
                      >
                        <Text variant="label" color={selected ? colors.primaryStrong : colors.foreground}>
                          {d === 'comfortable' ? 'Comfortable' : 'Compact'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.optionBlock}>
                <Text variant="caption" tone="muted">
                  TEXT SIZE
                </Text>
                <View style={styles.rowChoices}>
                  {([
                    { id: 'compact', label: 'Small' },
                    { id: 'standard', label: 'Default' },
                    { id: 'large', label: 'Large' },
                  ] as { id: TextSizePreset; label: string }[]).map((t) => {
                    const selected = textSize === t.id;
                    return (
                      <Pressable
                        key={t.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          void selectionHaptic();
                          setTextSize(t.id);
                        }}
                        style={[
                          styles.segmentTile,
                          { backgroundColor: selected ? colors.primarySoft : surface },
                        ]}
                      >
                        <Text variant="label" color={selected ? colors.primaryStrong : colors.foreground}>
                          {t.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.optionBlock}>
                <Text variant="caption" tone="muted">
                  FONT
                </Text>
                <View style={styles.wrapRow}>
                  {FONT_PRESETS.map((f) => {
                    const selected = fontPreset === f.id;
                    return (
                      <Pressable
                        key={f.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          void selectionHaptic();
                          void ensureAllFontPresetsLoaded();
                          setFontPreset(f.id);
                        }}
                        style={[
                          styles.pillChoice,
                          { backgroundColor: selected ? colors.primarySoft : mutedSurface },
                        ]}
                      >
                        <Text
                          variant="caption"
                          color={selected ? colors.primaryStrong : colors.foreground}
                          weight={selected ? '700' : '500'}
                          style={{ fontFamily: f.set.semibold }}
                        >
                          {f.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </>
          ) : null}

          {currentStep === 'accounts' ? (
            <>
              <GuideCharacter
                mood="thinking"
                message="Pick the accounts and categories you want ready. Existing ones are kept."
              />

              {(
                [
                  { label: 'WHERE MONEY LIVES', filter: (a: (typeof STARTER_ACCOUNTS)[number]) => a.type === 'ASSET' || a.type === 'LIABILITY' },
                  { label: 'INCOME', filter: (a: (typeof STARTER_ACCOUNTS)[number]) => a.type === 'INCOME' },
                  { label: 'SPENDING CATEGORIES', filter: (a: (typeof STARTER_ACCOUNTS)[number]) => a.type === 'EXPENSE' },
                ] as const
              ).map((group) => (
                <View key={group.label} style={styles.optionBlock}>
                  <Text variant="caption" tone="muted">
                    {group.label}
                  </Text>
                  <View style={styles.grid2}>
                    {STARTER_ACCOUNTS.filter(group.filter).map((item) => {
                      const selected = selectedAccounts.includes(item.key);
                      return (
                        <Pressable
                          key={item.key}
                          accessibilityRole="button"
                          accessibilityLabel={item.name}
                          accessibilityState={{ selected }}
                          onPress={() => {
                            void selectionHaptic();
                            setSelectedAccounts((prev) =>
                              prev.includes(item.key) ? prev.filter((k) => k !== item.key) : [...prev, item.key],
                            );
                          }}
                          style={({ pressed }) => [
                            styles.accountTile,
                            {
                              backgroundColor: selected ? colors.primarySoft : surface,
                              opacity: pressed ? 0.85 : 1,
                            },
                          ]}
                        >
                          <Ionicons
                            name={item.icon}
                            size={20}
                            color={selected ? colors.primaryStrong : colors.mutedForeground}
                          />
                          <Text
                            variant="label"
                            color={selected ? colors.primaryStrong : colors.foreground}
                            numberOfLines={2}
                            style={{ flex: 1 }}
                          >
                            {item.name}
                          </Text>
                          <Ionicons
                            name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                            size={18}
                            color={selected ? colors.primary : colors.mutedForeground}
                          />
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
            </>
          ) : null}

          {currentStep === 'budget' ? (
            <>
              <GuideCharacter
                mood={budgetEnabled ? 'sparkle' : 'smile'}
                message={
                  budgetEnabled
                    ? 'Want a simple monthly spending limit?'
                    : 'No problem. You can set up budgets anytime in Plan.'
                }
              />

              <View style={styles.rowChoices}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: budgetEnabled }}
                  onPress={() => {
                    void selectionHaptic();
                    setBudgetEnabled(true);
                  }}
                  style={[styles.segmentTile, { backgroundColor: budgetEnabled ? colors.primarySoft : surface }]}
                >
                  <Text variant="label" color={budgetEnabled ? colors.primaryStrong : colors.foreground}>
                    Set monthly limit
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: !budgetEnabled }}
                  onPress={() => {
                    void selectionHaptic();
                    setBudgetEnabled(false);
                  }}
                  style={[styles.segmentTile, { backgroundColor: !budgetEnabled ? colors.primarySoft : surface }]}
                >
                  <Text variant="label" color={!budgetEnabled ? colors.primaryStrong : colors.foreground}>
                    Skip for now
                  </Text>
                </Pressable>
              </View>

              {budgetEnabled ? (
                <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(180)} style={[styles.budgetHero, { backgroundColor: surface }]}>
                  <View style={styles.stepperRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Decrease budget by 5,000"
                      onPress={() => {
                        void selectionHaptic();
                        setBudgetValue((v) => Math.max(5000, v - 5000));
                      }}
                      style={[styles.stepCircle, { backgroundColor: mutedSurface }]}
                    >
                      <Ionicons name="remove" size={22} color={colors.foreground} />
                    </Pressable>
                    <View style={{ flex: 1, alignItems: 'center' }}>
                      <Text variant="caption" tone="muted">
                        MONTHLY LIMIT
                      </Text>
                      <Text variant="display" tabular style={{ color: colors.foreground }}>
                        {formatPaise(BigInt(Math.round(budgetValue * 100)), { currency, locale, decimals: 0 })}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Increase budget by 5,000"
                      onPress={() => {
                        void selectionHaptic();
                        setBudgetValue((v) => Math.min(10000000, v + 5000));
                      }}
                      style={[styles.stepCircle, { backgroundColor: mutedSurface }]}
                    >
                      <Ionicons name="add" size={22} color={colors.foreground} />
                    </Pressable>
                  </View>

                  <View style={styles.wrapRowCenter}>
                    {BUDGET_PRESETS.map((amt) => {
                      const selected = budgetValue === amt;
                      return (
                        <Pressable
                          key={amt}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => {
                            void selectionHaptic();
                            setBudgetValue(amt);
                          }}
                          style={[
                            styles.pillChoice,
                            { backgroundColor: selected ? colors.primarySolid : mutedSurface },
                          ]}
                        >
                          <Text
                            variant="caption"
                            color={selected ? colors.onPrimary : colors.foreground}
                            weight="600"
                            tabular
                          >
                            {formatPaise(BigInt(amt) * 100n, { currency, locale, decimals: 0, compact: true })}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text variant="caption" tone="muted" align="center">
                    Tracks all spending across your selected expense categories ({STARTER_ACCOUNTS.filter((a) => a.type === 'EXPENSE' && selectedAccounts.includes(a.key)).length || 'all'}).
                  </Text>
                </Animated.View>
              ) : null}
            </>
          ) : null}

          {currentStep === 'tools' ? (
            <>
              <GuideCharacter
                mood="smile"
                message="Pick how much you want to see. You can switch anytime."
              />

              <View style={{ gap: space.sm }}>
                {MODULE_PRESETS.map((preset) => {
                  const selected = activePresetId === preset.id;
                  return (
                    <Pressable
                      key={preset.id}
                      accessibilityRole="button"
                      accessibilityLabel={preset.label}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        void selectionHaptic();
                        setDraft({ ...preset.modules });
                      }}
                      style={[
                        styles.presetRow,
                        { backgroundColor: selected ? colors.primarySoft : surface },
                      ]}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text variant="title" color={selected ? colors.primaryStrong : colors.foreground}>
                          {preset.label}
                        </Text>
                        <Text variant="caption" tone="muted">
                          {preset.hint}
                        </Text>
                      </View>
                      <Ionicons
                        name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                        size={22}
                        color={selected ? colors.primary : colors.mutedForeground}
                      />
                    </Pressable>
                  );
                })}
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showCustomModules }}
                onPress={() => setShowCustomModules((v) => !v)}
                style={[styles.expandToggle, { backgroundColor: mutedSurface }]}
              >
                <Text variant="label" style={{ flex: 1 }}>
                  Customize individual tools
                </Text>
                <Ionicons name={showCustomModules ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedForeground} />
              </Pressable>

              {showCustomModules ? (
                <View style={[styles.moduleList, { backgroundColor: surface }]}>
                  {MODULES_META.map((mod) => {
                    const on = draft[mod.id];
                    return (
                      <View key={mod.id} style={styles.moduleRow}>
                        <Ionicons name={mod.icon} size={18} color={colors[mod.toneKey]} />
                        <Text variant="label" style={{ flex: 1 }}>
                          {mod.title}
                        </Text>
                        <Switch
                          accessibilityLabel={`${mod.title} module`}
                          value={on}
                          onValueChange={(val) => toggleModule(mod.id, val)}
                          {...switchColors(colors, dark, on)}
                        />
                      </View>
                    );
                  })}
                </View>
              ) : null}

              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: aiOpen }}
                onPress={() => setAiOpen((v) => !v)}
                style={[styles.expandToggle, { backgroundColor: mutedSurface }]}
              >
                <Ionicons name="sparkles-outline" size={18} color={colors.primaryStrong} />
                <Text variant="label" style={{ flex: 1 }}>
                  Connect AI assistant (optional)
                </Text>
                <Ionicons name={aiOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedForeground} />
              </Pressable>

              {aiOpen ? (
                <View style={[styles.aiBox, { backgroundColor: surface }]}>
                  <View style={styles.wrapRow}>
                    {CLOUD_PROVIDER_PRESETS.slice(0, 4).map((p) => {
                      const selected = aiProvider === p.id;
                      return (
                        <Pressable
                          key={p.id}
                          accessibilityRole="button"
                          onPress={() => {
                            setAiProvider(p.id);
                            setAiModel(p.defaultModel);
                            setAiVisionModel(p.defaultVisionModel);
                            setAiStatus(null);
                          }}
                          style={[
                            styles.pillChoice,
                            { backgroundColor: selected ? colors.primarySoft : mutedSurface },
                          ]}
                        >
                          <Text variant="caption" color={selected ? colors.primaryStrong : colors.foreground} weight="600">
                            {p.shortLabel}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={[styles.inputRow, { backgroundColor: mutedSurface }]}>
                    <TextInput
                      value={aiApiKey}
                      onChangeText={(t) => {
                        setAiApiKey(t);
                        setAiStatus(null);
                      }}
                      placeholder={`Paste ${activeAiPreset.shortLabel} API key`}
                      placeholderTextColor={colors.mutedForeground}
                      secureTextEntry={!showAiKey}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={[styles.rawInput, { color: colors.foreground }]}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={showAiKey ? 'Hide key' : 'Show key'}
                      onPress={() => setShowAiKey((v) => !v)}
                      hitSlop={10}
                    >
                      <Ionicons name={showAiKey ? 'eye-off-outline' : 'eye-outline'} size={18} color={colors.mutedForeground} />
                    </Pressable>
                  </View>

                  <Text variant="caption" tone="muted">
                    {aiLoadingModels
                      ? 'Fetching latest models…'
                      : aiModels.length > 0
                        ? `${aiModels.length} live models loaded · using ${aiModel}`
                        : `Default model: ${aiModel}`}
                  </Text>

                  {aiStatus ? (
                    <Text variant="caption" color={aiStatus.ok ? colors.income : colors.expense}>
                      {aiStatus.message}
                    </Text>
                  ) : null}

                  <View style={styles.rowChoices}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void Linking.openURL(activeAiPreset.keyUrl)}
                      style={[styles.segmentTile, { backgroundColor: mutedSurface }]}
                    >
                      <Text variant="caption" weight="600">
                        Get key
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={aiTesting || !aiApiKey.trim()}
                      onPress={() => void handleTestAiKey()}
                      style={[
                        styles.segmentTile,
                        {
                          backgroundColor: colors.primarySolid,
                          opacity: aiTesting || !aiApiKey.trim() ? 0.5 : 1,
                        },
                      ]}
                    >
                      <Text variant="caption" color={colors.onPrimary} weight="700">
                        {aiTesting ? 'Testing…' : 'Test & save'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </>
          ) : null}

          {currentStep === 'ready' ? (
            <>
              <GuideCharacter
                mood="party"
                message="You're all set! Pick the screen you'd like to open first."
                hint="Language: English (Hindi and more coming soon)."
              />

              <View style={styles.grid2}>
                {START_TABS.filter((t) => t.id !== 'plan' || draft.budgets).map((tab) => {
                  const selected = startTab === tab.id;
                  return (
                    <Pressable
                      key={tab.id}
                      accessibilityRole="button"
                      accessibilityLabel={tab.label}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        void selectionHaptic();
                        setStartTab(tab.id);
                      }}
                      style={[
                        styles.startTile,
                        { backgroundColor: selected ? colors.primarySoft : surface },
                      ]}
                    >
                      <Ionicons
                        name={START_TAB_ICON[tab.id]}
                        size={22}
                        color={selected ? colors.primaryStrong : colors.mutedForeground}
                      />
                      <Text variant="label" color={selected ? colors.primaryStrong : colors.foreground}>
                        {tab.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={[styles.prefsCard, { backgroundColor: surface }]}>
                <Text variant="caption" tone="muted">
                  CURRENCY
                </Text>
                <View style={styles.wrapRow}>
                  {CURRENCIES.slice(0, 6).map((c) => {
                    const selected = currency === c.code;
                    return (
                      <Pressable
                        key={c.code}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          void selectionHaptic();
                          setCurrency(c.code);
                        }}
                        style={[
                          styles.pillChoice,
                          { backgroundColor: selected ? colors.primarySoft : mutedSurface },
                        ]}
                      >
                        <Text variant="caption" color={selected ? colors.primaryStrong : colors.foreground} weight="600">
                          {c.code}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.switchRow}>
                  <Text variant="label">Haptic feedback</Text>
                  <Switch
                    accessibilityLabel="Haptic feedback"
                    value={hapticsEnabled}
                    onValueChange={setHapticsEnabled}
                    {...switchColors(colors, dark, hapticsEnabled)}
                  />
                </View>
                <View style={styles.switchRow}>
                  <Text variant="label">Smooth animations</Text>
                  <Switch
                    accessibilityLabel="Smooth animations"
                    value={motionPreference !== 'reduce'}
                    onValueChange={(val) => setMotionPreference(val ? 'system' : 'reduce')}
                    {...switchColors(colors, dark, motionPreference !== 'reduce')}
                  />
                </View>
              </View>
            </>
          ) : null}
        </Animated.View>
      </ScrollView>

      {/* Single calm sticky footer CTA */}
      <View
        style={[
          styles.footer,
          {
            paddingBottom: Math.max(insets.bottom, space.md) + space.xs,
            backgroundColor: colors.background,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isLastStep ? 'Finish' : 'Next'}
          onPress={goNext}
          style={({ pressed }) => [
            styles.primaryBtn,
            {
              backgroundColor: colors.primarySolid,
              opacity: pressed ? 0.88 : 1,
            },
          ]}
        >
          <Text variant="label" color={colors.onPrimary} weight="700" style={{ fontSize: largeFont ? 18 : 16 }}>
            {isLastStep ? 'Finish' : 'Continue'}
          </Text>
          <Ionicons
            name={isLastStep ? 'checkmark' : 'arrow-forward'}
            size={19}
            color={colors.onPrimary}
          />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  topIconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topSpacer: { width: 40 },
  skipBtn: {
    minWidth: 48,
    minHeight: 40,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  progressTrack: {
    flex: 1,
    height: 4,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.xxl,
  },
  stepBody: {
    gap: space.lg,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  previewDot: {
    width: 38,
    height: 38,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid2: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  themeTile: {
    width: '48%',
    flexGrow: 1,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    padding: space.sm + 2,
    gap: space.sm,
  },
  miniScreen: {
    height: 44,
    borderRadius: radius.xs,
    padding: space.sm,
    justifyContent: 'space-between',
  },
  miniBar: { width: '55%', height: 6, borderRadius: 3 },
  miniLine: { width: '80%', height: 5, borderRadius: 3 },
  tileFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  accentRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs + 2,
  },
  swatchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.sm,
    minHeight: 40,
  },
  swatchCircle: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  comfortPreview: {
    borderRadius: radius.md,
    borderCurve: 'continuous',
    gap: space.xs,
  },
  optionBlock: {
    gap: space.xs + 2,
  },
  rowChoices: {
    flexDirection: 'row',
    gap: space.sm,
  },
  segmentTile: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.sm,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs + 2,
  },
  wrapRowCenter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: space.xs + 2,
  },
  pillChoice: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.sm,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountTile: {
    width: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 54,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  budgetHero: {
    borderRadius: radius.md,
    borderCurve: 'continuous',
    padding: space.lg,
    gap: space.lg,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  stepCircle: {
    width: 48,
    height: 48,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md + 2,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    minHeight: 64,
  },
  expandToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    minHeight: 48,
    borderRadius: radius.sm,
  },
  moduleList: {
    borderRadius: radius.md,
    borderCurve: 'continuous',
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  moduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm + 2,
    minHeight: 50,
  },
  aiBox: {
    borderRadius: radius.md,
    borderCurve: 'continuous',
    padding: space.md,
    gap: space.sm + 2,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    minHeight: 48,
    gap: space.sm,
  },
  rawInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: space.sm,
  },
  startTile: {
    width: '48%',
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs + 2,
    minHeight: 84,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  prefsCard: {
    borderRadius: radius.md,
    borderCurve: 'continuous',
    padding: space.md + 2,
    gap: space.md,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  footer: {
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs + 2,
    minHeight: 54,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
});
