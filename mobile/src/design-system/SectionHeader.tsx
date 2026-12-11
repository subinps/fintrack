import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { InfoButton } from './InfoButton';
import { alpha, radius, space } from './tokens';
import type { FeatureHelpItem, FeatureHelpKey } from '../lib/featureHelp';

export function SectionHeader({
  title,
  eyebrow,
  action,
  hint,
  icon,
  iconTone,
  info,
  style,
}: {
  title: string;
  eyebrow?: string;
  action?: React.ReactNode;
  hint?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  iconTone?: string;
  info?: FeatureHelpKey | FeatureHelpItem;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, density, screenWidth } = useTheme();
  const compact = density === 'compact' || screenWidth < 360;
  const tone = iconTone ?? colors.primary;
  return (
    <View style={[styles.row, style]}>
      {icon ? (
        <View
          style={[
            styles.iconBadge,
            {
              width: compact ? 26 : 30,
              height: compact ? 26 : 30,
              borderRadius: compact ? radius.xs : radius.xs + 2,
              backgroundColor: alpha(tone, 0.14),
              borderColor: alpha(tone, 0.3),
            },
          ]}
        >
          <Ionicons name={icon} size={compact ? 14 : 16} color={tone} />
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        {eyebrow ? (
          <Text variant="eyebrow" tone="muted" style={{ textTransform: 'uppercase' }}>
            {eyebrow}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
          <Text variant="h3" style={{ flexShrink: 1 }}>{title}</Text>
          {info ? <InfoButton topic={info} size="xs" /> : null}
        </View>
        {hint ? (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        ) : null}
      </View>
      {action ? <View style={styles.actionWrap}>{action}</View> : null}
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return <View style={[{ height: 1, backgroundColor: colors.border }, style]} />;
}

/** Horizontal key/value line for dense detail panels. */
export function DetailRow({
  label,
  value,
  valueColor,
}: {
  label: string;
  value: string;
  valueColor?: string;
}) {
  return (
    <View style={styles.detailRow}>
      <Text variant="label" tone="muted" style={{ flexShrink: 1, minWidth: 0 }}>
        {label}
      </Text>
      <Text variant="label" tabular color={valueColor} numberOfLines={2} style={{ flexShrink: 1, minWidth: 0, textAlign: 'right' }}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm + 2, marginTop: space.sm, marginBottom: space.xs },
  iconBadge: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  actionWrap: { flexShrink: 0, maxWidth: '100%' },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
});
