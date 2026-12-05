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
      <View style={{ flex: 1, gap: 2 }}>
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
      {action}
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
      <Text variant="label" tone="muted">
        {label}
      </Text>
      <Text variant="label" tabular color={valueColor} numberOfLines={1} style={{ flexShrink: 1 }}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.xs + 2, marginBottom: 2 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md },
});
