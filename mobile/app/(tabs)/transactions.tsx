import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import {
  AppBarAction,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Fab,
  Screen,
  SkeletonList,
  SwipeableRow,
  Text,
  TextField,
  fontScaleFactor,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { fontFamily, radius, space } from '../../src/design-system/tokens';
import {
  type Transaction,
  transactionAmount,
  transactionKind,
  useDeleteTransaction,
  useGetAccounts,
  useRestoreTransaction,
  useTransactionFeed,
} from '../../src/hooks/useQueries';
import { cashFlow, monthBounds } from '../../src/lib/finance';
import { formatPaise } from '../../src/lib/money';
import { journalFromTransaction } from '../../src/lib/journal';
import { relativeDay } from '../../src/lib/format';
import { errorMessage, notifyError } from '../../src/lib/notify';
import { JournalView } from '../../src/features/transaction/JournalView';

type Kind = 'ALL' | 'EXPENSE' | 'INCOME' | 'TRANSFER';
type Period = 'MONTH' | 'DAYS30' | 'ALL';

type Row =
  | { type: 'header'; key: string; label: string; total: bigint }
  | { type: 'tx'; key: string; transaction: Transaction };

const KIND_OPTIONS: { value: Kind; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'EXPENSE', label: 'Expense' },
  { value: 'INCOME', label: 'Income' },
  { value: 'TRANSFER', label: 'Transfer' },
];

const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: 'MONTH', label: 'This month' },
  { value: 'DAYS30', label: '30 days' },
  { value: 'ALL', label: 'All time' },
];

