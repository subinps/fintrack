import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { Colors, radius, space } from './tokens';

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

export function Card({
  children,
  variant = 'solid',
  padding = space.lg,
  accent,
  onPress,
  style,
  accessibilityLabel,
  entering,
}: CardProps) {
  const { colors, shadow } = useTheme();
  const background = {
    solid: colors.card,
    tonal: colors.surfaceStrong,
    outline: 'transparent',
    flat: colors.surface,
  }[variant];

  const body = (
    <View
      style={[
        styles.card,
        {
          backgroundColor: background,
          borderColor: variant === 'outline' ? colors.border : accent ? colors.border : colors.border,
          borderWidth: StyleSheet.hairlineWidth,
          padding,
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
    return entering ? <Animated.View entering={FadeIn.duration(220)}>{body}</Animated.View> : body;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      android_ripple={{ color: colors.borderStrong }}
      onPress={onPress}
      style={({ pressed }) => [{ opacity: pressed ? 0.9 : 1 }]}
    >
      {body}
    </Pressable>
  );
}

/** Colour for a signed amount or a percentage change. */
export function deltaColor(colors: Colors, value: number | bigint): string {
  const numeric = typeof value === 'bigint' ? Number(value) : value;
  if (numeric > 0) return colors.income;
  if (numeric < 0) return colors.expense;
  return colors.mutedForeground;
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.md,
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
