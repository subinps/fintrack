import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { alpha, motion, radius, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

const EASE_OUT = Easing.out(Easing.cubic);

export interface AccordionSectionProps {
  title: string;
  /** Quiet short hint or item count shown on the right when collapsed. */
  meta?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  iconTone?: string;
  /** Optional small dot indicating an actionable item inside this section. */
  badgeDotColor?: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  accessibilityLabel?: string;
}

/**
 * Calm, single-surface accordion container adapted from Amie (21ar/open-ui 1317709420).
 * Keeps secondary features tucked into compact anchored headers and smoothly reveals
 * only the active group on tap. Respects `reduceMotion` with instant state swaps.
 */
export const AccordionSection = React.memo(function AccordionSection({
  title,
  meta,
  icon,
  iconTone,
  badgeDotColor,
  expanded,
  onToggle,
  children,
  accessibilityLabel,
}: AccordionSectionProps) {
  const { colors, dark, reduceMotion } = useTheme();
  const pressScale = useSharedValue(1);
  const progress = useSharedValue(expanded ? 1 : 0);

  useEffect(() => {
    if (reduceMotion) {
      progress.value = expanded ? 1 : 0;
    } else {
      progress.value = withTiming(expanded ? 1 : 0, {
        duration: 180,
        easing: EASE_OUT,
      });
    }
  }, [expanded, progress, reduceMotion]);

  const containerStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${progress.value * 90}deg` }],
  }));

  const surfaceBg = expanded
    ? colors.card
    : alpha(colors.card, dark ? 0.72 : 0.88);
  const borderColor = expanded
    ? alpha(colors.foreground, dark ? 0.12 : 0.08)
    : alpha(colors.foreground, dark ? 0.07 : 0.05);

  return (
    <Animated.View
      style={[
        styles.container,
        {
          backgroundColor: surfaceBg,
          borderColor,
        },
        containerStyle,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={accessibilityLabel ?? (meta ? `${title}, ${meta}` : title)}
        unstable_pressDelay={0}
        android_ripple={{ color: alpha(colors.foreground, 0.06) }}
        onPressIn={() => {
          if (!reduceMotion) {
            pressScale.value = withSpring(0.988, motion.pressSpring);
          }
        }}
        onPressOut={() => {
          if (!reduceMotion) {
            pressScale.value = withSpring(1, motion.pressSpring);
          }
        }}
        onPress={() => {
          void selectionHaptic();
          onToggle();
        }}
        style={styles.header}
      >
        {icon ? (
          <View
            style={[
              styles.iconWrap,
              {
                backgroundColor: iconTone
                  ? alpha(iconTone, dark ? 0.16 : 0.11)
                  : colors.surfaceStrong,
              },
            ]}
          >
            <Ionicons
              name={icon}
              size={18}
              color={iconTone ?? colors.mutedForeground}
            />
          </View>
        ) : null}

        <Text
          variant="title"
          numberOfLines={1}
          style={styles.title}
        >
          {title}
        </Text>

        <View style={styles.headerRight}>
          {badgeDotColor ? (
            <View style={[styles.dot, { backgroundColor: badgeDotColor }]} />
          ) : null}
          {meta ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {meta}
            </Text>
          ) : null}
          <Animated.View style={chevronStyle}>
            <Ionicons
              name="chevron-forward"
              size={16}
              color={colors.mutedForeground}
            />
          </Animated.View>
        </View>
      </Pressable>

      {expanded ? (
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.duration(160).easing(EASE_OUT)}
          exiting={reduceMotion ? undefined : FadeOut.duration(100)}
          style={[
            styles.body,
            {
              borderTopColor: alpha(colors.foreground, 0.08),
            },
          ]}
        >
          {children}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  container: {
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md + 2,
    minHeight: 58,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    minWidth: 0,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  body: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
