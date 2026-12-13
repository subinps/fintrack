import React, { useEffect, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { alpha, motion, radius, resolveSelectedIcon, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

const EASE_OUT = Easing.bezier(...motion.easeOut);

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
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  const offset = useSharedValue(0);
  const inset = isTabs ? 0 : 2;
  const segment = width > 0 ? (width - inset * 2) / Math.max(1, options.length) : 0;
  const indicatorWidth = isTabs ? Math.max(24, segment * 0.56) : segment;
  const indicatorInset = isTabs ? (segment - indicatorWidth) / 2 : 0;

  useEffect(() => {
    const target = index * segment;
    if (reduceMotion) {
      offset.value = target;
    } else {
      offset.value = withTiming(target, { duration: 200, easing: EASE_OUT });
    }
  }, [index, segment, offset, reduceMotion]);

  const indicator = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
  }));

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
              height: dense ? (compact ? 40 : 42) : (compact ? 44 : 48),
            }
          : {
              backgroundColor: colors.surface,
              borderColor: alpha(colors.foreground, 0.14),
              height: dense ? (compact ? 36 : 40) : (compact ? 42 : 46),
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
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={option.count !== undefined ? `${option.label}, ${option.count}` : option.label}
            unstable_pressDelay={0}
            pressRetentionOffset={8}
            android_ripple={{ color: alpha(colors.primary, 0.14) }}
            onPress={() => {
              if (!active) {
                void selectionHaptic();
                onChange(option.value);
              }
            }}
            style={({ pressed }) => [
              styles.segment,
              compact ? { paddingHorizontal: 2, gap: 3 } : null,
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
              weight={active ? '600' : '500'}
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
