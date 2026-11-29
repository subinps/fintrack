import React, { useEffect } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { motion, radius, space } from './tokens';

export type Pace = 'ON_TRACK' | 'WATCH' | 'OVER' | 'NEUTRAL';

export function paceColor(colors: ReturnType<typeof useTheme>['colors'], pace: Pace): string {
  if (pace === 'OVER') return colors.expense;
  if (pace === 'WATCH') return colors.warning;
  if (pace === 'ON_TRACK') return colors.income;
  return colors.primary;
}

/** Rounded bar that animates on the UI thread; used for budgets, goals and category shares. */
export function ProgressBar({
  value,
  tone,
  height = 8,
  track,
  style,
}: {
  value: number;
  tone?: string;
  height?: number;
  track?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, reduceMotion } = useTheme();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = reduceMotion ? clamped : withTiming(clamped, { duration: motion.layout });
  }, [clamped, progress, reduceMotion]);

  const animated = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      style={[
        { height, borderRadius: radius.pill, backgroundColor: track ?? colors.surfaceStrong, overflow: 'hidden' },
        style,
      ]}
    >
      <Animated.View
        style={[{ height: '100%', borderRadius: radius.pill, backgroundColor: tone ?? colors.primary }, animated]}
      />
    </View>
  );
}

/** Label + value + bar + optional caption, the budget/goal building block. */
export function MeterRow({
  label,
  valueLabel,
  caption,
  value,
  tone,
  right,
}: {
  label: string;
  valueLabel: string;
  caption?: string;
  value: number;
  tone?: string;
  right?: React.ReactNode;
}) {
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.row}>
        <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
          {label}
        </Text>
        {right ?? (
          <Text variant="label" tabular>
            {valueLabel}
          </Text>
        )}
      </View>
      <ProgressBar value={value} tone={tone} />
      {caption ? (
        <Text variant="caption" tone="muted">
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
