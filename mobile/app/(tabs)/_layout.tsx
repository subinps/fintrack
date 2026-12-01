import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Text, fontScaleFactor, useTheme } from '../../src/design-system';
import { radius, space } from '../../src/design-system/tokens';
import { selectionHaptic } from '../../src/lib/haptics';
import { visibleTabs } from '../../src/lib/tabs';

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
      android_ripple={{ color: colors.borderStrong, borderless: true }}
      style={styles.tab}
    >
      <View
        style={[
          styles.indicator,
          { backgroundColor: focused ? colors.primarySoft : 'transparent' },
        ]}
      >
        <Ionicons
          name={focused ? icon : (`${icon}-outline` as keyof typeof Ionicons.glyphMap)}
          size={22}
          color={focused ? colors.primaryStrong : colors.mutedForeground}
        />
      </View>
      <Text
        variant="caption"
        numberOfLines={1}
        color={focused ? colors.primaryStrong : colors.mutedForeground}
        style={styles.tabLabel}
      >
        {label}
      </Text>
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
      <View style={styles.items}>
        {visibleTabs(state.routes).map((route) => {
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
    </View>
  );
}

export default function TabLayout() {
  const { colors } = useTheme();
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        lazy: true,
        sceneStyle: { backgroundColor: colors.background },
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
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 56 },
  indicator: {
    width: 56,
    height: 30,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: { fontSize: 11 * fontScaleFactor(), lineHeight: 14 * fontScaleFactor(), marginTop: 2 },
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
