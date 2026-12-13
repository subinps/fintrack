import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { groupRadiusStyle, type GroupPosition } from './Card';
import { space } from './tokens';
import { lockParentSwipe } from './swipeCoordinator';
import { ImpactFeedbackStyle, impactHaptic, selectionHaptic } from '../lib/haptics';

export interface SwipeAction {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone: string;
  onPress: () => void;
}

/**
 * Swipe-to-act row running on the Reanimated UI thread via Gesture Handler so it wins over
 * parent tab-swipe gestures cleanly and glides at 60/120fps.
 */
export const SwipeableRow = React.memo(function SwipeableRow({
  children,
  actions,
  enabled = true,
  rowKey,
  groupPosition = 'single',
}: {
  children: React.ReactNode;
  actions: SwipeAction[];
  enabled?: boolean;
  /** Pass a stable item id inside FlashList/FlatList so recycled cells never inherit open swipe state. */
  rowKey?: string | number;
  /** Matches surrounding GroupedItem corners so stacked rows have zero notched seams. */
  groupPosition?: GroupPosition;
}) {
  const { colors, reduceMotion } = useTheme();
  const actionWidth = 84;
  const translateX = useSharedValue(0);
  const startX = useSharedValue(0);
  const crossedThreshold = useSharedValue(false);
  const openRef = useRef(false);
  const [revealed, setRevealed] = useState(false);
  const width = actions.length * actionWidth;

  useEffect(() => {
    openRef.current = false;
    setRevealed(false);
    startX.value = 0;
    translateX.value = 0;
    crossedThreshold.value = false;
  }, [rowKey, startX, translateX, crossedThreshold]);

  const triggerDetent = useCallback(() => {
    void impactHaptic(ImpactFeedbackStyle.Medium);
  }, []);

  const setOpenState = useCallback((next: boolean) => {
    if (next && !openRef.current) {
      void impactHaptic(ImpactFeedbackStyle.Light);
    }
    openRef.current = next;
    setRevealed(next);
  }, []);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(enabled && actions.length > 0)
        .activeOffsetX([-10, 10])
        .failOffsetY([-12, 12])
        .onStart(() => {
          'worklet';
          startX.value = translateX.value;
          crossedThreshold.value = translateX.value <= -Math.min(48, width * 0.5);
          runOnJS(lockParentSwipe)(650);
          runOnJS(setRevealed)(true);
        })
        .onUpdate((event) => {
          'worklet';
          const next = Math.min(0, Math.max(-width - 24, startX.value + event.translationX));
          translateX.value = next;
          const threshold = -Math.min(48, width * 0.5);
          if (!crossedThreshold.value && next <= threshold) {
            crossedThreshold.value = true;
            runOnJS(triggerDetent)();
          } else if (crossedThreshold.value && next > threshold + 12) {
            crossedThreshold.value = false;
          }
        })
        .onEnd((event) => {
          'worklet';
          runOnJS(lockParentSwipe)(350);
          const shouldOpen = startX.value < -width / 2 ? event.translationX < 40 : event.translationX < -40 || event.velocityX < -450;
          const target = shouldOpen ? -width : 0;
          if (reduceMotion) {
            translateX.value = withTiming(target, { duration: 0 });
          } else {
            translateX.value = withSpring(target, { damping: 20, stiffness: 240 });
          }
          runOnJS(setOpenState)(shouldOpen);
        }),
    [enabled, actions.length, width, reduceMotion, translateX, startX, crossedThreshold, setOpenState, triggerDetent],
  );

  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const close = () => {
    openRef.current = false;
    setRevealed(false);
    translateX.value = reduceMotion ? 0 : withTiming(0, { duration: 160 });
  };

  if (!enabled || actions.length === 0) return <>{children}</>;

  return (
    <View style={[styles.wrap, groupRadiusStyle(groupPosition)]}>
      {revealed ? (
        <View style={[styles.actions, { width }]} pointerEvents="box-none">
          {actions.map((action) => (
            <Pressable
              key={action.label}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              onPress={() => {
                void selectionHaptic();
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
      <GestureDetector gesture={pan}>
        <Animated.View style={rowStyle}>
          {children}
        </Animated.View>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden' },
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
