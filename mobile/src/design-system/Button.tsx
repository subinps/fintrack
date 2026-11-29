import React, { useCallback } from 'react';
import {
  ActivityIndicator,
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { hit, motion, radius, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

export type ButtonVariant = 'filled' | 'tonal' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: keyof typeof Ionicons.glyphMap;
  iconRight?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  fullWidth?: boolean;
  /** Overrides the variant colour, for money-toned CTAs. */
  accent?: string;
  style?: StyleProp<ViewStyle>;
  /** Off for secondary actions that must not buzz. */
  haptic?: boolean;
}

const heights: Record<ButtonSize, number> = { sm: 36, md: 48, lg: 56 };
const labelVariant = { sm: 'label', md: 'label', lg: 'title' } as const;

export function Button({
  label,
  variant = 'filled',
  size = 'md',
  icon,
  iconRight,
  loading = false,
  fullWidth = false,
  accent,
  disabled,
  onPress,
  haptic = true,
  style,
  ...rest
}: ButtonProps) {
  const { colors, reduceMotion } = useTheme();
  const scale = useSharedValue(1);
  const isDisabled = disabled || loading;

  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const pressIn = useCallback(() => {
    scale.value = withTiming(0.97, { duration: motion.quick });
  }, [scale]);
  const pressOut = useCallback(() => {
    scale.value = withSpring(1, motion.spring);
  }, [scale]);

  const palette = {
    filled: { bg: accent ?? colors.primarySolid, fg: '#FFFFFF', border: 'transparent' },
    tonal: { bg: accent ?? colors.primarySoft, fg: accent ? '#FFFFFF' : colors.primaryStrong, border: 'transparent' },
    outline: { bg: 'transparent', fg: colors.foreground, border: colors.borderStrong },
    ghost: { bg: 'transparent', fg: colors.foreground, border: 'transparent' },
    danger: { bg: colors.expense, fg: colors.onExpense, border: 'transparent' },
  }[variant];

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!isDisabled, busy: loading }}
      accessibilityLabel={label}
      disabled={isDisabled}
      onPressIn={pressIn}
      onPressOut={pressOut}
      onPress={(event) => {
        if (haptic) void selectionHaptic();
        onPress?.(event);
      }}
      style={[
        styles.base,
        {
          minHeight: Math.max(hit.min, heights[size]),
          height: heights[size],
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderWidth: variant === 'outline' ? 1 : 0,
          paddingHorizontal: size === 'sm' ? space.md : space.xl,
          opacity: isDisabled ? 0.45 : 1,
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
        },
        animatedStyle,
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.fg} />
      ) : (
        <View style={styles.row}>
          {icon ? <Ionicons name={icon} size={size === 'sm' ? 16 : 19} color={palette.fg} /> : null}
          <Text variant={labelVariant[size]} color={palette.fg} numberOfLines={1}>
            {label}
          </Text>
          {iconRight ? (
            <Ionicons name={iconRight} size={size === 'sm' ? 16 : 19} color={palette.fg} />
          ) : null}
        </View>
      )}
    </AnimatedPressable>
  );
}

export interface IconButtonProps extends Omit<PressableProps, 'style'> {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  variant?: 'tonal' | 'ghost' | 'solid';
  size?: number;
  badge?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}

export function IconButton({
  icon,
  label,
  variant = 'tonal',
  size = hit.icon,
  badge,
  color,
  onPress,
  style,
  ...rest
}: IconButtonProps) {
  const { colors } = useTheme();
  const background =
    variant === 'solid' ? colors.primarySolid : variant === 'tonal' ? colors.headerIcon : 'transparent';
  const iconColor = color ?? (variant === 'solid' ? '#FFFFFF' : colors.foreground);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={(event) => {
        void selectionHaptic();
        onPress?.(event);
      }}
      style={({ pressed }) => [
        styles.iconButton,
        {
          width: size,
          height: size,
          borderRadius: radius.pill,
          backgroundColor: pressed ? colors.accent : background,
          opacity: pressed ? 0.9 : 1,
        },
        style,
      ]}
      {...rest}
    >
      <Ionicons name={icon} size={Math.round(size * 0.46)} color={iconColor} />
      {badge && badge > 0 ? (
        <View style={[styles.badge, { backgroundColor: colors.primarySolid }]}>
          <Text variant="caption" color="#FFFFFF" style={styles.badgeText}>
            {badge > 99 ? '99+' : String(badge)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  iconButton: { alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 10, lineHeight: 13 },
});
