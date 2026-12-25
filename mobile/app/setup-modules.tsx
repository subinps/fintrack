import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ACCENT_PRESETS,
  Button,
  Card,
  Chip,
  ChoiceCard,
  CURRENCIES,
  FONT_PRESETS,
  IconButton,
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  SelectField,
  StaggerView,
  START_TABS,
  StepProgress,
  SubTabScene,
  TEXT_SIZE_OPTIONS,
  Text,
  TextField,
  useSnackbar,
  useTheme,
  type AccentId,
  type DensityMode,
  type MotionPreference,
  type SelectOption,
  type StartTab,
  type TextSizePreset,
  type ThemeMode,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import { selectionHaptic } from '../src/lib/haptics';
import { formatPaise, type NumberSystem } from '../src/lib/money';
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
  countEnabledModules,
  detectModulePreset,
  type EnabledModules,
  type ModuleId,
} from '../src/lib/modulesLayout';

const WIZARD_STEPS = [
  { id: 'look', label: 'Look', icon: 'color-palette-outline' as const },
  { id: 'comfort', label: 'Size', icon: 'resize-outline' as const },
  { id: 'features', label: 'Features', icon: 'apps-outline' as const },
  { id: 'ai', label: 'AI', icon: 'chatbubble-ellipses-outline' as const },
  { id: 'finish', label: 'Done', icon: 'checkmark-done-outline' as const },
] as const;

const THEME_OPTIONS: readonly {
  id: ThemeMode;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  swatchBg: string;
  swatchFg: string;
}[] = [
  {
    id: 'system',
    title: 'Match system',
    subtitle: 'Follows your phone light or dark setting automatically',
    icon: 'phone-portrait-outline',
    swatchBg: '#1F2937',
    swatchFg: '#93C5FD',
  },
  {
    id: 'light',
    title: 'Light',
    subtitle: 'Bright crisp daylight canvas for outdoor readability',
    icon: 'sunny-outline',
    swatchBg: '#F8FAFC',
    swatchFg: '#0EA5E9',
  },
  {
    id: 'dark',
    title: 'Dark',
    subtitle: 'Deep midnight slate surface, calm in the evening',
    icon: 'moon-outline',
    swatchBg: '#090D16',
    swatchFg: '#38BDF8',
  },
  {
    id: 'amoled',
    title: 'Pure black (AMOLED)',
    subtitle: 'True black background that saves battery on OLED screens',
    icon: 'contrast-outline',
    swatchBg: '#000000',
    swatchFg: '#60A5FA',
  },
] as const;

const DENSITY_OPTIONS: readonly {
  id: DensityMode;
  title: string;
  subtitle: string;
  badge: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  {
    id: 'comfortable',
    title: 'Comfortable',
    subtitle: 'Relaxed card spacing, generous touch areas and open breathing room',
    badge: 'Recommended',
    icon: 'expand-outline',
  },
  {
    id: 'compact',
    title: 'Compact',
    subtitle: 'Tighter rows and margins so more transactions and balances fit at once',
    badge: 'Dense view',
    icon: 'contract-outline',
  },
] as const;

const TEXT_SIZE_CARDS: readonly {
  id: TextSizePreset;
  title: string;
  subtitle: string;
  sampleSize: number;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  {
    id: 'compact',
    title: 'Small text',
    subtitle: 'Fits longer descriptions cleanly on narrower displays',
    sampleSize: 13,
    icon: 'text-outline',
  },
  {
    id: 'standard',
    title: 'Default text',
    subtitle: 'Balanced hierarchy tuned for everyday scanning',
    sampleSize: 15,
    icon: 'reader-outline',
  },
  {
    id: 'large',
    title: 'Large text',
    subtitle: 'Bold, effortless numbers and headings without straining',
    sampleSize: 17,
    icon: 'accessibility-outline',
  },
] as const;

const PRESET_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  essential: 'flash-outline',
  everyday: 'sparkles-outline',
  full: 'layers-outline',
};

const START_TAB_META: Record<StartTab, { subtitle: string; icon: keyof typeof Ionicons.glyphMap }> = {
  index: { subtitle: 'Net worth, monthly flow & overview pulse', icon: 'home-outline' },
  transactions: { subtitle: 'Jump straight to recent entries & drafts', icon: 'receipt-outline' },
  plan: { subtitle: 'Safe to spend, budgets, goals & bills', icon: 'compass-outline' },
  accounts: { subtitle: 'Bank, cash, card & wealth balances', icon: 'wallet-outline' },
};

const START_ROUTE_MAP: Record<StartTab, '/(tabs)' | '/(tabs)/transactions' | '/(tabs)/plan' | '/(tabs)/accounts'> = {
  index: '/(tabs)',
  transactions: '/(tabs)/transactions',
  plan: '/(tabs)/plan',
  accounts: '/(tabs)/accounts',
};

