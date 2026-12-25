import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { FyndMark } from '../components/FyndLogo';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { alpha, space } from './tokens';

const BAR_COUNTS = [0, 1, 2, 3] as const;

function PulseBar({
  index,
  color,
  width,
  height,
  reduceMotion,
}: {
  index: number;
  color: string;
  width: number;
  height: number;
  reduceMotion: boolean;
}) {
  const scale = useSharedValue(0.42);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(scale);
      scale.value = 0.72;
      return;
    }
    scale.value = withDelay(
      index * 95,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 380, easing: Easing.inOut(Easing.ease) }),
          withTiming(0.36, { duration: 380, easing: Easing.inOut(Easing.ease) }),
        ),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(scale);
  }, [index, reduceMotion, scale]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: 0.45 + scale.value * 0.55,
    transform: [{ scaleY: scale.value }],
  }));

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius: width,
          backgroundColor: color,
        },
        animStyle,
      ]}
    />
  );
}

/**
 * Staggered cashflow equalizer loader inspired by CRED Button Loader (open-ui 1664886709).
 * GPU-only (transform + opacity) and pauses gracefully under reduced motion.
 */
export function SparkPulse({
  color,
  size = 'md',
}: {
  color?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const { colors, reduceMotion } = useTheme();
  const barColor = color ?? colors.primary;
  const dims =
    size === 'sm'
      ? { width: 2.5, height: 12, gap: 2.5 }
      : size === 'lg'
        ? { width: 4, height: 22, gap: 4 }
        : { width: 3, height: 16, gap: 3 };

  return (
    <View
      accessibilityLabel="Loading"
      accessibilityRole="progressbar"
      style={[styles.barsRow, { gap: dims.gap, height: dims.height }]}
    >
      {BAR_COUNTS.map((idx) => (
        <PulseBar
          key={idx}
          index={idx}
          color={barColor}
          width={dims.width}
          height={dims.height}
          reduceMotion={reduceMotion}
        />
      ))}
    </View>
  );
}

/**
 * Signature double-entry orbital loader for mobile screen/vault transitions.
 * Counter-rotating debit/credit arcs around the FyndMark coin (inspired by Fi Money 1487012690).
 */
export function BrandLoader({ label = 'Preparing your ledger…' }: { label?: string }) {
  const { colors, reduceMotion } = useTheme();
  const outer = useSharedValue(0);
  const inner = useSharedValue(360);
  const breathe = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(outer);
      cancelAnimation(inner);
      cancelAnimation(breathe);
      outer.value = 0;
      inner.value = 0;
      breathe.value = 1;
      return;
    }
    outer.value = withRepeat(withTiming(360, { duration: 1650, easing: Easing.linear }), -1, false);
    inner.value = withRepeat(withTiming(0, { duration: 2200, easing: Easing.linear }), -1, false);
    breathe.value = withRepeat(
      withSequence(
        withTiming(1.045, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
        withTiming(0.97, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      false,
    );
    return () => {
      cancelAnimation(outer);
      cancelAnimation(inner);
      cancelAnimation(breathe);
    };
  }, [breathe, inner, outer, reduceMotion]);

  const outerStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${outer.value}deg` }],
  }));
  const innerStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${inner.value}deg` }],
  }));
  const coinStyle = useAnimatedStyle(() => ({
    transform: [{ scale: breathe.value }],
  }));

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={[styles.screen, { backgroundColor: colors.background }]}
    >
      <View style={styles.orbitStage}>
        <Animated.View style={[StyleSheet.absoluteFill, outerStyle]}>
          <Svg width="96" height="96" viewBox="0 0 96 96">
            <Circle
              cx="48"
              cy="48"
              r="44"
              fill="none"
              stroke={alpha(colors.primary, 0.14)}
              strokeWidth="2"
            />
            <Circle
              cx="48"
              cy="48"
              r="44"
              fill="none"
              stroke={colors.primary}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="76 200"
            />
          </Svg>
        </Animated.View>

        <Animated.View style={[StyleSheet.absoluteFill, innerStyle]}>
          <Svg width="96" height="96" viewBox="0 0 96 96">
            <Circle
              cx="48"
              cy="48"
              r="34"
              fill="none"
              stroke={alpha(colors.income, 0.16)}
              strokeWidth="1.5"
            />
            <Circle
              cx="48"
              cy="48"
              r="34"
              fill="none"
              stroke={colors.income}
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray="48 166"
            />
          </Svg>
        </Animated.View>

        <Animated.View
          style={[
            styles.coin,
            {
              backgroundColor: colors.card,
              borderColor: alpha(colors.primary, 0.3),
            },
            coinStyle,
          ]}
        >
          <FyndMark size={22} color={colors.primary} />
        </Animated.View>
      </View>

      <View style={styles.captionGroup}>
        <SparkPulse size="sm" color={colors.primary} />
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  barsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xl,
  },
  orbitStage: {
    width: 96,
    height: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coin: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  captionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
});
