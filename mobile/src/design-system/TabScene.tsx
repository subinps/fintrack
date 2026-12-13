import React, { createContext, useContext, useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { motion } from './tokens';

const TabFocusContext = createContext<boolean>(true);
const InsideTabContext = createContext<boolean>(false);

const EASE_OUT = Easing.bezier(...motion.easeOut);

export function useIsInsideTab(): boolean {
  return useContext(InsideTabContext);
}

export function TabFocusProvider({ focused, children }: { focused: boolean; children: React.ReactNode }) {
  return (
    <InsideTabContext.Provider value>
      <TabFocusContext.Provider value={focused}>{children}</TabFocusContext.Provider>
    </InsideTabContext.Provider>
  );
}

/**
 * Marks a tab page's accessibility visibility inside the native tab navigator
 * and runs a lightweight GPU entrance when switching back into focus.
 */
export function TabScene({ children }: { children: React.ReactNode }) {
  const ctxFocused = useContext(TabFocusContext);
  const navigation = useContext(NavigationContext);
  const { reduceMotion } = useTheme();
  const focused = navigation ? navigation.isFocused() : ctxFocused;

  const hasMountedFocusedRef = useRef(false);
  const prevFocusedRef = useRef(focused);

  const opacity = useSharedValue(1);
  const translateY = useSharedValue(0);
  const scale = useSharedValue(1);

  useEffect(() => {
    const wasFocused = prevFocusedRef.current;
    prevFocusedRef.current = focused;

    if (reduceMotion) {
      cancelAnimation(opacity);
      cancelAnimation(translateY);
      cancelAnimation(scale);
      opacity.value = 1;
      translateY.value = 0;
      scale.value = 1;
      return;
    }

    if (focused && (!wasFocused || !hasMountedFocusedRef.current)) {
      const isInitial = !hasMountedFocusedRef.current;
      hasMountedFocusedRef.current = true;
      if (isInitial) return;

      cancelAnimation(opacity);
      cancelAnimation(translateY);
      cancelAnimation(scale);
      opacity.value = 0.84;
      translateY.value = 6;
      scale.value = 0.992;
      opacity.value = withTiming(1, { duration: 190, easing: EASE_OUT });
      translateY.value = withSpring(0, motion.navSpring);
      scale.value = withSpring(1, motion.navSpring);
    }
  }, [focused, reduceMotion, opacity, translateY, scale]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));

  return (
    <InsideTabContext.Provider value>
      <Animated.View
        style={[styles.root, animStyle]}
        accessibilityElementsHidden={!focused}
        importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}
      >
        {children}
      </Animated.View>
    </InsideTabContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
