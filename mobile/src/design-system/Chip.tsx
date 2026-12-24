import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { alpha, radius, resolveSelectedIcon, space } from './tokens';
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
  /** Renders as a picker field (card fill, visible border) instead of a filter chip. */
  field?: boolean;
  trailing?: string;
  accessibilityLabel?: string;
}

/**
 * Material filter chip. Selection reads from the tonal fill, a 1dp accent border and a check mark
 * rather than a scale animation, so a row of twenty categories can re-render without jank.
 */
export const Chip = React.memo(function Chip({
  label,
  selected = false,
  onPress,
  icon,
  tone,
  toneText,
  disabled,
  compact,
  field,
  trailing,
  accessibilityLabel,
}: ChipProps) {
  const { colors, screenWidth, dark } = useTheme();
  const isCompactPhone = screenWidth < 360;

  const bg = field ? colors.card : selected ? tone ?? colors.primarySoft : colors.surfaceStrong;
  const border = field
    ? alpha(colors.foreground, dark ? 0.16 : 0.14)
    : selected
      ? tone ?? alpha(colors.primary, 0.5)
      : alpha(colors.foreground, dark ? 0.11 : 0.09);
  const fg = field
    ? colors.foreground
    : selected
      ? toneText ?? (tone ? colors.onPrimary : colors.primaryStrong)
      : colors.foreground;
  const check = selected && !icon && !field;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled: !!disabled }}
      disabled={disabled}
      hitSlop={compact ? { top: 8, bottom: 8, left: 6, right: 6 } : { top: 4, bottom: 4, left: 2, right: 2 }}
      unstable_pressDelay={0}
      pressRetentionOffset={8}
      android_ripple={{ color: alpha(colors.primary, 0.14) }}
      onPress={() => {
        void selectionHaptic();
        onPress?.();
      }}
      style={({ pressed }) => [
        styles.chip,
        {
          borderRadius: field ? radius.sm : radius.pill,
          backgroundColor: bg,
          borderColor: border,
          minHeight: compact ? (isCompactPhone ? 32 : 36) : 44,
          paddingHorizontal: compact ? (isCompactPhone ? space.sm + 2 : space.md) : (isCompactPhone ? space.md + 2 : space.lg),
          opacity: disabled ? 0.45 : pressed ? 0.84 : 1,
        },
      ]}
    >
      {check ? (
        <Ionicons name="checkmark" size={14} color={fg} style={styles.check} />
      ) : icon ? (
        <Ionicons
          name={
            resolveSelectedIcon(
              icon,
              selected,
              (Ionicons as { glyphMap?: Record<string, unknown> }).glyphMap,
            ) as keyof typeof Ionicons.glyphMap
          }
          size={15}
          color={fg}
        />
      ) : null}
      <Text
        variant={compact ? 'caption' : 'label'}
        color={fg}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.86}
        style={field ? styles.fieldLabel : styles.label}
      >
        {label}
      </Text>
      {trailing ? (
        <View style={[styles.trailing, { backgroundColor: selected ? fg : colors.muted }]}>
          <Text variant="eyebrow" color={selected ? bg : colors.mutedForeground} style={styles.trailingText}>
            {trailing}
          </Text>
        </View>
      ) : null}
      {field ? <Ionicons name="chevron-down" size={15} color={colors.mutedForeground} /> : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    borderRadius: radius.sm,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
    maxWidth: '100%',
    minWidth: 0,
  },
  label: { flexShrink: 1, minWidth: 0 },
  fieldLabel: { flex: 1, minWidth: 0 },
  check: { marginLeft: -2 },
  trailing: {
    minWidth: 20,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radius.pill,
    alignItems: 'center',
  },
  trailingText: { letterSpacing: 0 },
});
