import React, { useEffect, useMemo } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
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

export interface SwipeDeckProps {
  children: React.ReactNode;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  enabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Screen- and category-level horizontal swipe container.
 * Uses a wider activation threshold (`[-26, 26]`) and yields whenever a child
 * horizontal gesture (such as SwipeableRow) has claimed ownership.
 * Dead-end edges rubberband softly, while valid transitions hand off directly to
 * the navigator/sub-tab slide with zero opposing bounce.
 */
export function SwipeDeck({
  children,
  onSwipeLeft,
  onSwipeRight,
  enabled = true,
  style,
}: SwipeDeckProps) {
  const { reduceMotion } = useTheme();
  const translateX = useSharedValue(0);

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

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(Boolean(enabled && (onSwipeLeft || onSwipeRight)))
        .activeOffsetX([-26, 26])
        .failOffsetY([-14, 14])
        .onUpdate((event) => {
          'worklet';
          if (reduceMotion) return;
          const canLeft = Boolean(onSwipeLeft);
          const canRight = Boolean(onSwipeRight);
          const tx = event.translationX;
          if (tx < 0 && !canLeft) {
            translateX.value = Math.max(-22, tx * 0.14);
            return;
          }
          if (tx > 0 && !canRight) {
            translateX.value = Math.min(22, tx * 0.14);
            return;
          }
          translateX.value = 0;
        })
        .onEnd((event) => {
          'worklet';
          const tx = event.translationX;
          const ty = event.translationY;
          const vx = event.velocityX;
          const horizontalBias = Math.abs(tx) > Math.abs(ty) * 1.1;

          if (horizontalBias) {
            if ((tx < -52 || (vx < -480 && tx < -16)) && onSwipeLeft) {
              runOnJS(handleTrigger)('left');
            } else if ((tx > 52 || (vx > 480 && tx > 16)) && onSwipeRight) {
              runOnJS(handleTrigger)('right');
            }
          }
          if (translateX.value !== 0) {
            translateX.value = reduceMotion ? 0 : withSpring(0, motion.softSpring);
          }
        })
        .onFinalize(() => {
          'worklet';
          if (translateX.value !== 0) {
            translateX.value = reduceMotion ? 0 : withSpring(0, motion.softSpring);
          }
        }),
    [enabled, onSwipeLeft, onSwipeRight, reduceMotion, translateX],
  );

  const dragStyle = useAnimatedStyle(() => ({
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
 * Material Shared-Axis X transition for inner category tabs (`Budgets <-> Goals <-> Bills`).
 * Slides gently along the swipe direction without teleporting across the entire screen width.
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
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion || direction === 'none') {
      cancelAnimation(offset);
      cancelAnimation(scale);
      cancelAnimation(opacity);
      offset.value = 0;
      scale.value = 1;
      opacity.value = 1;
      return;
    }
    const easeOut = Easing.bezier(...motion.easeOut);
    cancelAnimation(offset);
    cancelAnimation(scale);
    cancelAnimation(opacity);
    offset.value = direction === 'next' ? 32 : -32;
    scale.value = 0.985;
    opacity.value = 0;
    offset.value = withSpring(0, motion.navSpring);
    scale.value = withSpring(1, motion.navSpring);
    opacity.value = withTiming(1, { duration: 220, easing: easeOut });
  }, [tabKey, direction, reduceMotion, offset, scale, opacity]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: offset.value }, { scale: scale.value }],
  }));

  return (
    <Animated.View style={[animStyle, style]}>
      {children}
    </Animated.View>
  );
}
