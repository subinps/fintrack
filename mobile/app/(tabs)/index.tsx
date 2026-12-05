import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import {
  AppBarAction,
  Button,
  Card,
  ChartAxis,
  ChartBars,
  ChartDonut,
  ChartLegend,
  ChartLine,
  ChartRingsRow,
  DeltaChip,
  EmptyState,
  ErrorState,
  ListItem,
  MeterRow,
  Money,
  ProgressBar,
  Screen,
  SectionHeader,
  SegmentedControl,
  SkeletonCard,
  SkeletonList,
  Text,
  paceColor,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { space, radius } from '../../src/design-system/tokens';
import { useGetAccounts, useGetNetWorthTimeline, useGetNotifications, useTransactionFeed, transactionAmount, transactionKind } from '../../src/hooks/useQueries';
import { useBudgets, useGoals, useSafeToSpend } from '../../src/hooks/useBudgets';
import { useBudgetPlans } from '../../src/hooks/useBudgetPlans';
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
const RANGE_MONTHS: Record<Range, number> = { '1M': 1, '3M': 3, '6M': 6, '1Y': 12 };

function HomeScreenContent() {
  const router = useRouter();
  const { colors, privacy, togglePrivacy, currency, locale, reduceMotion } = useTheme();
  const [range, setRange] = useState<Range>('3M');

  const accounts = useGetAccounts();
  const points = useNetWorthPoints();
  const timeline = useGetNetWorthTimeline(RANGE_MONTHS[range]);
  const transactions = useTransactionFeed({ limit: 200 });
  const budgets = useBudgets();
  const budgetPlans = useBudgetPlans();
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
    const timelinePoints = timeline.data?.points ?? [];
    if (timelinePoints.length > 0) {
      return timelinePoints.map((point) => ({
        label: point.label,
        value: point.netWorth,
      }));
    }
    const series = points.data ?? [];
    const cutoff = Date.now() - RANGE_DAYS[range] * 86_400_000;
    const filtered = series.filter((point) => new Date(point.date).getTime() >= cutoff);
    const rows = filtered.length > 1 ? filtered : series.slice(-12);
    return rows.map((point) => ({
      label: new Date(point.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      value: point.netWorth,
    }));
  }, [timeline.data, points.data, range]);

  const recent = useMemo(() => txList.slice(0, 5), [txList]);
  const unread = notifications.data?.unread ?? 0;
  const budgetList = budgets.data ?? [];
  const activePlan = budgetPlans.data?.[0];
  const firstBudget = budgetList[0];
  const goalList = goals.data ?? [];
  const insightList = insights.data?.insights ?? [];
  const safe = safeToSpend.data;

  const heroLoading = accounts.isLoading || (timeline.isLoading && points.isLoading);
  const hasAccounts = accountsList.length > 0;
  const error = accounts.error || transactions.error;

  return (
    <Screen
      title="Overview"
      subtitle={new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
      refreshing={accounts.isRefetching || transactions.isRefetching || timeline.isRefetching}
      onSwipeLeft={() => router.navigate('/(tabs)/transactions')}
      onRefresh={() => {
        void accounts.refetch();
        void transactions.refetch();
        void timeline.refetch();
        void points.refetch();
        void budgets.refetch();
        void budgetPlans.refetch();
        void safeToSpend.refetch();
      }}
      right={
        <>
          <AppBarAction
            icon={privacy ? 'eye-off' : 'eye'}
            label={privacy ? 'Show balances' : 'Hide balances'}
            onPress={togglePrivacy}
          />
          <AppBarAction icon="search" label="Search" onPress={() => router.push('/search')} />
          <AppBarAction
            icon="notifications-outline"
            label={`Notifications${unread ? `, ${unread} unread` : ''}`}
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
        <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(280)}>
          <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.heroTop}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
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

      <View>
        <Button
          label="Add transaction"
          icon="add-circle-outline"
          size="lg"
          fullWidth
          onPress={() => router.push('/add-transaction')}
        />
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
          <Pressable
            onPress={() => router.push('/insights')}
            accessibilityRole="button"
            accessibilityLabel="Open insights"
            hitSlop={8}
            android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
            style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }]}
          >
            <Text variant="label" color={colors.primaryStrong}>
              Details
            </Text>
          </Pressable>
        }
      />
      <View>
        <Card style={{ gap: space.md }}>
          <View style={styles.flowLine}>
            <Text variant="caption" tone="muted">
              In
            </Text>
            <Money value={flow.income} size="body" tone="income" compact />
            <Text variant="caption" tone="muted">
              ·
            </Text>
            <Text variant="caption" tone="muted">
              Out
            </Text>
            <Money value={flow.expense} size="body" tone="expense" compact />
            <Text variant="caption" tone="muted">
              ·
            </Text>
            <Text variant="caption" tone="muted">
              Saved
            </Text>
            <Money value={flow.net} size="body" tone={flow.net >= 0n ? 'income' : 'expense'} compact signed />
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
          <View style={{ marginTop: space.xs }}>
            <Text variant="caption" tone="muted">
              {digest.data
                ? digest.data.changePercent === null
                  ? `Income ${formatPaise(decimalToMinor(digest.data.income))} against ${formatPaise(decimalToMinor(digest.data.expense))} spent this month.`
                  : `Income ${formatPaise(decimalToMinor(digest.data.income))} against ${formatPaise(decimalToMinor(digest.data.expense))} spent — ${formatPercent(digest.data.changePercent)} versus last month.`
                : trend === null
                  ? 'Six months of cash flow. No prior month to compare.'
                  : `Six months of cash flow. Spending ${formatPercent(trend)} vs last month.`}
            </Text>
          </View>
        </Card>
      </View>

      <SectionHeader
        title="Safe to spend"
        eyebrow="Budget pulse"
        action={
          <Pressable
            onPress={() => router.push('/(tabs)/plan')} accessibilityRole="button" accessibilityLabel="Open budgets"
            hitSlop={8}
            android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
            style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }]}
          >
            <Text variant="label" color={colors.primaryStrong}>
              {activePlan || budgetList.length ? 'Manage' : 'Set up'}
            </Text>
          </Pressable>
        }
      />
      {!activePlan && !firstBudget && (budgetPlans.isLoading || budgets.isLoading) ? (
        <SkeletonCard />
      ) : activePlan ? (
        <Card onPress={() => router.push('/(tabs)/plan')} style={{ gap: space.md }}>
          <View style={styles.safeRow}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text variant="eyebrow" tone="muted" numberOfLines={1}>
                {activePlan.name} · {activePlan.monthKey}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.xs, flexWrap: 'wrap' }}>
                <Money value={minor(activePlan.totalSpentPaise)} size="h2" />
                <Text variant="caption" tone="muted">
                  of {formatPaise(minor(activePlan.totalTargetPaise), { currency, locale, compact: true })}
                </Text>
              </View>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 2 }}>
              <Text variant="caption" tone="muted">
                {activePlan.daysLeft}d left
              </Text>
              <Money
                value={minor(activePlan.totalRemainingPaise)}
                size="title"
                tone={minor(activePlan.totalRemainingPaise) < 0n ? 'expense' : 'income'}
              />
            </View>
          </View>
          <ProgressBar
            value={
              minor(activePlan.totalTargetPaise) > 0n
                ? Math.min(1, Number(activePlan.totalSpentPaise) / Number(activePlan.totalTargetPaise))
                : 0
            }
            tone={minor(activePlan.totalSpentPaise) > minor(activePlan.totalTargetPaise) ? colors.expense : colors.primary}
            height={8}
          />
          {safe ? (
            <Text variant="caption" tone="muted">
              Safe to spend: {formatPaise(minor(safe.safeToSpendPaise) / BigInt(Math.max(1, safe.horizonDays)), { currency, locale, compact: true })}/day ({safe.horizonDays}d)
            </Text>
          ) : null}
          {activePlan.lines.filter((line) => !line.parentId).length > 0 ? (
            <View style={{ gap: space.md }}>
              <ChartRingsRow
                items={activePlan.lines
                  .filter((line) => !line.parentId)
                  .slice(0, 3)
                  .map((line) => {
                    const target = minor(line.effectiveTargetPaise);
                    const spent = minor(line.spentPaise);
                    const title = line.label ?? (line.accountNames.join(', ') || 'Line');
                    return {
                      key: String(line.id),
                      label: title,
                      valueLabel: formatPaise(spent, { currency, locale, compact: true }),
                      progress: target === 0n ? 0 : Math.min(1, Number(spent) / Number(target)),
                      color: paceColor(colors, line.pace),
                      onPress: () => router.push('/(tabs)/plan'),
                    };
                  })}
              />
              {activePlan.lines
                .filter((line) => !line.parentId)
                .slice(0, 3)
                .map((line) => {
                  const target = minor(line.effectiveTargetPaise);
                  const spent = minor(line.spentPaise);
                  const title = line.label ?? (line.accountNames.join(', ') || 'Line');
                  return (
                    <MeterRow
                      key={line.id}
                      label={title}
                      valueLabel={`${formatPaise(spent, { currency, locale, compact: true })} / ${formatPaise(target, { currency, locale, compact: true })}`}
                      caption={
                        line.remainingPaise.startsWith('-')
                          ? `${formatPaise(-minor(line.remainingPaise), { currency, locale })} over`
                          : `${formatPaise(minor(line.remainingPaise), { currency, locale })} left`
                      }
                      value={target === 0n ? 0 : Math.min(1, Number(spent) / Number(target))}
                      tone={paceColor(colors, line.pace)}
                    />
                  );
                })}
            </View>
          ) : null}
        </Card>
      ) : firstBudget ? (
        <Card onPress={() => router.push(`/budget/${firstBudget.id}`)}>
          <View style={styles.safeRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="caption" tone="muted">
                Per day for the next {safe?.horizonDays ?? firstBudget.daysLeft} days
              </Text>
              <Money
                value={
                  safe
                    ? minor(safe.safeToSpendPaise) / BigInt(Math.max(1, safe.horizonDays))
                    : minor(firstBudget.totalRemainingPaise) / BigInt(Math.max(1, firstBudget.daysLeft))
                }
                size="h1"
                animate
              />
            </View>
            <View style={[styles.paceDot, { backgroundColor: firstBudget.pace === 'OVER' ? colors.expense : firstBudget.pace === 'WATCH' ? colors.warning : colors.income }]}>
              <Text variant="caption" color={colors.background}>
                {firstBudget.pace.replace('_', ' ').toLowerCase()}
              </Text>
            </View>
          </View>
          <View style={{ gap: space.lg, marginTop: space.lg }}>
            {firstBudget.items.length > 0 ? (
              <ChartRingsRow
                items={firstBudget.items.slice(0, 3).map((item) => ({
                  key: String(item.id),
                  label: item.name,
                  valueLabel: formatPaise(minor(item.spentPaise), { currency, locale, compact: true }),
                  progress: Math.min(1, item.percentUsed / 100),
                  color: item.pace === 'OVER' ? colors.expense : item.pace === 'WATCH' ? colors.warning : colors.income,
                  onPress: () => router.push(`/budget/${firstBudget.id}`),
                }))}
              />
            ) : null}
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
            <Pressable
            onPress={() => router.push('/(tabs)/plan')} accessibilityRole="button" accessibilityLabel="Open goals"
            hitSlop={8}
            android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
            style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }]}
          >
              <Text variant="label" color={colors.primaryStrong}>All goals</Text>
            </Pressable>
          } />
          <Card>
            <View style={{ gap: space.lg }}>
              <ChartRingsRow
                items={goalList.slice(0, 3).map((goal) => ({
                  key: String(goal.id),
                  label: goal.name,
                  valueLabel: formatPercent(goal.percentComplete),
                  progress: Math.min(1, goal.percentComplete / 100),
                  color: colors.savings,
                  icon: 'flag-outline',
                  onPress: () => router.push('/(tabs)/plan'),
                }))}
              />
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
          <Pressable
            onPress={() => router.push('/(tabs)/transactions')} accessibilityRole="button" accessibilityLabel="Open all transactions"
            hitSlop={8}
            android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
            style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }]}
          >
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
          {recent.map((entry, index) => {
            const kind = transactionKind(entry);
            const amount = transactionAmount(entry);
            const debits = entry.splits
              .filter((split) => BigInt(split.amount) > 0n && split.account)
              .map((split) => split.account?.name)
              .join(', ');
            const credits = entry.splits
              .filter((split) => BigInt(split.amount) < 0n && split.account)
              .map((split) => split.account?.name)
              .join(', ');
            return (
              <ListItem
                key={entry.id}
                title={entry.description || 'Untitled'}
                subtitle={
                  debits || credits
                    ? `${debits ? `DR ${debits}` : ''}${debits && credits ? ' · ' : ''}${
                        credits ? `CR ${credits}` : ''
                      }`
                    : relativeDay(entry.date)
                }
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
            <Text variant="caption" color={colors.primaryStrong}>
              {insightList[0].title ?? 'Insight'}
            </Text>
            <Text variant="body">{insightList[0].detail}</Text>
            <Pressable
            onPress={() => router.push('/insights')} accessibilityRole="button" accessibilityLabel="Open insights"
            hitSlop={8}
            android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
            style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }]}
          >
              <Text variant="label" color={colors.primaryStrong} style={{ marginTop: space.xs }}>
                All insights
              </Text>
            </Pressable>
          </View>
        </Card>
      ) : null}

    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    borderRadius: 18,
    borderWidth: 1,
    padding: space.xl,
    gap: space.lg,
  },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm },
  flowLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6, rowGap: 2 },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  splitCell: { flex: 1, minWidth: 0, gap: 2 },
  rule: { width: 1, height: 28 },
  caps: { textTransform: 'uppercase' },
  safeRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  paceDot: { paddingHorizontal: space.sm, paddingVertical: 3, borderRadius: radius.pill },
  donutRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});

export default function HomeScreen() {
  return (
    <TabScene>
      <HomeScreenContent />
    </TabScene>
  );
}
