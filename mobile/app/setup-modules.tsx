import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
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
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  StaggerView,
  START_TABS,
  StepProgress,
  SubTabScene,
  TEXT_SIZE_OPTIONS,
  Text,
  useSnackbar,
  useTheme,
  type AccentId,
  type DensityMode,
  type MotionPreference,
  type StartTab,
  type TextSizePreset,
  type ThemeMode,
} from '../src/design-system';
import { radius, space } from '../src/design-system/tokens';
import { selectionHaptic } from '../src/lib/haptics';
import { formatPaise, type NumberSystem } from '../src/lib/money';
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
  { id: 'comfort', label: 'Comfort', icon: 'resize-outline' as const },
  { id: 'features', label: 'Modules', icon: 'apps-outline' as const },
  { id: 'finish', label: 'Finish', icon: 'checkmark-done-outline' as const },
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
    title: 'AMOLED black',
    subtitle: 'True pure black canvas designed for OLED screens',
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
    sampleSize: 16,
    icon: 'reader-outline',
  },
  {
    id: 'large',
    title: 'Large text',
    subtitle: 'Bold, effortless numbers and headings without straining',
    sampleSize: 19,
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

  useEffect(() => {
    setDraft({ ...enabledModules });
  }, [enabledModules]);

  const activePreset = useMemo(() => detectModulePreset(draft), [draft]);
  const enabledCount = useMemo(() => countEnabledModules(draft), [draft]);

  const goToStep = (next: number) => {
    if (next === stepIdx || next < 0 || next >= WIZARD_STEPS.length) return;
    setStepDir(next > stepIdx ? 'next' : 'prev');
    setStepIdx(next);
  };

  const toggleModule = (id: ModuleId, next: boolean) => {
    void selectionHaptic();
    setDraft((prev) => ({ ...prev, [id]: next }));
  };

  const finishSetup = (modulesToApply: EnabledModules = draft) => {
    void selectionHaptic();
    applyModulesSelection(modulesToApply, true);
    const resolvedStart: StartTab = !modulesToApply.budgets && startTab === 'plan' ? 'index' : startTab;
    if (isInitialSetup) {
      router.replace(START_ROUTE_MAP[resolvedStart] ?? '/(tabs)');
    } else {
      snackbar.show({
        message: `Saved (${countEnabledModules(modulesToApply)} of ${MODULES_META.length} modules active)`,
        tone: 'income',
      });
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
        eyebrow="Simplify FinTrack"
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
      eyebrow: 'Step 1 of 4 · Theme',
      subtitle: 'Pick Light, Dark or AMOLED and tap an accent colour. Everything updates live.',
    },
    comfort: {
      title: 'Comfort & text size',
      eyebrow: 'Step 2 of 4 · Layout',
      subtitle: 'Choose spacious Comfortable or dense Compact cards, plus your ideal reading size.',
    },
    features: {
      title: 'Pick your features',
      eyebrow: 'Step 3 of 4 · Modules',
      subtitle: 'Keep FinTrack calm and simple by enabling only the tools you actually use.',
    },
    finish: {
      title: 'Final touches',
      eyebrow: 'Step 4 of 4 · Ready',
      subtitle: 'Set your currency, landing screen and feel. Every choice can be changed anytime in Settings.',
    },
  };

  const activeCopy = stepHeaderCopy[currentStep.id];

  return (
    <Screen
      title={activeCopy.title}
      eyebrow={activeCopy.eyebrow}
      subtitle={activeCopy.subtitle}
      disableSwipeBack={isInitialSetup}
      right={
        isInitialSetup ? (
          <Button label="Skip" variant="ghost" size="sm" onPress={() => finishSetup(draft)} />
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
              <Card padding={space.md}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {FONT_PRESETS.map((entry) => (
                    <Chip
                      key={entry.id}
                      label={entry.label}
                      compact
                      selected={fontPreset === entry.id}
                      onPress={() => setFontPreset(entry.id)}
                    />
                  ))}
                </View>
              </Card>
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
        ) : (
          <>
            <View style={{ gap: space.sm }}>
              <SectionHeader title="Start screen" hint="Where FinTrack opens when you launch it" />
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
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {CURRENCIES.map((entry) => (
                    <Chip
                      key={entry.code}
                      label={`${entry.code} · ${entry.label}`}
                      compact
                      selected={currency === entry.code}
                      onPress={() => setCurrency(entry.code)}
                    />
                  ))}
                </View>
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
          <View style={{ flex: 1 }}>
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
                  ? 'Finish & open FinTrack'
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
