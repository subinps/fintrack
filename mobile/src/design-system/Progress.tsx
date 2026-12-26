import React, { useEffect, useState } from 'react';
import { LayoutChangeEvent, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { Text, effectiveFontScale } from './Text';
import { motion, radius, space } from './tokens';

const EASE_OUT = Easing.bezier(...motion.easeOut);

export type Pace = 'ON_TRACK' | 'WATCH' | 'OVER' | 'NEUTRAL';

export function paceColor(colors: ReturnType<typeof useTheme>['colors'], pace: Pace): string {
  if (pace === 'OVER') return colors.expense;
  if (pace === 'WATCH') return colors.warning;
  if (pace === 'ON_TRACK') return colors.income;
  return colors.primary;
}

/** Rounded bar that animates on the UI thread via GPU transform; used for budgets, goals and category shares. */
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
  const [trackWidth, setTrackWidth] = useState(0);
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const progress = useSharedValue(clamped);

  useEffect(() => {
    progress.value = reduceMotion
      ? clamped
      : withTiming(clamped, { duration: motion.layout, easing: EASE_OUT });
  }, [clamped, progress, reduceMotion]);

  const animated = useAnimatedStyle(() => {
    if (trackWidth <= 0) {
      return { width: `${clamped * 100}%` };
    }
    return {
      width: '100%',
      transform: [{ translateX: -(1 - progress.value) * trackWidth }],
    };
  }, [trackWidth, clamped]);

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      onLayout={(event: LayoutChangeEvent) => {
        const w = event.nativeEvent.layout.width;
        if (w > 0 && w !== trackWidth) setTrackWidth(w);
      }}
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
  const { textScale } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5;
  return (
    <View style={{ gap: space.sm }}>
      <View
        style={[
          styles.row,
          largeFont ? { flexDirection: 'column', alignItems: 'flex-start', gap: 2 } : null,
        ]}
      >
        <Text
          variant="label"
          numberOfLines={largeFont ? undefined : 2}
          style={largeFont ? undefined : { flex: 1, minWidth: 0 }}
        >
          {label}
        </Text>
        {right ?? (
          <Text
            variant="label"
            tabular
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
            style={{ flexShrink: 1 }}
          >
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
