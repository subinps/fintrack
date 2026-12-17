import React, { useEffect, useMemo } from 'react';
import { StyleProp, ViewStyle, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { motion } from './tokens';
import { selectionHaptic } from '../lib/haptics';
import { isParentSwipeLocked } from './swipeCoordinator';

const EDGE_SAFE_INSET_DP = 24;

export interface SwipeDeckProps {
  children: React.ReactNode;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  enabled?: boolean;
  /** Ignore drags starting inside the 24dp system edge-back zone (default true). */
  edgeSafe?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Interactive 1:1 finger-tracking horizontal window switcher.
 * Tracks drags smoothly on the UI thread, honors nested horizontal gestures (like SwipeableRow),
 * yields system edge-back touches, and snaps cleanly into the next/previous window.
 */
export function SwipeDeck({
  children,
  onSwipeLeft,
  onSwipeRight,
  enabled = true,
  edgeSafe = true,
  style,
}: SwipeDeckProps) {
  const { reduceMotion } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const translateX = useSharedValue(0);
  const opacity = useSharedValue(1);
  const startedInEdge = useSharedValue(false);

  const handleTrigger = (dir: 'left' | 'right') => {
    if (isParentSwipeLocked()) return;
    if (dir === 'left' && onSwipeLeft) {
      void selectionHaptic();
      onSwipeLeft();
    } else if (dir === 'right' && onSwipeRight) {
      void selectionHaptic();
      onSwipeRight();
    }
  };

  useEffect(() => {
    translateX.value = 0;
    opacity.value = 1;
  }, [onSwipeLeft, onSwipeRight, translateX, opacity]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(Boolean(enabled && (onSwipeLeft || onSwipeRight)))
        .activeOffsetX([-22, 22])
        .failOffsetY([-14, 14])
        .onTouchesDown((event, stateManager) => {
          'worklet';
          const touchX = event.allTouches[0]?.x ?? 0;
          if (
            edgeSafe &&
            (touchX < EDGE_SAFE_INSET_DP || touchX > Math.max(EDGE_SAFE_INSET_DP, screenWidth - EDGE_SAFE_INSET_DP))
          ) {
            startedInEdge.value = true;
            stateManager.fail();
            return;
          }
          startedInEdge.value = false;
        })
        .onUpdate((event) => {
          'worklet';
          if (reduceMotion || startedInEdge.value) return;
          const canLeft = Boolean(onSwipeLeft);
          const canRight = Boolean(onSwipeRight);
          const tx = event.translationX;
          if (tx < 0 && !canLeft) {
            translateX.value = Math.max(-22, tx * 0.14);
            opacity.value = 1;
            return;
          }
          if (tx > 0 && !canRight) {
            translateX.value = Math.min(22, tx * 0.14);
            opacity.value = 1;
            return;
          }
          const maxShift = Math.max(120, screenWidth * 0.42);
          const clamped = Math.max(-maxShift, Math.min(maxShift, tx * 0.68));
          translateX.value = clamped;
          opacity.value = Math.max(0.84, 1 - Math.abs(clamped) / (screenWidth * 1.6));
        })
        .onEnd((event) => {
          'worklet';
          if (startedInEdge.value) {
            startedInEdge.value = false;
            return;
          }
          const tx = event.translationX;
          const ty = event.translationY;
          const vx = event.velocityX;
          const horizontalBias = Math.abs(tx) > Math.abs(ty) * 1.05;

          const triggeredLeft = horizontalBias && Boolean(onSwipeLeft) && (tx < -46 || (vx < -380 && tx < -14));
          const triggeredRight = horizontalBias && Boolean(onSwipeRight) && (tx > 46 || (vx > 380 && tx > 14));

          if (triggeredLeft) {
            runOnJS(handleTrigger)('left');
            if (!reduceMotion) {
              translateX.value = withTiming(-screenWidth * 0.22, { duration: 85 }, () => {
                translateX.value = 0;
                opacity.value = 1;
              });
              opacity.value = withTiming(0.55, { duration: 85 });
            } else {
              translateX.value = 0;
              opacity.value = 1;
            }
            return;
          }

          if (triggeredRight) {
            runOnJS(handleTrigger)('right');
            if (!reduceMotion) {
              translateX.value = withTiming(screenWidth * 0.22, { duration: 85 }, () => {
                translateX.value = 0;
                opacity.value = 1;
              });
              opacity.value = withTiming(0.55, { duration: 85 });
            } else {
              translateX.value = 0;
              opacity.value = 1;
            }
            return;
          }

          if (translateX.value !== 0) {
            translateX.value = reduceMotion ? 0 : withSpring(0, motion.navSpring);
          }
          if (opacity.value !== 1) {
            opacity.value = reduceMotion ? 1 : withTiming(1, { duration: 120 });
          }
        })
        .onFinalize(() => {
          'worklet';
          startedInEdge.value = false;
          if (translateX.value !== 0) {
            translateX.value = reduceMotion ? 0 : withSpring(0, motion.navSpring);
          }
          if (opacity.value !== 1) {
            opacity.value = reduceMotion ? 1 : withTiming(1, { duration: 120 });
          }
        }),
    [enabled, edgeSafe, onSwipeLeft, onSwipeRight, reduceMotion, screenWidth, startedInEdge, translateX, opacity],
  );

  const dragStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: translateX.value }],
  }));

  if (!enabled || (!onSwipeLeft && !onSwipeRight)) {
    return <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>;
  }

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[{ flex: 1 }, dragStyle, style]}>{children}</Animated.View>
    </GestureDetector>
  );
}

/**
 * Shared-Axis X transition for inner category tabs (`Budgets <-> Goals <-> Bills`).
 * Glides swiftly along the swipe direction on the GPU without sluggish scale zoom.
 */
export function SubTabScene({
  tabKey,
  direction,
  children,
  style,
}: {
  tabKey: string;
  direction: 'next' | 'prev' | 'none';
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { reduceMotion } = useTheme();
  const offset = useSharedValue(0);
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion || direction === 'none') {
      cancelAnimation(offset);
      cancelAnimation(opacity);
      offset.value = 0;
      opacity.value = 1;
      return;
    }
    const easeOut = Easing.bezier(...motion.easeOut);
    cancelAnimation(offset);
    cancelAnimation(opacity);
    offset.value = direction === 'next' ? 28 : -28;
    opacity.value = 0.55;
    offset.value = withSpring(0, motion.navSpring);
    opacity.value = withTiming(1, { duration: 165, easing: easeOut });
  }, [tabKey, direction, reduceMotion, offset, opacity]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: offset.value }],
  }));

  return (
    <Animated.View style={[animStyle, style]}>
      {children}
    </Animated.View>
  );
}
