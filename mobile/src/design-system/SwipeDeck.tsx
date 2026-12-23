import React, { useEffect, useLayoutEffect, useMemo } from 'react';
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
  const didTrigger = useSharedValue(false);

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
    didTrigger.value = false;
    translateX.value = 0;
    opacity.value = 1;
  }, [onSwipeLeft, onSwipeRight, didTrigger, translateX, opacity]);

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
          didTrigger.value = false;
        })
        .onUpdate((event) => {
          'worklet';
          if (reduceMotion || startedInEdge.value) return;
          const canLeft = Boolean(onSwipeLeft);
          const canRight = Boolean(onSwipeRight);
          const tx = event.translationX;
          if (tx < 0 && !canLeft) {
            translateX.value = Math.max(-18, tx * 0.12);
            opacity.value = 1;
            return;
          }
          if (tx > 0 && !canRight) {
            translateX.value = Math.min(18, tx * 0.12);
            opacity.value = 1;
            return;
          }
          const maxShift = Math.max(96, screenWidth * 0.3);
          const clamped = Math.max(-maxShift, Math.min(maxShift, tx * 0.45));
          translateX.value = clamped;
          opacity.value = Math.max(0.9, 1 - Math.abs(clamped) / (screenWidth * 2.2));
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

          if (triggeredLeft || triggeredRight) {
            didTrigger.value = true;
            runOnJS(handleTrigger)(triggeredLeft ? 'left' : 'right');
            // Let React Navigation's shared-axis transition glide both tabs out/in;
            // reset the local drag offset smoothly without fighting onFinalize.
            const easeOut = Easing.bezier(...motion.easeOut);
            translateX.value = reduceMotion ? 0 : withTiming(0, { duration: 240, easing: easeOut });
            opacity.value = reduceMotion ? 1 : withTiming(1, { duration: 220, easing: easeOut });
            return;
          }

          if (translateX.value !== 0) {
            translateX.value = reduceMotion ? 0 : withSpring(0, motion.navSpring);
          }
          if (opacity.value !== 1) {
            opacity.value = reduceMotion ? 1 : withTiming(1, { duration: 140 });
          }
        })
        .onFinalize(() => {
          'worklet';
          startedInEdge.value = false;
          if (didTrigger.value) {
            didTrigger.value = false;
            return;
          }
          if (translateX.value !== 0) {
            translateX.value = reduceMotion ? 0 : withSpring(0, motion.navSpring);
          }
          if (opacity.value !== 1) {
            opacity.value = reduceMotion ? 1 : withTiming(1, { duration: 140 });
          }
        }),
    [enabled, edgeSafe, onSwipeLeft, onSwipeRight, reduceMotion, screenWidth, startedInEdge, didTrigger, translateX, opacity],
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
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  useLayoutEffect(() => {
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
    offset.value = direction === 'next' ? 26 : -26;
    scale.value = 0.992;
    opacity.value = 0.55;
    offset.value = withSpring(0, motion.navSpring);
    scale.value = withSpring(1, motion.navSpring);
    opacity.value = withTiming(1, { duration: 200, easing: easeOut });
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
