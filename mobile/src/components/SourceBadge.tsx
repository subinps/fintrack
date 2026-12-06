import React from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Text, useTheme } from '../design-system';
import { alpha, radius, space } from '../design-system/tokens';
import {
  normalizeTransactionSource,
  transactionSourceLabel,
  transactionSourceTone,
} from '../lib/transactionSources';

/**
 * Pill indicating where a transaction came from (`Recurring`, `Automation`,
 * `Import`, `MCP / API`, `Shared expense`, `Goal`, `Transfer`, `Opening balance`, `Manual`).
 */
export function SourceBadge({
  source,
  showManual = false,
  style,
}: {
  source?: string | null;
  showManual?: boolean;
  style?: ViewStyle;
}) {
  const { colors } = useTheme();
  const normalized = normalizeTransactionSource(source);
  if (normalized === 'MANUAL' && !showManual) return null;

  const tone = transactionSourceTone(normalized);
  const label = transactionSourceLabel(normalized);

  const palette =
    tone === 'manual'
      ? { bg: 'transparent', border: colors.border, text: colors.mutedForeground }
      : tone === 'external'
        ? { bg: alpha(colors.info, 0.14), border: alpha(colors.info, 0.36), text: colors.info }
        : { bg: colors.primarySoft, border: alpha(colors.primary, 0.34), text: colors.primaryStrong };

  return (
    <View
      accessibilityLabel={`Source: ${label}`}
      style={[
        styles.badge,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
        style,
      ]}
    >
      <Text variant="caption" color={palette.text} numberOfLines={1} style={styles.text}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 1,
    alignSelf: 'flex-start',
    flexShrink: 0,
  },
  text: {
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.3,
  },
});
