import React, { useMemo } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Card,
  ChartBars,
  ChartDonut,
  ChartLine,
  ChartPillHistogram,
  EmptyState,
  ErrorState,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useGetTransactions } from '../src/hooks/useQueries';
import { minor, sumPaise, type Paise } from '../src/lib/money';

const MONTHS = 6;

export default function AnalyticsScreen() {
  const router = useRouter();
  const { colors, locale, currency } = useTheme();
  const { data: transactions, isLoading, error, isRefetching, refetch } = useGetTransactions();

  const analytics = useMemo(() => {
    const buckets = new Map<string, { label: string; income: Paise; expense: Paise }>();
    const categories = new Map<string, Paise>();
    const now = new Date();
    for (let index = MONTHS - 1; index >= 0; index -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
      const key = `${date.getFullYear()}-${date.getMonth()}`;
      buckets.set(key, {
        label: date.toLocaleDateString(locale, { month: 'short' }),
        income: 0n,
        expense: 0n,
      });
    }

    (transactions ?? []).forEach((transaction) => {
      const date = new Date(transaction.date);
      if (Number.isNaN(date.getTime())) return;
      const key = `${date.getFullYear()}-${date.getMonth()}`;
      const bucket = buckets.get(key);
      transaction.splits.forEach((split) => {
        const amount = minor(split.amount);
        if (split.account?.type === 'INCOME') {
          if (bucket) bucket.income -= amount;
        } else if (split.account?.type === 'EXPENSE') {
          if (bucket) bucket.expense += amount;
          const name = split.account?.name ?? 'Uncategorised';
          categories.set(name, (categories.get(name) ?? 0n) + amount);
        }
      });
    });

    const months = [...buckets.values()];
    const merged = new Map<string, { label: string; value: bigint }>();
    for (const [name, value] of categories) {
      const key = name.trim().toLowerCase();
      const current = merged.get(key);
      merged.set(key, current
        ? { label: current.label, value: current.value + value }
        : { label: name, value });
    }
    const topCategories = [...merged.values()]
      .filter((entry) => entry.value > 0n)
      .sort((a, b) => (b.value > a.value ? 1 : -1))
      .slice(0, 5)
      .map((entry, index) => ({
        label: entry.label,
        value: entry.value,
        color: [colors.primary, colors.info, colors.warning, colors.income, colors.expense][index % 5],
      }));

    return {
      months,
      topCategories,
      income: sumPaise(months.map((month) => month.income)),
      expense: sumPaise(months.map((month) => month.expense)),
    };
  }, [transactions, locale, colors]);

  const net = analytics.income - analytics.expense;
  const toMajor = (value: number) => value / 100;

  return (
    <Screen
      title="Analytics"
      eyebrow={`Last ${MONTHS} months`}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      headerExtra={
        <Card padding={space.xl} style={{ gap: space.xs }}>
          <Text variant="eyebrow" tone="muted">
            NET FLOW
          </Text>
          <Money value={net} size="display" tone={net >= 0n ? 'income' : 'expense'} animate />
          <Text variant="caption" tone="muted">
            <Money value={analytics.income} size="caption" tone="income" /> in ·{' '}
            <Money value={analytics.expense} size="caption" tone="expense" /> out
          </Text>
        </Card>
      }
    >
      {error ? (
        <ErrorState message="Could not load analytics." onRetry={() => void refetch()} />
      ) : isLoading ? (
        <SkeletonList rows={4} />
      ) : (transactions?.length ?? 0) === 0 ? (
        <EmptyState
          icon="analytics-outline"
          title="No history to chart"
          body="Add a few transactions and this page fills with monthly bars and where the money went."
          actionLabel="Add transaction"
          onAction={() => router.push('/add-transaction')}
        />
      ) : (
        <>
          <View style={{ gap: space.sm }}>
            <SectionHeader title="Income vs expense" hint="One bar pair per month" />
            <Card padding={space.lg} style={{ gap: space.md }}>
              <ChartBars
                data={analytics.months.map((month) => ({
                  label: month.label,
                  income: toMajor(Number(month.income)),
                  expense: toMajor(Number(month.expense)),
                }))}
                formatValue={(value) =>
                  new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value)
                }
              />
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.income }} />
                  <Text variant="caption" tone="muted">
                    Income
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.expense }} />
                  <Text variant="caption" tone="muted">
                    Expense
                  </Text>
                </View>
              </View>
            </Card>
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Net savings trend" hint="Month-by-month retained flow" />
            <Card padding={space.lg} style={{ gap: space.sm }}>
              <ChartLine
                data={analytics.months.map((month) => ({
                  label: month.label,
                  value: toMajor(Number(month.income - month.expense)),
                }))}
                variant="nodes"
                height={156}
                color={net >= 0n ? colors.income : colors.expense}
                formatValue={(value) =>
                  new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value)
                }
              />
            </Card>
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Top expense categories" hint="Five largest, by amount spent" />
            <Card padding={space.lg} style={{ gap: space.lg, alignItems: 'center' }}>
              {analytics.topCategories.length === 0 ? (
                <Text variant="body" tone="muted">
                  No expenses logged in this window yet.
                </Text>
              ) : (
                <>
                  <ChartDonut
                    segments={analytics.topCategories.map((category) => ({
                      label: category.label,
                      value: Number(category.value) / 100,
                      color: category.color,
                    }))}
                    centerLabel="spent"
                    centerValue={new Intl.NumberFormat(locale, {
                      style: 'currency',
                      currency,
                      maximumFractionDigits: 0,
                    }).format(toMajor(Number(analytics.expense)))}
                  />
                  <ChartPillHistogram
                    data={analytics.topCategories.map((category) => ({
                      label: category.label.slice(0, 8),
                      value: Number(category.value) / 100,
                    }))}
                    color={colors.primary}
                    height={64}
                    showLabels
                  />
                  <View style={{ width: '100%', gap: space.xs }}>
                    {analytics.topCategories.map((category) => (
                      <ListItem
                        key={category.label}
                        padded={false}
                        title={category.label}
                        icon="ellipse"
                        iconTone={category.color}
                        trailing={<Money value={category.value} size="body" />}
                      />
                    ))}
                  </View>
                </>
              )}
            </Card>
          </View>
        </>
      )}
    </Screen>
  );
}
