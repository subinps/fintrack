import React from 'react';
import {
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { SparkPulse } from './SparkPulse';
import { Text } from './Text';
import { hit, motion, radius, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

export type ButtonVariant = 'filled' | 'tonal' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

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

const heights: Record<ButtonSize, number> = { sm: 38, md: 46, lg: 56 };
const compactHeights: Record<ButtonSize, number> = { sm: 34, md: 40, lg: 50 };
const labelVariant = { sm: 'label', md: 'label', lg: 'title' } as const;

/**
 * Material button: 12dp corners, 40/48/56dp heights, ripple on Android and a flat press state on
 * iOS and web. No spring animation on press - the ripple is the feedback.
 */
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
  const { colors, reduceMotion, screenWidth, density } = useTheme();
  const isDisabled = disabled || loading;
  const isCompactScreen = screenWidth < 360 || density === 'compact';
  const minHeight = isCompactScreen ? compactHeights[size] : heights[size];
  const padX =
    size === 'sm'
      ? isCompactScreen ? space.md : space.lg
      : isCompactScreen ? space.lg : space.xl;
  const scale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const palette = {
    filled: { bg: accent ?? colors.primarySolid, fg: colors.onPrimary, border: 'transparent', ripple: 'rgba(255,255,255,0.24)' },
    tonal: {
      bg: accent ?? `${colors.primary}26`,
      fg: accent ? colors.onPrimary : colors.primaryStrong,
      border: accent ? 'transparent' : `${colors.primary}59`,
      ripple: colors.primary,
    },
    outline: {
      bg: 'transparent',
      fg: accent ?? colors.foreground,
      border: accent ?? colors.borderStrong,
      ripple: accent ?? colors.borderStrong,
    },
    ghost: {
      bg: 'transparent',
      fg: accent ?? colors.foreground,
      border: 'transparent',
      ripple: accent ?? colors.borderStrong,
    },
    danger: { bg: colors.expense, fg: colors.onExpense, border: 'transparent', ripple: 'rgba(255,255,255,0.24)' },
  }[variant];
  const disabledFill = variant === 'filled' || variant === 'danger';
  const effectiveBg = isDisabled && disabledFill ? colors.surfaceStrong : palette.bg;
  const effectiveFg = isDisabled && disabledFill ? colors.mutedForeground : palette.fg;
  const effectiveBorder = isDisabled && disabledFill ? colors.borderStrong : palette.border;

  const flatStyle = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const resolvedAlignSelf = fullWidth ? 'stretch' : (flatStyle.alignSelf ?? 'flex-start');
  const fillsParent =
    fullWidth ||
    flatStyle.flex !== undefined ||
    flatStyle.flexGrow !== undefined ||
    flatStyle.width !== undefined;
  const minHitPadV = Math.max(0, Math.ceil((hit.min - minHeight) / 2));
  const autoHitSlop =
    rest.hitSlop ??
    (minHitPadV > 0 ? { top: minHitPadV, bottom: minHitPadV, left: 4, right: 4 } : undefined);

  return (
    <Animated.View style={[{ alignSelf: resolvedAlignSelf, minWidth: 0, maxWidth: '100%' }, style, animStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !!isDisabled, busy: loading }}
        accessibilityLabel={label}
        disabled={isDisabled}
        hitSlop={autoHitSlop}
        unstable_pressDelay={0}
        pressRetentionOffset={8}
        android_ripple={{ color: palette.ripple }}
        onPressIn={() => {
          if (!reduceMotion && !isDisabled) scale.value = withSpring(0.97, motion.pressSpring);
        }}
        onPressOut={() => {
          if (!reduceMotion) scale.value = withSpring(1, motion.pressSpring);
        }}
        onPress={(event) => {
          if (haptic) void selectionHaptic();
          onPress?.(event);
        }}
        style={({ pressed }) => [
          styles.base,
          {
            minHeight,
            paddingVertical: size === 'sm' ? space.xs + 2 : space.sm,
            backgroundColor: effectiveBg,
            borderColor:
              !isDisabled && (variant === 'filled' || variant === 'danger')
                ? 'rgba(255,255,255,0.16)'
                : effectiveBorder,
            borderWidth:
              variant === 'outline' || variant === 'tonal' || (isDisabled && disabledFill)
                ? 1
                : variant === 'filled' || variant === 'danger'
                  ? StyleSheet.hairlineWidth
                  : 0,
            paddingHorizontal: padX,
            opacity: isDisabled ? (disabledFill ? 1 : 0.6) : pressed ? 0.92 : 1,
            alignSelf: resolvedAlignSelf,
            maxWidth: '100%',
          },
          fillsParent ? { width: '100%' } : null,
        ]}
        {...rest}
      >
        {loading ? (
          <SparkPulse size={size === 'sm' ? 'sm' : 'md'} color={effectiveFg} />
        ) : (
          <View style={styles.row}>
            {icon ? <Ionicons name={icon} size={size === 'sm' ? 16 : 18} color={effectiveFg} /> : null}
            <Text
              variant={labelVariant[size]}
              weight="600"
              color={effectiveFg}
              numberOfLines={2}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={styles.labelText}
            >
              {label}
            </Text>
            {iconRight ? (
              <Ionicons name={iconRight} size={size === 'sm' ? 16 : 18} color={effectiveFg} />
            ) : null}
          </View>
        )}
      </Pressable>
    </Animated.View>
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
  const iconColor = color ?? (variant === 'solid' ? colors.onPrimary : colors.foreground);

  const iconHitSlop = rest.hitSlop ?? (size < hit.min ? Math.ceil((hit.min - size) / 2) : 4);
  const iconGlyphSize = size >= 44 ? Math.min(24, Math.round(size * 0.5)) : Math.max(18, Math.round(size * 0.5));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      unstable_pressDelay={0}
      hitSlop={iconHitSlop}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: size / 2 }}
      onPress={(event) => {
        void selectionHaptic();
        onPress?.(event);
      }}
      style={({ pressed }) => [
        styles.iconButton,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: pressed && variant === 'ghost' ? colors.surfaceStrong : background,
          opacity: pressed ? 0.85 : 1,
        },
        style,
      ]}
      {...rest}
    >
      <Ionicons name={icon} size={iconGlyphSize} color={iconColor} />
      {badge && badge > 0 ? (
        <View style={[styles.badge, { backgroundColor: colors.primarySolid }]}>
          <Text variant="caption" color={colors.onPrimary} style={styles.badgeText}>
            {badge > 99 ? '99+' : String(badge)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.sm,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, maxWidth: '100%', minWidth: 0 },
  labelText: { flexShrink: 1, minWidth: 0 },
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
  badgeText: { fontSize: 10.5, lineHeight: 13 },
});
