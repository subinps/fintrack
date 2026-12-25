import React, { useEffect } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Text, useTheme } from '../design-system';
import { alpha, motion, radius, space } from '../design-system/tokens';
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
 * Elevated themed alert dialog with crisp borders, semantic top accent, ringed icon medallion,
 * and modern rounded buttons. Never gates card opacity behind an animation value (B2 invariant).
 */
export default function CustomAlert({ visible, title, message, buttons, onClose }: CustomAlertProps) {
  const { colors, dark, shadow, reduceMotion } = useTheme();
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
  const isError =
    lower.includes('error') ||
    lower.includes('delete') ||
    lower.includes('fail') ||
    lower.includes('remove') ||
    actions.some((b) => b.style === 'destructive');
  const isSuccess = !isError && (lower.includes('success') || lower.includes('saved') || lower.includes('sent'));
  const tone = isError ? colors.expense : isSuccess ? colors.income : colors.primary;
  const icon = isError ? 'alert-circle' : isSuccess ? 'checkmark-circle' : 'information-circle';
  const hasRichText = message.includes('\n') || message.includes('•');
  const stackActions = actions.length > 2 || actions.some((b) => b.text.length > 15);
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
        style={[
          StyleSheet.absoluteFillObject,
          { backgroundColor: dark ? 'rgba(0,0,0,0.74)' : 'rgba(15,23,42,0.52)' },
        ]}
      />
      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.card,
          {
            backgroundColor: dark ? colors.popover : colors.card,
            borderColor: alpha(colors.borderStrong, dark ? 0.95 : 0.85),
            ...shadow(2),
          },
          cardAnim,
        ]}
      >
        <LinearGradient
          colors={[alpha(tone, dark ? 0.14 : 0.08), 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.7 }}
          pointerEvents="none"
          style={styles.headerGlow}
        />
        <View style={[styles.topAccent, { backgroundColor: tone }]} />

        <ScrollView
          style={styles.bodyScroll}
          contentContainerStyle={[styles.body, hasRichText && styles.bodyLeft]}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View
            style={[
              styles.icon,
              {
                backgroundColor: alpha(tone, dark ? 0.18 : 0.12),
                borderColor: alpha(tone, dark ? 0.36 : 0.28),
                alignSelf: hasRichText ? 'flex-start' : 'center',
              },
            ]}
          >
            <Ionicons name={icon} size={26} color={tone} />
          </View>
          <Text variant="h3" style={{ textAlign: hasRichText ? 'left' : 'center', alignSelf: 'stretch' }}>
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
                      <View style={[styles.bulletDot, { backgroundColor: tone }]} />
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
            <Text variant="body" tone="muted" style={{ textAlign: 'center', lineHeight: 21 }}>
              {message}
            </Text>
          )}
        </ScrollView>

        <View
          style={[
            styles.actionsBar,
            stackActions && styles.actionsStacked,
            {
              borderTopColor: alpha(colors.borderStrong, dark ? 0.55 : 0.45),
              backgroundColor: dark ? alpha(colors.surface, 0.55) : alpha(colors.surface, 0.78),
            },
          ]}
        >
          {(stackActions ? [...actions].reverse() : actions).map((button, index) => {
            const isCancel = button.style === 'cancel';
            const isDestructive = button.style === 'destructive';
            const bg = isDestructive
              ? colors.expense
              : isCancel
                ? dark
                  ? colors.surfaceStrong
                  : colors.card
                : colors.primarySolid;
            const fg = isDestructive
              ? colors.onExpense
              : isCancel
                ? colors.foreground
                : colors.onPrimary;
            const border = isDestructive
              ? alpha(colors.expense, 0.9)
              : isCancel
                ? alpha(colors.borderStrong, 0.95)
                : alpha(colors.primarySolid, 0.9);
            return (
              <Pressable
                key={`${button.text}-${index}`}
                accessibilityRole="button"
                android_ripple={{ color: isCancel ? colors.borderStrong : 'rgba(255,255,255,0.22)' }}
                onPress={() => {
                  void selectionHaptic();
                  onClose();
                  button.onPress?.();
                }}
                style={({ pressed }) => [
                  styles.actionBtn,
                  stackActions ? styles.actionStacked : styles.actionFlex,
                  {
                    backgroundColor: bg,
                    borderColor: border,
                    opacity: pressed ? 0.86 : 1,
                  },
                ]}
              >
                <Text variant="label" weight="600" color={fg} numberOfLines={2} style={{ textAlign: 'center' }}>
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
  overlay: { zIndex: 99999, elevation: 99999, alignItems: 'center', justifyContent: 'center', padding: space.lg },
  card: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '85%',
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
  bodyScroll: { flexShrink: 1 },
  body: {
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    paddingBottom: space.lg,
    gap: space.sm,
    alignItems: 'center',
  },
  bodyLeft: { alignItems: 'stretch' },
  richMessage: { gap: 7, marginTop: 4 },
  richPara: { textAlign: 'left', lineHeight: 20 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, paddingRight: 4 },
  bulletDot: { width: 5, height: 5, borderRadius: 3, marginTop: 7 },
  bulletText: { flex: 1, textAlign: 'left', lineHeight: 19 },
  icon: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  actionsBar: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionsStacked: { flexDirection: 'column' },
  actionBtn: {
    minHeight: 52,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    paddingVertical: space.xs + 2,
  },
  actionFlex: { flex: 1 },
  actionStacked: { width: '100%' },
});
