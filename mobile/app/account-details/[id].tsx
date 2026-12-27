import React, { useMemo } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useGetAccounts, useGetTransactions } from '../../src/hooks/useQueries';
import { minor, sumPaise } from '../../src/lib/money';
import { formatDate } from '../../src/lib/format';

export default function AccountDetailsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, locale } = useTheme();
  const accountId = Number(id);
  const {
    data: accounts,
    isLoading: accountsLoading,
    error: accountsError,
    isRefetching: accountsRefetching,
    refetch: refetchAccounts,
  } = useGetAccounts();
  const {
    data: transactions,
    isLoading,
    error: txError,
    isRefetching: txRefetching,
    refetch: refetchTransactions,
  } = useGetTransactions();
  const account = accounts?.find((entry) => entry.id === accountId);

  const rows = useMemo(() => {
    return (transactions ?? [])
      .filter((transaction) => transaction.splits.some((split) => split.accountId === accountId))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .map((transaction) => {
        const split = transaction.splits.find((entry) => entry.accountId === accountId);
        return {
          id: transaction.id,
          description: transaction.description,
          date: transaction.date,
          amount: split ? minor(split.amount) : 0n,
        };
      });
  }, [transactions, accountId]);

  const income = useMemo(() => sumPaise(rows.filter((row) => row.amount > 0n).map((row) => row.amount)), [rows]);

  if (accountsLoading) {
    return (
      <Screen title="Account" eyebrow="Account detail">
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  if (accountsError) {
    return (
      <Screen title="Account" eyebrow="Account detail">
        <ErrorState message="Could not load account details." onRetry={() => void refetchAccounts()} />
      </Screen>
    );
  }

  if (!account) {
    return (
      <Screen title="Account">
        <EmptyState
          icon="alert-circle-outline"
          title="Account not found"
          body="It may have been deleted on another device."
          actionLabel="Back to the chart"
          onAction={() => router.replace('/chart-of-accounts')}
        />
      </Screen>
    );
  }

  return (
    <Screen
      title={account.name}
      eyebrow="Account detail"
      refreshing={accountsRefetching || txRefetching}
      onRefresh={() => {
        void Promise.all([refetchAccounts(), refetchTransactions()]);
      }}
      right={
        <Button
          label="Edit"
          variant="outline"
          size="sm"
          icon="create-outline"
          onPress={() => router.push({ pathname: '/edit-account/[id]', params: { id: accountId } })}
        />
      }
      headerExtra={
        (() => {
          const rawBalance = minor(account.balance);
          const isLiability = account.type === 'LIABILITY';
          const displayBalance = isLiability ? -rawBalance : rawBalance;
          const isCreditBalance = isLiability && rawBalance > 0n;
          return (
            <Card padding={space.xl} style={{ gap: space.xs }}>
              <Text variant="eyebrow" tone="muted">
                {isLiability ? (isCreditBalance ? 'CREDIT BALANCE' : 'AMOUNT OWED') : 'CURRENT BALANCE'}
              </Text>
              <Money
                value={isCreditBalance ? rawBalance : displayBalance}
                size="display"
                tone={
                  isCreditBalance
                    ? 'income'
                    : isLiability
                      ? displayBalance > 0n ? 'expense' : 'muted'
                      : account.type === 'EXPENSE'
                        ? 'expense'
                        : 'income'
                }
                animate
              />
              <Text variant="caption" tone="muted">
                {account.subType ? account.subType.replace(/[-_]/g, ' ') : account.type.toLowerCase()} ·{' '}
                {rows.length} transactions · <Money value={income} size="caption" tone="income" /> in
              </Text>
            </Card>
          );
        })()
      }
    >
      {txError ? (
        <ErrorState message="Could not load transactions." onRetry={() => void refetchTransactions()} />
      ) : isLoading ? (
        <SkeletonList rows={5} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="receipt-outline"
          title="No transactions yet"
          body="Anything posted to this account shows up here."
          actionLabel="Add transaction"
          onAction={() => router.push('/add-transaction')}
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader title="Recent transactions" />
          <Card padding={0}>
            {rows.slice(0, 50).map((row, index) => (
              <ListItem
                key={row.id}
                title={row.description}
                subtitle={formatDate(row.date, locale)}
                icon={row.amount >= 0n ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'}
                iconTone={row.amount >= 0n ? colors.income : colors.expense}
                trailing={<Money value={row.amount} size="body" tone={row.amount >= 0n ? 'income' : 'expense'} />}
                chevron
                divider={index < Math.min(rows.length, 50) - 1}
                onPress={() => router.push(`/edit-transaction/${row.id}`)}
              />
            ))}
          </Card>
        </View>
      )}
    </Screen>
  );
}
