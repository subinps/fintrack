import React, { useEffect } from 'react';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { Easing as RNEasing, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, fontScaleFactor, useTheme } from '../../src/design-system';
import { radius, space } from '../../src/design-system/tokens';
import { selectionHaptic } from '../../src/lib/haptics';
import { TAB_ROUTES } from '../../src/lib/tabs';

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
  onPress,
}: {
  routeName: (typeof TAB_ROUTES)[number];
  focused: boolean;
  onPress: () => void;
}) {
  const { colors, reduceMotion, screenWidth } = useTheme();
  const active = useSharedValue(focused ? 1 : 0);
  const pillWidth = screenWidth < 360 ? 48 : 58;

  useEffect(() => {
    const target = focused ? 1 : 0;
    if (reduceMotion) {
      active.value = target;
    } else {
      active.value = withTiming(target, {
        duration: 180,
        easing: Easing.out(Easing.cubic),
      });
    }
  }, [focused, reduceMotion, active]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: active.value,
    transform: [{ scaleX: 0.72 + active.value * 0.28 }],
  }));

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 0.94 + active.value * 0.1 }],
  }));

  const icon = ICONS[routeName];
  const label = LABELS[routeName];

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
      style={styles.tab}
    >
      <View style={[styles.indicatorWrap, { width: pillWidth }]}>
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
        style={[
          { fontSize: 11 * fontScaleFactor(), lineHeight: 14 * fontScaleFactor(), marginTop: 2 },
          focused ? styles.tabLabelFocused : null,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
});

function FinTrackTabBar({ state, navigation }: BottomTabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const currentRouteName = state.routes[state.index]?.name ?? 'index';
  const effectiveActiveName =
    currentRouteName === 'investments' || currentRouteName === 'debts'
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
        {TAB_ROUTES.map((routeName) => {
          const focused = effectiveActiveName === routeName;
          return (
            <TabBarButton
              key={routeName}
              routeName={routeName}
              focused={focused}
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
    maxWidth: 880,
    alignSelf: 'center',
  },
});