export default function SetupModulesScreen() {
  const router = useRouter();
  const { fromSettings, wizard, step: initialStep } = useLocalSearchParams<{
    fromSettings?: string;
    wizard?: string;
    step?: string;
  }>();
  const isInitialSetup = fromSettings !== '1';
  const wizardMode = isInitialSetup || wizard === '1';

  const {
    colors,
    mode,
    setMode,
    accent,
    setAccent,
    fontPreset,
    setFontPreset,
    textSize,
    setTextSize,
    density,
    setDensity,
    currency,
    setCurrency,
    locale,
    numberSystem,
    setNumberSystem,
    startTab,
    setStartTab,
    hapticsEnabled,
    setHapticsEnabled,
    motionPreference,
    setMotionPreference,
    enabledModules,
    applyModulesSelection,
  } = useTheme();
  const snackbar = useSnackbar();

  const [stepIdx, setStepIdx] = useState<number>(() => {
    if (!initialStep) return 0;
    const found = WIZARD_STEPS.findIndex((s) => s.id === initialStep);
    return found >= 0 ? found : 0;
  });
  const [stepDir, setStepDir] = useState<'next' | 'prev' | 'none'>('none');
  const [draft, setDraft] = useState<EnabledModules>(() => ({ ...enabledModules }));
  const [aiChoice, setAiChoice] = useState<'skip' | 'enable'>('skip');
  const [aiProvider, setAiProvider] = useState<CloudProviderId>('gemini');
  const [aiApiKey, setAiApiKey] = useState('');
  const [aiBaseUrl, setAiBaseUrl] = useState('');
  const [aiModel, setAiModel] = useState(getCloudProviderPreset('gemini').defaultModel);
  const [aiVisionModel, setAiVisionModel] = useState(
    getCloudProviderPreset('gemini').defaultVisionModel,
  );
  const [aiModels, setAiModels] = useState<ProviderModelInfo[]>([]);
  const [aiModelSource, setAiModelSource] = useState<'live' | 'preset'>('preset');
  const [aiLoadingModels, setAiLoadingModels] = useState(false);
  const [showAiKey, setShowAiKey] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    setDraft({ ...enabledModules });
  }, [enabledModules]);

  const fetchAiModels = useCallback(
    async (
      targetProvider: CloudProviderId,
      targetKey: string,
      targetUrl: string,
      notifyOnSuccess = false,
    ) => {
      setAiLoadingModels(true);
      try {
        const res = await listProviderModels({
          provider: targetProvider,
          apiKey: targetKey,
          baseUrl: targetUrl,
        });
        setAiModels(res.models);
        setAiModelSource(res.source);

        if (res.source === 'live' && res.models.length > 0) {
          const liveIds = new Set(res.models.map((item) => item.id));
          const targetPreset = getCloudProviderPreset(targetProvider);
          const pickBestText = (): string => {
            if (targetProvider === 'openrouter' && liveIds.has('openrouter/free')) {
              return 'openrouter/free';
            }
            if (liveIds.has(targetPreset.defaultModel)) {
              return targetPreset.defaultModel;
            }
            return res.models.find((item) => item.isFree)?.id ?? res.models[0].id;
          };
          const pickBestVision = (): string => {
            if (targetProvider === 'openrouter' && liveIds.has('openrouter/free')) {
              return 'openrouter/free';
            }
            if (liveIds.has(targetPreset.defaultVisionModel)) {
              return targetPreset.defaultVisionModel;
            }
            return (
              res.models.find((item) => item.isFree && item.supportsImage)?.id ??
              res.models.find((item) => item.supportsImage)?.id ??
              pickBestText()
            );
          };

          setAiModel((prev) => (liveIds.has(prev) ? prev : pickBestText()));
          setAiVisionModel((prev) => (liveIds.has(prev) ? prev : pickBestVision()));
        }

        if (notifyOnSuccess) {
          if (res.source === 'live') {
            snackbar.show({
              message: `Loaded ${res.models.length} live models`,
              tone: 'income',
            });
          } else if (res.error) {
            snackbar.show({ message: res.error, tone: 'expense' });
          }
        }
      } finally {
        setAiLoadingModels(false);
      }
    },
    [snackbar],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const savedProvider = await getActiveAiEngine();
        const creds = await getProviderCredentials(savedProvider);
        if (!active) return;
        setAiProvider(savedProvider);
        setAiApiKey(creds.apiKey);
        setAiBaseUrl(creds.baseUrl);
        setAiModel(creds.model);
        setAiVisionModel(creds.visionModel);
        if (creds.apiKey.trim()) {
          setAiChoice('enable');
        }
        void fetchAiModels(savedProvider, creds.apiKey, creds.baseUrl);
      } catch {
        // Keep initial defaults if SecureStore is empty
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchAiModels]);

  const activePreset = useMemo(() => detectModulePreset(draft), [draft]);
  const enabledCount = useMemo(() => countEnabledModules(draft), [draft]);

  const activeAiPreset = getCloudProviderPreset(aiProvider);

  const aiTextModelOptions = useMemo<SelectOption[]>(() => {
    const items = aiModels.map((item) => {
      const tags = [
        item.isFree ? 'Free' : null,
        item.supportsImage ? 'Vision' : null,
        item.description || null,
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        value: item.id,
        label: item.label === item.id ? item.id : `${item.label}`,
        subtitle: tags ? `${item.id} · ${tags}` : item.id,
        icon: 'chatbubble-ellipses-outline' as const,
      };
    });
    if (aiModel && !items.some((opt) => opt.value === aiModel)) {
      items.unshift({
        value: aiModel,
        label: aiModel,
        subtitle: 'Selected model',
        icon: 'chatbubble-ellipses-outline',
      });
    }
    return items;
  }, [aiModel, aiModels]);

  const aiVisionModelOptions = useMemo<SelectOption[]>(() => {
    const sorted = [...aiModels].sort((a, b) => {
      const aScore = (a.supportsImage ? 2 : 0) + (a.isFree ? 1 : 0);
      const bScore = (b.supportsImage ? 2 : 0) + (b.isFree ? 1 : 0);
      return bScore - aScore;
    });
    const items = sorted.map((item) => {
      const tags = [
        item.supportsImage ? 'Vision' : 'Text only',
        item.isFree ? 'Free' : null,
        item.description || null,
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        value: item.id,
        label: item.label === item.id ? item.id : `${item.label}`,
        subtitle: tags ? `${item.id} · ${tags}` : item.id,
        icon: 'image-outline' as const,
      };
    });
    if (aiVisionModel && !items.some((opt) => opt.value === aiVisionModel)) {
      items.unshift({
        value: aiVisionModel,
        label: aiVisionModel,
        subtitle: 'Selected vision model',
        icon: 'image-outline',
      });
    }
    return items;
  }, [aiModels, aiVisionModel]);

  const handleSelectAiProvider = async (next: CloudProviderId) => {
    void selectionHaptic();
    setAiProvider(next);
    setAiStatus(null);
    const nextPreset = getCloudProviderPreset(next);
    try {
      const creds = await getProviderCredentials(next);
      const nextUrl = creds.baseUrl || nextPreset.defaultBaseUrl || '';
      setAiApiKey(creds.apiKey);
      setAiBaseUrl(nextUrl);
      setAiModel(creds.model || nextPreset.defaultModel);
      setAiVisionModel(creds.visionModel || nextPreset.defaultVisionModel);
      void fetchAiModels(next, creds.apiKey, nextUrl);
    } catch {
      const nextUrl = nextPreset.defaultBaseUrl || '';
      setAiApiKey('');
      setAiBaseUrl(nextUrl);
      setAiModel(nextPreset.defaultModel);
      setAiVisionModel(nextPreset.defaultVisionModel);
      void fetchAiModels(next, '', nextUrl);
    }
  };

  const handleTestAndSaveAiKey = async () => {
    if (aiTesting) return;
    setAiTesting(true);
    setAiStatus(null);
    try {
      const chosenModel = aiModel || activeAiPreset.defaultModel;
      const chosenVision = aiVisionModel || activeAiPreset.defaultVisionModel;
      const res = await testCloudProviderConnection({
        provider: aiProvider,
        apiKey: aiApiKey,
        model: chosenModel,
        baseUrl: aiBaseUrl,
      });
      await saveProviderCredentials(aiProvider, {
        apiKey: aiApiKey,
        model: chosenModel,
        visionModel: chosenVision,
        baseUrl: aiBaseUrl,
      });
      await setActiveAiEngine(aiProvider);
      setAiStatus({ ok: true, message: `Verified & saved (${res.model})` });
      snackbar.show({ message: `${activeAiPreset.shortLabel} connected`, tone: 'income' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Verification failed - check your key';
      setAiStatus({ ok: false, message: msg });
    } finally {
      setAiTesting(false);
    }
  };

  const persistAiIfEntered = async () => {
    if (aiChoice !== 'enable') return;
    if (!aiApiKey.trim() && !aiBaseUrl.trim()) return;
    await saveProviderCredentials(aiProvider, {
      apiKey: aiApiKey,
      model: aiModel || activeAiPreset.defaultModel,
      visionModel: aiVisionModel || activeAiPreset.defaultVisionModel,
      baseUrl: aiBaseUrl,
    });
    await setActiveAiEngine(aiProvider);
  };

  const goToStep = (next: number) => {
    if (next === stepIdx || next < 0 || next >= WIZARD_STEPS.length) return;
    if (WIZARD_STEPS[stepIdx]?.id === 'ai' && next > stepIdx) {
      void persistAiIfEntered();
    }
    setStepDir(next > stepIdx ? 'next' : 'prev');
    setStepIdx(next);
  };

  const toggleModule = (id: ModuleId, next: boolean) => {
    void selectionHaptic();
    setDraft((prev) => ({ ...prev, [id]: next }));
  };

  const finishSetup = (modulesToApply: EnabledModules = draft, skipped = false) => {
    void selectionHaptic();
    applyModulesSelection(modulesToApply, true);
    const resolvedStart: StartTab = !modulesToApply.budgets && startTab === 'plan' ? 'index' : startTab;
    if (skipped) {
      snackbar.show({
        message: 'Skipped setup. Using Match system theme and default tools. Change anytime in Settings.',
        tone: 'default',
      });
    }
    if (isInitialSetup) {
      router.replace(START_ROUTE_MAP[resolvedStart] ?? '/(tabs)');
    } else {
      if (!skipped) {
        snackbar.show({
          message: `Saved (${countEnabledModules(modulesToApply)} of ${MODULES_META.length} features active)`,
          tone: 'income',
        });
      }
      router.back();
    }
  };

  const currentStep = WIZARD_STEPS[stepIdx] ?? WIZARD_STEPS[0];
  const isLastStep = stepIdx === WIZARD_STEPS.length - 1;

  // Settings direct module toggle view (when opened from Settings -> Feature modules)
  if (!wizardMode) {
    return (
      <Screen
        title="Feature modules"
        eyebrow="Simplify fynd.money"
        subtitle="Turn off modules you do not need right now without losing any data."
      >
        <StaggerView index={0}>
          <ChoiceCard
            title="Launch interactive setup wizard"
            subtitle="Step through theme, layout density, text size, modules and currency cards"
            icon="sparkles-outline"
            tone={colors.primary}
            onPress={() => router.replace('/setup-modules?fromSettings=1&wizard=1')}
            trailing={<Ionicons name="chevron-forward" size={18} color={colors.primaryStrong} />}
          />
        </StaggerView>

        <View style={{ gap: space.sm }}>
          <SectionHeader title="Quick presets" hint="Tap a workspace style or toggle modules below" />
          <View style={{ gap: space.sm }}>
            {MODULE_PRESETS.map((preset, idx) => (
              <StaggerView key={preset.id} index={idx + 1}>
                <ChoiceCard
                  title={preset.label}
                  subtitle={preset.hint}
                  icon={PRESET_ICONS[preset.id] ?? 'grid-outline'}
                  tone={
                    preset.id === 'essential'
                      ? colors.income
                      : preset.id === 'everyday'
                        ? colors.primary
                        : colors.investments
                  }
                  selected={activePreset === preset.id}
                  onPress={() => setDraft({ ...preset.modules })}
                />
              </StaggerView>
            ))}
          </View>
        </View>

        <View style={{ gap: space.sm }}>
          <SectionHeader title="Optional modules" hint={`${enabledCount} of ${MODULES_META.length} enabled`} />
          <View style={{ gap: space.sm }}>
            {MODULES_META.map((mod, idx) => {
              const on = draft[mod.id];
              const tone = colors[mod.toneKey];
              return (
                <StaggerView key={mod.id} index={idx}>
                  <ChoiceCard
                    title={mod.title}
                    subtitle={mod.subtitle}
                    meta={mod.includes}
                    icon={mod.icon}
                    tone={tone}
                    selected={on}
                    onPress={() => toggleModule(mod.id, !on)}
                    trailing={
                      <Switch
                        accessibilityLabel={`${mod.title} module`}
                        value={on}
                        onValueChange={(next) => toggleModule(mod.id, next)}
                        trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                        thumbColor={colors.onPrimary}
                      />
                    }
                  />
                </StaggerView>
              );
            })}
          </View>
        </View>

        <Button
          label={`Save (${enabledCount} active)`}
          size="lg"
          fullWidth
          onPress={() => finishSetup(draft)}
        />
      </Screen>
    );
  }

  const stepHeaderCopy: Record<(typeof WIZARD_STEPS)[number]['id'], { title: string; eyebrow: string; subtitle: string }> = {
    look: {
      title: 'Choose your look',
      eyebrow: isInitialSetup ? 'Optional · Step 1 of 5' : 'Step 1 of 5 · Theme',
      subtitle: 'Pick Light, Dark or Pure black (AMOLED) and tap an accent colour. Everything updates live.',
    },
    comfort: {
      title: 'Comfort & text size',
      eyebrow: 'Step 2 of 5 · Layout',
      subtitle: 'Choose spacious Comfortable or dense Compact cards, plus your ideal reading size.',
    },
    features: {
      title: 'Pick your features',
      eyebrow: 'Step 3 of 5 · Modules',
      subtitle: 'Keep fynd.money calm and simple by enabling only the tools you actually use.',
    },
    ai: {
      title: 'Enable fynd.money AI',
      eyebrow: 'Step 4 of 5 · Assistant',
      subtitle: 'Optional: bring your own API key for AI chat and alert drafting.',
    },
    finish: {
      title: 'Final touches',
      eyebrow: 'Step 5 of 5 · Ready',
      subtitle: 'Set your currency, landing screen and feel. Every choice can be changed anytime in Settings.',
    },
  };

  const activeCopy = stepHeaderCopy[currentStep.id];

  return (
    <Screen
      title={activeCopy.title}
      eyebrow={activeCopy.eyebrow}
      subtitle={activeCopy.subtitle}
      onBack={stepIdx > 0 ? () => goToStep(stepIdx - 1) : undefined}
      backLabel={stepIdx > 0 ? `Back to ${WIZARD_STEPS[stepIdx - 1].label}` : undefined}
      disableSwipeBack={isInitialSetup && stepIdx === 0}
      right={
        isInitialSetup ? (
          <Button label="Skip" variant="ghost" size="sm" onPress={() => finishSetup(draft, true)} />
        ) : undefined
      }
      onSwipeLeft={() => {
        if (stepIdx < WIZARD_STEPS.length - 1) goToStep(stepIdx + 1);
      }}
      onSwipeRight={() => {
        if (stepIdx > 0) goToStep(stepIdx - 1);
      }}
    >
      <StepProgress steps={WIZARD_STEPS} currentIndex={stepIdx} onSelectStep={goToStep} />

      <SubTabScene tabKey={currentStep.id} direction={stepDir} style={{ gap: space.lg }}>
        {currentStep.id === 'look' ? (
          <>
            <View style={{ gap: space.sm }}>
              <SectionHeader title="Surface theme" hint="Tap any card to preview immediately" />
              <View style={{ gap: space.sm }}>
                {THEME_OPTIONS.map((option, idx) => (
                  <StaggerView key={option.id} index={idx}>
                    <ChoiceCard
                      title={option.title}
                      subtitle={option.subtitle}
                      icon={option.icon}
                      tone={colors.primary}
                      selected={mode === option.id}
                      onPress={() => setMode(option.id)}
                      preview={
                        <View style={styles.themeSwatchRow}>
                          <View
                            style={[
                              styles.miniScreen,
                              { backgroundColor: option.swatchBg, borderColor: colors.borderStrong },
                            ]}
                          >
                            <View style={[styles.miniBar, { backgroundColor: option.swatchFg }]} />
                            <View style={[styles.miniLine, { backgroundColor: option.swatchFg, opacity: 0.35 }]} />
                          </View>
                          <Text variant="caption" tone="muted">
                            {mode === option.id ? 'Active look' : 'Tap to preview'}
                          </Text>
                        </View>
                      }
                    />
                  </StaggerView>
                ))}
              </View>
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader title="Accent colour" hint="Highlights buttons, active tabs and charts" />
              <Card padding={space.lg} style={{ gap: space.md }}>
                <View style={styles.swatchGrid}>
                  {ACCENT_PRESETS.map((preset) => {
                    const selected = accent === preset.id;
                    return (
                      <Pressable
                        key={preset.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`${preset.label} accent`}
                        onPress={() => {
                          void selectionHaptic();
                          setAccent(preset.id as AccentId);
                        }}
                        style={[
                          styles.swatchChip,
                          {
                            backgroundColor: selected ? colors.primarySoft : colors.surface,
                            borderColor: selected ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <View style={[styles.swatchDot, { backgroundColor: preset.swatch }]}>
                          {selected ? <Ionicons name="checkmark" size={12} color="#FFFFFF" /> : null}
                        </View>
                        <Text variant="label" color={selected ? colors.primaryStrong : colors.foreground}>
                          {preset.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </Card>
            </View>
          </>
        ) : currentStep.id === 'comfort' ? (
          <>
            <View style={{ gap: space.sm }}>
              <SectionHeader title="Layout density" hint="Watch card spacing adjust live" />
              <View style={{ gap: space.sm }}>
                {DENSITY_OPTIONS.map((option, idx) => (
                  <StaggerView key={option.id} index={idx}>
                    <ChoiceCard
                      title={option.title}
                      subtitle={option.subtitle}
                      badge={option.badge}
                      icon={option.icon}
                      tone={colors.primary}
                      selected={density === option.id}
                      onPress={() => setDensity(option.id)}
                    />
                  </StaggerView>
                ))}
              </View>
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader title="Text size" hint="Scales figures and labels proportionally" />
              <View style={{ gap: space.sm }}>
                {TEXT_SIZE_CARDS.map((option, idx) => (
                  <StaggerView key={option.id} index={idx + 2}>
                    <ChoiceCard
                      title={option.title}
                      subtitle={option.subtitle}
                      icon={option.icon}
                      tone={colors.investments}
                      selected={textSize === option.id}
                      onPress={() => setTextSize(option.id)}
                      trailing={
                        <View style={styles.sizeTrailing}>
                          <Text
                            variant="body"
                            weight="700"
                            color={textSize === option.id ? colors.investments : colors.mutedForeground}
                            style={{ fontSize: option.sampleSize, lineHeight: option.sampleSize + 5 }}
                          >
                            Aa
                          </Text>
                          <Ionicons
                            name={textSize === option.id ? 'checkmark-circle' : 'ellipse-outline'}
                            size={22}
                            color={textSize === option.id ? colors.investments : colors.borderStrong}
                          />
                        </View>
                      }
                    />
                  </StaggerView>
                ))}
              </View>
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader title="Font family" />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ flexDirection: 'row', gap: space.xs }}
              >
                {FONT_PRESETS.map((entry) => (
                  <Chip
                    key={entry.id}
                    label={entry.label}
                    compact
                    selected={fontPreset === entry.id}
                    onPress={() => setFontPreset(entry.id)}
                  />
                ))}
              </ScrollView>
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader title="Live preview" hint="Updates instantly with your choices above" />
              <Card variant="tonal" accent={colors.primary} style={{ gap: space.sm }}>
                <View style={styles.previewRow}>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text variant="eyebrow" tone="muted">
                      SAMPLE CARD · {density.toUpperCase()} ·{' '}
                      {TEXT_SIZE_OPTIONS.find((t) => t.id === textSize)?.label.toUpperCase()}
                    </Text>
                    <Text variant="title">Groceries & Fresh Market</Text>
                    <Text variant="caption" tone="muted">
                      Paid via HDFC Savings · Today
                    </Text>
                  </View>
                  <Money value={-142500n} size="title" signed color={colors.expense} />
                </View>
              </Card>
            </View>
          </>
        ) : currentStep.id === 'features' ? (
          <>
            <StaggerView index={0}>
              <ChoiceCard
                title="Core Ledger always stays ready"
                subtitle="Overview net worth, Income & Expense entries, Activity feed, Accounts and Search are always included."
                icon="shield-checkmark-outline"
                tone={colors.income}
                selected
                trailing={<Ionicons name="lock-closed-outline" size={18} color={colors.income} />}
              />
            </StaggerView>

            <View style={{ gap: space.sm }}>
              <SectionHeader title="Workspace presets" hint="Pick a quick bundle or customize each module card" />
              <View style={{ gap: space.sm }}>
                {MODULE_PRESETS.map((preset, idx) => (
                  <StaggerView key={preset.id} index={idx + 1}>
                    <ChoiceCard
                      title={preset.label}
                      subtitle={preset.hint}
                      icon={PRESET_ICONS[preset.id] ?? 'grid-outline'}
                      tone={
                        preset.id === 'essential'
                          ? colors.income
                          : preset.id === 'everyday'
                            ? colors.primary
                            : colors.investments
                      }
                      selected={activePreset === preset.id}
                      onPress={() => setDraft({ ...preset.modules })}
                    />
                  </StaggerView>
                ))}
              </View>
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader title="Individual modules" hint={`${enabledCount} of ${MODULES_META.length} active`} />
              <View style={{ gap: space.sm }}>
                {MODULES_META.map((mod, idx) => {
                  const on = draft[mod.id];
                  const tone = colors[mod.toneKey];
                  return (
                    <StaggerView key={mod.id} index={idx}>
                      <ChoiceCard
                        title={mod.title}
                        subtitle={mod.subtitle}
                        meta={mod.includes}
                        icon={mod.icon}
                        tone={tone}
                        selected={on}
                        onPress={() => toggleModule(mod.id, !on)}
                        trailing={
                          <Switch
                            accessibilityLabel={`${mod.title} module`}
                            value={on}
                            onValueChange={(next) => toggleModule(mod.id, next)}
                            trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                            thumbColor={colors.onPrimary}
                          />
                        }
                      />
                    </StaggerView>
                  );
                })}
              </View>
            </View>
          </>
        ) : currentStep.id === 'ai' ? (
          <>
            <View style={{ gap: space.sm }}>
              <StaggerView index={0}>
                <ChoiceCard
                  title="Enable AI assistant"
                  subtitle="Use your own Gemini, OpenAI, Claude, or custom API key"
                  icon="chatbubble-ellipses-outline"
                  tone={colors.primary}
                  selected={aiChoice === 'enable'}
                  onPress={() => {
                    void selectionHaptic();
                    setAiChoice('enable');
                  }}
                />
              </StaggerView>
              <StaggerView index={1}>
                <ChoiceCard
                  title="Skip for now"
                  subtitle="Set up later anytime in Settings → AI & Alerts"
                  icon="time-outline"
                  tone={colors.mutedForeground}
                  selected={aiChoice === 'skip'}
                  onPress={() => {
                    void selectionHaptic();
                    setAiChoice('skip');
                  }}
                />
              </StaggerView>
            </View>

            {aiChoice === 'enable' ? (
              <>
                <SelectField
                  label="AI Provider"
                  value={aiProvider}
                  options={CLOUD_PROVIDER_PRESETS.map((preset) => ({
                    value: preset.id,
                    label: preset.label,
                    subtitle: preset.defaultModel,
                  }))}
                  onChange={(next) => void handleSelectAiProvider(next)}
                  icon="sparkles-outline"
                  sheetTitle="Choose AI Provider"
                  sheetDescription="Select which AI service fynd.money should use."
                />

                <View style={{ gap: space.sm }}>
                  <SectionHeader
                    title={`How to get ${
                      activeAiPreset.id === 'openrouter' ||
                      activeAiPreset.id === 'openai' ||
                      activeAiPreset.id === 'anthropic'
                        ? 'an'
                        : 'a'
                    } ${activeAiPreset.shortLabel} key`}
                  />
                  <Card padding={space.lg} style={{ gap: space.sm }}>
                    {activeAiPreset.howToGetKey.map((step, idx) => (
                      <View
                        key={step}
                        style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}
                      >
                        <Text variant="label" color={colors.primaryStrong}>
                          {idx + 1}.
                        </Text>
                        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                          {step}
                        </Text>
                      </View>
                    ))}
                    <Button
                      label={activeAiPreset.keyPortalLabel}
                      variant="tonal"
                      size="sm"
                      icon="open-outline"
                      onPress={() => void Linking.openURL(activeAiPreset.keyUrl)}
                      style={{ marginTop: space.xs }}
                    />
                  </Card>
                </View>

                <View style={{ gap: space.sm }}>
                  <SectionHeader title="Paste key & pick models" />
                  <Card padding={space.lg} style={{ gap: space.md }}>
                    {activeAiPreset.supportsBaseUrl ? (
                      <TextField
                        label="Base URL (OpenAI-compatible)"
                        value={aiBaseUrl}
                        onChangeText={setAiBaseUrl}
                        onBlur={() => {
                          if (aiBaseUrl.trim()) {
                            void fetchAiModels(aiProvider, aiApiKey, aiBaseUrl, false);
                          }
                        }}
                        placeholder="https://openrouter.ai/api/v1"
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                    ) : null}

                    <TextField
                      label={`${activeAiPreset.shortLabel} API key${activeAiPreset.requiresApiKey ? '' : ' (optional)'}`}
                      value={aiApiKey}
                      onChangeText={(next) => {
                        setAiApiKey(next);
                        setAiStatus(null);
                      }}
                      onBlur={() => {
                        if (aiApiKey.trim().length >= 8) {
                          void fetchAiModels(aiProvider, aiApiKey, aiBaseUrl, false);
                        }
                      }}
                      placeholder="Paste your API key"
                      secureTextEntry={!showAiKey}
                      autoCapitalize="none"
                      autoCorrect={false}
                      hint="Encrypted on device & synced privately when signed in"
                      trailing={
                        <IconButton
                          icon={showAiKey ? 'eye-off-outline' : 'eye-outline'}
                          label={showAiKey ? 'Hide API key' : 'Show API key'}
                          onPress={() => setShowAiKey((v) => !v)}
                        />
                      }
                    />

                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: space.sm,
                      }}
                    >
                      <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                        {aiModelSource === 'live'
                          ? `${aiModels.length} live models loaded`
                          : 'Using curated defaults · tap Refresh for live catalog'}
                      </Text>
                      <Button
                        label={aiLoadingModels ? 'Fetching…' : 'Refresh models'}
                        variant="ghost"
                        size="sm"
                        icon="refresh-outline"
                        loading={aiLoadingModels}
                        onPress={() => void fetchAiModels(aiProvider, aiApiKey, aiBaseUrl, true)}
                      />
                    </View>

                    <SelectField
                      label="Text & Chat Model"
                      value={aiModel}
                      options={aiTextModelOptions}
                      onChange={(next) => {
                        void selectionHaptic();
                        setAiModel(next);
                        setAiStatus(null);
                      }}
                      searchable
                      icon="chatbubble-ellipses-outline"
                      sheetTitle={`${activeAiPreset.shortLabel} Text Model`}
                      sheetDescription="Used for chat answers, categorization, and financial tools."
                    />

                    <SelectField
                      label="Image & Receipt Model"
                      value={aiVisionModel}
                      options={aiVisionModelOptions}
                      onChange={(next) => {
                        void selectionHaptic();
                        setAiVisionModel(next);
                        setAiStatus(null);
                      }}
                      searchable
                      icon="image-outline"
                      sheetTitle={`${activeAiPreset.shortLabel} Vision Model`}
                      sheetDescription="Used automatically when you upload receipts or screenshots."
                    />

                    {aiStatus ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: space.xs,
                          padding: space.sm,
                          borderRadius: radius.sm,
                          backgroundColor: alpha(aiStatus.ok ? colors.income : colors.expense, 0.12),
                        }}
                      >
                        <Ionicons
                          name={aiStatus.ok ? 'checkmark-circle' : 'alert-circle'}
                          size={16}
                          color={aiStatus.ok ? colors.income : colors.expense}
                        />
                        <Text
                          variant="caption"
                          color={aiStatus.ok ? colors.income : colors.expense}
                          style={{ flex: 1 }}
                        >
                          {aiStatus.message}
                        </Text>
                      </View>
                    ) : null}

                    <Button
                      label="Test & Save key"
                      variant="tonal"
                      icon="checkmark-circle-outline"
                      loading={aiTesting}
                      disabled={aiTesting || (!aiApiKey.trim() && activeAiPreset.requiresApiKey)}
                      onPress={() => void handleTestAndSaveAiKey()}
                    />
                  </Card>
                </View>
              </>
            ) : null}
          </>
        ) : (
          <>
            <View style={{ gap: space.sm }}>
              <SectionHeader title="Start screen" hint="Where fynd.money opens when you launch it" />
              <View style={{ gap: space.sm }}>
                {START_TABS.filter((entry) => entry.id !== 'plan' || draft.budgets).map((entry, idx) => {
                  const meta = START_TAB_META[entry.id];
                  return (
                    <StaggerView key={entry.id} index={idx}>
                      <ChoiceCard
                        title={entry.label}
                        subtitle={meta.subtitle}
                        icon={meta.icon}
                        tone={colors.primary}
                        selected={startTab === entry.id}
                        onPress={() => setStartTab(entry.id)}
                      />
                    </StaggerView>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader title="Currency & number format" />
              <Card padding={space.lg} style={{ gap: space.md }}>
                <SelectField
                  label="Currency"
                  value={currency}
                  options={CURRENCIES.map(
                    (entry) => ({
                      value: entry.code,
                      label: `${entry.code} · ${entry.label}`,
                    }),
                  )}
                  onChange={setCurrency}
                  placeholder="Choose currency"
                  icon="cash-outline"
                  searchable
                  sheetTitle="Currency"
                />
                <SegmentedControl<NumberSystem>
                  value={numberSystem}
                  onChange={setNumberSystem}
                  dense
                  options={[
                    { value: 'indian', label: 'Indian (Lakhs)' },
                    { value: 'millions', label: 'Western (Millions)' },
                  ]}
                />
                <Text variant="caption" tone="muted">
                  Sample: {formatPaise(123456789n, { currency, locale, numberSystem })}
                </Text>
              </Card>
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader title="Feel & motion" />
              <View style={{ gap: space.sm }}>
                <ChoiceCard
                  title="Haptic feedback"
                  subtitle="Subtle tactile taps on switches, tabs and saves"
                  icon="radio-button-on-outline"
                  tone={colors.primary}
                  selected={hapticsEnabled}
                  onPress={() => setHapticsEnabled(!hapticsEnabled)}
                  trailing={
                    <Switch
                      accessibilityLabel="Haptic feedback"
                      value={hapticsEnabled}
                      onValueChange={setHapticsEnabled}
                      trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                      thumbColor={colors.onPrimary}
                    />
                  }
                />
                <ChoiceCard
                  title="Smooth animations"
                  subtitle="Turn off for instant transitions without motion"
                  icon="sparkles-outline"
                  tone={colors.investments}
                  selected={motionPreference !== 'reduce'}
                  onPress={() =>
                    setMotionPreference((motionPreference === 'reduce' ? 'system' : 'reduce') as MotionPreference)
                  }
                  trailing={
                    <Switch
                      accessibilityLabel="Smooth animations"
                      value={motionPreference !== 'reduce'}
                      onValueChange={(on) => setMotionPreference(on ? 'system' : 'reduce')}
                      trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                      thumbColor={colors.onPrimary}
                    />
                  }
                />
              </View>
            </View>
          </>
        )}
      </SubTabScene>

      <View style={styles.footerNav}>
        {stepIdx > 0 ? (
          <View style={{ flex: 1, minWidth: 96 }}>
            <Button
              label="Back"
              variant="outline"
              icon="arrow-back"
              size="lg"
              fullWidth
              onPress={() => goToStep(stepIdx - 1)}
            />
          </View>
        ) : null}
        <View style={{ flex: stepIdx > 0 ? 2 : 1 }}>
          <Button
            label={
              isLastStep
                ? isInitialSetup
                  ? 'Finish & open fynd.money'
                  : 'Save preferences'
                : 'Next step'
            }
            iconRight={isLastStep ? 'checkmark-circle-outline' : 'arrow-forward'}
            size="lg"
            fullWidth
            onPress={() => {
              if (isLastStep) finishSetup(draft);
              else goToStep(stepIdx + 1);
            }}
          />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  themeSwatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  miniScreen: {
    width: 44,
    height: 28,
    borderRadius: 6,
    borderWidth: 1,
    padding: 5,
    justifyContent: 'space-between',
  },
  miniBar: {
    width: 18,
    height: 5,
    borderRadius: 3,
  },
  miniLine: {
    width: 28,
    height: 4,
    borderRadius: 2,
  },
  swatchGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  swatchChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  swatchDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sizeTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  footerNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingTop: space.sm,
  },
});
