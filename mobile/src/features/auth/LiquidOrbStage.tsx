import React, { useEffect, useId, useRef } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, Path, RadialGradient, Circle, Stop, LinearGradient as SvgLinearGradient } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, useTheme } from '../../design-system';
import { radius, space } from '../../design-system/tokens';

export type AuthMode = 'login' | 'register';

/**
 * 3D-shaded floating gradient sphere matching the liquid orb visual language.
 */
export function FloatingSphereOrb({
  size,
  style,
  variant = 'hero',
  delayMs = 0,
  durationMs = 3600,
}: {
  size: number;
  style?: object;
  variant?: 'hero' | 'subtle';
  delayMs?: number;
  durationMs?: number;
}) {
  const { reduceMotion } = useTheme();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `fintrack_orb_${variant}_${uid}`;
  const floatY = useSharedValue(0);
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      floatY.value = 0;
      pulse.value = 1;
      return;
    }
    floatY.value = withDelay(
      delayMs,
      withRepeat(
        withSequence(
          withTiming(-9, { duration: durationMs, easing: Easing.inOut(Easing.sin) }),
          withTiming(8, { duration: durationMs, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    pulse.value = withDelay(
      delayMs,
      withRepeat(
        withSequence(
          withTiming(1.045, { duration: durationMs * 1.1, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.97, { duration: durationMs * 1.1, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    return () => {
      cancelAnimation(floatY);
      cancelAnimation(pulse);
    };
  }, [delayMs, durationMs, floatY, pulse, reduceMotion]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }, { scale: pulse.value }],
  }));

  const highlightStop = variant === 'hero' ? '#BCE4FF' : '#93C5FD';
  const midStop = variant === 'hero' ? '#228BE6' : '#3B82F6';
  const edgeStop = variant === 'hero' ? '#0C317A' : '#1E3A8A';

  return (
    <Animated.View
      pointerEvents="none"
      style={[{ width: size, height: size }, style, animStyle]}
    >
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <RadialGradient id={gradId} cx="32%" cy="28%" r="68%" fx="32%" fy="28%">
            <Stop offset="0%" stopColor="#FFFFFF" stopOpacity={variant === 'hero' ? 0.85 : 0.65} />
            <Stop offset="24%" stopColor={highlightStop} stopOpacity={variant === 'hero' ? 0.96 : 0.72} />
            <Stop offset="62%" stopColor={midStop} stopOpacity={variant === 'hero' ? 0.96 : 0.62} />
            <Stop offset="100%" stopColor={edgeStop} stopOpacity={variant === 'hero' ? 0.98 : 0.55} />
          </RadialGradient>
        </Defs>
        <Circle cx="50" cy="50" r="49" fill={`url(#${gradId})`} />
      </Svg>
    </Animated.View>
  );
}

/**
 * Curved liquid-orb hero header for mobile Sign In & Sign Up, mirroring sides smoothly between modes.
 */
export function LiquidAuthHeroHeader({
  mode,
  title,
  subtitle,
  eyebrow,
  onBack,
  onSwitchMode,
}: {
  mode: AuthMode;
  title: string;
  subtitle: string;
  eyebrow: string;
  onBack?: () => void;
  onSwitchMode?: () => void;
}) {
  const { colors, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const isLogin = mode === 'login';

  return (
    <View style={styles.heroWrap}>
      <LinearGradient
        colors={['#2592F5', colors.primarySolid || '#1170CC', '#163B94']}
        start={isLogin ? { x: 0, y: 0 } : { x: 1, y: 0 }}
        end={isLogin ? { x: 1, y: 1 } : { x: 0, y: 1 }}
        style={[
          styles.heroGradient,
          { paddingTop: insets.top + space.md, paddingBottom: 52 },
        ]}
      >
        {/* Shaded Floating Orbs — mirror sides when toggling Sign In <-> Create Account */}
        <FloatingSphereOrb
          size={156}
          variant="hero"
          durationMs={3400}
          style={[
            styles.largeOrb,
            isLogin ? { right: -36, bottom: -26 } : { left: -36, bottom: -26 },
          ]}
        />
        <FloatingSphereOrb
          size={44}
          variant="hero"
          delayMs={500}
          durationMs={2900}
          style={[
            styles.smallOrb,
            isLogin ? { right: 42, top: insets.top + 16 } : { left: 42, top: insets.top + 16 },
          ]}
        />

        <View style={styles.heroTopRow}>
          {onBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={8}
              onPress={onBack}
              style={({ pressed }) => [
                styles.heroBackBtn,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="arrow-back" size={19} color="#FFFFFF" />
            </Pressable>
          ) : (
            <View style={styles.brandBadge}>
              <Ionicons name="wallet" size={15} color="#FFFFFF" />
              <Text variant="label" color="#FFFFFF">
                FinTrack
              </Text>
            </View>
          )}

          {onSwitchMode ? (
            <Pressable
              accessibilityRole="button"
              onPress={onSwitchMode}
              style={({ pressed }) => [
                styles.modePill,
                { opacity: pressed ? 0.78 : 1 },
              ]}
            >
              <Text variant="caption" color="#FFFFFF" style={{ fontWeight: '600' }}>
                {isLogin ? 'Create account' : 'Sign in'}
              </Text>
              <Ionicons name="swap-horizontal-outline" size={14} color="#FFFFFF" />
            </Pressable>
          ) : null}
        </View>

        <Animated.View
          key={`hero-${mode}-${title}`}
          entering={reduceMotion ? undefined : FadeInDown.duration(260)}
          style={styles.heroCopy}
        >
          <View style={styles.eyebrowPill}>
            <View style={styles.eyebrowDot} />
            <Text variant="eyebrow" color="#FFFFFF" style={{ letterSpacing: 1.4 }}>
              {eyebrow}
            </Text>
          </View>
          <Text
            variant="h1"
            color="#FFFFFF"
            accessibilityRole="header"
            style={styles.heroTitle}
          >
            {title}
          </Text>
          <Text variant="body" color="rgba(255,255,255,0.86)" style={styles.heroSub}>
            {subtitle}
          </Text>
        </Animated.View>
      </LinearGradient>

      {/* Organic curved wave seam melting into screen background */}
      <Svg
        width="100%"
        height={34}
        viewBox="0 0 100 34"
        preserveAspectRatio="none"
        style={styles.seamSvg}
        pointerEvents="none"
      >
        <Path
          d={
            isLogin
              ? 'M0,18 C28,34 62,-2 100,20 L100,34 L0,34 Z'
              : 'M0,20 C38,-2 72,34 100,18 L100,34 L0,34 Z'
          }
          fill={colors.background}
        />
      </Svg>
    </View>
  );
}

/**
 * Full-screen 60fps Reanimated liquid wave curtain overlay when switching Sign In <-> Create Account.
 */
export function LiquidWaveOverlay({
  active,
  direction,
  onMidpoint,
  onComplete,
}: {
  active: boolean;
  direction: 'toRegister' | 'toLogin';
  onMidpoint: () => void;
  onComplete: () => void;
}) {
  const { reduceMotion } = useTheme();
  const { width } = useWindowDimensions();
  const curtainW = Math.max(420, Math.round(width * 1.55));
  const translateX = useSharedValue(-curtainW);
  const scaleY = useSharedValue(1);
  const onMidRef = useRef(onMidpoint);
  const onDoneRef = useRef(onComplete);

  useEffect(() => {
    onMidRef.current = onMidpoint;
  }, [onMidpoint]);

  useEffect(() => {
    onDoneRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (!active) return;

    if (reduceMotion) {
      onMidRef.current();
      onDoneRef.current();
      return;
    }

    const startX = direction === 'toRegister' ? -curtainW : width + 40;
    const endX = direction === 'toRegister' ? width + 40 : -curtainW;
    const coverX = Math.round((width - curtainW) / 2);

    translateX.value = startX;
    scaleY.value = 1;

    translateX.value = withSequence(
      withTiming(coverX, { duration: 320, easing: Easing.in(Easing.cubic) }),
      withTiming(endX, { duration: 360, easing: Easing.out(Easing.cubic) }),
    );
    scaleY.value = withSequence(
      withTiming(1.04, { duration: 320, easing: Easing.inOut(Easing.sin) }),
      withTiming(1, { duration: 360, easing: Easing.inOut(Easing.sin) }),
    );

    const midTimer = setTimeout(() => {
      onMidRef.current();
    }, 320);

    const doneTimer = setTimeout(() => {
      onDoneRef.current();
    }, 690);

    return () => {
      clearTimeout(midTimer);
      clearTimeout(doneTimer);
      cancelAnimation(translateX);
      cancelAnimation(scaleY);
    };
  }, [active, curtainW, direction, reduceMotion, scaleY, translateX, width]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }, { scaleY: scaleY.value }],
  }));

  if (!active || reduceMotion) return null;

  return (
    <View style={[StyleSheet.absoluteFillObject, styles.overlayRoot]} pointerEvents="none">
      <Animated.View style={[{ width: curtainW, height: '100%' }, animStyle]}>
        <Svg width="100%" height="100%" viewBox="0 0 140 100" preserveAspectRatio="none">
          <Defs>
            <SvgLinearGradient id="mobile_liquid_wave_grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor="#2694FA" />
              <Stop offset="50%" stopColor="#1170CC" />
              <Stop offset="100%" stopColor="#153992" />
            </SvgLinearGradient>
          </Defs>
          <Path
            d="M 18 0 C 34 22, 2 48, 22 72 C 30 85, 16 94, 18 100 L 122 100 C 106 78, 138 52, 118 28 C 110 15, 124 6, 122 0 Z"
            fill="url(#mobile_liquid_wave_grad)"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  heroWrap: {
    position: 'relative',
    overflow: 'hidden',
  },
  heroGradient: {
    paddingHorizontal: space.xl,
    position: 'relative',
    overflow: 'hidden',
    gap: space.md,
  },
  largeOrb: {
    position: 'absolute',
    opacity: 0.92,
  },
  smallOrb: {
    position: 'absolute',
    opacity: 0.78,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 40,
    zIndex: 2,
  },
  heroBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.32)',
  },
  heroCopy: {
    gap: space.xs,
    zIndex: 2,
    maxWidth: 320,
  },
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  eyebrowDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  heroTitle: {
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  heroSub: {
    lineHeight: 20,
  },
  seamSvg: {
    position: 'absolute',
    bottom: -1,
    left: 0,
    right: 0,
    zIndex: 3,
  },
  overlayRoot: {
    zIndex: 50,
    elevation: 50,
    overflow: 'hidden',
  },
});
