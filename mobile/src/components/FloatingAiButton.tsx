import React, { useMemo } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { usePathname, useRouter, useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Easing,
  FadeInDown,
  FadeOutDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useKeyboardMetrics, useTheme } from '../design-system';
import { alpha, motion, space } from '../design-system/tokens';
import { useAuth } from '../context/AuthContext';
import { selectionHaptic } from '../lib/haptics';

const EASE_OUT_FN = Easing.out(Easing.cubic);

const HIDDEN_PREFIXES = [
  '/auth',
  '/ai-agent',
  '/automation',
  '/connect-ai',
  '/add-',
  '/edit-',
  '/setup-modules',
  '/customize-navigation',
  '/search',
];

const TAB_ROUTES_WITH_FAB = new Set(['transactions', 'accounts', 'investments', 'debts']);

export function shouldShowFloatingAi(pathname: string, isSignedIn: boolean, keyboardOpen: boolean): boolean {
  if (!isSignedIn || keyboardOpen) return false;
  if (!pathname || pathname === '/index') return false;
  return !HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Floating FinTrack AI launcher rendered cleanly inside the root Shell so the assistant is
 * one tap away from any non-form screen while avoiding tab bars, keyboards, and existing FABs.
 */
export function FloatingAiButton() {
  const router = useRouter();
  const pathname = usePathname() ?? '/';
  const segments = useSegments();
  const insets = useSafeAreaInsets();
  const { token, isLocalMode } = useAuth();
  const { colors, shadow, reduceMotion, density, screenWidth } = useTheme();
  const isSignedIn = Boolean(token || isLocalMode);
  const { keyboardTopY } = useKeyboardMetrics(isSignedIn);
  const scale = useSharedValue(1);

  const visible = shouldShowFloatingAi(pathname, isSignedIn, keyboardTopY !== null);
  const segmentList = segments as readonly string[];
  const inTabs = segmentList[0] === '(tabs)';
  const activeTabSegment = inTabs ? String(segmentList[1] ?? 'index') : '';
  const hasExistingFab = inTabs && TAB_ROUTES_WITH_FAB.has(activeTabSegment);

  const bottomOffset = useMemo(() => {
    const tabDockClearance = (density === 'compact' ? 68 : 74) + insets.bottom;
    if (inTabs) {
      return hasExistingFab ? tabDockClearance + 70 : tabDockClearance + space.xs;
    }
    return Math.max(insets.bottom, space.md) + space.md;
  }, [density, hasExistingFab, inTabs, insets.bottom]);

  const size = screenWidth < 360 ? 48 : 52;

  const scaleAnim = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  if (!visible) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.anchor,
        {
          right: space.lg,
          bottom: bottomOffset,
        },
      ]}
    >
      <Animated.View
        entering={reduceMotion ? undefined : FadeInDown.duration(190).easing(EASE_OUT_FN)}
        exiting={reduceMotion ? undefined : FadeOutDown.duration(130).easing(EASE_OUT_FN)}
      >
        <Animated.View style={scaleAnim}>
          <Pressable
            testID="floating-ai-button"
            accessibilityRole="button"
            accessibilityLabel="Ask FinTrack AI"
            accessibilityHint="Opens the FinTrack AI assistant chat"
            unstable_pressDelay={0}
            pressRetentionOffset={8}
            android_ripple={{ color: 'rgba(255,255,255,0.26)', foreground: true }}
            onPressIn={() => {
              if (!reduceMotion) scale.value = withSpring(0.93, motion.pressSpring);
            }}
            onPressOut={() => {
              if (!reduceMotion) scale.value = withSpring(1, motion.pressSpring);
            }}
            onPress={() => {
              void selectionHaptic();
              router.push('/ai-agent');
            }}
            style={({ pressed }) => [
              styles.button,
              {
                width: size,
                height: size,
                borderRadius: Math.round(size * 0.36),
                backgroundColor: colors.primarySolid,
                borderColor: alpha(colors.onPrimary, 0.24),
                opacity: Platform.OS !== 'android' && pressed ? 0.9 : 1,
              },
              shadow(2),
            ]}
          >
            <Ionicons name="sparkles" size={screenWidth < 360 ? 21 : 23} color={colors.onPrimary} />
          </Pressable>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    zIndex: 40,
  },
  button: {
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
