import React, { useEffect, useMemo } from 'react';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Easing as RnEasing, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, computeScaledFontMetrics, useTheme } from '../../src/design-system';
import { alpha, space, motion } from '../../src/design-system/tokens';
import { selectionHaptic } from '../../src/lib/haptics';
import { TAB_META, visibleTabIds, type TabRouteId } from '../../src/lib/navigationLayout';
import { buildSpatialTabSequence, markTabTransition } from '../../src/lib/tabNavigation';
import { useAuth } from '../../src/context/AuthContext';
import { TrialWelcomeSheet } from '../../src/components/TrialWelcomeSheet';
import { useTransactionDrafts } from '../../src/hooks/useQueries';
import { useDraftAccountProposals } from '../../src/features/automation/useAccountProposals';

const EASE_OUT = Easing.bezier(...motion.easeOut);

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
  const { colors, reduceMotion, screenWidth, density, textScale } = useTheme();
  const pressScale = useSharedValue(1);
  const iconScale = useSharedValue(focused ? 1.05 : 1);
  const iconLift = useSharedValue(focused ? -1 : 0);
  const pillScaleX = useSharedValue(focused ? 1 : 0.58);
  const pillOpacity = useSharedValue(focused ? 1 : 0);

  useEffect(() => {
    if (reduceMotion) {
      iconScale.value = 1;
      iconLift.value = 0;
      pillScaleX.value = focused ? 1 : 0.58;
      pillOpacity.value = focused ? 1 : 0;
      return;
    }
    if (focused) {
      iconScale.value = withSpring(1.05, motion.navSpring);
      iconLift.value = withSpring(-1, motion.navSpring);
      pillScaleX.value = withSpring(1, motion.navSpring);
      pillOpacity.value = withTiming(1, { duration: 160, easing: EASE_OUT });
    } else {
      iconScale.value = withSpring(1, motion.navSpring);
      iconLift.value = withSpring(0, motion.navSpring);
      pillScaleX.value = withSpring(0.58, motion.navSpring);
      pillOpacity.value = withTiming(0, { duration: 110, easing: EASE_OUT });
    }
  }, [focused, reduceMotion, iconScale, iconLift, pillScaleX, pillOpacity]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: iconLift.value }, { scale: iconScale.value * pressScale.value }],
  }));

  const pillStyle = useAnimatedStyle(() => ({
    opacity: pillOpacity.value,
    transform: [{ scaleX: pillScaleX.value }],
  }));

  const meta = TAB_META[routeName];
  const icon = meta.icon;
  const label = meta.label;
  const labelMetrics = computeScaledFontMetrics(
    { size: compact ? 11 : 12, lineHeight: compact ? 14 : 16, tracking: 0.1 },
    { screenWidth, userScale: textScale, maxMultiplier: 1.12, minFontSize: 10.5 },
  );
  const pillW = screenWidth < 360 || compact ? 52 : 62;

  return (
      <Pressable
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={badge && badge > 0 ? `${label}, ${badge} pending` : label}
        unstable_pressDelay={0}
      onPressIn={() => {
        if (!reduceMotion) pressScale.value = withSpring(0.92, motion.pressSpring);
      }}
      onPressOut={() => {
        if (!reduceMotion) pressScale.value = withSpring(1, motion.pressSpring);
      }}
      onPress={() => {
        void selectionHaptic();
        onPress();
      }}
      android_ripple={{ color: alpha(colors.primary, 0.12), borderless: false }}
      style={[styles.tab, density === 'compact' ? { minHeight: 54 } : null]}
    >
      <View style={[styles.indicatorWrap, { width: pillW }]}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.activePill,
            {
              width: pillW,
              overflow: 'hidden',
              backgroundColor: colors.primarySoft,
              borderColor: alpha(colors.primary, 0.2),
              borderWidth: StyleSheet.hairlineWidth,
            },
            pillStyle,
          ]}
        >
          <LinearGradient
            colors={[alpha(colors.primary, 0.22), alpha(colors.investments, 0.14)]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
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
        weight={focused ? '600' : '500'}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.88}
        color={focused ? colors.primaryStrong : colors.mutedForeground}
        style={{
          fontSize: labelMetrics.fontSize,
          lineHeight: labelMetrics.lineHeight,
          marginTop: 3,
          textAlign: 'center',
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
});

function FyndTabBar({ state, navigation }: BottomTabBarProps) {
  const { colors, tabLayout, enabledModules } = useTheme();
  const { token, isLocalMode } = useAuth();
  const draftsQuery = useTransactionDrafts({ enabled: Boolean(token || isLocalMode) });
  const { count: accountProposalCount } = useDraftAccountProposals();
  const pendingDrafts = (draftsQuery.data?.total ?? 0) + accountProposalCount;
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
        styles.dockOuter,
        {
          backgroundColor: colors.card,
          borderTopColor: alpha(colors.foreground, 0.08),
          paddingBottom: Math.max(insets.bottom, space.xs + 2),
        },
      ]}
    >
      <View style={styles.barInner}>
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
                  markTabTransition(
                    currentRouteName,
                    routeName,
                    undefined,
                    buildSpatialTabSequence(tabLayout, enabledModules),
                  );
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
  const { colors, reduceMotion } = useTheme();

  return (
    <>
    <Tabs
      backBehavior="history"
      detachInactiveScreens={false}
      tabBar={(props) => <FyndTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        lazy: true,
        freezeOnBlur: false,
        animation: reduceMotion ? 'none' : 'shift',
        ...(reduceMotion
          ? {}
          : {
              transitionSpec: {
                animation: 'timing' as const,
                config: {
                  duration: 240,
                  easing: RnEasing.bezier(0.2, 0, 0, 1),
                },
              },
              sceneStyleInterpolator: ({ current }) => ({
                sceneStyle: {
                  opacity: current.progress.interpolate({
                    inputRange: [-1, -0.35, 0, 0.35, 1],
                    outputRange: [0, 0.8, 1, 0.8, 0],
                  }),
                  transform: [
                    {
                      translateX: current.progress.interpolate({
                        inputRange: [-1, 0, 1],
                        outputRange: [-24, 0, 24],
                      }),
                    },
                    {
                      scale: current.progress.interpolate({
                        inputRange: [-1, 0, 1],
                        outputRange: [0.985, 1, 0.985],
                      }),
                    },
                  ],
                },
              }),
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
      <Tabs.Screen name="settings" options={{ title: 'Hub' }} />
    </Tabs>
    <TrialWelcomeSheet />
    </>
  );
}

const styles = StyleSheet.create({
  tab: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 2,
    paddingVertical: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 60,
  },
  indicatorWrap: {
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  activePill: {
    position: 'absolute',
    height: 32,
    borderRadius: 16,
  },
  badge: {
    position: 'absolute',
    top: -1,
    right: 6,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '700',
  },
  dockOuter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.xs,
    paddingHorizontal: space.xs,
  },
  barInner: {
    flexDirection: 'row',
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    alignItems: 'center',
  },
});
