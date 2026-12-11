import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as SecureStore from '../src/lib/secureStore';
import * as LocalAuthentication from 'expo-local-authentication';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { alpha, space } from '../src/design-system/tokens';
import { Text, useTheme } from '../src/design-system';

const START_ROUTE_MAP: Record<string, '/(tabs)' | '/(tabs)/transactions' | '/(tabs)/plan' | '/(tabs)/accounts'> = {
  index: '/(tabs)',
  transactions: '/(tabs)/transactions',
  plan: '/(tabs)/plan',
  accounts: '/(tabs)/accounts',
};

export default function IndexScreen() {
  const router = useRouter();
  const { colors, dark, reduceMotion } = useTheme();

  const logoScale = useSharedValue(reduceMotion ? 1 : 0.84);
  const logoOpacity = useSharedValue(reduceMotion ? 1 : 0);
  const wordmarkOpacity = useSharedValue(reduceMotion ? 1 : 0);
  const wordmarkTranslate = useSharedValue(reduceMotion ? 0 : 12);
  const ringPulse = useSharedValue(1);
  const shimmerX = useSharedValue(-1);

  useEffect(() => {
    if (!reduceMotion) {
      logoOpacity.value = withTiming(1, { duration: 360, easing: Easing.out(Easing.cubic) });
      logoScale.value = withSpring(1, { damping: 14, stiffness: 180 });
      wordmarkOpacity.value = withDelay(120, withTiming(1, { duration: 340 }));
      wordmarkTranslate.value = withDelay(120, withTiming(0, { duration: 360, easing: Easing.out(Easing.cubic) }));
      ringPulse.value = withRepeat(
        withSequence(
          withTiming(1.12, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
        ),
        -1,
      );
      shimmerX.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.ease) }), -1, false);
    }

    let alive = true;
    const startedAt = Date.now();

    const finish = (
      target:
        | '/(tabs)'
        | '/(tabs)/transactions'
        | '/(tabs)/plan'
        | '/(tabs)/accounts'
        | '/setup-modules'
        | '/auth/welcome'
        | '/auth/login',
    ) => {
      const elapsed = Date.now() - startedAt;
      const minWait = reduceMotion ? 0 : Math.max(0, 480 - elapsed);
      setTimeout(() => {
        if (alive) router.replace(target);
      }, minWait);
    };

    const checkAuth = async () => {
      try {
        const storedStart = await SecureStore.getItemAsync('start_tab');
        const onboarded = await SecureStore.getItemAsync('modules_onboarded');
        const homeRoute =
          onboarded !== '1'
            ? '/setup-modules'
            : START_ROUTE_MAP[storedStart ?? 'index'] ?? '/(tabs)';

        const mode = await SecureStore.getItemAsync('app_mode');
        if (mode === 'local') {
          finish(homeRoute);
          return;
        }

        const accessToken = await SecureStore.getItemAsync('accessToken');
        if (!accessToken) {
          finish('/auth/welcome');
          return;
        }

        const biometricEnabled = await SecureStore.getItemAsync('biometric_enabled');
        if (biometricEnabled === 'true') {
          const result = await LocalAuthentication.authenticateAsync({
            promptMessage: 'Unlock FinTrack',
            disableDeviceFallback: false,
          });
          finish(result.success ? homeRoute : '/auth/login');
        } else {
          finish(homeRoute);
        }
      } catch {
        finish('/auth/welcome');
      }
    };

    void checkAuth();
    return () => {
      alive = false;
    };
  }, []);

  const logoStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ scale: logoScale.value }],
  }));

  const textStyle = useAnimatedStyle(() => ({
    opacity: wordmarkOpacity.value,
    transform: [{ translateY: wordmarkTranslate.value }],
  }));

  const haloStyle = useAnimatedStyle(() => ({
    transform: [{ scale: ringPulse.value }],
    opacity: 1.35 - ringPulse.value * 0.7,
  }));

  const barStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shimmerX.value * 96 }],
  }));

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <LinearGradient
        colors={
          dark
            ? [alpha(colors.primary, 0.22), alpha(colors.investments, 0.08), colors.background]
            : [alpha(colors.primary, 0.14), alpha(colors.income, 0.05), colors.background]
        }
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 0.8 }}
        style={StyleSheet.absoluteFill}
      />

      <View style={styles.center}>
        <View style={styles.emblemWrap}>
          <Animated.View
            style={[
              styles.halo,
              { borderColor: alpha(colors.primary, 0.35), backgroundColor: alpha(colors.primary, 0.08) },
              haloStyle,
            ]}
          />
          <Animated.View
            style={[
              styles.emblem,
              { backgroundColor: colors.primarySolid, borderColor: alpha(colors.onPrimary, 0.22) },
              logoStyle,
            ]}
          >
            <Ionicons name="wallet" size={38} color={colors.onPrimary} />
          </Animated.View>
        </View>

        <Animated.View style={[styles.wordmarkBlock, textStyle]}>
          <Text variant="display" style={styles.brand}>
            FinTrack
          </Text>
          <Text variant="body" tone="muted" align="center">
            Double-entry finance, offline or synced
          </Text>
        </Animated.View>
      </View>

      <View style={styles.bottom}>
        <View style={[styles.progressTrack, { backgroundColor: colors.surfaceStrong }]}>
          <Animated.View style={[styles.progressThumb, { backgroundColor: colors.primary }, barStyle]} />
        </View>
        <Text variant="caption" tone="muted">
          Exact to the paise
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'space-between', alignItems: 'center', paddingVertical: space.giant },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: space.xl, paddingHorizontal: space.xl },
  emblemWrap: { width: 112, height: 112, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: 112, height: 112, borderRadius: 56, borderWidth: 1.5 },
  emblem: {
    width: 80,
    height: 80,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmarkBlock: { alignItems: 'center', gap: space.xs },
  brand: { letterSpacing: -1.4 },
  bottom: { alignItems: 'center', gap: space.sm },
  progressTrack: { width: 112, height: 4, borderRadius: 2, overflow: 'hidden' },
  progressThumb: { width: 44, height: 4, borderRadius: 2 },
});
