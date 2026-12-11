import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, { FadeInDown, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { Colors, radius, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

export type CardVariant = 'solid' | 'tonal' | 'outline' | 'flat';

export interface CardProps {
  children: React.ReactNode;
  variant?: CardVariant;
  padding?: number;
  /** A 3px inset strip of a money colour, e.g. `colors.income`. */
  accent?: string;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  entering?: boolean;
}

function PressableCard({
  children,
  accessibilityLabel,
  onPress,
}: {
  children: React.ReactNode;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const { colors, reduceMotion } = useTheme();
  const scale = useSharedValue(1);
  const pressAnim = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={pressAnim}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        unstable_pressDelay={0}
        android_ripple={{ color: colors.borderStrong }}
        onPressIn={() => {
          if (!reduceMotion) scale.value = withSpring(0.985, { damping: 26, stiffness: 420 });
        }}
        onPressOut={() => {
          if (!reduceMotion) scale.value = withSpring(1, { damping: 26, stiffness: 420 });
        }}
        onPress={() => {
          void selectionHaptic();
          onPress();
        }}
        style={({ pressed }) => [{ opacity: pressed ? 0.94 : 1 }]}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

export const Card = React.memo(function Card({
  children,
  variant = 'solid',
  padding = space.xl,
  accent,
  onPress,
  style,
  accessibilityLabel,
  entering,
}: CardProps) {
  const { colors, shadow, density, screenWidth, wide, reduceMotion } = useTheme();
  const isNarrow = screenWidth < 360;
  const cardRadius = isNarrow ? radius.md : wide ? radius.lg : radius.md + 2;
  const effectivePadding =
    padding === 0
      ? 0
      : isNarrow
        ? Math.max(space.md, padding - space.xs - 2)
        : density === 'compact'
          ? Math.max(space.sm, padding - space.xs)
          : wide
            ? padding + space.xs
            : padding;
  const background = {
    solid: colors.card,
    tonal: colors.surfaceStrong,
    outline: 'transparent',
    flat: colors.surface,
  }[variant];
  const borderColor =
    variant === 'outline'
      ? colors.borderStrong
      : variant === 'solid'
        ? colors.border
        : colors.border;

  const body = (
    <View
      style={[
        styles.card,
        {
          borderRadius: cardRadius,
          backgroundColor: background,
          borderColor,
          borderWidth: 1,
          padding: effectivePadding,
          ...(variant === 'solid' || variant === 'tonal' ? shadow(1) : {}),
        },
        style,
      ]}
    >
      {accent ? (
        <View style={[styles.accent, { backgroundColor: accent }]} pointerEvents="none" />
      ) : null}
      {children}
    </View>
  );

  if (!onPress) {
    return entering && !reduceMotion ? <Animated.View entering={FadeInDown.duration(240)}>{body}</Animated.View> : body;
  }

  return (
    <PressableCard onPress={onPress} accessibilityLabel={accessibilityLabel}>
      {body}
    </PressableCard>
  );
});

/** Colour for a signed amount or a percentage change. */
export function deltaColor(colors: Colors, value: number | bigint): string {
  const numeric = typeof value === 'bigint' ? Number(value) : value;
  if (numeric > 0) return colors.income;
  if (numeric < 0) return colors.expense;
  return colors.mutedForeground;
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  accent: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
  },
});
