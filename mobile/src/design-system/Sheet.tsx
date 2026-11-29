import React, { useCallback, useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { motion, radius, space } from './tokens';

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
 * Material-3 style bottom sheet. Rendered through RN `Modal` so it works the same on iOS, Android
 * and the web export, with a spring-in panel and a scrim that fades.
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
  const progress = useSharedValue(0);
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) setMounted(true);
  }, [visible]);

  useEffect(() => {
    if (visible) {
      progress.value = reduceMotion
        ? withTiming(1, { duration: motion.quick })
        : withSpring(1, motion.softSpring);
    } else {
      progress.value = withTiming(0, { duration: motion.quick });
      const timer = setTimeout(() => setMounted(false), reduceMotion ? motion.quick : motion.base);
      return () => clearTimeout(timer);
    }
  }, [visible, progress, reduceMotion]);

  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * 320 }],
    opacity: progress.value,
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.value * 0.6 }));

  const close = useCallback(() => onClose(), [onClose]);

  if (!mounted) return null;

  const content = (
    <View style={{ gap: space.lg }}>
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

  return (
    <Modal visible transparent animationType="none" onRequestClose={close} statusBarTranslucent>
      <View style={styles.root} testID={testID}>
        <Pressable
          accessibilityLabel="Close"
          accessibilityRole="button"
          onPress={close}
          style={StyleSheet.absoluteFill}
        >
          <Animated.View
            style={[StyleSheet.absoluteFill, { backgroundColor: '#000000' }, scrimStyle]}
          />
        </Pressable>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboard}
          pointerEvents="box-none"
        >
          <Animated.View
            style={[
              styles.panel,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                maxHeight: '92%',
                height,
                paddingBottom: Math.max(insets.bottom, space.lg),
              },
              panelStyle,
              style,
            ]}
          >
            <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
            {scroll ? (
              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.body}
              >
                {content}
              </ScrollView>
            ) : (
              <View style={[styles.body, { flex: 1 }]}>{content}</View>
            )}
            {footer ? <View style={[styles.footer, { borderTopColor: colors.border }]}>{footer}</View> : null}
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  keyboard: { flex: 1, justifyContent: 'flex-end' },
  panel: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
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
  body: { paddingHorizontal: space.xl, paddingBottom: space.lg },
  footer: { paddingHorizontal: space.xl, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
});
