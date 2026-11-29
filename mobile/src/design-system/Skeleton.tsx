import React, { useEffect } from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { radius, space } from './tokens';

interface SkeletonProps {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/** Shimmering placeholder that matches the final layout, so nothing shifts when data lands. */
export function Skeleton({ width = '100%', height = 14, radius: r = radius.xs, style }: SkeletonProps) {
  const { colors, reduceMotion } = useTheme();
  const pulse = useSharedValue(0.45);

  useEffect(() => {
    if (reduceMotion) {
      pulse.value = 0.6;
      return;
    }
    pulse.value = withRepeat(withTiming(1, { duration: 900 }), -1, true);
  }, [pulse, reduceMotion]);

  const animated = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        { width, height, borderRadius: r, backgroundColor: colors.surfaceStrong },
        animated,
        style,
      ]}
    />
  );
}

export function SkeletonCard({ lines = 3, height = 96 }: { lines?: number; height?: number }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        borderRadius: radius.lg,
        backgroundColor: colors.card,
        padding: space.lg,
        gap: space.md,
        minHeight: height,
      }}
    >
      <Skeleton width="45%" height={12} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.lg }}>
        <Skeleton width="38%" height={26} />
        <Skeleton width="18%" height={26} />
      </View>
      {Array.from({ length: Math.max(0, lines - 2) }).map((_, index) => (
        <Skeleton key={index} width={index % 2 === 0 ? '86%' : '64%'} height={10} />
      ))}
    </View>
  );
}

export function SkeletonList({ rows = 5 }: { rows?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      {Array.from({ length: rows }).map((_, index) => (
        <View
          key={index}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.md,
            padding: space.md,
            borderRadius: radius.md,
            backgroundColor: colors.card,
          }}
        >
          <Skeleton width={40} height={40} radius={radius.pill} />
          <View style={{ flex: 1, gap: space.xs + 2 }}>
            <Skeleton width="55%" height={12} />
            <Skeleton width="32%" height={9} />
          </View>
          <Skeleton width={64} height={14} />
        </View>
      ))}
    </View>
  );
}
