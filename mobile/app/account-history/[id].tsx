import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import {
  Card,
  ChartLine,
  EmptyState,
  ErrorState,
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  SkeletonList,
  Text,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useGetAccountBalanceHistory, useGetAccounts } from '../../src/hooks/useQueries';
import { formatPaise, minor } from '../../src/lib/money';
import { formatDate } from '../../src/lib/format';

type Period = 'day' | 'month';

export default function AccountHistoryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const accountId = Number(id);
  const { colors, locale, currency } = useTheme();
  const [period, setPeriod] = useState<Period>('day');
  const { data: accounts } = useGetAccounts();
  const account = accounts?.find((entry) => entry.id === accountId);
  const { data: history, isLoading, error, isRefetching, refetch } = useGetAccountBalanceHistory(accountId, period);

  const points = (history ?? []).map((point) => ({
    label: formatDate(point.date, locale),
    value: point.balance,
  }));

  const first = points[0]?.value ?? 0;
  const last = points[points.length - 1]?.value ?? 0;
  const change = last - first;

  return (
    <Screen
      title="Balance history"
      eyebrow={account?.name ?? 'Account'}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
    >
      <Card padding={space.xl} style={{ gap: space.xs }}>
        <Text variant="eyebrow" tone="muted">
          CURRENT BALANCE
        </Text>
        <Money value={minor(account?.balance ?? 0)} size="display" animate />
        <Text variant="caption" tone={change >= 0 ? 'income' : 'expense'}>
          {change >= 0 ? 'Up ' : 'Down '}
          <Money value={minor(Math.round(change >= 0 ? change : -change))} size="caption" tone={change >= 0 ? 'income' : 'expense'} /> over{' '}
          {period === 'day' ? 'the last days' : 'the last months'}
        </Text>
      </Card>

      <SegmentedControl<Period>
        variant="tabs"
        value={period}
        onChange={setPeriod}
        accessibilityLabel="History granularity"
        options={[
          { value: 'day', label: 'Daily' },
          { value: 'month', label: 'Monthly' },
        ]}
      />

      {error ? (
        <ErrorState message="Could not load balance history." onRetry={() => void refetch()} />
      ) : isLoading ? (
        <SkeletonList rows={2} />
      ) : points.length < 2 ? (
        <EmptyState
          icon="analytics-outline"
          title="Not enough history yet"
          body="Once this account has a few posted transactions, its balance line appears here."
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader title="Balance over time" hint={`${points.length} points`} />
          <Card padding={space.lg}>
            <ChartLine
              data={points}
              variant="nodes"
              height={200}
              color={colors.primary}
              formatValue={(value) => formatPaise(minor(Math.round(value)), { currency, locale, decimals: 0 })}
            />
          </Card>
        </View>
      )}
    </Screen>
  );
}
