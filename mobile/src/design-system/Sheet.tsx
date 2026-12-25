import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { KeyboardScrollProvider, useKeyboardMetrics, useKeyboardScrollHost } from './KeyboardScrollContext';
import { Portal } from './Portal';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { motion, radius, scrim, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
  /** Sticky footer for the confirming action. */
  footer?: React.ReactNode;
  height?: number | `${number}%`;
  scroll?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Material-3 style bottom sheet rendered into the root window PortalHost so Android Fabric
 * ScrollView / horizontal Chip / Pressable taps never hit native <Modal> DialogRootViewGroup
 * post-scroll touch-drop bugs.
 */
export function Sheet({
  visible,
  onClose,
  title,
  description,
  children,
  footer,
  height,
  scroll = true,
  style,
  testID,
}: SheetProps) {
  const { colors, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const statusBarCappedMaxHeight = Math.max(240, windowHeight - insets.top - space.lg);
  const [mounted, setMounted] = useState(visible);
  const activeForKeyboard = mounted && visible;
  const { keyboardTopY } = useKeyboardMetrics(activeForKeyboard);
  const keyboardContainerRef = useRef<View>(null);
  const [androidKeyboardLift, setAndroidKeyboardLift] = useState(0);
  const [androidMaxHeight, setAndroidMaxHeight] = useState<number | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const { viewportRef, extraPaddingBottom, onScrollTrack, contextValue } = useKeyboardScrollHost({
    scrollRef,
    enabled: scroll && activeForKeyboard,
  });

  const translateY = useSharedValue(reduceMotion ? 0 : 340);
  const panelScale = useSharedValue(reduceMotion ? 1 : 0.965);
  const scrimOpacity = useSharedValue(visible ? 0.58 : 0);
  const dismissDetentHit = useSharedValue(false);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    if (!visible || keyboardTopY === null) {
      setAndroidKeyboardLift((prev) => (prev === 0 ? prev : 0));
      setAndroidMaxHeight((prev) => (prev === null ? prev : null));
      return;
    }
    const frame = requestAnimationFrame(() => {
      keyboardContainerRef.current?.measureInWindow((_x, y, _w, h) => {
        if (!h) return;
        const overlap = Math.round(Math.max(0, y + h - keyboardTopY));
        const available = Math.round(Math.max(220, keyboardTopY - Math.max(y, insets.top) - space.sm));
        setAndroidKeyboardLift((prev) => (prev === overlap ? prev : overlap));
        setAndroidMaxHeight((prev) => (prev === available ? prev : available));
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, keyboardTopY, insets.top]);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      return;
    }
    setAndroidKeyboardLift((prev) => (prev === 0 ? prev : 0));
    setAndroidMaxHeight((prev) => (prev === null ? prev : null));
    if (!mounted) return;
    const dur = reduceMotion ? 0 : 160;
    const easeOut = Easing.bezier(...motion.easeOut);
    translateY.value = withTiming(360, { duration: dur, easing: easeOut });
    panelScale.value = withTiming(0.96, { duration: dur, easing: easeOut });
    scrimOpacity.value = withTiming(0, { duration: dur, easing: easeOut });
    const timer = setTimeout(() => setMounted(false), Math.max(dur, 16));
    return () => clearTimeout(timer);
  }, [visible, mounted, reduceMotion, translateY, panelScale, scrimOpacity]);

  useEffect(() => {
    if (!mounted || !visible) return;
    dismissDetentHit.value = false;
    if (reduceMotion) {
      translateY.value = 0;
      panelScale.value = 1;
      scrimOpacity.value = 0.55;
    } else {
      const easeOut = Easing.bezier(...motion.easeOut);
      translateY.value = 320;
      panelScale.value = 0.96;
      scrimOpacity.value = 0;
      translateY.value = withSpring(0, motion.sheetSpring);
      panelScale.value = withSpring(1, motion.sheetSpring);
      scrimOpacity.value = withTiming(0.55, { duration: 200, easing: easeOut });
    }
  }, [mounted, visible, reduceMotion, translateY, panelScale, scrimOpacity]);

  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }, { scale: panelScale.value }],
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrimOpacity.value }));

  const close = useCallback(() => onClose(), [onClose]);
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!visible || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  const triggerDetentHaptic = useCallback(() => {
    void selectionHaptic();
  }, []);

  const triggerClose = useCallback(() => {
    closeRef.current();
  }, []);

  const dragPan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(visible)
        .activeOffsetY([-6, 6])
        .failOffsetX([-16, 16])
        .onStart(() => {
          'worklet';
          dismissDetentHit.value = false;
        })
        .onUpdate((event) => {
          'worklet';
          const dy = event.translationY;
          if (dy < 0) {
            translateY.value = Math.max(-18, dy * 0.12);
            scrimOpacity.value = 0.58;
            return;
          }
          translateY.value = dy;
          scrimOpacity.value = Math.max(0.08, 0.58 * (1 - dy / 360));
          const pastThreshold = dy > 96;
          if (pastThreshold && !dismissDetentHit.value) {
            dismissDetentHit.value = true;
            runOnJS(triggerDetentHaptic)();
          } else if (!pastThreshold && dismissDetentHit.value) {
            dismissDetentHit.value = false;
          }
        })
        .onEnd((event) => {
          'worklet';
          if (event.translationY > 96 || event.velocityY > 820) {
            if (reduceMotion) {
              runOnJS(triggerClose)();
              return;
            }
            const easeOut = Easing.bezier(...motion.easeOut);
            scrimOpacity.value = withTiming(0, { duration: 165, easing: easeOut });
            translateY.value = withTiming(380, { duration: 170, easing: easeOut }, () => {
              runOnJS(triggerClose)();
            });
          } else if (reduceMotion) {
            // snap back instantly instead of springing.
            translateY.value = 0;
            scrimOpacity.value = 0.58;
          } else {
            translateY.value = withSpring(0, motion.sheetSpring);
            scrimOpacity.value = withTiming(0.58, { duration: 160 });
          }
        })
        .onFinalize((_event, success) => {
          'worklet';
          if (!success && translateY.value !== 0) {
            if (reduceMotion) {
              translateY.value = 0;
              scrimOpacity.value = 0.58;
            } else {
              translateY.value = withSpring(0, motion.sheetSpring);
              scrimOpacity.value = withTiming(0.58, { duration: 160 });
            }
          }
        }),
    [visible, reduceMotion, translateY, scrimOpacity, dismissDetentHit, triggerDetentHaptic, triggerClose],
  );

  if (!mounted) return null;

  const hasFixedHeight = height !== undefined;

  const content = (
    <View style={[{ gap: space.lg }, hasFixedHeight && !scroll ? styles.fill : null]}>
      {title ? (
        <View style={{ gap: space.xs }}>
          <Text variant="h2">{title}</Text>
          {description ? (
            <Text variant="body" tone="muted">
              {description}
            </Text>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );

  const androidKeyboardOpen = Platform.OS === 'android' && keyboardTopY !== null;

  const panel = (
    <Animated.View
      accessibilityViewIsModal={visible}
      style={[
        styles.panel,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          maxHeight:
            Platform.OS === 'android' && androidMaxHeight !== null
              ? Math.min(androidMaxHeight, statusBarCappedMaxHeight)
              : statusBarCappedMaxHeight,
          height,
          paddingBottom:
            androidKeyboardOpen ? space.lg : Math.max(insets.bottom, space.lg),
        },
        panelStyle,
        style,
      ]}
    >
      <GestureDetector gesture={dragPan}>
        <View
          style={styles.dragZone}
          accessibilityRole="adjustable"
          accessibilityLabel="Drag down to close"
        >
          <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
        </View>
      </GestureDetector>
      {scroll ? (
        <View ref={viewportRef} collapsable={false} style={{ flexShrink: 1 }}>
          <KeyboardScrollProvider value={contextValue}>
            <ScrollView
              ref={scrollRef}
              onScroll={onScrollTrack}
              scrollEventThrottle={16}
              keyboardShouldPersistTaps="always"
              removeClippedSubviews={false}
              overScrollMode="never"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[
                styles.body,
                extraPaddingBottom > 0 ? { paddingBottom: space.lg + extraPaddingBottom } : null,
              ]}
            >
              {content}
            </ScrollView>
          </KeyboardScrollProvider>
        </View>
      ) : (
        <View style={[styles.body, hasFixedHeight ? styles.fill : null]}>{content}</View>
      )}
      {footer ? <View style={[styles.footer, { borderTopColor: colors.border }]}>{footer}</View> : null}
    </Animated.View>
  );

  return (
    <Portal active={mounted}>
      <View style={styles.root} testID={testID} pointerEvents={visible ? 'auto' : 'none'}>
        <Pressable
          accessibilityLabel="Close"
          accessibilityRole="button"
          onPress={close}
          style={StyleSheet.absoluteFill}
        >
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: scrim }, scrimStyle]} />
        </Pressable>
        {Platform.OS === 'ios' ? (
          <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={0} style={styles.keyboard} pointerEvents="box-none">
            {panel}
          </KeyboardAvoidingView>
        ) : (
          <View
            ref={keyboardContainerRef}
            collapsable={false}
            style={[styles.keyboard, androidKeyboardLift > 0 ? { paddingBottom: androidKeyboardLift } : null]}
            pointerEvents="box-none"
          >
            {panel}
          </View>
        )}
      </View>
    </Portal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  keyboard: { flex: 1, justifyContent: 'flex-end' },
  fill: { flex: 1, minHeight: 0 },
  panel: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: space.sm,
    overflow: 'hidden',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: radius.pill,
    alignSelf: 'center',
    marginBottom: space.md,
    opacity: 0.8,
  },
  dragZone: { paddingTop: space.xs, paddingBottom: space.xs, marginTop: -space.xs, marginBottom: -space.xs },
  body: { paddingHorizontal: space.xl, paddingBottom: space.lg },
  footer: { paddingHorizontal: space.xl, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
});
