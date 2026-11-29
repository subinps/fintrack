import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Text, useTheme } from '../../src/design-system';
import { radius, space } from '../../src/design-system/tokens';
import { selectionHaptic } from '../../src/lib/haptics';

const ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  index: 'home',
  transactions: 'receipt',
  plan: 'compass',
  accounts: 'wallet',
  settings: 'grid',
};

const LABELS: Record<string, string> = {
  index: 'Home',
  transactions: 'Activity',
  plan: 'Plan',
  accounts: 'Wealth',
  settings: 'More',
};

function TabItem({
  routeName,
  focused,
  onPress,
  onLongPress,
}: {
  routeName: string;
  focused: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const { colors } = useTheme();
  const icon = ICONS[routeName] ?? 'ellipse';
  const label = LABELS[routeName] ?? routeName;

  const capsule = useAnimatedStyle(() => ({
    transform: [{ scale: withSpring(focused ? 1 : 0.96, { damping: 16, stiffness: 220 }) }],
  }));

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={label}
      onPress={() => {
        void selectionHaptic();
        onPress();
      }}
      onLongPress={onLongPress}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 52 }}
    >
      <Animated.View
        style={[
          styles.capsule,
          {
            backgroundColor: focused ? colors.primarySoft : 'transparent',
          },
          capsule,
        ]}
      >
        <Ionicons
          name={focused ? icon : (`${icon}-outline` as keyof typeof Ionicons.glyphMap)}
          size={20}
          color={focused ? colors.primaryStrong : colors.mutedForeground}
        />
        {focused ? (
          <Text variant="caption" color={colors.primaryStrong} numberOfLines={1}>
            {label}
          </Text>
        ) : null}
      </Animated.View>
      {!focused ? (
        <Text variant="caption" tone="muted" numberOfLines={1} style={{ fontSize: 10, marginTop: 2 }}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

function TabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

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
      {state.routes
        .filter((route) => (descriptors[route.key].options as { href?: unknown }).href !== null)
        .map((route) => {
          const index = state.routes.findIndex((candidate) => candidate.key === route.key);
          const focused = state.index === index;
          return (
            <TabItem
              key={route.key}
              routeName={route.name}
              focused={focused}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
              }}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            />
          );
        })}
    </View>
  );
}

export default function TabLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        lazy: true,
        sceneStyle: { backgroundColor: 'transparent' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="transactions" options={{ title: 'Activity' }} />
      <Tabs.Screen name="plan" options={{ title: 'Plan' }} />
      <Tabs.Screen name="accounts" options={{ title: 'Wealth' }} />
      <Tabs.Screen name="settings" options={{ title: 'More' }} />
      <Tabs.Screen name="investments" options={{ href: null }} />
      <Tabs.Screen name="debts" options={{ href: null }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  capsule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    minHeight: 34,
  },
  bar: {
    flexDirection: 'row',
    marginHorizontal: space.lg,
    marginBottom: Platform.OS === 'web' ? space.md : space.xs,
    paddingTop: space.sm,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
});
