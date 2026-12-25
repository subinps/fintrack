import React, { useMemo, useState } from 'react';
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
import { useGetTransactions, type Transaction } from '../src/hooks/useQueries';
import { DrilldownSheet, type DrilldownData } from '../src/components/DrilldownSheet';
import { minor, sumPaise, type Paise } from '../src/lib/money';

const MONTHS = 6;

export default function AnalyticsScreen() {
  const router = useRouter();
  const { colors, locale, currency } = useTheme();
  const { data: transactions, isLoading, error, isRefetching, refetch } = useGetTransactions();
  const [drilldown, setDrilldown] = useState<DrilldownData | null>(null);

  const analytics = useMemo(() => {
    const buckets = new Map<
      string,
      { key: string; year: number; month: number; label: string; income: Paise; expense: Paise; tx: Transaction[] }
    >();
    const categories = new Map<string, { label: string; value: Paise; accountId?: number; tx: Transaction[] }>();
    const now = new Date();
    for (let index = MONTHS - 1; index >= 0; index -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
      const key = `${date.getFullYear()}-${date.getMonth()}`;
      buckets.set(key, {
        key,
        year: date.getFullYear(),
        month: date.getMonth(),
        label: date.toLocaleDateString(locale, { month: 'short' }),
        income: 0n,
        expense: 0n,
        tx: [],
      });
    }

    const windowTx: Transaction[] = [];
    (transactions ?? []).forEach((transaction) => {
      const date = new Date(transaction.date);
      if (Number.isNaN(date.getTime())) return;
      const key = `${date.getFullYear()}-${date.getMonth()}`;
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.tx.push(transaction);
        windowTx.push(transaction);
      }
      transaction.splits.forEach((split) => {
        const amount = minor(split.amount);
        if (split.account?.type === 'INCOME') {
          if (bucket) bucket.income -= amount;
        } else if (split.account?.type === 'EXPENSE') {
          if (bucket) bucket.expense += amount;
          const name = split.account?.name ?? 'Uncategorised';
          const catKey = name.trim().toLowerCase();
          const current = categories.get(catKey);
          if (current) {
            current.value += amount;
            if (!current.tx.some((t) => t.id === transaction.id)) current.tx.push(transaction);
          } else {
            categories.set(catKey, {
              label: name,
              value: amount,
              accountId: split.accountId,
              tx: [transaction],
            });
          }
        }
      });
    });

    const months = [...buckets.values()];
    const topCategories = [...categories.values()]
      .filter((entry) => entry.value > 0n)
      .sort((a, b) => (b.value > a.value ? 1 : -1))
      .slice(0, 5)
      .map((entry, index) => ({
        ...entry,
        color: [colors.primary, colors.info, colors.warning, colors.income, colors.expense][index % 5],
      }));

    return {
      months,
      windowTx,
      topCategories,
      income: sumPaise(months.map((month) => month.income)),
      expense: sumPaise(months.map((month) => month.expense)),
    };
  }, [transactions, locale, colors]);

  const net = analytics.income - analytics.expense;
  const toMajor = (value: number) => value / 100;

  const openMonth = (idx: number) => {
    const bucket = analytics.months[idx];
    if (!bucket) return;
    const monthNet = bucket.income - bucket.expense;
    setDrilldown({
      kind: 'transactions',
      title: `${bucket.label} ${bucket.year}`,
      subtitle: 'Tap any entry to view or edit',
      total: monthNet,
      totalLabel: 'Net flow',
      signedTotal: true,
      tone: monthNet >= 0n ? 'income' : 'expense',
      transactions: bucket.tx,
      footerLabel: 'Open Activity',
      footerRoute: '/(tabs)/transactions',
    });
  };

  const openCategory = (cat: (typeof analytics.topCategories)[number]) => {
    setDrilldown({
      kind: 'transactions',
      title: cat.label,
      subtitle: 'Expense entries · Tap any to edit',
      total: cat.value,
      totalLabel: 'Total spent',
      tone: 'expense',
      transactions: cat.tx,
      footerLabel: cat.accountId ? 'Open ledger' : undefined,
      footerRoute: cat.accountId ? `/ledger/${cat.accountId}` : undefined,
    });
  };

  return (
    <Screen
      title="Analytics"
      eyebrow={`Last ${MONTHS} months`}
      info="analytics"
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      headerExtra={
        <Card
          padding={space.xl}
          style={{ gap: space.xs }}
          accessibilityLabel="Inspect 6-month transactions"
          onPress={() =>
            setDrilldown({
              kind: 'transactions',
              title: `Last ${MONTHS} months`,
              subtitle: 'Tap any entry to view or edit',
              total: net,
              totalLabel: 'Net flow',
              signedTotal: true,
              tone: net >= 0n ? 'income' : 'expense',
              transactions: analytics.windowTx,
              footerLabel: 'Open Reports',
              footerRoute: '/reports',
            })
          }
        >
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
          title="Nothing to chart yet"
          body="Add a few entries and this page fills with monthly trends and where your money goes."
          actionLabel="Add transaction"
          onAction={() => router.push('/add-transaction')}
        />
      ) : (
        <>
          <View style={{ gap: space.sm }}>
            <SectionHeader title="Income vs expense" hint="Tap any month label for entries" />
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
                onPressIndex={openMonth}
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
            <SectionHeader title="Top expense categories" hint="Tap any category to see entries" />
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
                    onSelect={(_point, idx) => {
                      const cat = analytics.topCategories[idx];
                      if (cat) openCategory(cat);
                    }}
                  />
                  <View style={{ width: '100%', gap: space.xs }}>
                    {analytics.topCategories.map((category) => (
                      <ListItem
                        key={category.label}
                        padded={false}
                        title={category.label}
                        icon="ellipse"
                        iconTone={category.color}
                        chevron
                        onPress={() => openCategory(category)}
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

      <DrilldownSheet data={drilldown} onClose={() => setDrilldown(null)} />
    </Screen>
  );
}
