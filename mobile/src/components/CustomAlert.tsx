import React, { useEffect } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Text, useTheme } from '../design-system';
import { motion, radius, space } from '../design-system/tokens';
import { selectionHaptic } from '../lib/haptics';

const EASE_OUT = Easing.bezier(...motion.easeOut);
const EASE_OUT_FN = Easing.out(Easing.cubic);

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
  const { colors, reduceMotion } = useTheme();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!visible) return;
    if (reduceMotion) {
      scale.value = 1;
      return;
    }
    scale.value = 0.96;
    scale.value = withTiming(1, { duration: 150, easing: EASE_OUT });
  }, [visible, reduceMotion, scale]);

  const actions = buttons && buttons.length > 0 ? buttons : [{ text: 'OK', onPress: onClose }];
  const cancelAction = actions.find((b) => b.style === 'cancel');
  const canDismiss = actions.length === 1 || Boolean(cancelAction);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canDismiss) return true;
      onClose();
      cancelAction?.onPress?.();
      return true;
    });
    return () => sub.remove();
  }, [visible, canDismiss, onClose, cancelAction]);

  // Never gate card opacity behind an effect-driven shared value: if the
  // animation stalls on Android (e.g. 200% font layout pass), the scrim would
  // block the screen over an invisible dialog.
  const cardAnim = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  if (!visible) return null;

  const lower = title.toLowerCase();
  const isError = lower.includes('error') || lower.includes('delete') || lower.includes('fail');
  const isSuccess = lower.includes('success') || lower.includes('saved') || lower.includes('sent');
  const tone = isError ? colors.expense : isSuccess ? colors.income : colors.primary;
  const icon = isError ? 'alert-circle' : isSuccess ? 'checkmark-circle' : 'information-circle';
  const hasRichText = message.includes('\n') || message.includes('•');
  const stackActions = actions.length > 2 || actions.some((b) => b.text.length > 16);
  const messageLines = hasRichText ? message.split('\n') : [];

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.duration(140).easing(EASE_OUT_FN)}
      exiting={reduceMotion ? undefined : FadeOut.duration(120).easing(EASE_OUT_FN)}
      style={[StyleSheet.absoluteFillObject, styles.overlay]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss dialog"
        onPress={() => {
          if (!canDismiss) return;
          onClose();
          cancelAction?.onPress?.();
        }}
        style={[StyleSheet.absoluteFillObject, { backgroundColor: 'rgba(0,0,0,0.66)' }]}
      />
      <Animated.View
        accessibilityViewIsModal
        style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }, cardAnim]}
      >
        <ScrollView
          style={styles.bodyScroll}
          contentContainerStyle={[styles.body, hasRichText && styles.bodyLeft]}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={[styles.icon, { backgroundColor: `${tone}22`, alignSelf: 'center' }]}>
            <Ionicons name={icon} size={28} color={tone} />
          </View>
          <Text variant="h3" style={{ textAlign: 'center', alignSelf: 'stretch' }}>
            {title}
          </Text>
          {hasRichText ? (
            <View style={styles.richMessage}>
              {messageLines.map((rawLine, idx) => {
                const line = rawLine.trim();
                if (!line) return <View key={`gap-${idx}`} style={{ height: 4 }} />;
                if (line.startsWith('•') || line.startsWith('- ')) {
                  const content = line.replace(/^[•-]\s*/, '');
                  return (
                    <View key={`bullet-${idx}`} style={styles.bulletRow}>
                      <Text variant="body" color={tone} style={styles.bulletDot}>
                        •
                      </Text>
                      <Text variant="caption" tone="muted" style={styles.bulletText}>
                        {content}
                      </Text>
                    </View>
                  );
                }
                return (
                  <Text key={`para-${idx}`} variant="body" tone="muted" style={styles.richPara}>
                    {line}
                  </Text>
                );
              })}
            </View>
          ) : (
            <Text variant="body" tone="muted" style={{ textAlign: 'center' }}>
              {message}
            </Text>
          )}
        </ScrollView>
        <View style={[styles.actions, stackActions && styles.actionsStacked, { borderTopColor: colors.border }]}>
          {(stackActions ? [...actions].reverse() : actions).map((button, index) => {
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
                  stackActions && styles.actionStacked,
                  index > 0 &&
                    (stackActions
                      ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }
                      : { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border }),
                  pressed && { backgroundColor: colors.surfaceStrong },
                ]}
              >
                <Text variant="label" color={color} style={{ textAlign: 'center' }}>
                  {button.text}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: { zIndex: 99999, elevation: 99999, alignItems: 'center', justifyContent: 'center' },
  card: {
    width: '86%',
    maxWidth: 360,
    maxHeight: '85%',
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  bodyScroll: { flexShrink: 1 },
  body: { paddingHorizontal: space.xl, paddingTop: space.xl, paddingBottom: space.lg, gap: space.sm, alignItems: 'center' },
  bodyLeft: { alignItems: 'stretch' },
  richMessage: { gap: 6, marginTop: 2 },
  richPara: { textAlign: 'left', lineHeight: 20 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingRight: 4 },
  bulletDot: { lineHeight: 19, fontWeight: '700' },
  bulletText: { flex: 1, textAlign: 'left', lineHeight: 19 },
  icon: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  actions: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  actionsStacked: { flexDirection: 'column' },
  action: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  actionStacked: { flex: 0, width: '100%' },
});
