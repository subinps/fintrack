import React, { useEffect, useMemo } from 'react';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { Easing as RNEasing, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, fontScaleFactor, useTheme } from '../../src/design-system';
import { radius, space, motion } from '../../src/design-system/tokens';
import { selectionHaptic } from '../../src/lib/haptics';
import { TAB_META, visibleTabIds, type TabRouteId } from '../../src/lib/navigationLayout';
import { useAuth } from '../../src/context/AuthContext';
import { useTransactionDrafts } from '../../src/hooks/useQueries';

const TAB_TRANSITION_SPEC = {
  animation: 'timing' as const,
  config: {
    duration: 240,
    easing: RNEasing.out(RNEasing.cubic),
  },
};

const TabBarButton = React.memo(function TabBarButton({
  routeName,
  focused,
  compact,
  badge,
  onPress,
}: {
  routeName: TabRouteId;
  focused: boolean;
  compact?: boolean;
  badge?: number;
  onPress: () => void;
}) {
  const { colors, reduceMotion, screenWidth, density } = useTheme();
  const active = useSharedValue(focused ? 1 : 0);
  const pillWidth = screenWidth < 360 || compact ? 44 : 58;

  useEffect(() => {
    const target = focused ? 1 : 0;
    if (reduceMotion) {
      active.value = target;
    } else {
      active.value = withSpring(target, motion.softSpring);
    }
  }, [focused, reduceMotion, active]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: active.value,
    transform: [{ scaleX: 0.72 + active.value * 0.28 }],
  }));

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 0.94 + active.value * 0.1 }],
  }));

  const meta = TAB_META[routeName];
  const icon = meta.icon;
  const label = meta.label;
  const tabLabelScale = fontScaleFactor(1.22) * (screenWidth < 360 || compact ? 0.92 : 1);

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={label}
      unstable_pressDelay={0}
      onPress={() => {
        void selectionHaptic();
        onPress();
      }}
      android_ripple={{ color: colors.borderStrong, borderless: true }}
      style={[styles.tab, density === 'compact' ? { minHeight: 48 } : null]}
    >
      <View style={[styles.indicatorWrap, { width: pillWidth, height: screenWidth < 360 ? 28 : 30 }]}>
        <Animated.View
          pointerEvents="none"
          style={[styles.indicator, { backgroundColor: colors.primarySoft }, pillStyle]}
        />
        <Animated.View style={iconStyle}>
          <Ionicons
            name={focused ? icon : (`${icon}-outline` as keyof typeof Ionicons.glyphMap)}
            size={screenWidth < 360 ? 20 : 22}
            color={focused ? colors.primaryStrong : colors.mutedForeground}
          />
        </Animated.View>
        {badge && badge > 0 ? (
          <View style={[styles.badge, { backgroundColor: colors.expense }]}>
            <Text variant="caption" color={colors.onPrimary} style={styles.badgeText}>
              {badge > 9 ? '9+' : badge}
            </Text>
          </View>
        ) : null}
      </View>
      <Text
        variant="caption"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        color={focused ? colors.primaryStrong : colors.mutedForeground}
        style={[
          { fontSize: 11 * tabLabelScale, lineHeight: 14 * tabLabelScale, marginTop: 2, textAlign: 'center' },
          focused ? styles.tabLabelFocused : null,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
});

function FinTrackTabBar({ state, navigation }: BottomTabBarProps) {
  const { colors, tabLayout } = useTheme();
  const { token, isLocalMode } = useAuth();
  const draftsQuery = useTransactionDrafts({ enabled: Boolean(token || isLocalMode) });
  const pendingDrafts = draftsQuery.data?.total ?? 0;
  const insets = useSafeAreaInsets();
  const activeTabIds = useMemo(() => visibleTabIds(tabLayout), [tabLayout]);
  const currentRouteName = state.routes[state.index]?.name ?? 'index';
  const effectiveActiveName =
    (currentRouteName === 'investments' || currentRouteName === 'debts') &&
    !activeTabIds.includes(currentRouteName as TabRouteId)
      ? 'accounts'
      : currentRouteName;

  return (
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
        {activeTabIds.map((routeName) => {
          const focused = effectiveActiveName === routeName;
          return (
            <TabBarButton
              key={routeName}
              routeName={routeName}
              focused={focused}
              compact={activeTabIds.length > 5}
              badge={routeName === 'transactions' ? pendingDrafts : undefined}
              onPress={() => {
                const route = state.routes.find((r) => r.name === routeName);
                if (!route) return;
                const event = navigation.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!event.defaultPrevented && currentRouteName !== routeName) {
                  navigation.navigate(routeName as never);
                }
              }}
            />
          );
        })}
      </View>
    </View>
  );
}

export default function TabLayout() {
  const { colors, reduceMotion, screenWidth } = useTheme();
  const width = Math.max(320, screenWidth);

  return (
    <Tabs
      backBehavior="initialRoute"
      detachInactiveScreens={false}
      tabBar={(props) => <FinTrackTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        lazy: false,
        freezeOnBlur: false,
        animation: reduceMotion ? 'none' : Platform.OS === 'web' ? 'fade' : undefined,
        transitionSpec: reduceMotion ? undefined : TAB_TRANSITION_SPEC,
        sceneStyleInterpolator: reduceMotion || Platform.OS === 'web'
          ? undefined
          : ({ current }) => ({
              sceneStyle: {
                opacity: current.progress.interpolate({
                  inputRange: [-1, -0.35, 0, 0.35, 1],
                  outputRange: [0.4, 0.94, 1, 0.94, 0.4],
                }),
                transform: [
                  {
                    translateX: current.progress.interpolate({
                      inputRange: [-1, 0, 1],
                      outputRange: [-width, 0, width],
                    }),
                  },
                ],
              },
            }),
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="transactions" options={{ title: 'Activity' }} />
      <Tabs.Screen name="plan" options={{ title: 'Plan' }} />
      <Tabs.Screen name="accounts" options={{ title: 'Wealth' }} />
      <Tabs.Screen name="investments" options={{ href: null, title: 'Investments' }} />
      <Tabs.Screen name="debts" options={{ href: null, title: 'Debts' }} />
      <Tabs.Screen name="settings" options={{ title: 'More' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tab: { flex: 1, minWidth: 0, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', minHeight: 54 },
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
  badge: {
    position: 'absolute',
    top: -2,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 9,
    lineHeight: 11,
    fontWeight: '700',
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
    maxWidth: 880,
    alignSelf: 'center',
  },
});