function ActivityScreenContent() {
  const router = useRouter();
  const { colors, currency, locale } = useTheme();
  const snackbar = useSnackbar();
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [kind, setKind] = useState<Kind>('ALL');
  const [period, setPeriod] = useState<Period>('MONTH');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);

  const accounts = useGetAccounts();
  const from = useMemo(() => {
    if (period === 'ALL') return undefined;
    if (period === 'MONTH') return monthBounds(0).from;
    const date = new Date();
    date.setDate(date.getDate() - 30);
    return date;
  }, [period]);

  const feed = useTransactionFeed({
    search,
    type: kind,
    from: from ? from.toISOString() : undefined,
    accountId,
    limit: 120,
  });
  const rows = useMemo(() => feed.data ?? [], [feed.data]);
  const flow = useMemo(() => cashFlow(rows, from), [rows, from]);
  const remove = useDeleteTransaction();
  const restore = useRestoreTransaction();

  const nameOf = useCallback(
    (id: number | null) => {
      if (id === null) return 'Account';
      const found = rows.flatMap((row) => row.splits).find((split) => split.accountId === id && split.account);
      if (found?.account) return found.account.name;
      return (accounts.data ?? []).find((account) => account.id === id)?.name ?? 'Account';
    },
    [rows, accounts.data],
  );

  const sections = useMemo<Row[]>(() => {
    const groups = new Map<string, Transaction[]>();
    for (const entry of rows) {
      const key = relativeDay(entry.date, locale);
      const bucket = groups.get(key);
      if (bucket) bucket.push(entry);
      else groups.set(key, [entry]);
    }
    const list: Row[] = [];
    for (const [label, entries] of groups) {
      const total = entries.reduce((sum, entry) => {
        const amount = transactionAmount(entry);
        const entryKind = transactionKind(entry);
        return sum + (entryKind === 'EXPENSE' ? -amount : entryKind === 'INCOME' ? amount : 0n);
      }, 0n);
      list.push({ type: 'header', key: `h-${label}`, label, total });
      for (const entry of entries) list.push({ type: 'tx', key: `t-${entry.id}`, transaction: entry });
    }
    return list;
  }, [rows, locale]);

  const onDelete = (entry: Transaction) => {
    remove.mutate(entry.id, {
      onSuccess: () => {
        snackbar.show({
          message: `"${entry.description || 'Transaction'}" moved to trash`,
          actionLabel: 'Undo',
          tone: 'expense',
          icon: 'trash-outline',
          onAction: () => restore.mutate(entry.id),
        });
      },
      onError: (error) => notifyError(errorMessage(error, 'Could not delete that transaction')),
    });
  };

  const activeFilters = kind !== 'ALL' || accountId !== null || period !== 'MONTH';

  return (
    <Screen
      title="Activity"
      subtitle={`${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}${
        period === 'MONTH' ? ' this month' : period === 'DAYS30' ? ' in 30 days' : ''
      }`}
      refreshing={feed.isRefetching}
      onRefresh={() => void feed.refetch()}
      scroll={false}
      right={
        <>
          <AppBarAction
            icon={searchOpen ? 'close' : 'search'}
            label={searchOpen ? 'Close search' : 'Search entries'}
            onPress={() => {
              setSearchOpen((open) => !open);
              if (searchOpen) setSearch('');
            }}
          />
          <AppBarAction
            icon="options-outline"
            label="Filter entries"
            color={activeFilters ? colors.primaryStrong : undefined}
            onPress={() => setFiltersOpen((open) => !open)}
          />
        </>
      }
      contentStyle={{ flex: 1, gap: space.sm }}
    >
      {searchOpen ? (
        <TextField
          label=""
          icon="search"
          placeholder="Payee, note, amount or account"
          value={search}
          onChangeText={setSearch}
          accessibilityLabel="Search transactions"
          autoCorrect={false}
          autoFocus
          returnKeyType="search"
        />
      ) : null}

      {filtersOpen ? (
        <View style={styles.filterPanel}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {KIND_OPTIONS.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                compact
                selected={kind === option.value}
                onPress={() => setKind(option.value)}
              />
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {PERIOD_OPTIONS.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                compact
                selected={period === option.value}
                onPress={() => setPeriod(option.value)}
              />
            ))}
            {accountId ? (
              <Chip label="Clear account" icon="close" compact onPress={() => setAccountId(null)} />
            ) : null}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {(accounts.data ?? []).slice(0, 8).map((account) => (
              <Chip
                key={account.id}
                label={account.name}
                compact
                selected={accountId === account.id}
                onPress={() => setAccountId(accountId === account.id ? null : account.id)}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}

      <View style={[styles.summary, { backgroundColor: colors.surfaceStrong }]}>
        <Stat label="IN" value={flow.income} tone={colors.income} />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Stat label="OUT" value={flow.expense} tone={colors.expense} />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Stat label="NET" value={flow.net} tone={flow.net >= 0n ? colors.income : colors.expense} signed />
      </View>

      {feed.isLoading ? (
        <SkeletonList rows={6} />
      ) : feed.error ? (
        <ErrorState message="Transactions could not load." onRetry={() => void feed.refetch()} />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon="receipt-outline"
            title={search ? 'No matches' : 'No transactions here'}
            body={
              search
                ? `Nothing matches "${search}" in this period. Try a different word or widen the filter.`
                : 'Record an expense, income or transfer and it shows up here, grouped by day.'
            }
            actionLabel={search ? 'Clear search' : 'Add transaction'}
            onAction={() => (search ? setSearch('') : router.push('/add-transaction'))}
          />
        </Card>
      ) : (
        <FlashList
          data={sections}
          keyExtractor={(item) => item.key}
          estimatedItemSize={68}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 96 }}
          renderItem={({ item }) => {
            if (item.type === 'header') {
              return (
                <View style={styles.dayHeader}>
                  <Text variant="eyebrow" tone="muted">
                    {item.label}
                  </Text>
                  <Text
                    style={[styles.dayTotal, { color: item.total >= 0n ? colors.income : colors.mutedForeground }]}
                  >
                    {formatPaise(item.total, { currency, locale, signed: true })}
                  </Text>
                </View>
              );
            }
            const entry = item.transaction;
            const entryKind = transactionKind(entry);
            const amount = transactionAmount(entry);
            const debits = entry.splits.filter(
              (split) => split.account && BigInt(split.amount) > 0n,
            );
            const credits = entry.splits.filter(
              (split) => split.account && BigInt(split.amount) < 0n,
            );
            const isOpen = expanded === entry.id;
            const accent =
              entryKind === 'INCOME' ? colors.income : entryKind === 'EXPENSE' ? colors.expense : colors.primary;
            return (
              <SwipeableRow
                actions={[
                  {
                    label: 'Edit',
                    icon: 'create-outline',
                    tone: colors.primary,
                    onPress: () => router.push(`/edit-transaction/${entry.id}`),
                  },
                  {
                    label: 'Delete',
                    icon: 'trash-outline',
                    tone: colors.expense,
                    onPress: () => onDelete(entry),
                  },
                ]}
              >
                <View style={{ backgroundColor: colors.card }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isOpen }}
                    accessibilityLabel={`${entry.description}, ${formatPaise(amount)}. ${
                      isOpen ? 'Collapse' : 'Show'
                    } debit and credit lines`}
                    android_ripple={{ color: colors.borderStrong }}
                    onPress={() => {
                      setExpanded(isOpen ? null : entry.id);
                    }}
                    style={styles.row}
                  >
                    <View style={[styles.rowIcon, { backgroundColor: `${accent}1F` }]}>
                      <Ionicons
                        name={
                          entryKind === 'INCOME'
                            ? 'arrow-down'
                            : entryKind === 'EXPENSE'
                              ? 'arrow-up'
                              : 'swap-horizontal'
                        }
                        size={16}
                        color={accent}
                      />
                    </View>
                    <View style={styles.rowMain}>
                      <Text variant="title" numberOfLines={1}>
                        {entry.description || 'Untitled'}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={1} style={styles.legs}>
                        {debits.length > 0 ? `DR ${debits.map((s) => s.account?.name).join(', ')}` : ''}
                        {debits.length > 0 && credits.length > 0 ? '  ·  ' : ''}
                        {credits.length > 0 ? `CR ${credits.map((s) => s.account?.name).join(', ')}` : ''}
                      </Text>
                    </View>
                    <View style={styles.rowRight}>
                      <Text style={[styles.amount, { color: entryKind === 'INCOME' ? colors.income : colors.foreground }]}>
                        {formatPaise(entryKind === 'EXPENSE' ? -amount : amount, {
                          currency,
                          locale,
                          signed: true,
                        })}
                      </Text>
                      {entry.date.includes('T') ? (
                        <Text variant="caption" tone="muted" style={styles.time}>
                          {new Date(entry.date).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}
                        </Text>
                      ) : null}
                    </View>
                    <Ionicons
                      name={isOpen ? 'chevron-up' : 'chevron-down'}
                      size={14}
                      color={colors.mutedForeground}
                    />
                  </Pressable>
                  {isOpen ? (
                    <View style={[styles.journal, { borderTopColor: colors.border }]}>
                      <JournalView
                        journal={journalFromTransaction(entry)}
                        nameOf={nameOf}
                        currency={currency}
                        locale={locale}
                        compact
                        onRowPress={(row) => {
                          setExpanded(null);
                          router.push(`/edit-transaction/${entry.id}`);
                        }}
                      />
                      <View style={styles.journalActions}>
                        <Chip
                          label="Edit entry"
                          icon="create-outline"
                          compact
                          onPress={() => router.push(`/edit-transaction/${entry.id}`)}
                        />
                        <Chip
                          label="Delete"
                          icon="trash-outline"
                          compact
                          onPress={() => onDelete(entry)}
                        />
                      </View>
                    </View>
                  ) : null}
                </View>
              </SwipeableRow>
            );
          }}
        />
      )}

      <Fab
        label="Add"
        onPress={() => router.push('/add-transaction')}
        style={{ position: 'absolute', right: space.lg, bottom: space.xl }}
      />
    </Screen>
  );
}

