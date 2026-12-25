import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Button,
  Card,
  ChartDonut,
  ChartLegend,
  ChartPillHistogram,
  Chip,
  EmptyState,
  ErrorState,
  MeterRow,
  Money,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  effectiveFontScale,
  useTheme,
} from '../src/design-system';
import { alpha, space } from '../src/design-system/tokens';
import { useDigest, useInsights } from '../src/hooks/useAnalytics';
import { transactionKind, useTransactionFeed } from '../src/hooks/useQueries';
import { DrilldownSheet, type DrilldownData } from '../src/components/DrilldownSheet';
import { decimalToMinor, formatPaise, formatPercent } from '../src/lib/money';
import { selectionHaptic } from '../src/lib/haptics';

const TONE_ICON: Record<string, { icon: keyof typeof Ionicons.glyphMap; key: 'income' | 'warning' | 'info' }> = {
  positive: { icon: 'trending-up-outline', key: 'income' },
  warning: { icon: 'alert-circle-outline', key: 'warning' },
  neutral: { icon: 'information-circle-outline', key: 'info' },
};

const ACTION_ROUTE: Record<string, string> = {
  recurring: '/recurring',
  budgets: '/(tabs)/plan',
  reports: '/reports',
  charts: '/analytics',
  splits: '/splits',
  debts: '/(tabs)/debts',
  investments: '/(tabs)/investments',
  transactions: '/(tabs)/transactions',
  accounts: '/(tabs)/accounts',
};

