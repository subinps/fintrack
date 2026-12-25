import React, { useCallback, useEffect, useState } from 'react';
import { LayoutChangeEvent, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { alpha, motion, radius, resolveSelectedIcon, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  count?: number;
}

interface Props<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Compact rows for dense filters. */
  dense?: boolean;
  /** `'segmented'` renders Material 3 Outlined Segmented Buttons; `'tabs'` renders Material 3 Primary Tabs with an animated underline. */
  variant?: 'segmented' | 'tabs';
  accessibilityLabel?: string;
}

const AnimatedView = Animated.View;

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  dense = false,
  variant = 'segmented',
  accessibilityLabel,
}: Props<T>) {
  const { colors, reduceMotion, screenWidth, density } = useTheme();
  const compact = screenWidth < 360 || density === 'compact';
  const isTabs = variant === 'tabs';
  const [width, setWidth] = useState(0);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  const offset = useSharedValue(0);
  const pressScale = useSharedValue(1);
  const targetOffset = useSharedValue(0);
  const inset = isTabs ? 0 : 2;
  const segment = width > 0 ? (width - inset * 2) / Math.max(1, options.length) : 0;
  const indicatorWidth = isTabs ? Math.max(24, segment * 0.56) : segment;
  const indicatorInset = isTabs ? (segment - indicatorWidth) / 2 : 0;

  useEffect(() => {
    const target = index * segment;
    targetOffset.value = target;
    if (reduceMotion) {
      offset.value = target;
    } else {
      offset.value = withSpring(target, motion.navSpring);
    }
  }, [index, segment, offset, targetOffset, reduceMotion]);

  // Adapts Revolut 1327194006: single anchored pill subtly stretches mid-flight
  // while gliding, then settles crisply at rest; zero overshoot under reduced motion.
  const indicator = useAnimatedStyle(() => {
    const dist = segment > 0 ? Math.abs(targetOffset.value - offset.value) / segment : 0;
    const stretchX = reduceMotion
      ? 1
      : interpolate(dist, [0, 0.5, 1], [1, 1.07, 1.03], Extrapolation.CLAMP);
    return {
      transform: [
        { translateX: offset.value },
        { scaleX: stretchX * pressScale.value },
      ],
    };
  });

  const handleStepKey = useCallback(
    (currentIdx: number, key: string) => {
      if (options.length <= 1) return;
      let nextIdx = -1;
      if (key === 'ArrowRight') nextIdx = (currentIdx + 1) % options.length;
      else if (key === 'ArrowLeft') nextIdx = (currentIdx - 1 + options.length) % options.length;
      else if (key === 'Home') nextIdx = 0;
      else if (key === 'End') nextIdx = options.length - 1;
      if (nextIdx >= 0 && options[nextIdx].value !== value) {
        void selectionHaptic();
        onChange(options[nextIdx].value);
      }
    },
    [onChange, options, value],
  );

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      style={[
        isTabs ? styles.tabsTrack : styles.track,
        isTabs
          ? {
              borderBottomColor: alpha(colors.foreground, 0.09),
              height: dense ? 44 : (compact ? 44 : 48),
            }
          : {
              backgroundColor: colors.surface,
              borderColor: alpha(colors.foreground, 0.14),
              height: dense ? 44 : (compact ? 44 : 46),
              padding: inset,
            },
      ]}
    >
      {segment > 0 ? (
        <AnimatedView
          pointerEvents="none"
          style={[
            isTabs ? styles.tabIndicator : styles.indicator,
            {
              width: indicatorWidth,
              marginLeft: indicatorInset,
            },
            isTabs
              ? { backgroundColor: colors.primarySolid }
              : {
                  backgroundColor: colors.primarySoft,
                  borderColor: alpha(colors.primary, 0.34),
                  borderWidth: StyleSheet.hairlineWidth,
                },
            indicator,
          ]}
        />
      ) : null}
      {options.map((option, optIdx) => {
        const active = option.value === value;
        const webProps =
          Platform.OS === 'web'
            ? ({
                onKeyDown: (event: { key?: string; preventDefault?: () => void }) => {
                  const key = event?.key ?? '';
                  if (key === 'ArrowRight' || key === 'ArrowLeft' || key === 'Home' || key === 'End') {
                    event.preventDefault?.();
                    handleStepKey(optIdx, key);
                  }
                },
              } as Record<string, unknown>)
            : undefined;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={option.count !== undefined ? `${option.label}, ${option.count}` : option.label}
            unstable_pressDelay={0}
            pressRetentionOffset={8}
            android_ripple={{ color: alpha(colors.primary, 0.14) }}
            onFocus={() => setFocusedIndex(optIdx)}
            onBlur={() => setFocusedIndex((cur) => (cur === optIdx ? null : cur))}
            onPressIn={() => {
              if (!reduceMotion && active) {
                pressScale.value = withSpring(0.95, motion.pressSpring);
              }
            }}
            onPressOut={() => {
              if (!reduceMotion) {
                pressScale.value = withSpring(1, motion.pressSpring);
              }
            }}
            onPress={() => {
              if (!active) {
                void selectionHaptic();
                onChange(option.value);
              }
            }}
            {...(webProps ?? {})}
            style={({ pressed }) => [
              styles.segment,
              compact ? { paddingHorizontal: 2, gap: 3 } : null,
              focusedIndex === optIdx && Platform.OS === 'web'
                ? {
                    borderWidth: 2,
                    borderColor: colors.primary,
                    borderRadius: isTabs ? radius.xs : radius.pill,
                  }
                : null,
              !active && pressed ? { opacity: 0.72 } : null,
            ]}
          >
            {option.icon ? (
              <Ionicons
                name={
                  resolveSelectedIcon(
                    option.icon,
                    active,
                    (Ionicons as { glyphMap?: Record<string, unknown> }).glyphMap,
                  ) as keyof typeof Ionicons.glyphMap
                }
                size={dense || compact ? 14 : 16}
                color={active ? colors.primaryStrong : colors.mutedForeground}
              />
            ) : null}
            <Text
              variant={dense || compact ? 'caption' : 'label'}
              weight={active ? (isTabs ? '700' : '600') : '500'}
              color={active ? colors.primaryStrong : colors.mutedForeground}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              style={{ flexShrink: 1, minWidth: 0 }}
            >
              {option.count !== undefined ? `${option.label} (${option.count})` : option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    overflow: 'hidden',
  },
  tabsTrack: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    overflow: 'hidden',
  },
  indicator: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    left: 2,
    borderRadius: radius.pill,
  },
  tabIndicator: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    height: 3,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  segment: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs + 1,
    height: '100%',
    paddingHorizontal: space.xs,
  },
});
