import React, { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { usePathname, useRouter, useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
import { AiMark } from './AiMark';
import { getActiveChatSnapshot, subscribeActiveChat } from '../services/activeAiChat';

const EASE_OUT_FN = Easing.out(Easing.cubic);

const HIDDEN_PREFIXES = [
  '/auth',
  '/ai-agent',
  '/automation',
  '/connect-ai',
  '/add-',
  '/edit-',
  '/setup-modules',
  '/onboarding-ledger',
  '/customize',
  '/search',
  '/reconcile',
  '/import',
  '/receipts',
  '/settings',
  '/splits',
  '/goals',
  '/budgets',
  '/transactions',
  '/accounts',
  '/investments',
  '/debts',
  '/plan',
  '/recurring',
  '/reports',
  '/analytics',
  '/trash',
  '/notifications',
  '/widgets',
  '/tax',
];

const suppressTokens = new Set<symbol>();
const suppressListeners = new Set<() => void>();

function notifySuppressListeners() {
  suppressListeners.forEach((listener) => listener());
}

function subscribeFloatingSuppress(listener: () => void) {
  suppressListeners.add(listener);
  return () => {
    suppressListeners.delete(listener);
  };
}

export function isFloatingActionsSuppressed(): boolean {
  return suppressTokens.size > 0;
}

export function useSuppressFloatingActions(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const token = Symbol('floating-suppress');
    suppressTokens.add(token);
    notifySuppressListeners();
    return () => {
      suppressTokens.delete(token);
      notifySuppressListeners();
    };
  }, [active]);
}

export function shouldShowFloatingAi(
  pathname: string,
  isSignedIn: boolean,
  keyboardOpen: boolean,
  suppressed = false,
): boolean {
  if (!isSignedIn || keyboardOpen || suppressed) return false;
  if (!pathname || pathname === '/index') return false;
  return !HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Floating fynd.money AI launcher rendered cleanly inside the root Shell.
 * Strictly enforces at most one floating action per screen: hidden on tabs
 * that already carry an Add/Action FAB, on content-dense Plan/Hub/tool routes,
 * while searching, and while the keyboard is visible.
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
  const suppressed = useSyncExternalStore(
    subscribeFloatingSuppress,
    isFloatingActionsSuppressed,
    isFloatingActionsSuppressed,
  );
  const chatSnapshot = useSyncExternalStore(
    subscribeActiveChat,
    getActiveChatSnapshot,
    getActiveChatSnapshot,
  );
  const isAiRunning = Boolean(chatSnapshot.inFlightChatId);
  const scale = useSharedValue(1);

  const visible = shouldShowFloatingAi(pathname, isSignedIn, keyboardTopY !== null, suppressed);
  const segmentList = segments as readonly string[];
  const inTabs = segmentList[0] === '(tabs)';

  const bottomOffset = useMemo(() => {
    const safeBottom = Math.max(insets.bottom, space.xs + 2);
    const tabDockClearance = (density === 'compact' ? 62 : 68) + safeBottom;
    if (inTabs) {
      return tabDockClearance + space.lg;
    }
    return Math.max(insets.bottom, space.md) + space.md;
  }, [density, inTabs, insets.bottom]);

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
        <Animated.View
          style={[
            scaleAnim,
            styles.halo,
            {
              borderRadius: (size + 8) / 2,
              backgroundColor: alpha(colors.primary, 0.16),
              borderColor: alpha(colors.primary, 0.28),
            },
          ]}
        >
          <Pressable
            testID="floating-ai-button"
            accessibilityRole="button"
            accessibilityLabel={isAiRunning ? 'Ask fynd.money AI (thinking)' : 'Ask fynd.money AI'}
            accessibilityHint="Opens the fynd.money AI assistant chat"
            unstable_pressDelay={0}
            pressRetentionOffset={8}
            android_ripple={{ color: alpha(colors.primary, 0.2), foreground: true }}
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
                borderRadius: size / 2,
                backgroundColor: colors.primarySolid,
                borderColor: alpha('#FFFFFF', 0.36),
                opacity: Platform.OS !== 'android' && pressed ? 0.88 : 1,
              },
              shadow(2),
            ]}
          >
            <LinearGradient
              colors={[colors.primarySolid, colors.investments]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
            />
            <AiMark
              size={screenWidth < 360 ? 22 : 24}
              color={colors.onPrimary}
            />
          </Pressable>
          {isAiRunning ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: 2,
                right: 2,
                width: 12,
                height: 12,
                borderRadius: 6,
                backgroundColor: colors.income,
                borderWidth: 2,
                borderColor: colors.card,
              }}
            />
          ) : null}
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
  halo: {
    padding: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  button: {
    borderCurve: 'continuous',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
