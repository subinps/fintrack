import React, { useEffect, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { motion, radius, space } from './tokens';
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
  accessibilityLabel?: string;
}

const AnimatedView = Animated.View;

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  dense = false,
  accessibilityLabel,
}: Props<T>) {
  const { colors, reduceMotion, screenWidth, density } = useTheme();
  const compact = screenWidth < 360 || density === 'compact';
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  const offset = useSharedValue(0);
  const inset = 3;
  const segment = width > 0 ? (width - inset * 2) / options.length : 0;

  useEffect(() => {
    const target = index * segment;
    if (reduceMotion) {
      offset.value = target;
    } else {
      offset.value = withSpring(target, motion.softSpring);
    }
  }, [index, segment, offset, reduceMotion]);

  const indicator = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
    width: segment,
  }));

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      style={[
        styles.track,
        {
          backgroundColor: colors.surfaceStrong,
          borderWidth: 1,
          borderColor: colors.border,
          height: dense ? (compact ? 35 : 38) : (compact ? 42 : 46),
          padding: inset,
        },
      ]}
    >
      {segment > 0 ? (
        <AnimatedView
          pointerEvents="none"
          style={[
            styles.indicator,
            { backgroundColor: colors.card, borderColor: colors.border },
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
            android_ripple={{ color: colors.borderStrong }}
            onPress={() => {
              if (!active) {
                void selectionHaptic();
                onChange(option.value);
              }
            }}
            style={[styles.segment, compact ? { paddingHorizontal: 2, gap: 3 } : null]}
          >
            {option.icon ? (
              <Ionicons
                name={option.icon}
                size={dense || compact ? 13 : 15}
                color={active ? colors.foreground : colors.mutedForeground}
              />
            ) : null}
            <Text
              variant={dense || compact ? 'caption' : 'label'}
              weight={active ? '600' : '500'}
              color={active ? colors.foreground : colors.mutedForeground}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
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
    borderRadius: radius.sm,
    alignItems: 'center',
    overflow: 'hidden',
  },
  indicator: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 3,
    borderRadius: radius.xs + 2,
    borderWidth: 1,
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
