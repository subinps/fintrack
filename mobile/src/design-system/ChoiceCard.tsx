import React, { useEffect, useState } from 'react';
import { LayoutChangeEvent, Pressable, ScrollView, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text, effectiveFontScale } from './Text';
import { alpha, motion, radius, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

const EASE_OUT_FN = Easing.out(Easing.cubic);

export interface ChoiceCardProps {
  title: string;
  subtitle?: string;
  meta?: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone?: string;
  selected?: boolean;
  badge?: string;
  onPress?: () => void;
  trailing?: React.ReactNode;
  preview?: React.ReactNode;
  compact?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

/**
 * Tactile, standalone card for onboarding choices, theme/density pickers, and module toggles.
 * Springs subtly on press, glows softly on selection, and adapts automatically to density/width.
 */
export const ChoiceCard = React.memo(function ChoiceCard({
  title,
  subtitle,
  meta,
  icon,
  tone,
  selected = false,
  badge,
  onPress,
  trailing,
  preview,
  compact: compactProp,
  disabled = false,
  style,
  containerStyle,
  accessibilityLabel,
}: ChoiceCardProps) {
  const { colors, density, reduceMotion, screenWidth, shadow } = useTheme();
  const isCompact = compactProp ?? (density === 'compact' || screenWidth < 360);
  const accentColor = tone ?? colors.primary;

  const flatStyle = StyleSheet.flatten(style) || {};
  const hasFlex =
    flatStyle.flex !== undefined ||
    flatStyle.flexGrow !== undefined ||
    flatStyle.flexBasis !== undefined ||
    flatStyle.width !== undefined;
  const wrapperLayout: ViewStyle | undefined = hasFlex
    ? {
        ...(flatStyle.flex !== undefined ? { flex: flatStyle.flex } : {}),
        ...(flatStyle.flexGrow !== undefined ? { flexGrow: flatStyle.flexGrow } : {}),
        ...(flatStyle.flexShrink !== undefined ? { flexShrink: flatStyle.flexShrink } : {}),
        ...(flatStyle.flexBasis !== undefined ? { flexBasis: flatStyle.flexBasis } : {}),
        ...(flatStyle.width !== undefined ? { width: flatStyle.width } : {}),
        minWidth: flatStyle.minWidth ?? 0,
      }
    : undefined;

  const pressScale = useSharedValue(1);
  const activeVal = useSharedValue(selected ? 1 : 0);

  useEffect(() => {
    const target = selected ? 1 : 0;
    if (reduceMotion) {
      activeVal.value = target;
    } else {
      activeVal.value = withSpring(target, motion.navSpring);
    }
  }, [selected, reduceMotion, activeVal]);

  const cardAnim = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  const cardBg = selected ? alpha(accentColor, 0.1) : colors.card;
  const borderColor = selected ? accentColor : colors.border;

  const content = (
    <View
      style={[
        styles.card,
        {
          backgroundColor: cardBg,
          borderColor,
          borderWidth: selected ? 1.5 : 1,
          paddingHorizontal: isCompact ? space.md + 2 : space.lg,
          paddingVertical: isCompact ? space.md + 2 : space.lg,
          gap: isCompact ? space.xs + 4 : space.sm + 2,
          opacity: disabled ? 0.55 : 1,
          ...(selected ? shadow(1) : {}),
        },
        !hasFlex ? style : undefined,
      ]}
    >
      <View style={styles.topRow}>
        <View
          style={[
            styles.iconBox,
            {
              width: isCompact ? 38 : 44,
              height: isCompact ? 38 : 44,
              borderRadius: isCompact ? 11 : 13,
              backgroundColor: selected ? accentColor : alpha(accentColor, 0.15),
            },
          ]}
        >
          <Ionicons
            name={icon}
            size={isCompact ? 19 : 22}
            color={selected ? colors.onPrimary : accentColor}
          />
        </View>

        <View style={styles.textCol}>
          <View style={styles.titleLine}>
            <Text
              variant={isCompact ? 'label' : 'title'}
              numberOfLines={2}
              style={{ flexShrink: 1, minWidth: 0 }}
            >
              {title}
            </Text>
            {badge ? (
              <View style={[styles.badgePill, { backgroundColor: alpha(accentColor, 0.18) }]}>
                <Text variant="eyebrow" color={accentColor} style={styles.badgeText}>
                  {badge}
                </Text>
              </View>
            ) : null}
          </View>
          {subtitle ? (
            <Text variant="caption" tone="muted" numberOfLines={3}>
              {subtitle}
            </Text>
          ) : null}
          {meta ? (
            <Text variant="caption" color={selected ? accentColor : colors.mutedForeground} numberOfLines={2} style={{ marginTop: 2 }}>
              {meta}
            </Text>
          ) : null}
        </View>

        {trailing ?? (
          <View style={styles.checkWrap}>
            <Ionicons
              name={selected ? 'checkmark-circle' : 'ellipse-outline'}
              size={22}
              color={selected ? accentColor : colors.borderStrong}
            />
          </View>
        )}
      </View>

      {preview ? <View style={styles.previewWrap}>{preview}</View> : null}
    </View>
  );

  if (!onPress) {
    return (
      <View style={[wrapperLayout, containerStyle]}>
        {content}
      </View>
    );
  }

  return (
    <Animated.View style={[wrapperLayout, containerStyle, cardAnim]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected, disabled }}
        accessibilityLabel={accessibilityLabel ?? title}
        disabled={disabled}
        unstable_pressDelay={0}
        android_ripple={{ color: colors.borderStrong }}
        style={hasFlex ? { flex: 1 } : undefined}
        onPressIn={() => {
          if (!reduceMotion && !disabled) pressScale.value = withSpring(0.98, motion.pressSpring);
        }}
        onPressOut={() => {
          if (!reduceMotion) pressScale.value = withSpring(1, motion.pressSpring);
        }}
        onPress={() => {
          void selectionHaptic();
          onPress();
        }}
      >
        {content}
      </Pressable>
    </Animated.View>
  );
});

/**
 * Animated progress header for multi-step setup flows with clickable step indicators.
 */
export function StepProgress({
  steps,
  currentIndex,
  onSelectStep,
}: {
  steps: readonly { id: string; label: string; icon: keyof typeof Ionicons.glyphMap }[];
  currentIndex: number;
  onSelectStep?: (index: number) => void;
}) {
  const { colors, reduceMotion, screenWidth, textScale } = useTheme();
  const wrapSteps = effectiveFontScale(textScale) >= 1.5 || screenWidth < 380;
  const [trackWidth, setTrackWidth] = useState(0);
  const fraction = steps.length > 0 ? (currentIndex + 1) / steps.length : 1;
  const progress = useSharedValue(fraction);

  useEffect(() => {
    if (reduceMotion) {
      progress.value = fraction;
    } else {
      progress.value = withSpring(fraction, motion.softSpring);
    }
  }, [fraction, reduceMotion, progress]);

  const fillStyle = useAnimatedStyle(() => {
    if (trackWidth <= 0) {
      return { width: `${Math.round(fraction * 100)}%` };
    }
    return {
      width: '100%',
      transform: [{ translateX: -(1 - progress.value) * trackWidth }],
    };
  }, [trackWidth, fraction]);

  return (
    <View style={styles.progressRoot}>
      {wrapSteps ? (
        <View style={[styles.stepRow, { flexWrap: 'wrap' }]}>
          {steps.map((step, idx) => {
            const active = idx === currentIndex;
            const done = idx < currentIndex;
            return (
              <Pressable
                key={step.id}
                accessibilityRole="button"
                accessibilityLabel={`Step ${idx + 1}: ${step.label}`}
                accessibilityState={{ selected: active }}
                disabled={!onSelectStep}
                onPress={() => {
                  if (onSelectStep) {
                    void selectionHaptic();
                    onSelectStep(idx);
                  }
                }}
                style={[
                  styles.stepPill,
                  {
                    backgroundColor: active
                      ? colors.primarySoft
                      : done
                        ? alpha(colors.income, 0.14)
                        : colors.surface,
                    borderColor: active ? colors.primary : done ? alpha(colors.income, 0.45) : colors.border,
                  },
                ]}
              >
                <Ionicons
                  name={done ? 'checkmark-circle' : step.icon}
                  size={14}
                  color={active ? colors.primaryStrong : done ? colors.income : colors.mutedForeground}
                />
                <Text
                  variant="caption"
                  color={active ? colors.primaryStrong : done ? colors.income : colors.mutedForeground}
                  weight={active ? '600' : '500'}
                  numberOfLines={1}
                >
                  {step.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.stepRow}
        >
          {steps.map((step, idx) => {
            const active = idx === currentIndex;
            const done = idx < currentIndex;
            return (
              <Pressable
                key={step.id}
                accessibilityRole="button"
                accessibilityLabel={`Step ${idx + 1}: ${step.label}`}
                accessibilityState={{ selected: active }}
                disabled={!onSelectStep}
                onPress={() => {
                  if (onSelectStep) {
                    void selectionHaptic();
                    onSelectStep(idx);
                  }
                }}
                style={[
                  styles.stepPill,
                  {
                    backgroundColor: active
                      ? colors.primarySoft
                      : done
                        ? alpha(colors.income, 0.14)
                        : colors.surface,
                    borderColor: active ? colors.primary : done ? alpha(colors.income, 0.45) : colors.border,
                  },
                ]}
              >
                <Ionicons
                  name={done ? 'checkmark-circle' : step.icon}
                  size={14}
                  color={active ? colors.primaryStrong : done ? colors.income : colors.mutedForeground}
                />
                <Text
                  variant="caption"
                  color={active ? colors.primaryStrong : done ? colors.income : colors.mutedForeground}
                  weight={active ? '600' : '500'}
                  numberOfLines={1}
                >
                  {step.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <View
        style={[styles.track, { backgroundColor: colors.surfaceStrong }]}
        onLayout={(event: LayoutChangeEvent) => {
          const w = event.nativeEvent.layout.width;
          if (w > 0 && w !== trackWidth) setTrackWidth(w);
        }}
      >
        <Animated.View style={[styles.trackFill, { backgroundColor: colors.primarySolid }, fillStyle]} />
      </View>
    </View>
  );
}

/**
 * Staggered entrance animation wrapper that honours the user's reduce-motion preference.
 */
export function StaggerView({
  index = 0,
  children,
  style,
}: {
  index?: number;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { reduceMotion } = useTheme();
  if (reduceMotion) {
    return <View style={style}>{children}</View>;
  }
  const delay = Math.min(index, 6) * 32;
  return (
    <Animated.View entering={FadeInDown.delay(delay).duration(250).easing(EASE_OUT_FN)} style={style}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  iconBox: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space.xs,
    paddingTop: 1,
  },
  badgePill: {
    paddingHorizontal: space.xs + 2,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  badgeText: {
    letterSpacing: 0.2,
  },
  checkWrap: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewWrap: {
    paddingTop: space.xs,
  },
  progressRoot: {
    gap: space.sm,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    paddingVertical: 2,
  },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 3,
    borderRadius: radius.pill,
    borderWidth: 1,
    minHeight: 34,
  },
  track: {
    height: 4,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
});
