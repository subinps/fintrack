import React from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ACCENT_PRESETS,
  Button,
  Card,
  Chip,
  ChoiceCard,
  FONT_PRESETS,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  SelectField,
  TEXT_SIZE_OPTIONS,
  Text,
  useTheme,
  type AccentId,
  type DensityMode,
  type FontPreset,
  type MotionPreference,
  type TextSizePreset,
} from '../../src/design-system';
import { type ThemeMode } from '../../src/design-system/ThemeProvider';
import { alpha, space } from '../../src/design-system/tokens';
import { selectionHaptic } from '../../src/lib/haptics';

const THEME_OPTIONS: readonly {
  id: ThemeMode;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: 'system', title: 'System', subtitle: 'Match Android', icon: 'phone-portrait-outline' },
  { id: 'light', title: 'Light', subtitle: 'Crisp daylight', icon: 'sunny-outline' },
  { id: 'dark', title: 'Dark', subtitle: 'Low glare', icon: 'moon-outline' },
  { id: 'amoled', title: 'AMOLED', subtitle: 'True black', icon: 'contrast-outline' },
];

export default function AppearanceSettingsScreen() {
  const router = useRouter();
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
    motionPreference,
    setMotionPreference,
  } = useTheme();

  const fontOptions = FONT_PRESETS.map((entry) => ({
    value: entry.id,
    label: entry.label,
    subtitle: entry.id === 'poppins' ? 'Default rounded geometric' : entry.id === 'system' ? 'Android Roboto' : 'Clean sans-serif',
    icon: 'text-outline' as const,
  }));

  return (
    <Screen
      title="Appearance"
      subtitle="Theme, accent, typography & comfort"
      right={
        <Button
          label="Wizard"
          variant="ghost"
          size="sm"
          icon="sparkles-outline"
          onPress={() => router.push('/setup-modules?fromSettings=1&wizard=1')}
        />
      }
    >
      <Card
        padding={space.lg}
        style={{
          gap: space.sm,
          borderColor: alpha(colors.primary, 0.28),
          backgroundColor: colors.card,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text variant="eyebrow" tone="muted">
            LIVE PREVIEW
          </Text>
          <Chip
            label={`${ACCENT_PRESETS.find((p) => p.id === accent)?.label ?? 'Copper'} · ${
              THEME_OPTIONS.find((t) => t.id === mode)?.title ?? 'System'
            }`}
            compact
            tone={colors.primary}
          />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm }}>
          <View style={{ gap: 2 }}>
            <Text variant="caption" tone="muted">
              Sample net worth
            </Text>
            <Money value={12458000n} size="title" />
          </View>
          <Chip label="+8.4% this month" icon="arrow-up" compact tone={colors.income} />
        </View>
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Theme surface" icon="color-palette-outline" iconTone={colors.primary} />
        <View style={styles.grid}>
          {THEME_OPTIONS.map((opt) => (
            <ChoiceCard
              key={opt.id}
              title={opt.title}
              subtitle={opt.subtitle}
              icon={opt.icon}
              selected={mode === opt.id}
              compact
              onPress={() => {
                void selectionHaptic();
                setMode(opt.id);
              }}
              style={styles.gridItem}
            />
          ))}
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Accent colour"
          icon="brush-outline"
          iconTone={colors.primary}
          action={
            <Text variant="caption" tone="muted">
              {ACCENT_PRESETS.find((p) => p.id === accent)?.label}
            </Text>
          }
        />
        <Card padding={space.lg}>
          <View style={styles.swatchRow}>
            {ACCENT_PRESETS.map((preset) => {
              const selected = accent === preset.id;
              return (
                <Pressable
                  key={preset.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${preset.label} accent colour`}
                  android_ripple={{ color: alpha(preset.swatch, 0.24), borderless: true, radius: 24 }}
                  onPress={() => {
                    void selectionHaptic();
                    setAccent(preset.id as AccentId);
                  }}
                  style={[
                    styles.swatchRing,
                    {
                      borderColor: selected ? preset.swatch : 'transparent',
                      backgroundColor: selected ? alpha(preset.swatch, 0.16) : colors.surface,
                    },
                  ]}
                >
                  <View style={[styles.swatchCircle, { backgroundColor: preset.swatch }]}>
                    {selected ? <Ionicons name="checkmark" size={15} color="#FFFFFF" /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Typography & spacing" icon="resize-outline" iconTone={colors.investments} />
        <Card padding={space.lg} style={{ gap: space.lg }}>
          <SelectField<FontPreset>
            label="Font family"
            value={fontPreset}
            options={fontOptions}
            sheetTitle="Font family"
            sheetDescription="Applies across headings, lists, and figures."
            onChange={(val) => setFontPreset(val)}
          />

          <View style={{ gap: space.xs + 2 }}>
            <Text variant="caption" tone="muted">
              Text size
            </Text>
            <SegmentedControl<TextSizePreset>
              value={textSize}
              onChange={setTextSize}
              dense
              options={TEXT_SIZE_OPTIONS.map((entry) => ({ value: entry.id, label: entry.label }))}
            />
          </View>

          <View style={{ gap: space.xs + 2 }}>
            <Text variant="caption" tone="muted">
              Layout density
            </Text>
            <SegmentedControl<DensityMode>
              value={density}
              onChange={setDensity}
              dense
              options={[
                { value: 'comfortable', label: 'Comfortable' },
                { value: 'compact', label: 'Compact' },
              ]}
            />
          </View>
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Motion" icon="speedometer-outline" iconTone={colors.mutedForeground} />
        <Card padding={0}>
          <ListItem
            title="Reduce animations"
            subtitle="Minimize screen and card transitions"
            icon="speedometer-outline"
            iconTone={colors.mutedForeground}
            trailing={
              <Switch
                value={motionPreference === 'reduce'}
                onValueChange={(next) => {
                  void selectionHaptic();
                  setMotionPreference((next ? 'reduce' : 'system') as MotionPreference);
                }}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            }
          />
        </Card>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  gridItem: {
    width: '48.5%',
    flexGrow: 1,
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm + 2,
  },
  swatchRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
