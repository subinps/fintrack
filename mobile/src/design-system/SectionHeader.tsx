import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { space } from './tokens';

export function SectionHeader({
  title,
  eyebrow,
  action,
  hint,
  style,
}: {
  title: string;
  eyebrow?: string;
  action?: React.ReactNode;
  hint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, style]}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        {eyebrow ? (
          <Text variant="eyebrow" tone="muted" style={{ textTransform: 'uppercase' }}>
            {eyebrow}
          </Text>
        ) : null}
        <Text variant="h3">{title}</Text>
        {hint ? (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        ) : null}
      </View>
      {action ? <View style={styles.actionWrap}>{action}</View> : null}
      <View style={{ width: 0, backgroundColor: colors.border }} />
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
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm + 2, marginTop: space.xs + 2, marginBottom: 2 },
  actionWrap: { flexShrink: 0, maxWidth: '100%' },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
});