export default function InsightsScreen() {
  const router = useRouter();
  const { colors, currency, locale, privacy, textScale, screenWidth } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5 || screenWidth < 340;
  const digest = useDigest();
  const insights = useInsights();
  const txFeed = useTransactionFeed({ limit: 300 });
  const [drilldown, setDrilldown] = useState<DrilldownData | null>(null);

  const monthKey = digest.data?.month ?? new Date().toISOString().slice(0, 7);
  const monthTx = useMemo(() => {
    const [yStr, mStr] = monthKey.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    const from = new Date(y, m - 1, 1, 0, 0, 0, 0);
    const to = new Date(y, m, 0, 23, 59, 59, 999);
    return (txFeed.data ?? []).filter((tx) => {
      const d = new Date(tx.date);
      return d >= from && d <= to;
    });
  }, [txFeed.data, monthKey]);

  const openCategory = (name: string, value: bigint) => {
    const needle = name.trim().toLowerCase();
    const matching = monthTx.filter((tx) =>
      tx.splits.some((s) => (s.account?.name ?? '').trim().toLowerCase() === needle),
    );
    const accountId = matching
      .flatMap((tx) => tx.splits)
      .find((s) => (s.account?.name ?? '').trim().toLowerCase() === needle)?.accountId;
    setDrilldown({
      kind: 'transactions',
      title: name,
      subtitle: 'Tap any entry to view or edit',
      total: value,
      totalLabel: 'Spent',
      tone: 'expense',
      transactions: matching,
      footerLabel: accountId ? 'Open ledger' : 'Open Activity',
      footerRoute: accountId ? `/ledger/${accountId}` : '/(tabs)/transactions',
    });
  };

  const income = decimalToMinor(digest.data?.income, currency);
  const expense = decimalToMinor(digest.data?.expense, currency);
  const net = income - expense;
  const previous = decimalToMinor(digest.data?.previousExpense, currency);

  const topCategories = useMemo(() => {
    const rows = digest.data?.topCategories ?? [];
    const largest = Math.max(1, ...rows.map((row) => Number(decimalToMinor(row.amount, currency))));
    return rows.slice(0, 6).map((row) => ({
      name: row.name,
      value: decimalToMinor(row.amount, currency),
      ratio: Number(decimalToMinor(row.amount, currency)) / largest,
      share: expense > 0n ? Number(decimalToMinor(row.amount, currency)) / Number(expense) : 0,
    }));
  }, [digest.data, currency, expense]);

  const monthLabel = digest.data?.month
    ? new Date(`${digest.data.month}-01T00:00:00`).toLocaleDateString(locale, { month: 'long', year: 'numeric' })
    : 'This month';

  const change = digest.data?.changePercent ?? null;

  return (
    <Screen
      title="Insights"
      eyebrow={monthLabel}
      info="insights"
      refreshing={digest.isRefetching || insights.isRefetching}
      onRefresh={() => {
        void digest.refetch();
        void insights.refetch();
      }}
    >
      {digest.error ? (
        <ErrorState message="We could not read this month yet." onRetry={() => void digest.refetch()} />
      ) : digest.isLoading ? (
        <SkeletonList rows={3} />
      ) : (
        <>
          <Card
            entering
            padding={space.xl}
            style={{
              gap: space.lg,
              overflow: 'hidden',
              borderColor: alpha(net >= 0n ? colors.income : colors.expense, 0.22),
            }}
          >
            <LinearGradient
              colors={[
                alpha(net >= 0n ? colors.income : colors.expense, 0.14),
                alpha(colors.primary, 0.05),
                'transparent',
              ]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.head}>
              <Text variant="eyebrow" tone="muted">
                NET THIS MONTH
              </Text>
              {change !== null ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Inspect spending change vs last month"
                  onPress={() => {
                    void selectionHaptic();
                    setDrilldown({
                      kind: 'transactions',
                      title: 'Spending vs last month',
                      subtitle:
                        previous > 0n && !privacy
                          ? `This month: ${formatPaise(expense, { currency, locale })} vs ${formatPaise(previous, { currency, locale })} last month`
                          : 'Spending entries recorded this month',
                      total: expense,
                      totalLabel: 'Spent this month',
                      tone: change > 0 ? 'expense' : 'income',
                      transactions: monthTx.filter((tx) => transactionKind(tx) === 'EXPENSE'),
                      footerLabel: 'Open Activity',
                      footerRoute: '/(tabs)/transactions',
                    });
                  }}
                >
                  <Chip
                    label={`${change > 0 ? '+' : ''}${formatPercent(change)} spend${
                      previous > 0n && !privacy
                        ? ` vs ${formatPaise(previous, { currency, locale, compact: true })}`
                        : ' vs last mo'
                    }`}
                    icon={change > 0 ? 'arrow-up' : 'arrow-down'}
                    tone={change > 0 ? 'expense' : 'income'}
                    compact
                  />
                </Pressable>
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                void selectionHaptic();
                setDrilldown({
                  kind: 'transactions',
                  title: `${monthLabel} entries`,
                  subtitle: 'Tap any entry to view or edit',
                  total: net,
                  totalLabel: 'Net this month',
                  signedTotal: true,
                  tone: net >= 0n ? 'income' : 'expense',
                  transactions: monthTx,
                  footerLabel: 'Open Activity',
                  footerRoute: '/(tabs)/transactions',
                });
              }}
            >
              <Money value={net} size="display" color={net >= 0n ? colors.income : colors.expense} animate />
            </Pressable>

            <View style={{ flexDirection: largeFont ? 'column' : 'row', gap: space.lg }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  void selectionHaptic();
                  setDrilldown({
                    kind: 'transactions',
                    title: 'Income this month',
                    subtitle: 'Tap any entry to view or edit',
                    total: income,
                    totalLabel: 'Total in',
                    tone: 'income',
                    transactions: monthTx.filter((tx) => transactionKind(tx) === 'INCOME'),
                    footerLabel: 'Open Activity',
                    footerRoute: '/(tabs)/transactions',
                  });
                }}
                style={({ pressed }) => [{ flex: largeFont ? undefined : 1, gap: 2, opacity: pressed ? 0.68 : 1 }]}
              >
                <Text variant="caption" tone="muted">
                  In
                </Text>
                <Money value={income} size="title" color={colors.income} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  void selectionHaptic();
                  setDrilldown({
                    kind: 'transactions',
                    title: 'Spending this month',
                    subtitle: 'Tap any entry to view or edit',
                    total: expense,
                    totalLabel: 'Total out',
                    tone: 'expense',
                    transactions: monthTx.filter((tx) => transactionKind(tx) === 'EXPENSE'),
                    footerLabel: 'Open Activity',
                    footerRoute: '/(tabs)/transactions',
                  });
                }}
                style={({ pressed }) => [{ flex: largeFont ? undefined : 1, gap: 2, opacity: pressed ? 0.68 : 1 }]}
              >
                <Text variant="caption" tone="muted">
                  Out
                </Text>
                <Money value={expense} size="title" color={colors.expense} />
              </Pressable>
              <View style={{ flex: largeFont ? undefined : 1, gap: 2 }}>
                <Text variant="caption" tone="muted">
                  Last month out
                </Text>
                <Money value={previous} size="title" />
              </View>
            </View>

            <Text variant="caption" tone="muted">
              {privacy
                ? 'Amounts are masked while privacy mode is on.'
                : net >= 0n
                  ? 'You kept more than you spent this month.'
                  : 'Spending ran ahead of income this month.'}
            </Text>
          </Card>

          <SectionHeader title="Where it went" hint="Largest categories this month" />
          {topCategories.length === 0 ? (
            <EmptyState
              icon="pie-chart-outline"
              title="No spending recorded yet"
              body="Add a transaction and this fills in with the categories that take the most."
              actionLabel="Add a transaction"
              onAction={() => router.push('/add-transaction')}
            />
          ) : (
            <Card
            entering
            padding={space.xl}
            style={{
              gap: space.lg,
              overflow: 'hidden',
              borderColor: alpha(net >= 0n ? colors.income : colors.expense, 0.22),
            }}
          >
            <LinearGradient
              colors={[
                alpha(net >= 0n ? colors.income : colors.expense, 0.14),
                alpha(colors.primary, 0.05),
                'transparent',
              ]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
            />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
                <ChartDonut
                  size={124}
                  thickness={14}
                  segments={topCategories.slice(0, 5).map((row, idx) => ({
                    label: row.name,
                    value: Number(row.value) / 100,
                    color: colors.categories[idx % colors.categories.length],
                  }))}
                  centerLabel="Top share"
                  centerValue={formatPercent((topCategories[0]?.share ?? 0) * 100)}
                />
                <View style={{ flex: 1 }}>
                  <ChartLegend
                    items={topCategories.slice(0, 5).map((row, idx) => ({
                      label: row.name,
                      color: colors.categories[idx % colors.categories.length],
                      value: formatPercent(row.share * 100),
                      onPress: () => openCategory(row.name, row.value),
                    }))}
                  />
                </View>
              </View>
              <ChartPillHistogram
                data={topCategories.map((row) => ({
                  label: row.name,
                  value: Number(row.value) / 100,
                }))}
                color={colors.primary}
                height={62}
                showLabels
                onSelect={(_point, idx) => {
                  const row = topCategories[idx];
                  if (row) openCategory(row.name, row.value);
                }}
              />
              {topCategories.map((row, idx) => (
                <Pressable
                  key={row.name}
                  accessibilityRole="button"
                  accessibilityLabel={`Inspect ${row.name} entries`}
                  onPress={() => {
                    void selectionHaptic();
                    openCategory(row.name, row.value);
                  }}
                  style={({ pressed }) => [{ opacity: pressed ? 0.68 : 1 }]}
                >
                  <MeterRow
                    label={row.name}
                    valueLabel={`${formatPercent(row.share * 100)}`}
                    value={row.ratio}
                    tone={colors.categories[idx % colors.categories.length]}
                  />
                </Pressable>
              ))}
            </Card>
          )}

          <SectionHeader title="Worth a look" hint="Patterns from the last few months" />
          {insights.isLoading ? (
            <SkeletonList rows={2} />
          ) : (insights.data?.insights.length ?? 0) === 0 ? (
            <EmptyState
              icon="sparkles-outline"
              title="Nothing stands out"
              body="Once there is a little history, habits, unusual charges and anomalies show up here."
            />
          ) : (
            <View style={{ gap: space.sm }}>
              {insights.data?.insights.map((insight) => {
                const tone = TONE_ICON[insight.tone] ?? TONE_ICON.neutral;
                const actionRoute = insight.action?.tab ? ACTION_ROUTE[insight.action.tab] : undefined;
                return (
                  <Card
                    key={insight.id}
                    padding={space.lg}
                    style={styles.insight}
                    onPress={actionRoute ? () => router.push(actionRoute as any) : undefined}
                  >
                    <View style={[styles.insightIcon, { backgroundColor: `${colors[tone.key]}1A` }]}>
                      <Ionicons name={tone.icon} size={18} color={colors[tone.key]} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.insightTitle}>
                        <Text variant="title" style={{ flex: 1 }}>
                          {insight.title}
                        </Text>
                        {insight.amount ? <Money value={decimalToMinor(insight.amount, currency)} size="body" /> : null}
                      </View>
                      <Text variant="caption" tone="muted">
                        {insight.detail}
                      </Text>
                      {insight.action ? (
                        <View style={styles.actionRow}>
                          <Text variant="caption" color={colors.primaryStrong}>
                            {insight.action.label}
                          </Text>
                          {actionRoute ? (
                            <Ionicons name="arrow-forward" size={13} color={colors.primaryStrong} />
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  </Card>
                );
              })}
            </View>
          )}

          <Button
            label="Open reports and statements"
            variant="tonal"
            icon="document-text-outline"
            onPress={() => router.push('/reports')}
          />
        </>
      )}
      <DrilldownSheet data={drilldown} onClose={() => setDrilldown(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  insight: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  insightIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  insightTitle: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
});
