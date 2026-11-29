import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { hit, motion, radius, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

export interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Selected fill. Defaults to the primary tonal wash. */
  tone?: string;
  toneText?: string;
  disabled?: boolean;
  compact?: boolean;
  trailing?: string;
  accessibilityLabel?: string;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Chip({
  label,
  selected = false,
  onPress,
  icon,
  tone,
  toneText,
  disabled,
  compact,
  trailing,
  accessibilityLabel,
}: ChipProps) {
  const { colors } = useTheme();
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const bg = selected ? tone ?? colors.primarySoft : 'transparent';
  const border = selected ? tone ?? colors.primary : colors.border;
  const fg = selected ? toneText ?? (tone ? '#FFFFFF' : colors.primaryStrong) : colors.mutedForeground;

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled: !!disabled }}
      disabled={disabled}
      onPressIn={() => {
        scale.value = withTiming(0.95, { duration: motion.quick });
      }}
      onPressOut={() => {
        scale.value = withSpring(1, motion.spring);
      }}
      onPress={() => {
        void selectionHaptic();
        onPress?.();
      }}
      style={[
        styles.chip,
        {
          backgroundColor: bg,
          borderColor: border,
          minHeight: compact ? 34 : hit.min,
          paddingHorizontal: compact ? space.md : space.lg,
          opacity: disabled ? 0.45 : 1,
        },
        animatedStyle,
      ]}
    >
      {icon ? <Ionicons name={icon} size={15} color={fg} /> : null}
      <Text variant={compact ? 'caption' : 'label'} color={fg} numberOfLines={1}>
        {label}
      </Text>
      {trailing ? (
        <View style={[styles.trailing, { backgroundColor: selected ? fg : colors.muted }]}>
          <Text variant="caption" color={selected ? bg : colors.mutedForeground} style={styles.trailingText}>
            {trailing}
          </Text>
        </View>
      ) : null}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  trailing: {
    minWidth: 20,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radius.pill,
    alignItems: 'center',
  },
  trailingText: { fontSize: 10.5, lineHeight: 14 },
});
