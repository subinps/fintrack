import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { Button } from './Button';
import { radius, space } from './tokens';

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
  const { colors, shadow } = useTheme();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View entering={FadeIn.duration(160)} style={[styles.scrim, { backgroundColor: 'rgba(0,0,0,0.6)' }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Dismiss" />
        <Animated.View
          entering={ZoomIn.duration(180)}
          style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, ...shadow(2) }]}
        >
          {icon ? (
            <View style={[styles.icon, { backgroundColor: iconColor ? `${iconColor}22` : colors.surfaceStrong }]}>
              <Ionicons name={icon} size={22} color={iconColor ?? colors.primary} />
            </View>
          ) : null}
          <View style={{ gap: space.sm }}>
            <Text variant="h3">{title}</Text>
            {message ? (
              <Text variant="body" tone="muted">
                {message}
              </Text>
            ) : null}
            {children}
          </View>
          <View style={styles.actions}>
            {actions.map((action) => (
              <Button
                key={action.label}
                label={action.label}
                variant={action.variant ?? 'tonal'}
                onPress={action.onPress}
                loading={action.loading}
                fullWidth
                haptic={false}
              />
            ))}
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: radius.xl,
    borderWidth: 1,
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
