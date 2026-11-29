import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import Animated, { FadeIn } from 'react-native-reanimated';
import {
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Fab,
  IconButton,
  Money,
  Screen,
  SkeletonList,
  SwipeableRow,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import {
  Account,
  Transaction,
  transactionAmount,
  transactionKind,
  useDeleteTransaction,
  useGetAccounts,
  useRestoreTransaction,
  useTransactionFeed,
} from '../../src/hooks/useQueries';
import { cashFlow, monthBounds } from '../../src/lib/finance';
import { minor } from '../../src/lib/money';
import { relativeDay } from '../../src/lib/format';
import { errorMessage, notifyError } from '../../src/lib/notify';
import { formatPaise } from '../../src/lib/money';

type Kind = 'ALL' | 'EXPENSE' | 'INCOME' | 'TRANSFER';
type Period = 'MONTH' | 'DAYS30' | 'ALL';

type Row =
  | { type: 'header'; key: string; label: string; total: bigint }
  | { type: 'tx'; key: string; transaction: Transaction };

export default function ActivityScreen() {
  const router = useRouter();
  const { colors, currency, locale } = useTheme();
  const snackbar = useSnackbar();
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<Kind>('ALL');
  const [period, setPeriod] = useState<Period>('MONTH');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [showFilters, setShowFilters] = useState(false);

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
  });
  const rows = feed.data ?? [];
  const flow = useMemo(() => cashFlow(rows, from), [rows, from]);
  const remove = useDeleteTransaction();
  const restore = useRestoreTransaction();

  const sections = useMemo<Row[]>(() => {
    const groups = new Map<string, Transaction[]>();
    for (const entry of rows) {
      const key = relativeDay(entry.date, locale);
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    const list: Row[] = [];
    for (const [label, entries] of groups) {
      const total = entries.reduce((sum, entry) => {
        const amount = transactionAmount(entry);
        const entryKind = transactionKind(entry);
        return sum + (entryKind === 'EXPENSE' ? -amount : entryKind === 'INCOME' ? amount : 0n);
      }, 0n);
      list.push({ type: 'header', key: `h-${label}`, label, total });
      for (const entry of entries) {
        list.push({ type: 'tx', key: `t-${entry.id}`, transaction: entry });
      }
    }
    return list;
  }, [rows, locale]);

  const accountName = (entry: Transaction): string => {
    const byId = new Map((accounts.data ?? []).map((account: Account) => [account.id, account.name]));
    const split = entry.splits.find((line) => line.account) ?? entry.splits[0];
    return split?.account?.name ?? byId.get(split?.accountId ?? -1) ?? 'Account';
  };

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

  return (
    <Screen
      title="Activity"
      eyebrow={`${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}${period === 'MONTH' ? ' this month' : period === 'DAYS30' ? ' in 30 days' : ''}`}
      refreshing={feed.isRefetching}
      onRefresh={() => void feed.refetch()}
      scroll={false}
      right={
        <>
          <IconButton
            icon="options-outline"
            label="Filters"
            variant={showFilters || kind !== 'ALL' || accountId ? 'solid' : 'tonal'}
            onPress={() => setShowFilters((previous) => !previous)}
          />
          <IconButton icon="search" label="Global search" variant="tonal" onPress={() => router.push('/search')} />
        </>
      }
      contentStyle={{ flex: 1, gap: space.md }}
    >
      <TextField
        label=""
        icon="search"
        placeholder="Search payee, note or amount"
        value={search}
        onChangeText={setSearch}
        accessibilityLabel="Search transactions"
        autoCorrect={false}
        returnKeyType="search"
      />

      {showFilters ? (
        <Animated.View entering={FadeIn.duration(180)} style={{ gap: space.sm }}>
          <View style={styles.chipRow}>
            {(['ALL', 'EXPENSE', 'INCOME', 'TRANSFER'] as Kind[]).map((option) => (
              <Chip
                key={option}
                label={option === 'ALL' ? 'All' : option.charAt(0) + option.slice(1).toLowerCase()}
                selected={kind === option}
                onPress={() => setKind(option)}
                compact
              />
            ))}
          </View>
          <View style={styles.chipRow}>
            {(['MONTH', 'DAYS30', 'ALL'] as Period[]).map((option) => (
              <Chip
                key={option}
                label={option === 'MONTH' ? 'This month' : option === 'DAYS30' ? 'Last 30 days' : 'Everything'}
                selected={period === option}
                onPress={() => setPeriod(option)}
                compact
              />
            ))}
            {accountId ? (
              <Chip label="Clear account" icon="close" onPress={() => setAccountId(null)} compact />
            ) : null}
          </View>
          <View style={styles.chipRow}>
            {(accounts.data ?? []).slice(0, 6).map((account) => (
              <Chip
                key={account.id}
                label={account.name}
                selected={accountId === account.id}
                onPress={() => setAccountId(accountId === account.id ? null : account.id)}
                compact
              />
            ))}
          </View>
        </Animated.View>
      ) : null}

      <View style={styles.summary}>
        <View style={{ flex: 1 }}>
          <Text variant="caption" tone="muted">
            In
          </Text>
          <Money value={flow.income} size="title" tone="income" />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="caption" tone="muted">
            Out
          </Text>
          <Money value={flow.expense} size="title" tone="expense" />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="caption" tone="muted">
            Net
          </Text>
          <Money value={flow.net} size="title" tone={flow.net >= 0n ? 'income' : 'expense'} />
        </View>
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
        <View style={{ flex: 1 }}>
          <FlashList
            data={sections}
            keyExtractor={(item) => item.key}
            estimatedItemSize={72}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 96 }}
            renderItem={({ item }) => {
              if (item.type === 'header') {
                return (
                  <View style={styles.dayHeader}>
                    <Text variant="caption" tone="muted">
                      {item.label}
                    </Text>
                    <Text variant="caption" tone="muted" tabular monoSize="caption">
                      {formatPaise(item.total, { currency, locale, signed: true })}
                    </Text>
                  </View>
                );
              }
              const entry = item.transaction;
              const entryKind = transactionKind(entry);
              const amount = transactionAmount(entry);
              const accountsForRow = entry.splits.filter((split) => split.account);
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
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${entry.description}, ${formatPaise(amount)}`}
                    onPress={() => router.push(`/edit-transaction/${entry.id}`)}
                    style={({ pressed }) => [
                      styles.row,
                      {
                        backgroundColor: colors.card,
                        borderBottomColor: colors.border,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.rowIcon,
                        {
                          backgroundColor:
                            entryKind === 'INCOME'
                              ? `${colors.income}20`
                              : entryKind === 'EXPENSE'
                                ? `${colors.expense}20`
                                : `${colors.primary}20`,
                        },
                      ]}
                    >
                      <Ionicons
                        name={
                          entryKind === 'INCOME'
                            ? 'arrow-down-outline'
                            : entryKind === 'EXPENSE'
                              ? 'arrow-up-outline'
                              : 'swap-horizontal-outline'
                        }
                        size={17}
                        color={entryKind === 'INCOME' ? colors.income : entryKind === 'EXPENSE' ? colors.expense : colors.primary}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 1 }}>
                      <Text variant="title" numberOfLines={1}>
                        {entry.description || 'Untitled'}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {accountsForRow.map((split) => split.account?.name).filter(Boolean).join(' · ') || accountName(entry)}
                      </Text>
                      {entry.tags?.length ? (
                        <Text variant="caption" tone="subtle" numberOfLines={1}>
                          #{entry.tags.join(' #')}
                        </Text>
                      ) : null}
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 2 }}>
                      <Money
                        value={entryKind === 'EXPENSE' ? -amount : amount}
                        signed
                        tone={entryKind === 'INCOME' ? 'income' : entryKind === 'EXPENSE' ? 'expense' : 'default'}
                        size="title"
                      />
                      <Text variant="caption" tone="subtle">
                        {new Date(entry.date).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}
                      </Text>
                    </View>
                  </Pressable>
                </SwipeableRow>
              );
            }}
          />
        </View>
      )}

      <Fab
        label="Add"
        onPress={() => router.push('/add-transaction')}
        style={{ position: 'absolute', right: space.xl, bottom: space.xl }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2 },
  summary: {
    flexDirection: 'row',
    gap: space.md,
    paddingVertical: space.sm,
  },
  dayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: space.md,
    paddingBottom: space.xs,
    paddingHorizontal: space.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 62,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
