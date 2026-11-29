import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import {
  Card,
  ChartAxis,
  ChartBars,
  ChartDonut,
  ChartLegend,
  ChartLine,
  DeltaChip,
  EmptyState,
  ErrorState,
  FabMenu,
  IconButton,
  ListItem,
  MeterRow,
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  SkeletonCard,
  SkeletonList,
  Text,
  useTheme,
} from '../../src/design-system';
import { space, radius } from '../../src/design-system/tokens';
import { useGetAccounts, useGetNotifications, useTransactionFeed, transactionAmount, transactionKind } from '../../src/hooks/useQueries';
import { useBudgets, useGoals, useSafeToSpend } from '../../src/hooks/useBudgets';
import { useDigest, useInsights, useNetWorthPoints } from '../../src/hooks/useAnalytics';
import {
  allocationByType,
  cashFlow,
  categoryTotals,
  monthBounds,
  monthlyCashFlow,
  netWorthTotals,
} from '../../src/lib/finance';
import { decimalToMinor, formatPaise, formatPercent, minor, percentChange, Paise } from '../../src/lib/money';
import { relativeDay } from '../../src/lib/format';

const RANGES = [
  { value: '1M', label: '1M' },
  { value: '3M', label: '3M' },
  { value: '6M', label: '6M' },
  { value: '1Y', label: '1Y' },
] as const;

type Range = (typeof RANGES)[number]['value'];
const RANGE_DAYS: Record<Range, number> = { '1M': 31, '3M': 92, '6M': 183, '1Y': 366 };

