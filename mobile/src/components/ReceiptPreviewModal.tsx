import React, { useEffect } from 'react';
import { Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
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

  useEffect(() => {
    if (!visible) return;
    if (reduceMotion) {
      scale.value = 1;
      opacity.value = 1;
      return;
    }
    scale.value = 0.96;
    opacity.value = 0;
    scale.value = withTiming(1, { duration: 200, easing: EASE_OUT });
    opacity.value = withTiming(1, { duration: 160, easing: EASE_OUT });
  }, [visible, reduceMotion, scale, opacity]);

  const imageAnim = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType={reduceMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
    >
      <View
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
          <Animated.View style={[styles.imageWrap, imageAnim]}>
            <Image source={{ uri }} style={styles.image} resizeMode="contain" />
          </Animated.View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
