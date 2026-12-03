import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text, fontScaleFactor, useTheme } from '../../design-system';
import { fontFamily, radius, space } from '../../design-system/tokens';
import { formatPaise } from '../../lib/money';
import type { Journal, JournalRow } from '../../lib/journal';

export interface JournalViewProps {
  journal: Journal;
  nameOf: (accountId: number | null) => string;
  currency: string;
  locale: string;
  /** Row the keypad is currently editing, drawn with an accent rail. */
  activeKey?: string | null;
  onRowPress?: (row: JournalRow) => void;
  /** Hides the totals footer (the activity row expansion uses the row figures instead). */
  compact?: boolean;
  emptyLabel?: string;
}

const SIDE_LABEL = { DR: 'DR', CR: 'CR' } as const;

/**
 * Side-by-side debit and credit. The point of the entry screen is that you can see both legs while
 * typing, so this renders the same way during entry and when a saved row is expanded.
 */
export const JournalView = React.memo(function JournalView({
  journal,
  nameOf,
  currency,
  locale,
  activeKey,
  onRowPress,
  compact = false,
  emptyLabel = 'Pick a category to post the first leg',
}: JournalViewProps) {
  const { colors } = useTheme();

  const money = (amount: bigint) => formatPaise(amount, { currency, locale, bare: true });

  if (journal.rows.length === 0) {
    return (
      <View style={[styles.empty, { borderColor: colors.border }]}>
        <Ionicons name="git-compare-outline" size={18} color={colors.mutedForeground} />
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          {emptyLabel}
        </Text>
      </View>
    );
  }

  return (
    <View>
      <View style={styles.tableHead}>
        <Text variant="eyebrow" tone="muted" style={styles.headSide}>
          SIDE
        </Text>
        <Text variant="eyebrow" tone="muted" style={styles.headAccount}>
          ACCOUNT
        </Text>
        <Text variant="eyebrow" tone="muted" style={styles.headAmount}>
          AMOUNT
        </Text>
      </View>

      {journal.rows.map((row, index) => {
        const active = activeKey === row.key;
        const debit = row.side === 'DR';
        const name = nameOf(row.accountId);
        return (
          <Pressable
            key={row.key}
            accessibilityRole={onRowPress ? 'button' : undefined}
            accessibilityLabel={`${SIDE_LABEL[row.side]} ${name} ${money(row.amount)}${
              row.auto ? ', balancing entry' : ''
            }`}
            disabled={!onRowPress}
            android_ripple={onRowPress ? { color: colors.borderStrong } : undefined}
            onPress={() => onRowPress?.(row)}
            style={({ pressed }) => [
              styles.row,
              index > 0 && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
              active && { backgroundColor: colors.primarySoft },
              pressed && onRowPress ? { opacity: 0.85 } : null,
            ]}
          >
            <View style={styles.sideCell}>
              <View
                style={[
                  styles.sideBadge,
                  { backgroundColor: debit ? colors.primarySoft : colors.surfaceStrong },
                ]}
              >
                <Text
                  style={[
                    styles.sideText,
                    { color: debit ? colors.primaryStrong : colors.mutedForeground },
                  ]}
                >
                  {SIDE_LABEL[row.side]}
                </Text>
              </View>
            </View>
            <View style={styles.accountCell}>
              <Text variant="title" numberOfLines={1} color={row.accountId ? colors.foreground : colors.expense}>
                {name}
              </Text>
              {row.auto ? (
                <Text variant="caption" tone="muted" style={styles.autoLabel}>
                  auto-balance
                </Text>
              ) : null}
            </View>
            <Text style={[styles.amount, { color: colors.foreground }]} numberOfLines={1}>
              {money(row.amount)}
            </Text>
          </Pressable>
        );
      })}

      {!compact ? (
        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <Text variant="caption" tone="muted" style={styles.footerLabel}>
            DR {journal.debits.length} · CR {journal.credits.length}
          </Text>
          <View style={styles.status}>
            <Ionicons
              name={journal.balanced ? 'checkmark-circle' : 'alert-circle'}
              size={13}
              color={journal.balanced ? colors.income : colors.expense}
            />
            <Text variant="caption" color={journal.balanced ? colors.income : colors.expense} numberOfLines={1}>
              {journal.balanced ? 'Balanced' : `Off by ${money(journal.difference < 0n ? -journal.difference : journal.difference)}`}
            </Text>
          </View>
          <View style={styles.totals}>
            <Text style={[styles.totalText, { color: journal.balanced ? colors.income : colors.expense }]}>
              {money(journal.debitTotal)}
            </Text>
            <Ionicons
              name={journal.balanced ? 'checkmark-circle' : 'alert-circle'}
              size={14}
              color={journal.balanced ? colors.income : colors.expense}
            />
            <Text style={[styles.totalText, { color: journal.balanced ? colors.income : colors.expense }]}>
              {money(journal.creditTotal)}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  empty: {
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
    borderRadius: radius.sm,
    padding: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  tableHead: { flexDirection: 'row', paddingHorizontal: space.md, paddingVertical: 4 },
  headSide: { width: 42 },
  headAccount: { flex: 1 },
  headAmount: { flexShrink: 0, textAlign: 'right' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
    minHeight: 46,
  },
  sideCell: { width: 42 },
  sideBadge: {
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 3,
    alignSelf: 'flex-start',
    minWidth: 30,
    alignItems: 'center',
  },
  sideText: { fontFamily: fontFamily.mono, fontSize: 11 * fontScaleFactor(), lineHeight: 14 * fontScaleFactor(), letterSpacing: 0.3 },
  accountCell: { flex: 1, minWidth: 0, paddingRight: space.sm },
  autoLabel: { fontSize: 10 * fontScaleFactor(), lineHeight: 13 * fontScaleFactor() },
  amount: { flexShrink: 0, textAlign: 'right', fontFamily: fontFamily.mono, fontSize: 14 * fontScaleFactor(), lineHeight: 20 * fontScaleFactor() },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space.sm,
    rowGap: 2,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  status: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  footerLabel: { fontSize: 10.5, lineHeight: 13 },
  totals: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  totalText: { fontFamily: fontFamily.mono, fontSize: 12.5 * fontScaleFactor(), lineHeight: 17 * fontScaleFactor() },
});
