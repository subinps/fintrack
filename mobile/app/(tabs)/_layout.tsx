import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Slot, usePathname, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BackHandler, InteractionManager, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, fontScaleFactor, useTheme } from '../../src/design-system';
import { TabFocusProvider } from '../../src/design-system/TabScene';
import { radius, space } from '../../src/design-system/tokens';
import { selectionHaptic } from '../../src/lib/haptics';
import { TAB_ROUTES } from '../../src/lib/tabs';

import HomeScreen from './index';
import TransactionsScreen from './transactions';
import PlanScreen from './plan';
import AccountsScreen from './accounts';
import SettingsScreen from './settings';

const ICONS: Record<(typeof TAB_ROUTES)[number], keyof typeof Ionicons.glyphMap> = {
  index: 'home',
  transactions: 'receipt',
  plan: 'compass',
  accounts: 'wallet',
  settings: 'grid',
};

const LABELS: Record<(typeof TAB_ROUTES)[number], string> = {
  index: 'Home',
  transactions: 'Activity',
  plan: 'Plan',
  accounts: 'Wealth',
  settings: 'More',
};

const ROUTE_PATHS: Record<(typeof TAB_ROUTES)[number], string> = {
  index: '/',
  transactions: '/transactions',
  plan: '/plan',
  accounts: '/accounts',
  settings: '/settings',
};

const TAB_SCREENS = [HomeScreen, TransactionsScreen, PlanScreen, AccountsScreen, SettingsScreen] as const;
const TAB_COUNT = TAB_ROUTES.length;

function pathnameToState(pathname: string): { index: number; isSubRoute: boolean } {
  const clean = pathname.replace(/^\/+/, '');
  if (clean === 'investments' || clean === 'debts') {
    return { index: 3, isSubRoute: true };
  }
  if (clean === '' || clean === 'index') return { index: 0, isSubRoute: false };
  const idx = TAB_ROUTES.indexOf(clean as (typeof TAB_ROUTES)[number]);
  return { index: idx >= 0 ? idx : 0, isSubRoute: false };
}

const TabItem = React.memo(function TabItem({
  routeName,
  tabIndex,
  focused,
  progress,
  onSelect,
}: {
  routeName: (typeof TAB_ROUTES)[number];
  tabIndex: number;
  focused: boolean;
  progress: SharedValue<number>;
  onSelect: (index: number) => void;
}) {
  const { colors } = useTheme();
  const icon = ICONS[routeName];
  const label = LABELS[routeName];

  const pillStyle = useAnimatedStyle(() => {
    const distance = Math.abs(progress.value - tabIndex);
    const activeFactor = Math.max(0, 1 - Math.min(1, distance));
    return {
      opacity: activeFactor,
      transform: [{ scaleX: interpolate(activeFactor, [0, 1], [0.65, 1]) }],
    };
  });

  const iconStyle = useAnimatedStyle(() => {
    const distance = Math.abs(progress.value - tabIndex);
    const activeFactor = Math.max(0, 1 - Math.min(1, distance));
    return {
      transform: [{ scale: interpolate(activeFactor, [0, 1], [0.94, 1.08]) }],
    };
  });

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={label}
      unstable_pressDelay={0}
      onPress={() => {
        void selectionHaptic();
        onSelect(tabIndex);
      }}
      android_ripple={{ color: colors.borderStrong, borderless: true }}
      style={styles.tab}
    >
      <View style={styles.indicatorWrap}>
        <Animated.View
          pointerEvents="none"
          style={[styles.indicator, { backgroundColor: colors.primarySoft }, pillStyle]}
        />
        <Animated.View style={iconStyle}>
          <Ionicons
            name={focused ? icon : (`${icon}-outline` as keyof typeof Ionicons.glyphMap)}
            size={22}
            color={focused ? colors.primaryStrong : colors.mutedForeground}
          />
        </Animated.View>
      </View>
      <Text
        variant="caption"
        numberOfLines={1}
        color={focused ? colors.primaryStrong : colors.mutedForeground}
        style={[styles.tabLabel, focused ? styles.tabLabelFocused : null]}
      >
        {label}
      </Text>
    </Pressable>
  );
});

const TabPage = React.memo(function TabPage({
  index,
  width,
  mounted,
  focused,
  progress,
  reduceMotion,
  ScreenComponent,
}: {
  index: number;
  width: number;
  mounted: boolean;
  focused: boolean;
  progress: SharedValue<number>;
  reduceMotion: boolean;
  ScreenComponent: React.ComponentType;
}) {
  const depthStyle = useAnimatedStyle(() => {
    if (reduceMotion) return { opacity: 1, transform: [{ scale: 1 }] };
    const dist = Math.min(1, Math.abs(progress.value - index));
    return {
      opacity: 1 - dist * 0.14,
      transform: [{ scale: 1 - dist * 0.015 }],
    };
  });

  return (
    <Animated.View style={[styles.page, { width }, depthStyle]}>
      {mounted ? (
        <TabFocusProvider focused={focused}>
          <ScreenComponent />
        </TabFocusProvider>
      ) : null}
    </Animated.View>
  );
});

