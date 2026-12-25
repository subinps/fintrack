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
import { LinearGradient } from 'expo-linear-gradient';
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
    scale.value = 0.94;
    opacity.value = 0;
    scale.value = withSpring(1, motion.dialogSpring);
    opacity.value = withTiming(1, { duration: 150, easing: EASE_OUT });
  }, [visible, reduceMotion, scale, opacity]);

  const cardAnimStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  const hasDanger = actions.some((a) => a.variant === 'danger');
  const accent = iconColor ?? (hasDanger ? colors.expense : colors.primary);
  const twoUp = actions.length === 2 && actions.every((a) => a.label.length <= 16);

  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={onClose} statusBarTranslucent>
      <Animated.View
        entering={reduceMotion ? undefined : FadeIn.duration(160).easing(EASE_OUT_FN)}
        style={[styles.scrim, { backgroundColor: dark ? 'rgba(0,0,0,0.74)' : 'rgba(15,23,42,0.52)' }]}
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
                backgroundColor: dark ? colors.popover : colors.card,
                borderColor: alpha(colors.borderStrong, dark ? 0.95 : 0.85),
                ...shadow(2),
              },
              cardAnimStyle,
            ]}
          >
            <LinearGradient
              colors={[alpha(accent, dark ? 0.14 : 0.08), 'transparent']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0.7 }}
              pointerEvents="none"
              style={styles.headerGlow}
            />
            <View style={[styles.topAccent, { backgroundColor: accent }]} />

            <ScrollView
              style={styles.bodyScroll}
              contentContainerStyle={styles.bodyContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {icon ? (
                <View
                  style={[
                    styles.icon,
                    {
                      backgroundColor: alpha(accent, dark ? 0.18 : 0.12),
                      borderColor: alpha(accent, dark ? 0.36 : 0.28),
                    },
                  ]}
                >
                  <Ionicons name={icon} size={23} color={accent} />
                </View>
              ) : null}
              <Text variant="h3" style={{ letterSpacing: -0.25 }}>
                {title}
              </Text>
              {message ? (
                <Text variant="body" tone="muted" style={{ lineHeight: 21 }}>
                  {message}
                </Text>
              ) : null}
              {children}
            </ScrollView>

            <View
              style={[
                styles.actionsBar,
                twoUp && styles.actionsRow,
                {
                  borderTopColor: alpha(colors.borderStrong, dark ? 0.6 : 0.45),
                  backgroundColor: dark ? alpha(colors.surface, 0.55) : alpha(colors.surface, 0.75),
                },
              ]}
            >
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
                  fullWidth={!twoUp}
                  style={twoUp ? styles.actionFlex : undefined}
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
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.lg },
  keyboardWrap: { width: '100%', alignItems: 'center', justifyContent: 'center' },
  bodyScroll: { maxHeight: 420, flexGrow: 0 },
  bodyContent: {
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    paddingBottom: space.lg,
    gap: space.sm + 2,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderRadius: radius.xl,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
  },
  headerGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 110,
  },
  topAccent: {
    height: 3,
    width: '100%',
    opacity: 0.9,
  },
  icon: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xxs,
  },
  actionsBar: {
    flexDirection: 'column',
    gap: space.sm,
    paddingHorizontal: space.xl,
    paddingVertical: space.md + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionFlex: {
    flex: 1,
  },
});
