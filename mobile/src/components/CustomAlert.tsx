import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Text, useTheme } from '../design-system';
import { radius, space } from '../design-system/tokens';
import { selectionHaptic } from '../lib/haptics';

type AlertButton = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
};

type CustomAlertProps = {
  visible: boolean;
  title: string;
  message: string;
  buttons?: AlertButton[];
  onClose: () => void;
};

/**
 * The app's alert, on the design tokens: one card, an icon that matches the intent, and a button
 * row. Previously it used NativeWind classes whose colours never resolved, so the title and body
 * rendered invisible on the dark theme.
 */
export default function CustomAlert({ visible, title, message, buttons, onClose }: CustomAlertProps) {
  const { colors } = useTheme();
  if (!visible) return null;

  const lower = title.toLowerCase();
  const isError = lower.includes('error') || lower.includes('delete') || lower.includes('fail');
  const isSuccess = lower.includes('success') || lower.includes('saved') || lower.includes('sent');
  const tone = isError ? colors.expense : isSuccess ? colors.income : colors.primary;
  const icon = isError ? 'alert-circle' : isSuccess ? 'checkmark-circle' : 'information-circle';
  const actions = buttons && buttons.length > 0 ? buttons : [{ text: 'OK', onPress: onClose }];

  return (
    <Animated.View
      entering={FadeIn.duration(120)}
      exiting={FadeOut.duration(120)}
      style={[StyleSheet.absoluteFillObject, styles.overlay]}
    >
      <View style={[StyleSheet.absoluteFillObject, { backgroundColor: 'rgba(0,0,0,0.66)' }]} />
      <View
        accessibilityViewIsModal
        style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <View style={styles.body}>
          <View style={[styles.icon, { backgroundColor: `${tone}22` }]}>
            <Ionicons name={icon} size={28} color={tone} />
          </View>
          <Text variant="h3" style={{ textAlign: 'center' }}>
            {title}
          </Text>
          <Text variant="body" tone="muted" style={{ textAlign: 'center' }}>
            {message}
          </Text>
        </View>
        <View style={[styles.actions, { borderTopColor: colors.border }]}>
          {actions.map((button, index) => {
            const color =
              button.style === 'destructive'
                ? colors.expense
                : button.style === 'cancel'
                  ? colors.mutedForeground
                  : colors.primaryStrong;
            return (
              <Pressable
                key={`${button.text}-${index}`}
                accessibilityRole="button"
                android_ripple={{ color: colors.borderStrong }}
                onPress={() => {
                  void selectionHaptic();
                  onClose();
                  button.onPress?.();
                }}
                style={({ pressed }) => [
                  styles.action,
                  index > 0 && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
                  pressed && { backgroundColor: colors.surfaceStrong },
                ]}
              >
                <Text variant="label" color={color}>
                  {button.text}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: { zIndex: 99999, elevation: 99999, alignItems: 'center', justifyContent: 'center' },
  card: {
    width: '86%',
    maxWidth: 360,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  body: { paddingHorizontal: space.xl, paddingTop: space.xl, paddingBottom: space.lg, gap: space.sm, alignItems: 'center' },
  icon: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  actions: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  action: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
});