const MATERIAL_EMPHASIZED = Easing.bezier(0.2, 0.0, 0.0, 1.0);

export default function TabLayout() {
  const { colors, reduceMotion, screenWidth: width } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();

  const { index: routeIndex, isSubRoute } = pathnameToState(pathname);
  const [activeIndex, setActiveIndex] = useState(routeIndex);
  const [mountedIndices, setMountedIndices] = useState<number[]>(() =>
    routeIndex === 0 ? [0, 1] : Array.from(new Set([0, routeIndex])),
  );
  const lastRouteIndexRef = useRef(routeIndex);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const routeSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const translateX = useSharedValue(-routeIndex * width);
  const startX = useSharedValue(-routeIndex * width);
  const startPage = useSharedValue(routeIndex);
  const isDragging = useSharedValue(false);

  const ensureMounted = useCallback((indices: number[]) => {
    setMountedIndices((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const idx of indices) {
        if (idx >= 0 && idx < TAB_COUNT && !next.has(idx)) {
          next.add(idx);
          changed = true;
        }
      }
      return changed ? Array.from(next) : prev;
    });
  }, []);

  // Pre-warm the remaining tab screens cleanly in staggered idle frames after initial mount
  // so swiping or tapping Plan / Wealth / More never stalls frame 1 of the transition.
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const handle = InteractionManager.runAfterInteractions(() => {
      [2, 3, 4].forEach((tabIdx, step) => {
        timers.push(setTimeout(() => ensureMounted([tabIdx]), (step + 1) * 140));
      });
    });
    return () => {
      handle.cancel();
      timers.forEach(clearTimeout);
      if (routeSyncTimerRef.current) clearTimeout(routeSyncTimerRef.current);
    };
  }, [ensureMounted]);

  const scheduleRouteSync = useCallback(
    (targetIndex: number, delayMs: number) => {
      if (routeSyncTimerRef.current) {
        clearTimeout(routeSyncTimerRef.current);
      }
      const targetPath = ROUTE_PATHS[TAB_ROUTES[targetIndex]];
      routeSyncTimerRef.current = setTimeout(() => {
        routeSyncTimerRef.current = null;
        if (pathnameRef.current !== targetPath) {
          InteractionManager.runAfterInteractions(() => {
            if (pathnameRef.current !== targetPath) {
              router.navigate(targetPath as any);
            }
          });
        }
      }, delayMs);
    },
    [router],
  );

  // Sync only genuine external route changes (e.g. deep links from other screens) into the pager.
  useEffect(() => {
    if (isSubRoute) return;
    if (routeIndex === lastRouteIndexRef.current) return;
    lastRouteIndexRef.current = routeIndex;
    if (routeIndex !== activeIndexRef.current) {
      setActiveIndex(routeIndex);
      ensureMounted([routeIndex]);
      if (reduceMotion) {
        translateX.value = -routeIndex * width;
      } else {
        translateX.value = withTiming(-routeIndex * width, {
          duration: 240,
          easing: MATERIAL_EMPHASIZED,
        });
      }
    }
  }, [routeIndex, isSubRoute, width, reduceMotion, translateX, ensureMounted]);

  // Keep pager aligned if window width changes (orientation / split screen).
  useEffect(() => {
    if (!isDragging.value) {
      translateX.value = -activeIndexRef.current * width;
    }
  }, [width, translateX, isDragging]);

  const commitIndex = useCallback(
    (nextIndex: number) => {
      if (nextIndex === activeIndexRef.current) return;
      lastRouteIndexRef.current = nextIndex;
      setActiveIndex(nextIndex);
      ensureMounted([nextIndex]);
      void selectionHaptic();
      scheduleRouteSync(nextIndex, 240);
    },
    [ensureMounted, scheduleRouteSync],
  );

  const selectTab = useCallback(
    (nextIndex: number) => {
      const distance = Math.abs(nextIndex - activeIndexRef.current);
      lastRouteIndexRef.current = nextIndex;
      if (isSubRoute) {
        setActiveIndex(nextIndex);
        ensureMounted([nextIndex]);
        translateX.value = -nextIndex * width;
        router.navigate(ROUTE_PATHS[TAB_ROUTES[nextIndex]] as any);
        return;
      }
      setActiveIndex(nextIndex);
      ensureMounted([nextIndex]);
      const targetX = -nextIndex * width;
      const duration = reduceMotion ? 0 : distance > 1 ? 270 : 220;
      if (reduceMotion) {
        translateX.value = targetX;
      } else {
        translateX.value = withTiming(targetX, {
          duration,
          easing: MATERIAL_EMPHASIZED,
        });
      }
      scheduleRouteSync(nextIndex, duration + 20);
    },
    [isSubRoute, width, reduceMotion, translateX, ensureMounted, router, scheduleRouteSync],
  );

  // Android system Back: sub-routes return to Wealth; secondary tabs glide back to Home.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isSubRoute) {
        router.navigate('/accounts');
        return true;
      }
      if (activeIndex > 0) {
        selectTab(0);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [isSubRoute, activeIndex, router, selectTab]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!isSubRoute && width > 0)
        .activeOffsetX([-20, 20])
        .failOffsetY([-10, 10])
        .onStart(() => {
          'worklet';
          isDragging.value = true;
          startX.value = translateX.value;
          startPage.value = Math.max(0, Math.min(TAB_COUNT - 1, Math.round(-translateX.value / width)));
        })
        .onUpdate((event) => {
          'worklet';
          const minX = -(TAB_COUNT - 1) * width;
          const raw = startX.value + event.translationX;
          if (raw > 0) {
            translateX.value = raw * 0.2;
          } else if (raw < minX) {
            translateX.value = minX + (raw - minX) * 0.2;
          } else {
            translateX.value = raw;
          }
        })
        .onEnd((event) => {
          'worklet';
          isDragging.value = false;
          const basePage = startPage.value;
          const draggedPages = -event.translationX / width;
          let targetIndex = Math.round(basePage + draggedPages);
          if (event.translationX < -width * 0.18 || event.velocityX < -360) {
            targetIndex = Math.min(TAB_COUNT - 1, basePage + 1);
          } else if (event.translationX > width * 0.18 || event.velocityX > 360) {
            targetIndex = Math.max(0, basePage - 1);
          } else {
            targetIndex = Math.max(0, Math.min(TAB_COUNT - 1, targetIndex));
          }
          const targetX = -targetIndex * width;
          if (reduceMotion) {
            translateX.value = targetX;
          } else {
            translateX.value = withSpring(targetX, {
              damping: 28,
              stiffness: 320,
              mass: 0.75,
              overshootClamping: true,
              velocity: event.velocityX,
            });
          }
          runOnJS(commitIndex)(targetIndex);
        })
        .onFinalize(() => {
          'worklet';
          isDragging.value = false;
        }),
    [isSubRoute, width, reduceMotion, translateX, startX, startPage, isDragging, commitIndex],
  );

  const trackStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const tabProgress = useDerivedValue(() => {
    if (isSubRoute) return 3;
    return width > 0 ? -translateX.value / width : activeIndex;
  });

  const focusedTab = isSubRoute ? 3 : activeIndex;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.viewport}>
        {isSubRoute ? (
          <Animated.View entering={FadeIn.duration(180)} style={styles.subRoute}>
            <Slot />
          </Animated.View>
        ) : (
          <GestureDetector gesture={pan}>
            <Animated.View style={[styles.track, { width: width * TAB_COUNT }, trackStyle]}>
              {TAB_SCREENS.map((ScreenComponent, idx) => (
                <TabPage
                  key={TAB_ROUTES[idx]}
                  index={idx}
                  width={width}
                  mounted={mountedIndices.includes(idx)}
                  focused={idx === activeIndex}
                  progress={tabProgress}
                  reduceMotion={reduceMotion}
                  ScreenComponent={ScreenComponent}
                />
              ))}
            </Animated.View>
          </GestureDetector>
        )}
      </View>

      <View
        style={[
          styles.bar,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
            paddingBottom: Math.max(insets.bottom, space.sm),
          },
        ]}
      >
        <View style={styles.items}>
          {TAB_ROUTES.map((routeName, idx) => (
            <TabItem
              key={routeName}
              routeName={routeName}
              tabIndex={idx}
              focused={focusedTab === idx}
              progress={tabProgress}
              onSelect={selectTab}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  viewport: { flex: 1, overflow: 'hidden' },
  track: { flex: 1, flexDirection: 'row' },
  page: { flex: 1, height: '100%' },
  subRoute: { flex: 1 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 56 },
  indicatorWrap: {
    width: 58,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indicator: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: radius.pill,
  },
  tabLabel: { fontSize: 11 * fontScaleFactor(), lineHeight: 14 * fontScaleFactor(), marginTop: 2 },
  tabLabelFocused: { fontWeight: '600' },
  bar: {
    paddingTop: space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  items: {
    flexDirection: 'row',
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
});
