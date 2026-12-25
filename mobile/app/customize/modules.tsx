import React from 'react';
import { Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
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
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import {
  countEnabledModules,
  MODULE_PRESETS,
  MODULES_META,
  type ModuleId,
} from '../../src/lib/modulesLayout';
import { selectionHaptic } from '../../src/lib/haptics';

export default function CustomizeModulesScreen() {
  const router = useRouter();
  const { colors, enabledModules, setModuleEnabled, applyModulesSelection } = useTheme();
  const snackbar = useSnackbar();

  return (
    <Screen
      title="Feature Modules"
      eyebrow="Workspace"
      subtitle="Hide unused tools to keep Home, tabs & Hub clean"
    >
      <Card variant="tonal" padding={space.md} style={{ gap: space.xs }}>
        <Text variant="title">Quick workspace presets</Text>
        <Text variant="caption" tone="muted">
          Disabled modules stay safe in your database - re-enable them any time.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs }}>
          {MODULE_PRESETS.map((preset) => (
            <Chip
              key={preset.id}
              label={preset.label}
              compact
              onPress={() => {
                void selectionHaptic();
                applyModulesSelection({ ...preset.modules }, true);
                snackbar.show({ message: `Applied "${preset.label}" workspace` });
              }}
            />
          ))}
        </View>
      </Card>

      <SectionHeader
        title="Modules"
        hint={`${countEnabledModules(enabledModules)} of ${MODULES_META.length} active`}
        action={
          <Button
            label="Setup wizard"
            size="sm"
            variant="ghost"
            onPress={() => router.push('/setup-modules?fromSettings=1')}
          />
        }
      />

      <Card padding={0}>
        {MODULES_META.map((mod, idx) => {
          const on = enabledModules[mod.id];
          return (
            <ListItem
              key={mod.id}
              title={mod.title}
              subtitle={mod.subtitle}
              meta={mod.includes}
              icon={mod.icon}
              iconTone={on ? colors[mod.toneKey] : colors.mutedForeground}
              dimmed={!on}
              divider={idx < MODULES_META.length - 1}
              onPress={() => {
                void selectionHaptic();
                setModuleEnabled(mod.id as ModuleId, !on);
              }}
              trailing={
                <Switch
                  accessibilityLabel={`${mod.title} module`}
                  value={on}
                  onValueChange={(next) => {
                    void selectionHaptic();
                    setModuleEnabled(mod.id as ModuleId, next);
                  }}
                  trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                  thumbColor={colors.onPrimary}
                />
              }
            />
          );
        })}
      </Card>
    </Screen>
  );
}
