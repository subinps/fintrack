import React, { useMemo, useState } from 'react';
import { Switch, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  ListItem,
  Screen,
  SectionHeader,
  Text,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { selectionHaptic } from '../src/lib/haptics';
import {
  MODULE_PRESETS,
  MODULES_META,
  countEnabledModules,
  detectModulePreset,
  type EnabledModules,
  type ModuleId,
} from '../src/lib/modulesLayout';

export default function SetupModulesScreen() {
  const router = useRouter();
  const { fromSettings } = useLocalSearchParams<{ fromSettings?: string }>();
  const isInitialSetup = fromSettings !== '1';
  const {
    colors,
    enabledModules,
    applyModulesSelection,
  } = useTheme();
  const snackbar = useSnackbar();

  const [draft, setDraft] = useState<EnabledModules>(() => ({ ...enabledModules }));

  const activePreset = useMemo(() => detectModulePreset(draft), [draft]);
  const enabledCount = useMemo(() => countEnabledModules(draft), [draft]);

  const toggle = (id: ModuleId, next: boolean) => {
    void selectionHaptic();
    setDraft((prev) => ({ ...prev, [id]: next }));
  };

  const applyAndContinue = () => {
    void selectionHaptic();
    applyModulesSelection(draft, true);
    if (isInitialSetup) {
      router.replace('/(tabs)');
    } else {
      snackbar.show({ message: `Saved (${enabledCount} of ${MODULES_META.length} modules active)` });
      router.back();
    }
  };

  const useEssentialsSkip = () => {
    void selectionHaptic();
    const essential = MODULE_PRESETS[0].modules;
    applyModulesSelection(essential, true);
    router.replace('/(tabs)');
  };

  return (
    <Screen
      title={isInitialSetup ? 'Pick your features' : 'Feature modules'}
      eyebrow={isInitialSetup ? 'Quick workspace setup' : 'Simplify FinTrack'}
      subtitle={
        isInitialSetup
          ? 'Enable only what you plan to track. Turning extra modules off keeps the app focused — you can change this anytime in Settings.'
          : 'Hide tools you do not use right now without deleting any of your data.'
      }
      disableSwipeBack={isInitialSetup}
    >
      <Card variant="tonal" padding={space.md} style={{ gap: space.xs }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Ionicons name="checkmark-circle" size={20} color={colors.income} />
          <Text variant="title" style={{ flex: 1, minWidth: 0 }}>
            Always included: Core Ledger
          </Text>
        </View>
        <Text variant="caption" tone="muted">
          Overview net worth, Income & Expense tracking, Activity feed, Bank & Cash accounts, and Search stay ready out of the box.
        </Text>
      </Card>

      <View style={{ gap: space.xs }}>
        <SectionHeader
          title="Quick presets"
          hint="Tap a setup style or customize modules individually below"
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {MODULE_PRESETS.map((preset) => (
            <Chip
              key={preset.id}
              label={preset.label}
              selected={activePreset === preset.id}
              onPress={() => {
                void selectionHaptic();
                setDraft({ ...preset.modules });
              }}
            />
          ))}
        </View>
        {activePreset ? (
          <Text variant="caption" tone="muted">
            {MODULE_PRESETS.find((p) => p.id === activePreset)?.hint}
          </Text>
        ) : (
          <Text variant="caption" tone="muted">
            Custom setup · {enabledCount} of {MODULES_META.length} optional modules selected
          </Text>
        )}
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Optional modules"
          hint={`${enabledCount} of ${MODULES_META.length} enabled`}
        />
        <Card padding={0}>
          {MODULES_META.map((mod, idx) => {
            const on = draft[mod.id];
            const tone = colors[mod.toneKey];
            return (
              <ListItem
                key={mod.id}
                title={mod.title}
                subtitle={mod.subtitle}
                meta={mod.includes}
                icon={mod.icon}
                iconTone={on ? tone : colors.mutedForeground}
                dimmed={!on}
                divider={idx < MODULES_META.length - 1}
                onPress={() => toggle(mod.id, !on)}
                trailing={
                  <Switch
                    value={on}
                    onValueChange={(next) => toggle(mod.id, next)}
                    trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                    thumbColor={colors.onPrimary}
                  />
                }
              />
            );
          })}
        </Card>
      </View>

      <View style={{ gap: space.sm, paddingTop: space.xs }}>
        <Button
          label={isInitialSetup ? `Continue (${enabledCount === 0 ? 'Essentials' : `${enabledCount} active`})` : 'Save modules'}
          size="lg"
          fullWidth
          onPress={applyAndContinue}
        />
        {isInitialSetup ? (
          <Button
            label="Start minimal (Accounts & Transactions only)"
            variant="ghost"
            fullWidth
            onPress={useEssentialsSkip}
          />
        ) : null}
      </View>
    </Screen>
  );
}
