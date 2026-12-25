import React from 'react';
import { Platform, Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text, effectiveFontScale } from './Text';
import { radius, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

/**
 * Android top app bar: 64dp, title left aligned at 20sp, actions right. Every screen and sheet uses
 * it so navigation chrome stays in the same place the platform puts it.
 */
export interface AppBarProps {
  title?: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  actions?: React.ReactNode;
  /** Replaces the title area entirely (used by the entry sheet's segmented control). */
  center?: React.ReactNode;
  border?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const APP_BAR_HEIGHT = 64;

export function AppBar({
  title,
  subtitle,
  onBack,
  backLabel = 'Back',
  actions,
  center,
  border = false,
  style,
}: AppBarProps) {
  const { colors, textScale, screenWidth } = useTheme();
  const allowTwoLineTitle = effectiveFontScale(textScale) >= 1.5 || screenWidth < 360;

  return (
    <View
      style={[
        styles.bar,
        allowTwoLineTitle ? { paddingVertical: space.xs } : null,
        {
          backgroundColor: colors.background,
          borderBottomColor: border ? colors.border : 'transparent',
          borderBottomWidth: border ? StyleSheet.hairlineWidth : 0,
        },
        style,
      ]}
    >
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          hitSlop={8}
          android_ripple={{ color: colors.borderStrong, borderless: true, radius: 22 }}
          onPress={() => {
            void selectionHaptic();
            onBack();
          }}
          style={styles.back}
        >
          <Ionicons
            name={Platform.OS === 'ios' ? 'chevron-back' : 'arrow-back'}
            size={Platform.OS === 'ios' ? 26 : 24}
            color={colors.foreground}
          />
        </Pressable>
      ) : null}
      <View style={styles.titleBlock}>
        {center ?? (
          <>
            {title ? (
              <Text
                variant="h2"
                numberOfLines={allowTwoLineTitle ? 2 : 1}
                adjustsFontSizeToFit={!allowTwoLineTitle}
                minimumFontScale={0.84}
              >
                {title}
              </Text>
            ) : null}
            {subtitle ? (
              <Text variant="caption" tone="muted" numberOfLines={allowTwoLineTitle ? 2 : 1}>
                {subtitle}
              </Text>
            ) : null}
          </>
        )}
      </View>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: APP_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space.xs,
    paddingRight: space.sm,
  },
  back: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: { flex: 1, paddingLeft: space.md, paddingRight: space.sm },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  action: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 10.5, lineHeight: 13 },
});

/** 48dp round action for app bars - Material touch target minimum. */
export function AppBarAction({
  icon,
  label,
  onPress,
  badge,
  color,
  disabled = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress?: () => void;
  badge?: number;
  color?: string;
  disabled?: boolean;
}) {
  const { colors, reduceMotion } = useTheme();
  const scale = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={anim}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={4}
        android_ripple={{ color: colors.borderStrong, borderless: true, radius: 22 }}
        onPressIn={() => {
          if (!reduceMotion && !disabled) scale.value = withSpring(0.88, { damping: 20, stiffness: 360 });
        }}
        onPressOut={() => {
          if (!reduceMotion) scale.value = withSpring(1, { damping: 18, stiffness: 300 });
        }}
        onPress={() => {
          if (disabled) return;
          void selectionHaptic();
          onPress?.();
        }}
        style={[styles.action, disabled ? { opacity: 0.35 } : null]}
      >
        <Ionicons name={icon} size={22} color={color ?? colors.foreground} />
        {badge && badge > 0 ? (
          <View style={[styles.badge, { backgroundColor: colors.primarySolid }]}>
            <Text variant="caption" color={colors.onPrimary} style={styles.badgeText}>
              {badge > 99 ? '99+' : String(badge)}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}