function Stat({
  label,
  value,
  tone,
  signed,
}: {
  label: string;
  value: bigint;
  tone: string;
  signed?: boolean;
}) {
  const { currency, locale } = useTheme();
  return (
    <View style={styles.stat}>
      <Text variant="eyebrow" tone="muted">
        {label}
      </Text>
      <Text
        style={[styles.statValue, { color: tone }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {formatPaise(value, { currency, locale, signed, bare: true })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  filterPanel: { gap: space.sm, paddingBottom: space.xs },
  chipRow: { flexDirection: 'row', gap: space.xs + 2, paddingRight: space.md },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    paddingVertical: space.sm,
  },
  stat: { flex: 1, paddingHorizontal: space.md, gap: 2 },
  statValue: { fontFamily: fontFamily.mono, fontSize: 15 * fontScaleFactor(), lineHeight: 20 * fontScaleFactor() },
  divider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: 6 },
  dayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: space.lg,
    paddingBottom: space.xs,
    paddingHorizontal: space.xs,
  },
  dayTotal: { fontFamily: fontFamily.mono, fontSize: 11.5 * fontScaleFactor(), lineHeight: 15 * fontScaleFactor() },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm + 2,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent',
    minHeight: 64,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowMain: { flex: 1, gap: 1 },
  legs: { fontFamily: fontFamily.mono, fontSize: 10.5 * fontScaleFactor(), lineHeight: 14 * fontScaleFactor() },
  rowRight: { alignItems: 'flex-end', gap: 1, flexShrink: 0 },
  amount: { fontFamily: fontFamily.mono, fontSize: 14.5 * fontScaleFactor(), lineHeight: 19 * fontScaleFactor() },
  time: { fontSize: 10.5 * fontScaleFactor(), lineHeight: 13 * fontScaleFactor() },
  journal: { borderTopWidth: StyleSheet.hairlineWidth, paddingBottom: space.sm },
  journalActions: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.xs,
  },
});

export default function ActivityScreen() {
  return (
    <TabScene>
      <ActivityScreenContent />
    </TabScene>
  );
}
