import React from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, { Easing, FadeInDown, useAnimatedStyle, withSpring } from 'react-native-reanimated';
import {
  ACCENT_PRESETS,
  Button,
  Card,
  Divider,
  FONT_PRESETS,
  ListItem,
  Money,
  Screen,
  SegmentedControl,
  SelectField,
  TEXT_SIZE_OPTIONS,
  Text,
  switchColors,
  useTheme,
  type AccentId,
  type DensityMode,
  type FontPreset,
  type MotionPreference,
  type TextSizePreset,
} from '../../src/design-system';
import { type ThemeMode } from '../../src/design-system/ThemeProvider';
import { ensureAllFontPresetsLoaded } from '../../src/design-system/fontLoader';
import { alpha, motion, radius, space } from '../../src/design-system/tokens';
import { selectionHaptic } from '../../src/lib/haptics';

const EASE_OUT = Easing.out(Easing.cubic);

const THEME_OPTIONS: readonly {
  id: ThemeMode;
  title: string;
  subtitle: string;
  canvas: string;
  card: string;
  line: string;
}[] = [
  { id: 'system', title: 'System', subtitle: 'Follow OS', canvas: '#E8ECF2', card: '#141923', line: '#D96B3A' },
  { id: 'light', title: 'Light', subtitle: 'Daylight', canvas: '#EEF1F6', card: '#FFFFFF', line: '#C45A28' },
  { id: 'dark', title: 'Dark', subtitle: 'Low glare', canvas: '#090D14', card: '#131924', line: '#FFA37A' },
  { id: 'amoled', title: 'AMOLED', subtitle: 'True black', canvas: '#000000', card: '#0D1119', line: '#FFA37A' },
];

