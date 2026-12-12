import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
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
  useTheme,
} from '../src/design-system';
import { alpha, space } from '../src/design-system/tokens';
import { useDigest, useInsights } from '../src/hooks/useAnalytics';
import { decimalToMinor, formatPercent, minor } from '../src/lib/money';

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
  const { colors, currency, locale, privacy } = useTheme();
  const digest = useDigest();
  const insights = useInsights();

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
                <Chip
                  label={`${change > 0 ? '+' : ''}${formatPercent(change)} spend`}
                  icon={change > 0 ? 'arrow-up' : 'arrow-down'}
                  tone={change > 0 ? 'expense' : 'income'}
                  compact
                />
              ) : null}
            </View>

            <Money value={net} size="display" color={net >= 0n ? colors.income : colors.expense} animate />

            <View style={{ flexDirection: 'row', gap: space.lg }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="caption" tone="muted">
                  In
                </Text>
                <Money value={income} size="title" color={colors.income} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="caption" tone="muted">
                  Out
                </Text>
                <Money value={expense} size="title" color={colors.expense} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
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
                    }))}
                  />
                </View>
              </View>
              <ChartPillHistogram
                data={topCategories.map((row) => ({
                  label: row.name.slice(0, 7),
                  value: Number(row.value) / 100,
                }))}
                color={colors.primary}
                height={62}
                showLabels
              />
              {topCategories.map((row, idx) => (
                <MeterRow
                  key={row.name}
                  label={row.name}
                  valueLabel={`${formatPercent(row.share * 100)}`}
                  value={row.ratio}
                  tone={colors.categories[idx % colors.categories.length]}
                />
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
