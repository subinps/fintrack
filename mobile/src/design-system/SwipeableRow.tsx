import React, { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { radius, space } from './tokens';

export interface SwipeAction {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone: string;
  onPress: () => void;
}

/**
 * Swipe-to-act row (PanResponder + core Animated, so it behaves identically on iOS, Android and the
 * web export). The row stays open until an action is tapped or it is swiped back.
 */
export function SwipeableRow({
  children,
  actions,
  enabled = true,
}: {
  children: React.ReactNode;
  actions: SwipeAction[];
  enabled?: boolean;
}) {
  const { colors, reduceMotion } = useTheme();
  const actionWidth = 84;
  const translateX = useRef(new Animated.Value(0)).current;
  const openRef = useRef(false);
  const [revealed, setRevealed] = useState(false);
  const width = actions.length * actionWidth;

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          enabled && Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderGrant: () => {
          if (enabled) setRevealed(true);
        },
        onPanResponderMove: (_, gesture) => {
          const base = openRef.current ? -width : 0;
          const next = Math.min(0, Math.max(-width - 24, base + gesture.dx));
          translateX.setValue(next);
        },
        onPanResponderRelease: (_, gesture) => {
          const shouldOpen = openRef.current ? gesture.dx < 40 : gesture.dx < -40;
          openRef.current = shouldOpen;
          setRevealed(shouldOpen);
          Animated.spring(translateX, {
            toValue: shouldOpen ? -width : 0,
            useNativeDriver: true,
            damping: 20,
            stiffness: 220,
          }).start();
        },
        onPanResponderTerminate: () => {
          setRevealed(openRef.current);
          Animated.spring(translateX, {
            toValue: openRef.current ? -width : 0,
            useNativeDriver: true,
          }).start();
        },
      }),
    [enabled, translateX, width],
  );

  const close = () => {
    openRef.current = false;
    setRevealed(false);
    Animated.timing(translateX, {
      toValue: 0,
      duration: reduceMotion ? 0 : 160,
      useNativeDriver: true,
    }).start();
  };

  if (!enabled || actions.length === 0) return <>{children}</>;

  return (
    <View style={styles.wrap}>
      {revealed ? (
        <View style={[styles.actions, { width }]} pointerEvents="box-none">
          {actions.map((action) => (
            <Pressable
              key={action.label}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              onPress={() => {
                close();
                action.onPress();
              }}
              style={({ pressed }) => [
                styles.action,
                { backgroundColor: action.tone, opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <Ionicons name={action.icon} size={19} color={colors.onPrimary} />
              <Text variant="caption" color={colors.onPrimary} numberOfLines={1}>
                {action.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Animated.View style={{ transform: [{ translateX }] }} {...pan.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', borderRadius: radius.md },
  actions: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
  },
  action: {
    width: 84,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: space.sm,
  },
});