function AccentSwatch({
  label,
  swatch,
  selected,
  onPress,
  reduceMotion,
}: {
  label: string;
  swatch: string;
  selected: boolean;
  onPress: () => void;
  reduceMotion: boolean;
}) {
  const { colors } = useTheme();
  const ringStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scale: reduceMotion ? 1 : withSpring(selected ? 1.08 : 1, motion.pressSpring),
      },
    ],
  }));

  return (
    <Animated.View style={ringStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${label} accent colour`}
        android_ripple={{ color: alpha(swatch, 0.24), borderless: true, radius: 24 }}
        onPress={onPress}
        style={{ alignItems: 'center', gap: 4, minWidth: 48 }}
      >
        <View
          style={[
            styles.swatchRing,
            {
              borderColor: selected ? swatch : 'transparent',
              backgroundColor: selected ? alpha(swatch, 0.16) : colors.surface,
            },
          ]}
        >
          <View style={[styles.swatchCircle, { backgroundColor: swatch }]}>
            {selected ? <Ionicons name="checkmark" size={15} color="#FFFFFF" /> : null}
          </View>
        </View>
        <Text
          variant="eyebrow"
          color={selected ? colors.foreground : colors.mutedForeground}
          numberOfLines={1}
          style={{ fontSize: 10, letterSpacing: 0.1 }}
        >
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

function GroupLabel({ title, trailing }: { title: string; trailing?: string }) {
  return (
    <View style={styles.groupHeader}>
      <Text variant="eyebrow" tone="muted" style={{ letterSpacing: 0.7 }}>
        {title.toUpperCase()}
      </Text>
      {trailing ? (
        <Text variant="caption" tone="muted">
          {trailing}
        </Text>
      ) : null}
    </View>
  );
}

export default function AppearanceSettingsScreen() {
  const router = useRouter();
  const {
    colors,
    dark,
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
    reduceMotion,
  } = useTheme();

  const fontOptions = FONT_PRESETS.map((entry) => ({
    value: entry.id,
    label: entry.label,
    labelFontFamily: entry.set.semibold,
    subtitle:
      entry.id === 'poppins'
        ? 'Default rounded geometric'
        : entry.id === 'system'
          ? 'Android Roboto'
          : 'Clean sans-serif',
    icon: 'text-outline' as const,
  }));

  const currentAccent = ACCENT_PRESETS.find((p) => p.id === accent)?.label ?? 'Copper';
  React.useEffect(() => {
    void ensureAllFontPresetsLoaded();
  }, []);
  const entering = (index: number) =>
    reduceMotion ? undefined : FadeInDown.duration(240).delay(index * 45).easing(EASE_OUT);

  return (
    <Screen
      title="Appearance"
      subtitle="Theme, accent & readability"
      info="appearance"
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
      <Animated.View entering={entering(0)}>
        <Card
          padding={space.lg}
          style={{
            gap: space.md,
            borderColor: alpha(colors.primary, 0.24),
            backgroundColor: colors.card,
          }}
        >
          <View style={styles.previewTop}>
            <View style={{ gap: 2 }}>
              <Text variant="eyebrow" tone="muted">
                LIVE PREVIEW
              </Text>
              <Money value={12458000n} size="h2" />
            </View>
            <View style={[styles.deltaPill, { backgroundColor: alpha(colors.income, 0.14) }]}>
              <Ionicons name="arrow-up" size={12} color={colors.income} />
              <Text variant="caption" weight="600" color={colors.income}>
                8.4%
              </Text>
            </View>
          </View>
          <Divider />
          <View style={styles.previewRow}>
            <View style={[styles.previewIcon, { backgroundColor: alpha(colors.primary, 0.14) }]}>
              <Ionicons name="cafe-outline" size={16} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="label">Morning coffee</Text>
              <Text variant="caption" tone="muted">
                Food & dining · Today
              </Text>
            </View>
            <Money value={-24000n} size="body" color={colors.expense} />
          </View>
        </Card>
      </Animated.View>

      <Animated.View entering={entering(1)} style={styles.groupBlock}>
        <GroupLabel title="Theme surface" />
        <View style={styles.grid}>
          {THEME_OPTIONS.map((opt) => {
            const selected = mode === opt.id;
            return (
              <Pressable
                key={opt.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${opt.title} theme`}
                onPress={() => {
                  void selectionHaptic();
                  setMode(opt.id);
                }}
                style={[
                  styles.themeCard,
                  {
                    backgroundColor: colors.card,
                    borderColor: selected ? colors.primary : alpha(colors.foreground, dark ? 0.08 : 0.06),
                    borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
                  },
                ]}
              >
                <View style={[styles.miniPhone, { backgroundColor: opt.canvas }]}>
                  {opt.id === 'system' ? (
                    <View style={styles.miniSplit}>
                      <View style={[styles.miniHalf, { backgroundColor: '#EEF1F6' }]} />
                      <View style={[styles.miniHalf, { backgroundColor: '#0A0E16' }]} />
                    </View>
                  ) : null}
                  <View style={[styles.miniCard, { backgroundColor: opt.card }]}>
                    <View style={[styles.miniAccentBar, { backgroundColor: colors.primary }]} />
                    <View style={[styles.miniLine, { backgroundColor: alpha(opt.id === 'light' ? '#000' : '#FFF', 0.22) }]} />
                  </View>
                </View>
                <View style={styles.themeMeta}>
                  <View style={{ flex: 1 }}>
                    <Text variant="label" weight={selected ? '700' : '600'}>
                      {opt.title}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {opt.subtitle}
                    </Text>
                  </View>
                  {selected ? (
                    <Ionicons name="checkmark-circle" size={18} color={colors.primary} />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Animated.View>

      <Animated.View entering={entering(2)} style={styles.groupBlock}>
        <GroupLabel title="Accent colour" trailing={currentAccent} />
        <Card padding={space.md + 2}>
          <View style={styles.swatchRow}>
            {ACCENT_PRESETS.map((preset) => (
              <AccentSwatch
                key={preset.id}
                label={preset.label}
                swatch={preset.swatch}
                selected={accent === preset.id}
                reduceMotion={reduceMotion}
                onPress={() => {
                  void selectionHaptic();
                  setAccent(preset.id as AccentId);
                }}
              />
            ))}
          </View>
        </Card>
      </Animated.View>

      <Animated.View entering={entering(3)} style={styles.groupBlock}>
        <GroupLabel title="Typography & layout" />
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
      </Animated.View>

      <Animated.View entering={entering(4)} style={styles.groupBlock}>
        <GroupLabel title="Motion" />
        <Card padding={0}>
          <ListItem
            title="Reduce animations"
            subtitle="Minimize screen and card transitions"
            icon="speedometer-outline"
            iconTone={colors.mutedForeground}
            trailing={
              <Switch
                accessibilityLabel="Reduce animations"
                value={motionPreference === 'reduce'}
                onValueChange={(next) => {
                  void selectionHaptic();
                  setMotionPreference((next ? 'reduce' : 'system') as MotionPreference);
                }}
                {...switchColors(colors, dark, motionPreference === 'reduce')}
              />
            }
          />
        </Card>
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  groupBlock: {
    gap: space.xs + 2,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.xs,
  },
  previewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  deltaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: space.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  previewIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  themeCard: {
    width: '48.5%',
    flexGrow: 1,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    overflow: 'hidden',
    padding: space.sm,
    gap: space.sm,
  },
  miniPhone: {
    height: 52,
    borderRadius: radius.sm + 2,
    overflow: 'hidden',
    justifyContent: 'center',
    padding: 8,
  },
  miniSplit: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
  },
  miniHalf: {
    flex: 1,
  },
  miniCard: {
    borderRadius: 6,
    padding: 7,
    gap: 5,
  },
  miniAccentBar: {
    width: 24,
    height: 5,
    borderRadius: 3,
  },
  miniLine: {
    width: '72%',
    height: 4,
    borderRadius: 2,
  },
  themeMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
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
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
