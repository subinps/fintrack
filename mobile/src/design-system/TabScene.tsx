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
import { buildSpatialTabSequence, consumeTabSlideDirection } from '../lib/tabNavigation';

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
 * Marks a tab page's accessibility visibility inside the tab navigator and runs a
 * crisp directional horizontal glide matching swipe/tap direction.
 */
export function TabScene({ routeName, children }: { routeName?: string; children: React.ReactNode }) {
  const ctxFocused = useContext(TabFocusContext);
  const navigation = useContext(NavigationContext);
  const { reduceMotion, screenWidth, tabLayout, enabledModules } = useTheme();
  const focused = navigation ? navigation.isFocused() : ctxFocused;
  const resolvedRoute =
    routeName ??
    (navigation && typeof (navigation as { getState?: () => { routes?: Array<{ name?: string }>; index?: number } }).getState === 'function'
      ? (() => {
          const st = (navigation as { getState: () => { routes?: Array<{ name?: string }>; index?: number } }).getState();
          return st?.routes?.[st.index ?? 0]?.name;
        })()
      : undefined);

  const hasMountedFocusedRef = useRef(false);
  const prevFocusedRef = useRef(focused);

  const opacity = useSharedValue(1);
  const translateX = useSharedValue(0);

  useEffect(() => {
    const wasFocused = prevFocusedRef.current;
    prevFocusedRef.current = focused;

    if (reduceMotion) {
      cancelAnimation(opacity);
      cancelAnimation(translateX);
      opacity.value = 1;
      translateX.value = 0;
      return;
    }

    if (focused && (!wasFocused || !hasMountedFocusedRef.current)) {
      const sequence = buildSpatialTabSequence(tabLayout, enabledModules);
      const dir = resolvedRoute ? consumeTabSlideDirection(resolvedRoute, sequence) : 'none';
      const isInitial = !hasMountedFocusedRef.current;
      hasMountedFocusedRef.current = true;
      if (isInitial && dir === 'none') return;

      cancelAnimation(opacity);
      cancelAnimation(translateX);

      const shift = Math.min(64, Math.max(32, screenWidth * 0.14));
      translateX.value = dir === 'next' ? shift : dir === 'prev' ? -shift : 0;
      opacity.value = dir === 'none' ? 0.92 : 0.72;
      opacity.value = withTiming(1, { duration: 155, easing: EASE_OUT });
      translateX.value = withSpring(0, motion.navSpring);
    }
  }, [focused, reduceMotion, resolvedRoute, screenWidth, tabLayout, enabledModules, opacity, translateX]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: translateX.value }],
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