export default function HomeScreen() {
  const router = useRouter();
  const { colors, privacy, togglePrivacy, currency, locale } = useTheme();
  const [range, setRange] = useState<Range>('3M');

  const accounts = useGetAccounts();
  const points = useNetWorthPoints();
  const transactions = useTransactionFeed({});
  const budgets = useBudgets();
  const safeToSpend = useSafeToSpend();
  const goals = useGoals();
  const insights = useInsights();
  const digest = useDigest();
  const notifications = useGetNotifications();

  const accountsList = accounts.data ?? [];
  const txList = transactions.data ?? [];
  const totals = useMemo(() => netWorthTotals(accountsList), [accountsList]);
  const month = useMemo(() => monthBounds(0), []);
  const flow = useMemo(() => cashFlow(txList, month.from, month.to), [txList, month]);
  const previousFlow = useMemo(() => {
    const previous = monthBounds(-1);
    return cashFlow(txList, previous.from, previous.to);
  }, [txList]);
  const trend = percentChange(previousFlow.expense, flow.expense);
  const allocation = useMemo(() => allocationByType(accountsList), [accountsList]);
  const months = useMemo(() => monthlyCashFlow(txList, 6), [txList]);
  const topCategories = useMemo(
    () => categoryTotals(txList, accountsList, { from: month.from, to: month.to, type: 'EXPENSE' }).slice(0, 3),
    [txList, accountsList, month],
  );

  const chartPoints = useMemo(() => {
    const series = points.data ?? [];
    const cutoff = Date.now() - RANGE_DAYS[range] * 86_400_000;
    const filtered = series.filter((point) => new Date(point.date).getTime() >= cutoff);
    const rows = filtered.length > 1 ? filtered : series.slice(-12);
    return rows.map((point) => ({
      label: relativeDay(point.date),
      value: point.netWorth,
    }));
  }, [points.data, range]);

  const recent = useMemo(() => txList.slice(0, 5), [txList]);
  const unread = notifications.data?.unread ?? 0;
  const budgetList = budgets.data ?? [];
  const firstBudget = budgetList[0];
  const goalList = goals.data ?? [];
  const insightList = insights.data?.insights ?? [];
  const safe = safeToSpend.data;

  const heroLoading = accounts.isLoading || points.isLoading;
  const hasAccounts = accountsList.length > 0;
  const error = accounts.error || transactions.error;

  return (
    <Screen
      title="Your money today"
      eyebrow={new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
      refreshing={accounts.isRefetching || transactions.isRefetching}
      onRefresh={() => {
        void accounts.refetch();
        void transactions.refetch();
        void points.refetch();
      }}
      right={
        <>
          <IconButton
            icon={privacy ? 'eye-off' : 'eye'}
            label={privacy ? 'Show balances' : 'Hide balances'}
            variant="tonal"
            onPress={togglePrivacy}
          />
          <IconButton
            icon="search"
            label="Search"
            variant="tonal"
            onPress={() => router.push('/search')}
          />
          <IconButton
            icon="notifications-outline"
            label={`Notifications${unread ? `, ${unread} unread` : ''}`}
            variant="tonal"
            badge={unread}
            onPress={() => router.push('/notifications')}
          />
        </>
      }
    >
      {error ? (
        <ErrorState
          message="Your dashboard could not refresh. Balances below may be out of date."
          onRetry={() => {
            void accounts.refetch();
            void transactions.refetch();
          }}
        />
      ) : null}

      {heroLoading ? (
        <SkeletonCard height={230} />
      ) : (
        <Animated.View entering={FadeInDown.duration(320)}>
          <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.heroTop}>
              <View style={{ gap: 2 }}>
                <Text variant="eyebrow" tone="muted" style={styles.caps}>
                  Net worth
                </Text>
                <Money value={totals.netWorth} size="display" animate style={{ color: colors.foreground }} />
              </View>
              <DeltaChip
                label={
                  trend === null
                    ? 'No prior month'
                    : `${formatPercent(trend)} spend`
                }
                tone={trend === null ? 'muted' : trend > 0 ? 'expense' : 'income'}
                icon={trend === null ? 'remove' : trend > 0 ? 'arrow-up' : 'arrow-down'}
              />
            </View>

            <View style={styles.splitRow}>
              <View style={styles.splitCell}>
                <Text variant="caption" tone="muted">
                  Assets
                </Text>
                <Money value={totals.assets} size="title" tone="assets" />
              </View>
              <View style={[styles.rule, { backgroundColor: colors.border }]} />
              <View style={styles.splitCell}>
                <Text variant="caption" tone="muted">
                  Liabilities
                </Text>
                <Money value={totals.liabilities} size="title" tone="liabilities" />
              </View>
              <View style={[styles.rule, { backgroundColor: colors.border }]} />
              <View style={styles.splitCell}>
                <Text variant="caption" tone="muted">
                  Cash on hand
                </Text>
                <Money value={totals.liquid} size="title" tone="assets" />
              </View>
            </View>

            <ChartLine
              data={chartPoints}
              height={138}
              color={colors.primary}
              formatValue={(value) => formatPaise(minor(Math.round(value)), { currency, locale, compact: true })}
              emptyLabel="Net worth history appears after your first snapshot"
            />
            {chartPoints.length > 1 ? (
              <ChartAxis
                labels={[
                  chartPoints[0].label,
                  chartPoints[Math.floor(chartPoints.length / 2)].label,
                  chartPoints[chartPoints.length - 1].label,
                ]}
              />
            ) : null}
            <SegmentedControl options={RANGES} value={range} onChange={setRange} dense />
          </View>
        </Animated.View>
      )}

      <View style={styles.quickRow}>
        <QuickAction icon="add" label="Add" hint="Expense, income, transfer" onPress={() => router.push('/add-transaction')} tone={colors.primary} />
        <QuickAction icon="trending-up" label="Insights" hint="Where money went" onPress={() => router.push('/insights')} tone={colors.investments} />
        <QuickAction icon="document-text-outline" label="Reports" hint="P&L, balance sheet" onPress={() => router.push('/reports')} tone={colors.equity} />
      </View>

      {!hasAccounts && !accounts.isLoading ? (
        <Card>
          <EmptyState
            icon="wallet-outline"
            title="Add your first account"
            body="Add the account you spend from. Budgets, net worth and reports build on it."
            actionLabel="Add account"
            onAction={() => router.push('/add-account')}
          />
        </Card>
      ) : null}

      <SectionHeader
        title="This month"
        eyebrow="Cash flow"
        action={
          <Pressable onPress={() => router.push('/insights')} accessibilityRole="button" accessibilityLabel="Open insights">
            <Text variant="label" color={colors.primaryStrong}>
              Details
            </Text>
          </Pressable>
        }
      />
      <Card style={{ gap: space.md }}>
        <View style={styles.splitRow}>
          <View style={styles.splitCell}>
            <Text variant="caption" tone="muted">
              In
            </Text>
            <Money value={flow.income} size="h2" tone="income" />
          </View>
          <View style={[styles.rule, { backgroundColor: colors.border }]} />
          <View style={styles.splitCell}>
            <Text variant="caption" tone="muted">
              Out
            </Text>
            <Money value={flow.expense} size="h2" tone="expense" />
          </View>
          <View style={[styles.rule, { backgroundColor: colors.border }]} />
          <View style={styles.splitCell}>
            <Text variant="caption" tone="muted">
              Saved
            </Text>
            <Money value={flow.net} size="h2" tone={flow.net >= 0n ? 'income' : 'expense'} />
          </View>
        </View>
        <ChartBars
          data={months.map((bucket) => ({
            label: bucket.label,
            income: Number(bucket.income),
            expense: Number(bucket.expense),
          }))}
          height={112}
          formatValue={(value) => formatPaise(minor(Math.round(value)), { currency, locale, compact: true })}
        />
        <Text variant="caption" tone="muted">
          {digest.data
            ? `Income ${formatPaise(decimalToMinor(digest.data.income))} against ${formatPaise(decimalToMinor(digest.data.expense))} spent — ${formatPercent(digest.data.changePercent)} versus last month.`
            : `Six months of cash flow. ${formatPercent(trend)} change in spending against last month.`}
        </Text>
      </Card>

      <SectionHeader
        title="Safe to spend"
        eyebrow="Budget pulse"
        action={
          <Pressable onPress={() => router.push('/(tabs)/plan')} accessibilityRole="button" accessibilityLabel="Open budgets">
            <Text variant="label" color={colors.primaryStrong}>
              {budgetList.length ? 'Manage' : 'Set up'}
            </Text>
          </Pressable>
        }
      />
      {budgets.isLoading ? (
        <SkeletonCard />
      ) : firstBudget ? (
        <Card>
          <View style={styles.safeRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="caption" tone="muted">
                Per day for the next {safe?.horizonDays ?? firstBudget.daysLeft} days
              </Text>
              <Money value={minor(safe?.safeToSpendPaise ?? firstBudget.totalRemainingPaise)} size="h1" animate />
            </View>
            <View style={[styles.paceDot, { backgroundColor: firstBudget.pace === 'OVER' ? colors.expense : firstBudget.pace === 'WATCH' ? colors.warning : colors.income }]}>
              <Text variant="caption" color={colors.background}>
                {firstBudget.pace.replace('_', ' ').toLowerCase()}
              </Text>
            </View>
          </View>
          <View style={{ gap: space.lg, marginTop: space.lg }}>
            {firstBudget.items.slice(0, 3).map((item) => (
              <MeterRow
                key={item.id}
                label={item.name}
                valueLabel={`${formatPaise(minor(item.spentPaise), { currency, locale, compact: true })} / ${formatPaise(minor(item.limitPaise), { currency, locale, compact: true })}`}
                caption={
                  item.remainingPaise.startsWith('-')
                    ? `${formatPaise(-minor(item.remainingPaise), { currency, locale })} over`
                    : `${formatPaise(minor(item.remainingPaise), { currency, locale })} left`
                }
                value={Math.min(1, item.percentUsed / 100)}
                tone={item.pace === 'OVER' ? colors.expense : item.pace === 'WATCH' ? colors.warning : colors.income}
              />
            ))}
          </View>
        </Card>
      ) : (
        <Card>
          <EmptyState
            compact
            icon="pie-chart-outline"
            title="No budget for this month"
            body="Set limits on the three places money leaks, and FinTrack tells you what is safe to spend each day."
            actionLabel="Create a budget"
            onAction={() => router.push('/(tabs)/plan')}
          />
        </Card>
      )}

      {goalList.length > 0 ? (
        <>
          <SectionHeader title="Goals" eyebrow="On the way" action={
            <Pressable onPress={() => router.push('/(tabs)/plan')} accessibilityRole="button" accessibilityLabel="Open goals">
              <Text variant="label" color={colors.primaryStrong}>All goals</Text>
            </Pressable>
          } />
          <Card>
            <View style={{ gap: space.lg }}>
              {goalList.slice(0, 2).map((goal) => (
                <MeterRow
                  key={goal.id}
                  label={goal.name}
                  valueLabel={formatPercent(goal.percentComplete)}
                  caption={
                    goal.requiredMonthlyPaise
                      ? `${formatPaise(minor(goal.requiredMonthlyPaise), { currency, locale })} a month to land on time`
                      : `${formatPaise(minor(goal.remainingPaise), { currency, locale })} to go`
                  }
                  value={Math.min(1, goal.percentComplete / 100)}
                  tone={colors.savings}
                />
              ))}
            </View>
          </Card>
        </>
      ) : null}

      {allocation.length > 0 ? (
        <>
          <SectionHeader title="Where it sits" eyebrow="Allocation" />
          <Card>
            <View style={styles.donutRow}>
              <ChartDonut
                segments={allocation.slice(0, 5).map((slice, index) => ({
                  label: slice.label,
                  value: Number(slice.value),
                  color: colors.categories[index % colors.categories.length],
                }))}
                centerLabel="Assets"
                centerValue={formatPaise(totals.assets, { currency, locale, compact: true })}
              />
              <View style={{ flex: 1 }}>
                <ChartLegend
                  items={allocation.slice(0, 5).map((slice, index) => ({
                    label: slice.label,
                    color: colors.categories[index % colors.categories.length],
                    value: formatPercent(slice.share * 100),
                  }))}
                />
              </View>
            </View>
          </Card>
        </>
      ) : null}

      <SectionHeader
        title="Recent activity"
        eyebrow="Latest five"
        action={
          <Pressable onPress={() => router.push('/(tabs)/transactions')} accessibilityRole="button" accessibilityLabel="Open all transactions">
            <Text variant="label" color={colors.primaryStrong}>
              See all
            </Text>
          </Pressable>
        }
      />
      {transactions.isLoading ? (
        <SkeletonList rows={4} />
      ) : recent.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon="receipt-outline"
            title="Nothing recorded yet"
            body="Add your first expense and this screen starts telling you where the money goes."
            actionLabel="Add transaction"
            onAction={() => router.push('/add-transaction')}
          />
        </Card>
      ) : (
        <Card padding={0}>
          <View style={{ paddingHorizontal: space.lg }}>
            {recent.map((entry, index) => {
              const kind = transactionKind(entry);
              const amount = transactionAmount(entry);
              const category = entry.splits.find((split) => split.account?.type === kind)?.account?.name;
              return (
                <ListItem
                  key={entry.id}
                  title={entry.description || 'Untitled'}
                  subtitle={`${category ?? 'Transfer'} · ${relativeDay(entry.date)}`}
                  icon={kind === 'INCOME' ? 'arrow-down-circle-outline' : kind === 'EXPENSE' ? 'cart-outline' : 'swap-horizontal-outline'}
                  iconTone={kind === 'INCOME' ? colors.income : kind === 'EXPENSE' ? colors.expense : colors.primary}
                  divider={index !== recent.length - 1}
                  onPress={() => router.push(`/edit-transaction/${entry.id}`)}
                  trailing={
                    <Money
                      value={kind === 'EXPENSE' ? -amount : amount}
                      signed
                      tone={kind === 'INCOME' ? 'income' : kind === 'EXPENSE' ? 'expense' : 'default'}
                    />
                  }
                />
              );
            })}
          </View>
        </Card>
      )}

      {topCategories.length > 0 ? (
        <Card variant="outline">
          <Text variant="caption" tone="muted" style={styles.caps}>
            Top categories this month
          </Text>
          <View style={{ gap: space.sm, marginTop: space.sm }}>
            {topCategories.map((row) => (
              <View key={row.account.id} style={styles.categoryRow}>
                <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
                  {row.account.name}
                </Text>
                <Text variant="caption" tone="muted">
                  {formatPercent(row.share * 100)}
                </Text>
                <Money value={row.total} size="caption" />
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {insightList.length > 0 ? (
        <Card accent={colors.primary} variant="tonal">
          <View style={{ gap: space.xs }}>
            <Text variant="caption" tone="primary">
              {insightList[0].title ?? 'Insight'}
            </Text>
            <Text variant="body">{insightList[0].detail}</Text>
            <Pressable onPress={() => router.push('/insights')} accessibilityRole="button" accessibilityLabel="Open insights">
              <Text variant="label" color={colors.primaryStrong} style={{ marginTop: space.xs }}>
                All insights
              </Text>
            </Pressable>
          </View>
        </Card>
      ) : null}

      <FabMenu
        label="Quick add"
        style={{ marginTop: space.sm }}
        actions={[
          { label: 'Expense', icon: 'cart-outline', tone: colors.expense, onPress: () => router.push('/add-transaction?type=EXPENSE') },
          { label: 'Income', icon: 'cash-outline', tone: colors.income, onPress: () => router.push('/add-transaction?type=INCOME') },
          { label: 'Transfer', icon: 'swap-horizontal', onPress: () => router.push('/add-transaction?type=TRANSFER') },
        ]}
      />
    </Screen>
  );
}

function QuickAction({
  icon,
  label,
  hint,
  onPress,
  tone,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint: string;
  onPress: () => void;
  tone: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} — ${hint}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.quickCard,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={[styles.quickIcon, { backgroundColor: `${tone}24` }]}>
        <Ionicons name={icon} size={18} color={tone} />
      </View>
      <Text variant="label" numberOfLines={1}>
        {label}
      </Text>
      <Text variant="caption" tone="muted" numberOfLines={2}>
        {hint}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hero: {
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.lg,
    gap: space.md,
  },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  splitCell: { flex: 1, gap: 2 },
  rule: { width: StyleSheet.hairlineWidth, height: 28 },
  caps: { textTransform: 'uppercase' },
  quickRow: { flexDirection: 'row', gap: space.sm },
  quickCard: {
    flex: 1,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.md,
    gap: space.xs,
    minHeight: 104,
  },
  quickIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  safeRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  paceDot: { paddingHorizontal: space.sm, paddingVertical: 3, borderRadius: radius.pill },
  donutRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
