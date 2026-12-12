import React, { useEffect, useMemo, useState } from 'react';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { Easing as RNEasing, LayoutChangeEvent, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, fontScaleFactor, useTheme } from '../../src/design-system';
import { alpha, radius, space, motion } from '../../src/design-system/tokens';
import { selectionHaptic } from '../../src/lib/haptics';
import { TAB_META, visibleTabIds, type TabRouteId } from '../../src/lib/navigationLayout';
import { useAuth } from '../../src/context/AuthContext';
import { useTransactionDrafts } from '../../src/hooks/useQueries';

const TAB_TRANSITION_SPEC = {
  animation: 'timing' as const,
  config: {
    duration: 280,
    easing: RNEasing.bezier(0.22, 1, 0.36, 1),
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
  const iconScale = useSharedValue(focused ? 1.08 : 0.96);
  const iconLift = useSharedValue(focused ? -2 : 0);

  useEffect(() => {
    if (reduceMotion) {
      iconScale.value = focused ? 1.06 : 0.96;
      iconLift.value = focused ? -1 : 0;
      return;
    }
    if (focused) {
      iconScale.value = withSequence(
        withSpring(1.2, { damping: 12, stiffness: 360 }),
        withSpring(1.06, { damping: 16, stiffness: 260 }),
      );
      iconLift.value = withSpring(-2.5, { damping: 15, stiffness: 280 });
    } else {
      iconScale.value = withSpring(0.95, motion.softSpring);
      iconLift.value = withSpring(0, motion.softSpring);
    }
  }, [focused, reduceMotion, iconScale, iconLift]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: iconLift.value }, { scale: iconScale.value }],
  }));

  const meta = TAB_META[routeName];
  const icon = meta.icon;
  const label = meta.label;
  const tabLabelScale = fontScaleFactor(1.18) * (screenWidth < 360 || compact ? 0.92 : 1);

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
      android_ripple={{ color: colors.primarySoft, borderless: true }}
      style={[styles.tab, density === 'compact' ? { minHeight: 50 } : null]}
    >
      <View style={[styles.indicatorWrap, { height: screenWidth < 360 ? 28 : 30 }]}>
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
          { fontSize: 10.5 * tabLabelScale, lineHeight: 13 * tabLabelScale, marginTop: 1, textAlign: 'center' },
          focused ? styles.tabLabelFocused : null,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
});

function FinTrackTabBar({ state, navigation }: BottomTabBarProps) {
  const { colors, shadow, reduceMotion, screenWidth, tabLayout } = useTheme();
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

  const [rowWidth, setRowWidth] = useState(0);
  const activeIndex = Math.max(0, activeTabIds.indexOf(effectiveActiveName as TabRouteId));
  const slotWidth = rowWidth > 0 ? rowWidth / Math.max(1, activeTabIds.length) : 0;
  const bubbleWidth = slotWidth > 0 ? Math.max(42, Math.min(slotWidth - 8, 72)) : 0;

  const bubbleX = useSharedValue(0);
  const bubbleStretch = useSharedValue(1);
  const bubbleSquash = useSharedValue(1);

  useEffect(() => {
    if (slotWidth <= 0) return;
    const targetX = activeIndex * slotWidth + (slotWidth - bubbleWidth) / 2;
    if (reduceMotion) {
      bubbleX.value = targetX;
      bubbleStretch.value = 1;
      bubbleSquash.value = 1;
      return;
    }
    bubbleX.value = withSpring(targetX, { damping: 18, stiffness: 260, mass: 0.85 });
    bubbleStretch.value = withSequence(
      withSpring(1.16, { damping: 12, stiffness: 360 }),
      withSpring(1, { damping: 16, stiffness: 250 }),
    );
    bubbleSquash.value = withSequence(
      withSpring(0.88, { damping: 12, stiffness: 360 }),
      withSpring(1, { damping: 16, stiffness: 250 }),
    );
  }, [activeIndex, slotWidth, bubbleWidth, reduceMotion, bubbleX, bubbleStretch, bubbleSquash]);

  const bubbleStyle = useAnimatedStyle(() => ({
    width: bubbleWidth,
    transform: [
      { translateX: bubbleX.value },
      { scaleX: bubbleStretch.value },
      { scaleY: bubbleSquash.value },
    ],
  }));

  return (
    <View
      style={[
        styles.dockOuter,
        {
          backgroundColor: colors.background,
          paddingHorizontal: screenWidth < 360 ? space.xs + 2 : space.md,
          paddingBottom: Math.max(insets.bottom, space.sm),
        },
      ]}
    >
      <View
        style={[
          styles.bar,
          {
            backgroundColor: colors.card,
            borderColor: alpha(colors.foreground, 0.08),
            borderWidth: StyleSheet.hairlineWidth,
          },
          shadow(2),
        ]}
      >
        <View
          style={styles.items}
          onLayout={(event: LayoutChangeEvent) => setRowWidth(event.nativeEvent.layout.width)}
        >
          {bubbleWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.floatingBubble,
                {
                  backgroundColor: colors.primarySoft,
                  borderColor: alpha(colors.primary, 0.18),
                  borderWidth: StyleSheet.hairlineWidth,
                },
                bubbleStyle,
              ]}
            />
          ) : null}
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
                  inputRange: [-1, -0.3, 0, 0.3, 1],
                  outputRange: [0.2, 0.92, 1, 0.92, 0.2],
                }),
                transform: [
                  {
                    translateX: current.progress.interpolate({
                      inputRange: [-1, 0, 1],
                      outputRange: [-width * 0.26, 0, width * 0.26],
                    }),
                  },
                  {
                    scale: current.progress.interpolate({
                      inputRange: [-1, 0, 1],
                      outputRange: [0.955, 1, 0.955],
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
    minWidth: 44,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingBubble: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    left: 0,
    borderRadius: radius.lg,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: 2,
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
  tabLabelFocused: { fontWeight: '600' },
  dockOuter: {
    paddingTop: space.xs,
  },
  bar: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    borderRadius: radius.xl,
    paddingVertical: space.xs,
    paddingHorizontal: space.xs + 2,
    overflow: 'hidden',
  },
  items: {
    flexDirection: 'row',
    width: '100%',
    alignItems: 'center',
    position: 'relative',
  },
});
