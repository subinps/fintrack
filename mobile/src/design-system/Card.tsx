import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { alpha, Colors, motion, radius, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

const EASE_OUT_FN = Easing.out(Easing.poly(4));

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
  outerStyle,
  fillsParent,
}: {
  children: React.ReactNode;
  accessibilityLabel?: string;
  onPress: () => void;
  outerStyle?: ViewStyle;
  fillsParent?: boolean;
}) {
  const { colors, reduceMotion } = useTheme();
  const scale = useSharedValue(1);
  const pressAnim = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={[outerStyle, pressAnim]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        unstable_pressDelay={0}
        android_ripple={{ color: colors.borderStrong }}
        onPressIn={() => {
          if (!reduceMotion) scale.value = withSpring(0.985, motion.pressSpring);
        }}
        onPressOut={() => {
          if (!reduceMotion) scale.value = withSpring(1, motion.pressSpring);
        }}
        onPress={() => {
          void selectionHaptic();
          onPress();
        }}
        style={({ pressed }) => [fillsParent ? { flexGrow: 1, alignSelf: 'stretch' } : null, { opacity: pressed ? 0.94 : 1 }]}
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
  const { colors, shadow, density, screenWidth, wide, reduceMotion, dark } = useTheme();
  const isNarrow = screenWidth < 360;
  const cardRadius = isNarrow ? radius.md + 2 : wide ? radius.xl : radius.lg;
  const effectivePadding =
    padding === 0
      ? 0
      : isNarrow || density === 'compact'
        ? Math.max(space.md, padding - space.xs)
        : wide
          ? padding + space.xs
          : padding;
  const background = {
    solid: colors.card,
    tonal: colors.surfaceStrong,
    outline: 'transparent',
    flat: colors.surface,
  }[variant];
  const flatStyle = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const {
    flex,
    flexGrow,
    flexShrink,
    flexBasis,
    width,
    minWidth,
    maxWidth,
    height,
    alignSelf,
    margin,
    marginHorizontal,
    marginVertical,
    marginTop,
    marginBottom,
    marginLeft,
    marginRight,
    ...innerCardStyle
  } = flatStyle;
  const hasWrapper = Boolean(onPress || (entering && !reduceMotion));
  const fillsParent = flex !== undefined || flexGrow !== undefined || height !== undefined;
  const outerLayoutStyle: ViewStyle = {
    ...(flex !== undefined ? { flex } : null),
    ...(flexGrow !== undefined ? { flexGrow } : null),
    ...(flexShrink !== undefined ? { flexShrink } : null),
    ...(flexBasis !== undefined ? { flexBasis } : null),
    ...(width !== undefined ? { width } : null),
    ...(minWidth !== undefined ? { minWidth } : null),
    ...(maxWidth !== undefined ? { maxWidth } : null),
    ...(height !== undefined ? { height } : null),
    ...(alignSelf !== undefined ? { alignSelf } : null),
    ...(margin !== undefined ? { margin } : null),
    ...(marginHorizontal !== undefined ? { marginHorizontal } : null),
    ...(marginVertical !== undefined ? { marginVertical } : null),
    ...(marginTop !== undefined ? { marginTop } : null),
    ...(marginBottom !== undefined ? { marginBottom } : null),
    ...(marginLeft !== undefined ? { marginLeft } : null),
    ...(marginRight !== undefined ? { marginRight } : null),
  };

  const surfaceBorderColor =
    variant === 'outline'
      ? alpha(colors.foreground, dark ? 0.14 : 0.10)
      : variant === 'solid' || variant === 'tonal'
        ? accent
          ? alpha(accent, 0.24)
          : alpha(colors.foreground, dark ? 0.06 : 0.04)
        : 'transparent';
  const surfaceBorderWidth =
    variant === 'outline' ? 1 : variant === 'solid' || variant === 'tonal' ? StyleSheet.hairlineWidth : 0;

  const body = (
    <View
      style={[
        styles.card,
        {
          borderRadius: cardRadius,
          backgroundColor: background,
          borderColor: surfaceBorderColor,
          borderWidth: surfaceBorderWidth,
          padding: effectivePadding,
          ...(accent && effectivePadding > 0 ? { paddingLeft: effectivePadding + space.xs } : null),
          ...(variant === 'solid' || variant === 'tonal' ? shadow(1) : {}),
        },
        hasWrapper
          ? [innerCardStyle, fillsParent ? { flexGrow: 1 } : null]
          : style,
      ]}
    >
      {accent ? (
        <View style={[styles.accent, { backgroundColor: accent }]} pointerEvents="none" />
      ) : null}
      {children}
    </View>
  );

  if (!onPress) {
    return entering && !reduceMotion ? (
      <Animated.View style={outerLayoutStyle} entering={FadeInDown.duration(260).easing(EASE_OUT_FN)}>
        {body}
      </Animated.View>
    ) : (
      body
    );
  }

  return (
    <PressableCard
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      outerStyle={outerLayoutStyle}
      fillsParent={fillsParent}
    >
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

export type GroupPosition = 'first' | 'middle' | 'last' | 'single';

export function groupPosition(index: number, total: number): GroupPosition {
  if (total <= 1) return 'single';
  if (index === 0) return 'first';
  if (index === total - 1) return 'last';
  return 'middle';
}

export function groupRadiusStyle(position: GroupPosition, cardRadius = radius.lg): ViewStyle {
  const top = position === 'first' || position === 'single' ? cardRadius : 0;
  const bottom = position === 'last' || position === 'single' ? cardRadius : 0;
  return {
    borderTopLeftRadius: top,
    borderTopRightRadius: top,
    borderBottomLeftRadius: bottom,
    borderBottomRightRadius: bottom,
    borderCurve: 'continuous',
  };
}

/**
 * Virtualised-list row shell that stitches consecutive items into a single rounded card
 * with a crisp hairline frame and bottom spacing after the final item in a group.
 */
export const GroupedItem = React.memo(function GroupedItem({
  position = 'single',
  children,
  divider,
  gapAfter = space.sm,
  style,
}: {
  position?: GroupPosition;
  children: React.ReactNode;
  divider?: boolean;
  gapAfter?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, dark } = useTheme();
  const topRound = position === 'first' || position === 'single';
  const bottomRound = position === 'last' || position === 'single';
  const showDivider = divider ?? !bottomRound;

  return (
    <View
      style={[
        {
          backgroundColor: colors.card,
          borderLeftWidth: StyleSheet.hairlineWidth,
          borderRightWidth: StyleSheet.hairlineWidth,
          borderTopWidth: topRound ? StyleSheet.hairlineWidth : 0,
          borderBottomWidth: bottomRound ? StyleSheet.hairlineWidth : 0,
          borderColor: alpha(colors.foreground, dark ? 0.08 : 0.06),
          marginBottom: bottomRound ? gapAfter : 0,
          overflow: 'hidden',
        },
        groupRadiusStyle(position),
        style,
      ]}
    >
      {children}
      {showDivider ? (
        <View
          pointerEvents="none"
          style={{
            height: StyleSheet.hairlineWidth,
            backgroundColor: alpha(colors.foreground, dark ? 0.08 : 0.06),
            marginLeft: space.lg,
          }}
        />
      ) : null}
    </View>
  );
});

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
