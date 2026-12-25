import React, { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text, effectiveFontScale } from './Text';
import { alpha, motion, radius, resolveSelectedIcon, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

export interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Selected fill. Defaults to the primary tonal wash. */
  tone?: string;
  toneText?: string;
  disabled?: boolean;
  compact?: boolean;
  /** Renders as a picker field (card fill, visible border) instead of a filter chip. */
  field?: boolean;
  trailing?: string;
  accessibilityLabel?: string;
  labelFontFamily?: string;
}

/**
 * Material filter chip with tactile spring press feedback (adapted from Airbnb 1382587954).
 * Selection reads from tonal fill, constant 1dp border (no neighbor jitter), and optional check mark.
 * Press scale is GPU-only and disabled when `reduceMotion` is on.
 */
export const Chip = React.memo(function Chip({
  label,
  selected = false,
  onPress,
  icon,
  tone,
  toneText,
  disabled,
  compact,
  field,
  trailing,
  accessibilityLabel,
  labelFontFamily,
}: ChipProps) {
  const { colors, screenWidth, dark, reduceMotion } = useTheme();
  const isCompactPhone = screenWidth < 360;
  const [focused, setFocused] = useState(false);
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const bg = field ? colors.card : selected ? tone ?? colors.primarySoft : colors.surfaceStrong;
  const border =
    focused && Platform.OS === 'web'
      ? colors.primary
      : field
        ? alpha(colors.foreground, dark ? 0.16 : 0.14)
        : selected
          ? tone ?? alpha(colors.primary, 0.5)
          : alpha(colors.foreground, dark ? 0.11 : 0.09);
  const fg = field
    ? colors.foreground
    : selected
      ? toneText ?? (tone ? colors.onPrimary : colors.primaryStrong)
      : colors.foreground;
  const check = selected && !icon && !field;

  const chipMinHeight = compact ? (isCompactPhone ? 36 : 40) : 48;
  const chipHitV = Math.max(4, Math.ceil((48 - chipMinHeight) / 2));

  return (
    <Animated.View style={[styles.chipWrap, animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ selected, disabled: !!disabled }}
        disabled={disabled}
        hitSlop={compact ? { top: chipHitV, bottom: chipHitV, left: 6, right: 6 } : { top: 4, bottom: 4, left: 2, right: 2 }}
        unstable_pressDelay={0}
        pressRetentionOffset={8}
        android_ripple={{ color: alpha(colors.primary, 0.14) }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPressIn={() => {
          if (!reduceMotion && !disabled) {
            scale.value = withSpring(0.95, motion.pressSpring);
          }
        }}
        onPressOut={() => {
          if (!reduceMotion) {
            scale.value = withSpring(1, motion.pressSpring);
          }
        }}
        onPress={() => {
          void selectionHaptic();
          onPress?.();
        }}
        style={({ pressed }) => [
          styles.chip,
          {
            borderRadius: field ? radius.sm : radius.pill,
            backgroundColor: bg,
            borderColor: border,
            minHeight: chipMinHeight,
            paddingHorizontal: compact ? (isCompactPhone ? space.sm + 2 : space.md) : (isCompactPhone ? space.md + 2 : space.lg),
            opacity: disabled ? 0.45 : pressed ? 0.86 : 1,
          },
        ]}
      >
        {check ? (
          <Ionicons name="checkmark" size={14} color={fg} style={styles.check} />
        ) : icon ? (
          <Ionicons
            name={
              resolveSelectedIcon(
                icon,
                selected,
                (Ionicons as { glyphMap?: Record<string, unknown> }).glyphMap,
              ) as keyof typeof Ionicons.glyphMap
            }
            size={15}
            color={fg}
          />
        ) : null}
        <Text
          variant={compact ? 'caption' : 'label'}
          color={fg}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.86}
          style={[
            field ? styles.fieldLabel : styles.label,
            labelFontFamily ? { fontFamily: labelFontFamily } : null,
          ]}
        >
          {label}
        </Text>
        {trailing ? (
          <View style={[styles.trailing, { backgroundColor: selected ? fg : colors.muted }]}>
            <Text variant="eyebrow" color={selected ? bg : colors.mutedForeground} style={styles.trailingText}>
              {trailing}
            </Text>
          </View>
        ) : null}
        {field ? <Ionicons name="chevron-down" size={15} color={colors.mutedForeground} /> : null}
      </Pressable>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  chipWrap: {
    maxWidth: '100%',
    minWidth: 0,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    borderRadius: radius.sm,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
    maxWidth: '100%',
    minWidth: 0,
  },
  label: { flexShrink: 1, minWidth: 0 },
  fieldLabel: { flex: 1, minWidth: 0 },
  check: { marginLeft: -2 },
  trailing: {
    minWidth: 20,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radius.pill,
    alignItems: 'center',
  },
  trailingText: { letterSpacing: 0 },
  chipRowScrollWrap: {
    position: 'relative',
    flexGrow: 0,
  },
  chipRowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    paddingRight: space.xl,
  },
  chipRowWrapped: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.xs + 2,
  },
  edgeFadeLeft: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 18,
  },
  edgeFadeRight: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 24,
  },
});

export function shouldWrapChips(
  textScale: number,
  screenWidth: number,
  wrapBelowWidth = 380,
): boolean {
  return effectiveFontScale(textScale) >= 1.5 || screenWidth < wrapBelowWidth;
}

/**
 * Chip strip that wraps into multiple lines at large font scales (>= 1.5x) or narrow widths
 * so options never clip off-screen, and renders left/right scroll edge fades when scrolled
 * horizontally on wider screens.
 */
export function ChipRow({
  children,
  style,
  contentContainerStyle,
  fadeColor,
  forceWrap = false,
  wrapBelowWidth = 380,
  onScrollBeginDrag,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  fadeColor?: string;
  forceWrap?: boolean;
  wrapBelowWidth?: number;
  onScrollBeginDrag?: () => void;
}) {
  const { colors, textScale, screenWidth } = useTheme();
  const wrap = forceWrap || shouldWrapChips(textScale, screenWidth, wrapBelowWidth);
  const [viewportW, setViewportW] = useState(0);
  const [contentW, setContentW] = useState(0);
  const [scrollX, setScrollX] = useState(0);

  if (wrap) {
    return (
      <View style={[styles.chipRowWrapped, style, contentContainerStyle]}>
        {children}
      </View>
    );
  }

  const base = fadeColor ?? colors.background;
  const showLeftFade = scrollX > 4;
  const showRightFade = contentW === 0 || viewportW === 0 ? true : scrollX + viewportW < contentW - 4;

  return (
    <View
      style={[styles.chipRowScrollWrap, style]}
      onLayout={(event) => {
        const w = Math.round(event.nativeEvent.layout.width);
        if (w !== viewportW) setViewportW(w);
      }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        onScrollBeginDrag={onScrollBeginDrag}
        onContentSizeChange={(w) => setContentW(Math.round(w))}
        onScroll={(event) => setScrollX(Math.round(event.nativeEvent.contentOffset.x))}
        scrollEventThrottle={32}
        contentContainerStyle={[styles.chipRowContent, contentContainerStyle]}
      >
        {children}
      </ScrollView>
      {showLeftFade ? (
        <LinearGradient
          colors={[base, alpha(base, 0)]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          pointerEvents="none"
          style={styles.edgeFadeLeft}
        />
      ) : null}
      {showRightFade ? (
        <LinearGradient
          colors={[alpha(base, 0), base]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          pointerEvents="none"
          style={styles.edgeFadeRight}
        />
      ) : null}
    </View>
  );
}
