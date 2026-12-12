import React, { useEffect, useMemo } from 'react';
import { Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Text, useTheme } from '../design-system';
import { motion, radius, space } from '../design-system/tokens';
import { selectionHaptic } from '../lib/haptics';

const EASE_OUT = Easing.bezier(...motion.easeOut);
const LIGHT_FG = '#FFFFFF';
const ACTION_SURFACE = 'rgba(255,255,255,0.16)';
const ACTION_SURFACE_PRESSED = 'rgba(255,255,255,0.28)';

export interface ReceiptPreviewModalProps {
  visible: boolean;
  uri: string | null;
  title?: string;
  onShare?: () => void;
  onClose: () => void;
}

/**
 * Full-screen receipt lightbox shared across Receipts, Transaction attachments, and Split groups.
 * Uses safe-area insets and light-on-scrim controls so actions stay legible in both Light and Dark themes.
 */
export function ReceiptPreviewModal({
  visible,
  uri,
  title,
  onShare,
  onClose,
}: ReceiptPreviewModalProps) {
  const { reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const scale = useSharedValue(reduceMotion ? 1 : 0.96);
  const opacity = useSharedValue(reduceMotion ? 1 : 0);
  const zoom = useSharedValue(1);
  const savedZoom = useSharedValue(1);
  const panX = useSharedValue(0);
  const panY = useSharedValue(0);
  const savedPanX = useSharedValue(0);
  const savedPanY = useSharedValue(0);

  useEffect(() => {
    if (!visible) return;
    zoom.value = 1;
    savedZoom.value = 1;
    panX.value = 0;
    panY.value = 0;
    savedPanX.value = 0;
    savedPanY.value = 0;
    if (reduceMotion) {
      scale.value = 1;
      opacity.value = 1;
      return;
    }
    scale.value = 0.96;
    opacity.value = 0;
    scale.value = withTiming(1, { duration: 200, easing: EASE_OUT });
    opacity.value = withTiming(1, { duration: 160, easing: EASE_OUT });
  }, [visible, reduceMotion, scale, opacity, zoom, savedZoom, panX, panY, savedPanX, savedPanY]);

  const triggerHaptic = () => {
    void selectionHaptic();
  };

  const zoomGesture = useMemo(() => {
    const pinch = Gesture.Pinch()
      .onUpdate((event) => {
        'worklet';
        zoom.value = Math.max(1, Math.min(4, savedZoom.value * event.scale));
      })
      .onEnd(() => {
        'worklet';
        if (zoom.value <= 1.05) {
          zoom.value = reduceMotion ? 1 : withSpring(1, motion.pressSpring);
          savedZoom.value = 1;
          panX.value = reduceMotion ? 0 : withSpring(0, motion.pressSpring);
          panY.value = reduceMotion ? 0 : withSpring(0, motion.pressSpring);
          savedPanX.value = 0;
          savedPanY.value = 0;
        } else {
          savedZoom.value = zoom.value;
        }
      });

    const pan = Gesture.Pan()
      .minPointers(1)
      .maxPointers(2)
      .onUpdate((event) => {
        'worklet';
        if (zoom.value <= 1.02) return;
        panX.value = savedPanX.value + event.translationX;
        panY.value = savedPanY.value + event.translationY;
      })
      .onEnd(() => {
        'worklet';
        if (zoom.value <= 1.02) {
          panX.value = 0;
          panY.value = 0;
          savedPanX.value = 0;
          savedPanY.value = 0;
        } else {
          savedPanX.value = panX.value;
          savedPanY.value = panY.value;
        }
      });

    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .onEnd((_event, success) => {
        'worklet';
        if (!success) return;
        runOnJS(triggerHaptic)();
        const next = zoom.value > 1.25 ? 1 : 2.25;
        zoom.value = reduceMotion ? next : withSpring(next, motion.pressSpring);
        savedZoom.value = next;
        if (next === 1) {
          panX.value = reduceMotion ? 0 : withSpring(0, motion.pressSpring);
          panY.value = reduceMotion ? 0 : withSpring(0, motion.pressSpring);
          savedPanX.value = 0;
          savedPanY.value = 0;
        }
      });

    return Gesture.Simultaneous(doubleTap, Gesture.Simultaneous(pinch, pan));
  }, [reduceMotion, zoom, savedZoom, panX, panY, savedPanX, savedPanY]);

  const imageAnim = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [
      { translateX: panX.value },
      { translateY: panY.value },
      { scale: scale.value * zoom.value },
    ],
  }));

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType={reduceMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.flex}>
        <View
          accessibilityViewIsModal
          style={[
            styles.backdrop,
            {
              paddingTop: Math.max(insets.top, space.md) + space.xs,
              paddingBottom: Math.max(insets.bottom, space.xl),
            },
          ]}
        >
        <View style={styles.header}>
          <Text variant="label" color={LIGHT_FG} numberOfLines={1} style={styles.title}>
            {title ?? 'Receipt preview'}
          </Text>
          {onShare ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share receipt"
              unstable_pressDelay={0}
              pressRetentionOffset={8}
              onPress={() => {
                void selectionHaptic();
                onShare();
              }}
              style={({ pressed }) => [
                styles.actionBtn,
                { backgroundColor: pressed ? ACTION_SURFACE_PRESSED : ACTION_SURFACE },
              ]}
            >
              <Ionicons name="share-outline" size={16} color={LIGHT_FG} />
              <Text variant="label" color={LIGHT_FG}>
                Share
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close preview"
            unstable_pressDelay={0}
            pressRetentionOffset={8}
            hitSlop={6}
            onPress={() => {
              void selectionHaptic();
              onClose();
            }}
            style={({ pressed }) => [
              styles.closeBtn,
              { backgroundColor: pressed ? ACTION_SURFACE_PRESSED : ACTION_SURFACE },
            ]}
          >
            <Ionicons name="close" size={20} color={LIGHT_FG} />
          </Pressable>
        </View>
        {uri ? (
          <GestureDetector gesture={zoomGesture}>
            <Animated.View style={[styles.imageWrap, imageAnim]}>
              <Image source={{ uri }} style={styles.image} resizeMode="contain" />
            </Animated.View>
          </GestureDetector>
        ) : null}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    paddingHorizontal: space.md,
    gap: space.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  title: {
    flex: 1,
    minWidth: 0,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    minHeight: 40,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderCurve: 'continuous',
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageWrap: {
    flex: 1,
  },
  image: {
    flex: 1,
    width: '100%',
  },
});
