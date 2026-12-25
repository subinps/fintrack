import React, { useEffect } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { Button } from './Button';
import { alpha, motion, radius, space } from './tokens';
import { ImpactFeedbackStyle, impactHaptic } from '../lib/haptics';

const EASE_OUT = Easing.bezier(...motion.easeOut);
const EASE_OUT_FN = Easing.out(Easing.cubic);

export interface DialogAction {
  label: string;
  onPress: () => void;
  variant?: 'filled' | 'tonal' | 'outline' | 'ghost' | 'danger';
  loading?: boolean;
}

export interface DialogProps {
  visible: boolean;
  title: string;
  message?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  iconColor?: string;
  onClose: () => void;
  actions: DialogAction[];
  /** Optional content between message and actions (inputs, chips). */
  children?: React.ReactNode;
}

export function Dialog({
  visible,
  title,
  message,
  icon,
  iconColor,
  onClose,
  actions,
  children,
}: DialogProps) {
  const { colors, dark, shadow, reduceMotion } = useTheme();
  const scale = useSharedValue(reduceMotion ? 1 : 0.95);
  const opacity = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (!visible) return;
    if (reduceMotion) {
      scale.value = 1;
      opacity.value = 1;
      return;
    }
    scale.value = 0.93;
    opacity.value = 0;
    scale.value = withSpring(1, motion.dialogSpring);
    opacity.value = withTiming(1, { duration: 150, easing: EASE_OUT });
  }, [visible, reduceMotion, scale, opacity]);

  const cardAnimStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={onClose} statusBarTranslucent>
      <Animated.View
        entering={reduceMotion ? undefined : FadeIn.duration(160).easing(EASE_OUT_FN)}
        style={[styles.scrim, { backgroundColor: 'rgba(0,0,0,0.58)' }]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Dismiss" />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboardWrap}
        >
        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: alpha(colors.foreground, dark ? 0.1 : 0.06),
              borderWidth: StyleSheet.hairlineWidth,
              ...shadow(2),
            },
            cardAnimStyle,
          ]}
        >
          {icon ? (
            <View style={[styles.icon, { backgroundColor: iconColor ? `${iconColor}22` : colors.surfaceStrong }]}>
              <Ionicons name={icon} size={22} color={iconColor ?? colors.primary} />
            </View>
          ) : null}
          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={{ gap: space.sm }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text variant="h3">{title}</Text>
            {message ? (
              <Text variant="body" tone="muted">
                {message}
              </Text>
            ) : null}
            {children}
          </ScrollView>
          <View style={styles.actions}>
            {actions.map((action) => (
              <Button
                key={action.label}
                label={action.label}
                variant={action.variant ?? 'tonal'}
                onPress={() => {
                  if (action.variant === 'danger') {
                    void impactHaptic(ImpactFeedbackStyle.Medium);
                  }
                  action.onPress();
                }}
                loading={action.loading}
                fullWidth
              />
            ))}
          </View>
        </Animated.View>
        </KeyboardAvoidingView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  keyboardWrap: { width: '100%', alignItems: 'center', justifyContent: 'center' },
  bodyScroll: { maxHeight: 420, flexGrow: 0 },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: radius.xl,
    borderCurve: 'continuous',
    padding: space.xl,
    gap: space.lg,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'column', gap: space.sm },
});
