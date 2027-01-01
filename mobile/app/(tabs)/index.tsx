import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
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
  ChartRing,
  ChartRingsRow,
  Chip,
  DeltaChip,
  EmptyState,
  ErrorState,
  IconButton,
  InfoButton,
  ListItem,
  Money,
  ProgressBar,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SkeletonList,
  StaggerView,
  Text,
  effectiveFontScale,
  paceColor,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, space, radius } from '../../src/design-system/tokens';
import { SourceBadge } from '../../src/components/SourceBadge';
import { DrilldownSheet, type DrilldownData } from '../../src/components/DrilldownSheet';
import { readLedgerOnboarded } from '../../src/features/onboarding/starterData';
import { selectionHaptic } from '../../src/lib/haptics';
import { useGetAccounts, useGetNetWorthTimeline, useGetNotifications, useTransactionFeed, transactionAmount, transactionKind } from '../../src/hooks/useQueries';
import { useAuth } from '../../src/context/AuthContext';
import { useTabNavigation } from '../../src/lib/tabNavigation';
import { useNotificationCaptureStatus } from '../../src/hooks/useNotificationCaptureStatus';
import { useSplitInvites } from '../../src/hooks/useSplits';
import { useBudgets, useGoals, useSafeToSpend } from '../../src/hooks/useBudgets';
import { useBudgetPlans } from '../../src/hooks/useBudgetPlans';
import { useRecurringRules } from '../../src/hooks/useRecurring';
import { useCards } from '../../src/hooks/useFinance';
import { useDigest, useInsights, useNetWorthPoints } from '../../src/hooks/useAnalytics';
import {
  allocationByType,
  balanceSheetAccounts,
  cashFlow,
  categoryTotals,
  isLiquidAssetAccount,
  monthBounds,
  monthlyCashFlow,
  netWorthTotals,
} from '../../src/lib/finance';
import { decimalToMinor, formatPaise, formatPercent, minor, percentChange, Paise } from '../../src/lib/money';
import { relativeDay } from '../../src/lib/format';
import {
  OVERVIEW_CARD_META,
  moveOverviewCard,
  toggleOverviewCardVisibility,
  type OverviewCardId,
  type OverviewRange,
} from '../../src/lib/overviewLayout';
import { isOverviewCardAllowedByModules } from '../../src/lib/modulesLayout';
import {
  NET_WORTH_RANGE_MONTHS,
  selectNetWorthChartPoints,
} from '../../src/lib/netWorthChart';

const RANGES = [
  { value: '1M', label: '1M' },
  { value: '3M', label: '3M' },
  { value: '6M', label: '6M' },
  { value: '1Y', label: '1Y' },
] as const;

type Range = OverviewRange;

function HomeScreenContent() {
  const router = useRouter();
  const snackbar = useSnackbar();
  const {
    colors,
    dark,
    shadow,
    privacy,
    togglePrivacy,
    currency,
    locale,
    reduceMotion,
    screenWidth,
    textScale,
    overviewRange: range,
    setOverviewRange: setRange,
    overviewLayout,
    setOverviewLayout,
    resetOverviewLayout,
    overviewCustomiseOpen,
    setOverviewCustomiseOpen,
    enabledModules,
  } = useTheme();

  const { isLocalMode } = useAuth();
  const [drilldown, setDrilldown] = useState<DrilldownData | null>(null);
  const { swipeNextTab, swipePrevTab } = useTabNavigation('index');
  const captureStatus = useNotificationCaptureStatus();
  const accounts = useGetAccounts();
  const splitInvites = useSplitInvites(enabledModules.splits && !isLocalMode);
  const points = useNetWorthPoints();
  const timeline = useGetNetWorthTimeline(NET_WORTH_RANGE_MONTHS[range]);
  const transactions = useTransactionFeed({ limit: 200 });
  const budgets = useBudgets();
  const budgetPlans = useBudgetPlans();
  const safeToSpend = useSafeToSpend();
  const recurringRules = useRecurringRules();
  const cards = useCards();
  const goals = useGoals();
  const insights = useInsights();
  const digest = useDigest();
  const notifications = useGetNotifications();

  const accountsList = accounts.data ?? [];
  const txList = transactions.data ?? [];
  const totals = useMemo(() => netWorthTotals(accountsList), [accountsList]);
  const bsAccounts = useMemo(() => balanceSheetAccounts(accountsList), [accountsList]);
  const liquidAccounts = useMemo(
    () => accountsList.filter((a) => isLiquidAssetAccount(a)),
    [accountsList],
  );
  const month = useMemo(() => monthBounds(0), []);
  const monthTx = useMemo(
    () =>
      txList.filter((tx) => {
        const d = new Date(tx.date);
        return d >= month.from && d <= month.to;
      }),
    [txList, month],
  );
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

  const chartPoints = useMemo(
    () =>
      selectNetWorthChartPoints({
        range,
        timelinePoints: timeline.data?.points,
        dailyPoints: points.data,
        liveNetWorthPaise: Number(totals.netWorth),
        hasAccounts: accountsList.length > 0,
        locale,
      }),
    [range, timeline.data, points.data, totals.netWorth, accountsList.length, locale],
  );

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

  const onboardingCheckedRef = useRef(false);
  useEffect(() => {
    if (onboardingCheckedRef.current || !accounts.isFetched || accounts.error || hasAccounts) return;
    onboardingCheckedRef.current = true;
    let active = true;
    void readLedgerOnboarded().then((done) => {
      if (active && !done) {
        router.push('/setup-modules');
      }
    });
    return () => {
      active = false;
    };
  }, [accounts.isFetched, accounts.error, hasAccounts, router]);
  const compact = screenWidth < 360;
  const largeFont = effectiveFontScale(textScale) >= 1.5;
  const hiddenSet = useMemo(() => new Set(overviewLayout.hidden), [overviewLayout.hidden]);
  const visibleOrder = useMemo(
    () => overviewLayout.order.filter((id) => !hiddenSet.has(id) && isOverviewCardAllowedByModules(id, enabledModules)),
    [overviewLayout.order, hiddenSet, enabledModules],
  );
  const netWorthCard = heroLoading ? (
    <SkeletonCard height={230} />
  ) : (
    <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(280)}>
      <View
        style={[
          styles.hero,
          {
            backgroundColor: colors.card,
            borderColor: alpha(colors.foreground, dark ? 0.09 : 0.06),
            borderWidth: StyleSheet.hairlineWidth,
            padding: compact ? space.lg : space.xl,
            gap: compact ? space.md : space.lg,
          },
        ]}
      >
        <View style={styles.heroTop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open balance sheet report"
            onPress={() => {
              void selectionHaptic();
              router.push('/reports');
            }}
            style={({ pressed }) => [{ flex: 1, minWidth: 0, gap: 2, opacity: pressed ? 0.72 : 1 }]}
          >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
              <Text variant="eyebrow" tone="muted" style={styles.caps}>
                Net worth
              </Text>
              <InfoButton topic="netWorth" size="xs" />
              <Ionicons name="chevron-forward" size={13} color={colors.mutedForeground} />
            </View>
            <Money value={totals.netWorth} size="display" animate style={{ color: colors.foreground }} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              trend === null
                ? 'No prior month spending to compare'
                : `${formatPercent(trend)} spending compared to last month. Tap for details.`
            }
            hitSlop={6}
            onPress={() => {
              void selectionHaptic();
              const prevText = formatPaise(previousFlow.expense, { currency, locale });
              const currText = formatPaise(flow.expense, { currency, locale });
              setDrilldown({
                kind: 'transactions',
                title: 'Spending vs last month',
                subtitle:
                  trend === null
                    ? `This month: ${currText}. No spending recorded last month to calculate a percent change.`
                    : `This month: ${currText} vs ${prevText} last month (${formatPercent(trend)}).`,
                total: flow.expense,
                totalLabel: 'This month spending',
                tone: trend !== null && trend > 0 ? 'expense' : 'income',
                transactions: monthTx.filter((tx) => transactionKind(tx) === 'EXPENSE'),
                footerLabel: 'Open Activity',
                footerRoute: '/(tabs)/transactions',
              });
            }}
            style={({ pressed }) => ({ opacity: pressed ? 0.72 : 1 })}
          >
            <DeltaChip
              label={
                trend === null
                  ? 'No prior month'
                  : `${formatPercent(trend)} spend${
                      previousFlow.expense > 0n && !privacy
                        ? ` vs ${formatPaise(previousFlow.expense, { currency, locale, compact: true })}`
                        : ' vs last mo'
                    }`
              }
              tone={
                trend === null
                  ? 'muted'
                  : trend > 20
                    ? 'expense'
                    : trend > 0
                      ? 'liabilities'
                      : 'income'
              }
              icon={trend === null ? 'remove' : trend > 0 ? 'arrow-up' : 'arrow-down'}
            />
          </Pressable>
        </View>

        {(() => {
          const hasPlan = Boolean(activePlan && minor(activePlan.totalTargetPaise) > 0n);
          const spent = hasPlan
            ? minor(activePlan!.totalSpentPaise)
            : firstBudget
              ? minor(firstBudget.totalSpentPaise)
              : null;
          const limit = hasPlan
            ? minor(activePlan!.totalTargetPaise)
            : firstBudget
              ? minor(firstBudget.totalLimitPaise)
              : null;
          if (spent === null || limit === null || limit <= 0n) return null;
          const pct = Math.min(1, Number(spent) / Number(limit));
          const over = spent > limit;
          const tone = over ? colors.expense : pct > 0.85 ? colors.warning : colors.income;
          const statusText = over
            ? `Over by ${formatPaise(spent - limit, { currency, locale, compact: true })}`
            : pct > 0.85
              ? `${Math.round(pct * 100)}% used`
              : 'On track';
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open monthly budget details"
              onPress={() => {
                void selectionHaptic();
                router.push('/(tabs)/plan');
              }}
              style={({ pressed }) => ({
                gap: 6,
                paddingHorizontal: space.md,
                paddingVertical: space.sm + 2,
                borderRadius: radius.sm,
                backgroundColor: colors.surface,
                opacity: pressed ? 0.78 : 1,
              })}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                <Text variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                  Budget ·{' '}
                  <Text variant="caption" weight="600" tabular>
                    {privacy ? '••••' : formatPaise(spent, { currency, locale, compact: true })}
                  </Text>{' '}
                  of{' '}
                  <Text variant="caption" tabular>
                    {privacy ? '••••' : formatPaise(limit, { currency, locale, compact: true })}
                  </Text>
                </Text>
                <Text variant="caption" color={tone} weight="600">
                  {privacy ? '••••' : statusText}
                </Text>
              </View>
              <ProgressBar value={pct} tone={tone} height={5} />
            </Pressable>
          );
        })()}

        <View style={[styles.splitRow, compact ? { gap: space.xs + 2 } : null, largeFont ? { flexDirection: 'column' } : null]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View asset accounts"
            onPress={() => {
              void selectionHaptic();
              setDrilldown({
                kind: 'accounts',
                title: 'Assets',
                subtitle: 'Accounts contributing to your assets',
                total: totals.assets,
                totalLabel: 'Total assets',
                tone: 'assets',
                accounts: bsAccounts.assets,
                footerLabel: 'Open Accounts',
                footerRoute: '/(tabs)/accounts',
              });
            }}
            style={({ pressed }) => [styles.splitCell, styles.splitTile, { backgroundColor: colors.surface, opacity: pressed ? 0.72 : 1 }]}
          >
            <Text variant="caption" tone="muted" numberOfLines={1}>
              Assets
            </Text>
            <Money value={totals.assets} size="title" tone="assets" compact />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View liability accounts"
            onPress={() => {
              void selectionHaptic();
              setDrilldown({
                kind: 'accounts',
                title: 'Liabilities',
                subtitle: 'Cards, loans & amounts owed',
                total: totals.liabilities,
                totalLabel: 'Total liabilities',
                tone: 'liabilities',
                accounts: bsAccounts.liabilities,
                footerLabel: 'Open Debts',
                footerRoute: '/(tabs)/debts',
              });
            }}
            style={({ pressed }) => [styles.splitCell, styles.splitTile, { backgroundColor: colors.surface, opacity: pressed ? 0.72 : 1 }]}
          >
            <Text variant="caption" tone="muted" numberOfLines={1}>
              Liabilities
            </Text>
            <Money value={totals.liabilities} size="title" tone="liabilities" compact />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View cash and bank accounts"
            onPress={() => {
              void selectionHaptic();
              setDrilldown({
                kind: 'accounts',
                title: 'Liquid cash',
                subtitle: 'Bank, savings, cash & wallet ledgers',
                total: totals.liquid,
                totalLabel: 'Total cash',
                tone: 'assets',
                accounts: liquidAccounts,
                footerLabel: 'Open Accounts',
                footerRoute: '/(tabs)/accounts',
              });
            }}
            style={({ pressed }) => [styles.splitCell, styles.splitTile, { backgroundColor: colors.surface, opacity: pressed ? 0.72 : 1 }]}
          >
            <Text variant="caption" tone="muted" numberOfLines={1}>
              Cash
            </Text>
            <Money value={totals.liquid} size="title" tone={totals.liquid < 0n ? 'expense' : 'assets'} compact />
          </Pressable>
        </View>

        {totals.liquid < 0n ? (
          <Text variant="caption" color={colors.expense}>
            Cash is negative because spending exceeds your recorded opening balance or deposits.
          </Text>
        ) : !privacy && (totals.assets > 0n || totals.liabilities > 0n) ? (
          <Text variant="caption" tone="muted">
            Assets minus liabilities equals net worth. Credit cards stay in Liabilities, not Cash.
          </Text>
        ) : null}

        <ChartLine
          data={chartPoints}
          height={138}
          color={colors.primary}
          formatValue={(value) => formatPaise(minor(Math.round(value)), { currency, locale, compact: true })}
          emptyLabel={hasAccounts ? 'Live net worth is up to date' : 'Add an account to start tracking net worth'}
        />
        {chartPoints.length > 1 ? (
          <ChartAxis
            labels={[
              chartPoints[0].label,
              chartPoints[Math.floor(chartPoints.length / 2)].label,
              chartPoints[chartPoints.length - 1].label,
            ]}
          />
        ) : chartPoints.length === 1 ? (
          <ChartAxis labels={[chartPoints[0].label, 'Live']} />
        ) : null}
        <SegmentedControl
          options={RANGES}
          value={range}
          onChange={setRange}
          variant="tabs"
          dense
          accessibilityLabel="Net worth time range"
        />
      </View>
    </Animated.View>
  );

  const quickActions: {
    id: string;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    tone: string;
    primary?: boolean;
    onPress: () => void;
  }[] = [
    {
      id: 'add',
      label: 'Add entry',
      icon: 'add-circle',
      tone: colors.primarySolid,
      primary: true,
      onPress: () => router.push('/add-transaction'),
    },
    {
      id: 'ai',
      label: 'Ask AI',
      icon: 'sparkles-outline',
      tone: colors.equity,
      onPress: () => router.push('/ai-agent'),
    },
    enabledModules.splits
      ? {
          id: 'split',
          label: 'Split bill',
          icon: 'people-outline',
          tone: colors.investments,
          onPress: () => router.push('/splits?quickAdd=1'),
        }
      : {
          id: 'wealth',
          label: enabledModules.budgets ? 'Budgets' : 'Accounts',
          icon: enabledModules.budgets ? 'compass-outline' : 'wallet-outline',
          tone: colors.income,
          onPress: () => router.navigate(enabledModules.budgets ? '/(tabs)/plan' : '/(tabs)/accounts'),
        },
    {
      id: 'scan',
      label: 'Scan bill',
      icon: 'camera-outline',
      tone: colors.assets,
      onPress: () => router.push('/receipts'),
    },
  ];

  const actionAndOnboarding = (
    <>
      <View style={[styles.quickActionRow, largeFont ? { flexWrap: 'wrap' } : null]}>
        {quickActions.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            unstable_pressDelay={0}
            pressRetentionOffset={8}
            android_ripple={{ color: colors.borderStrong }}
            onPress={() => {
              void selectionHaptic();
              item.onPress();
            }}
            style={({ pressed }) => [
              styles.quickTile,
              largeFont ? { flexBasis: '47%', minWidth: '47%' } : null,
              {
                backgroundColor: item.primary ? colors.primarySolid : colors.card,
                borderColor: item.primary
                  ? colors.primarySolid
                  : alpha(colors.foreground, dark ? 0.08 : 0.05),
                borderWidth: item.primary ? 1 : StyleSheet.hairlineWidth,
                opacity: pressed ? 0.84 : 1,
                paddingVertical: compact ? space.sm + 2 : space.md,
              },
              shadow(1),
            ]}
          >
            <View
              style={[
                styles.quickTileIcon,
                { backgroundColor: item.primary ? alpha('#FFFFFF', 0.2) : alpha(item.tone, 0.14) },
              ]}
            >
              <Ionicons
                name={item.icon}
                size={18}
                color={item.primary ? colors.onPrimary : item.tone}
              />
            </View>
            <Text
              variant="caption"
              weight={item.primary ? '600' : '500'}
              color={item.primary ? colors.onPrimary : colors.foreground}
              numberOfLines={largeFont ? 2 : 1}
              adjustsFontSizeToFit={!largeFont}
              minimumFontScale={0.86}
              style={{ textAlign: 'center' }}
            >
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {captureStatus.enabled ? (
        <Card
          onPress={() => router.push('/automation')}
          padding={space.md}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.md,
            borderColor:
              captureStatus.pendingCount + captureStatus.proposalCount > 0
                ? alpha(colors.warning, 0.38)
                : alpha(colors.income, 0.28),
            backgroundColor:
              captureStatus.pendingCount + captureStatus.proposalCount > 0
                ? alpha(colors.warning, 0.08)
                : alpha(colors.income, 0.06),
          }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: radius.pill,
              backgroundColor:
                captureStatus.pendingCount + captureStatus.proposalCount > 0
                  ? alpha(colors.warning, 0.18)
                  : alpha(colors.income, 0.16),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons
              name={
                captureStatus.pendingCount + captureStatus.proposalCount > 0
                  ? 'sparkles-outline'
                  : 'notifications-outline'
              }
              size={18}
              color={
                captureStatus.pendingCount + captureStatus.proposalCount > 0
                  ? colors.warning
                  : colors.income
              }
            />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="label">Alert Capture</Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {captureStatus.pendingCount + captureStatus.proposalCount > 0
                ? [
                    captureStatus.pendingCount > 0
                      ? `${captureStatus.pendingCount} alert${captureStatus.pendingCount === 1 ? '' : 's'} queued`
                      : null,
                    captureStatus.proposalCount > 0
                      ? `${captureStatus.proposalCount} draft${captureStatus.proposalCount === 1 ? '' : 's'} to approve`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : `Active · Monitoring ${captureStatus.appCount} app${captureStatus.appCount === 1 ? '' : 's'}`}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
        </Card>
      ) : null}

      {enabledModules.splits && (splitInvites.data?.length ?? 0) > 0 ? (
        <Card
          onPress={() => router.push('/splits')}
          padding={space.md}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.md,
            borderColor: alpha(colors.primary, 0.35),
            backgroundColor: colors.primarySoft,
          }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: radius.pill,
              backgroundColor: colors.primarySolid,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="mail-unread-outline" size={18} color={colors.onPrimary} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="label" color={colors.primaryStrong}>
              {splitInvites.data!.length === 1
                ? `Invite to "${splitInvites.data![0].groupName}"`
                : `${splitInvites.data!.length} shared group invitations waiting`}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {splitInvites.data!.length === 1
                ? `From ${splitInvites.data![0].invitedByName} · Tap to review & accept`
                : 'Tap to review, accept, or decline'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.primaryStrong} />
        </Card>
      ) : null}

      {!hasAccounts && !accounts.isLoading ? (
        <Card style={{ gap: space.sm }}>
          <EmptyState
            icon="wallet-outline"
            title="Set up your accounts & budget"
            body="Pick a setup style, add bank balances, choose categories, and turn on smart budgeting in under a minute."
            actionLabel="Start guided setup"
            onAction={() => router.push('/setup-modules')}
          />
          <Button
            label="Add single account manually"
            variant="ghost"
            size="sm"
            onPress={() => router.push('/add-account')}
          />
        </Card>
      ) : null}
    </>
  );

  const cashFlowCard = (
    <View style={{ gap: space.md }}>
      <SectionHeader
        title="This month"
        eyebrow="Cash flow"
        icon="swap-vertical-outline"
        iconTone={colors.primary}
        info="cashFlow"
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
      <Card entering style={{ gap: space.md }}>
        <View style={[styles.splitRow, compact ? { gap: space.sm } : null, largeFont ? { flexDirection: 'column' } : null]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Inspect this month income transactions"
            onPress={() => {
              void selectionHaptic();
              setDrilldown({
                kind: 'transactions',
                title: 'Income this month',
                subtitle: 'Tap any entry to view or edit',
                total: flow.income,
                totalLabel: 'Total in',
                tone: 'income',
                transactions: monthTx.filter((tx) => transactionKind(tx) === 'INCOME'),
                footerLabel: 'Open Activity',
                footerRoute: '/(tabs)/transactions',
              });
            }}
            style={({ pressed }) => [styles.splitCell, { opacity: pressed ? 0.68 : 1 }]}
          >
            <Text variant="caption" tone="muted">
              In
            </Text>
            <Money value={flow.income} size="title" tone="income" compact />
          </Pressable>
          {!largeFont ? <View style={[styles.rule, { backgroundColor: colors.border }]} /> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Inspect this month expense transactions"
            onPress={() => {
              void selectionHaptic();
              setDrilldown({
                kind: 'transactions',
                title: 'Spending this month',
                subtitle: 'Tap any entry to view or edit',
                total: flow.expense,
                totalLabel: 'Total out',
                tone: 'expense',
                transactions: monthTx.filter((tx) => transactionKind(tx) === 'EXPENSE'),
                footerLabel: 'Open Activity',
                footerRoute: '/(tabs)/transactions',
              });
            }}
            style={({ pressed }) => [styles.splitCell, { opacity: pressed ? 0.68 : 1 }]}
          >
            <Text variant="caption" tone="muted">
              Out
            </Text>
            <Money value={flow.expense} size="title" tone="expense" compact />
          </Pressable>
          {!largeFont ? <View style={[styles.rule, { backgroundColor: colors.border }]} /> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Inspect all transactions this month"
            onPress={() => {
              void selectionHaptic();
              setDrilldown({
                kind: 'transactions',
                title: 'Cash flow this month',
                subtitle: 'Tap any entry to view or edit',
                total: flow.net,
                totalLabel: 'Net saved',
                signedTotal: true,
                tone: flow.net >= 0n ? 'income' : 'expense',
                transactions: monthTx,
                footerLabel: 'Open Reports',
                footerRoute: '/reports',
              });
            }}
            style={({ pressed }) => [styles.splitCell, { opacity: pressed ? 0.68 : 1 }]}
          >
            <Text variant="caption" tone="muted">
              Saved
            </Text>
            <Money value={flow.net} size="title" tone={flow.net >= 0n ? 'income' : 'expense'} compact signed />
          </Pressable>
        </View>
        <ChartBars
          data={months.map((bucket) => ({
            label: bucket.label,
            income: Number(bucket.income),
            expense: Number(bucket.expense),
          }))}
          height={112}
          formatValue={(value) => formatPaise(minor(Math.round(value)), { currency, locale, compact: true })}
          onPressIndex={(idx) => {
            const bucket = months[idx];
            if (!bucket) return;
            const [yStr, mStr] = bucket.key.split('-');
            const y = Number(yStr);
            const m = Number(mStr);
            const from = new Date(y, m - 1, 1, 0, 0, 0, 0);
            const to = new Date(y, m, 0, 23, 59, 59, 999);
            const entries = txList.filter((tx) => {
              const d = new Date(tx.date);
              return d >= from && d <= to;
            });
            setDrilldown({
              kind: 'transactions',
              title: `${bucket.label} ${y} transactions`,
              subtitle: 'Tap any entry to view or edit',
              total: bucket.net,
              totalLabel: 'Net flow',
              signedTotal: true,
              tone: bucket.net >= 0n ? 'income' : 'expense',
              transactions: entries,
              footerLabel: 'Open Activity',
              footerRoute: '/(tabs)/transactions',
            });
          }}
        />
        <View style={{ marginTop: space.xs }}>
          <Text variant="caption" tone="muted">
            {digest.data
              ? digest.data.changePercent === null
                ? `Income ${formatPaise(decimalToMinor(digest.data.income))} against ${formatPaise(decimalToMinor(digest.data.expense))} spent this month.`
                : `Income ${formatPaise(decimalToMinor(digest.data.income))} against ${formatPaise(decimalToMinor(digest.data.expense))} spent - ${formatPercent(digest.data.changePercent)} versus last month.`
              : trend === null
                ? 'Six months of cash flow. No prior month to compare.'
                : `Six months of cash flow. Spending ${formatPercent(trend)} vs last month.`}
          </Text>
        </View>
      </Card>
    </View>
  );

  const safeToSpendCard = (
    <View style={{ gap: space.md }}>
      <SectionHeader
        title="Safe to spend"
        eyebrow="Budget pulse"
        icon="shield-checkmark-outline"
        iconTone={colors.income}
        info="safeToSpend"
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
      ) : activePlan ? (() => {
        const topLines = activePlan.lines.filter((line) => !line.parentId).slice(0, 3);
        const totalSpent = minor(activePlan.totalSpentPaise);
        const totalTarget = minor(activePlan.totalTargetPaise);
        const totalRemaining = minor(activePlan.totalRemainingPaise);
        const dailySafe = safe
          ? minor(safe.safeToSpendPaise) / BigInt(Math.max(1, safe.horizonDays))
          : activePlan.daysLeft > 0
            ? totalRemaining / BigInt(activePlan.daysLeft)
            : totalRemaining;
        const overallPct = totalTarget > 0n ? Math.min(1, Number(totalSpent) / Number(totalTarget)) : 0;
        const planOver = totalSpent > totalTarget;
        const planPaceColor = planOver ? colors.expense : overallPct > 0.85 ? colors.warning : colors.income;
        return (
          <Card onPress={() => router.push('/(tabs)/plan')} style={{ gap: space.lg }}>
            <View style={styles.safeRow}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text variant="eyebrow" tone="muted" numberOfLines={2}>
                  {activePlan.name} · {activePlan.daysLeft}d left
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: space.xs }}>
                  {dailySafe < 0n ? (
                    <>
                      <Text variant="label" color={colors.expense}>
                        Over budget by
                      </Text>
                      <Money value={-dailySafe} size="h1" tone="expense" animate />
                      <Text variant="caption" tone="muted">
                        /day · See drivers
                      </Text>
                    </>
                  ) : (
                    <>
                      <Money value={dailySafe} size="h1" animate />
                      <Text variant="caption" tone="muted">
                        /day
                      </Text>
                    </>
                  )}
                </View>
                <Text variant="caption" tone="muted" numberOfLines={2}>
                  {formatPaise(totalSpent, { currency, locale, compact: true })} of{' '}
                  {formatPaise(totalTarget, { currency, locale, compact: true })} ·{' '}
                  <Text
                    variant="caption"
                    color={totalRemaining < 0n ? colors.expense : colors.income}
                  >
                    {totalRemaining < 0n
                      ? `${formatPaise(-totalRemaining, { currency, locale, compact: true })} over`
                      : `${formatPaise(totalRemaining, { currency, locale, compact: true })} left`}
                  </Text>
                </Text>
              </View>
              {topLines.length > 0 ? (
                <Chip
                  label={planOver ? 'Over' : overallPct > 0.85 ? 'Watch' : `${Math.round(overallPct * 100)}% used`}
                  tone={planPaceColor}
                  compact
                />
              ) : (
                <ChartRing progress={overallPct} size={68} thickness={6.5} color={planPaceColor} />
              )}
            </View>

            {topLines.length > 0 ? (
              <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.lg }}>
                <ChartRingsRow
                  size={66}
                  items={topLines.map((line) => {
                    const target = minor(line.effectiveTargetPaise);
                    const spent = minor(line.spentPaise);
                    const rem = minor(line.remainingPaise);
                    const title = line.label ?? (line.accountNames.join(', ') || 'Line');
                    return {
                      key: String(line.id),
                      label: title,
                      valueLabel: rem < 0n
                        ? `${formatPaise(-rem, { currency, locale, compact: true })} over`
                        : `${formatPaise(rem, { currency, locale, compact: true })} left`,
                      progress: target === 0n ? 0 : Math.min(1, Number(spent) / Number(target)),
                      color: paceColor(colors, line.pace),
                      onPress: () => router.push('/(tabs)/plan'),
                    };
                  })}
                />
              </View>
            ) : (
              <ProgressBar value={overallPct} tone={planPaceColor} height={8} />
            )}
          </Card>
        );
      })() : firstBudget ? (() => {
        const topItems = firstBudget.items.slice(0, 3);
        const totalSpent = minor(firstBudget.totalSpentPaise);
        const totalLimit = minor(firstBudget.totalLimitPaise);
        const totalRemaining = minor(firstBudget.totalRemainingPaise);
        const dailySafe = safe
          ? minor(safe.safeToSpendPaise) / BigInt(Math.max(1, safe.horizonDays))
          : firstBudget.daysLeft > 0
            ? totalRemaining / BigInt(firstBudget.daysLeft)
            : totalRemaining;
        const overallPct = Math.min(1, firstBudget.percentUsed / 100);
        const budgetPaceColor =
          firstBudget.pace === 'OVER' ? colors.expense : firstBudget.pace === 'WATCH' ? colors.warning : colors.income;
        return (
          <Card onPress={() => router.push(`/budget/${firstBudget.id}`)} style={{ gap: space.lg }}>
            <View style={styles.safeRow}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text variant="eyebrow" tone="muted" numberOfLines={2}>
                  {firstBudget.name} · {firstBudget.daysLeft}d left
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: space.xs }}>
                  {dailySafe < 0n ? (
                    <>
                      <Text variant="label" color={colors.expense}>
                        Over budget by
                      </Text>
                      <Money value={-dailySafe} size="h1" tone="expense" animate />
                      <Text variant="caption" tone="muted">
                        /day · See drivers
                      </Text>
                    </>
                  ) : (
                    <>
                      <Money value={dailySafe} size="h1" animate />
                      <Text variant="caption" tone="muted">
                        /day
                      </Text>
                    </>
                  )}
                </View>
                <Text variant="caption" tone="muted" numberOfLines={2}>
                  {formatPaise(totalSpent, { currency, locale, compact: true })} of{' '}
                  {formatPaise(totalLimit, { currency, locale, compact: true })} ·{' '}
                  <Text
                    variant="caption"
                    color={totalRemaining < 0n ? colors.expense : colors.income}
                  >
                    {totalRemaining < 0n
                      ? `${formatPaise(-totalRemaining, { currency, locale, compact: true })} over`
                      : `${formatPaise(totalRemaining, { currency, locale, compact: true })} left`}
                  </Text>
                </Text>
              </View>
              {topItems.length > 0 ? (
                <Chip
                  label={firstBudget.pace.replace('_', ' ').toLowerCase()}
                  tone={budgetPaceColor}
                  compact
                />
              ) : (
                <ChartRing progress={overallPct} size={68} thickness={6.5} color={budgetPaceColor} />
              )}
            </View>

            {topItems.length > 0 ? (
              <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.lg }}>
                <ChartRingsRow
                  size={66}
                  items={topItems.map((item) => {
                    const rem = minor(item.remainingPaise);
                    return {
                      key: String(item.id),
                      label: item.name,
                      valueLabel: rem < 0n
                        ? `${formatPaise(-rem, { currency, locale, compact: true })} over`
                        : `${formatPaise(rem, { currency, locale, compact: true })} left`,
                      progress: Math.min(1, item.percentUsed / 100),
                      color: item.pace === 'OVER' ? colors.expense : item.pace === 'WATCH' ? colors.warning : colors.income,
                      onPress: () => router.push(`/budget/${firstBudget.id}`),
                    };
                  })}
                />
              </View>
            ) : (
              <ProgressBar value={overallPct} tone={budgetPaceColor} height={8} />
            )}
          </Card>
        );
      })() : (
        <Card>
          <EmptyState
            compact
            icon="pie-chart-outline"
            title="No budget for this month"
            body="Set limits on the three places money leaks, and fynd.money tells you what is safe to spend each day."
            actionLabel="Create a budget"
            onAction={() => router.push('/(tabs)/plan')}
          />
        </Card>
      )}
    </View>
  );

  const goalsCard = goalList.length > 0 ? (
    <View style={{ gap: space.md }}>
      <SectionHeader title="Goals" eyebrow="On the way" icon="flag-outline" iconTone={colors.savings} info="goals" action={
        <Pressable
          onPress={() => router.push('/(tabs)/plan')} accessibilityRole="button" accessibilityLabel="Open goals"
          hitSlop={8}
          android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
          style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }]}
        >
          <Text variant="label" color={colors.primaryStrong}>All goals</Text>
        </Pressable>
      } />
      <Card onPress={() => router.push('/(tabs)/plan')}>
        {goalList.length === 1 ? (() => {
          const goal = goalList[0];
          const overdue = Boolean(goal.status !== 'DONE' && goal.targetDate && new Date(goal.targetDate).getTime() < Date.now());
          const toneColor = overdue ? colors.expense : colors.savings;
          return (
            <View style={styles.safeRow}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xs }}>
                  <Text variant="title" numberOfLines={2}>
                    {goal.name}
                  </Text>
                  {overdue ? <Chip label="Overdue" compact tone={colors.expense} toneText={colors.onExpense} /> : null}
                </View>
                <Money value={minor(goal.remainingPaise)} size="h2" color={toneColor} />
                <Text variant="caption" tone="muted" numberOfLines={2}>
                  {`${Math.round(goal.percentComplete)}% saved`}
                  {goal.requiredMonthlyPaise
                    ? ` · ${formatPaise(minor(goal.requiredMonthlyPaise), { currency, locale, compact: true })}/mo to land on time`
                    : ''}
                </Text>
              </View>
              <ChartRing
                progress={Math.min(1, goal.percentComplete / 100)}
                size={68}
                thickness={6.5}
                color={toneColor}
              />
            </View>
          );
        })() : (
          <ChartRingsRow
            size={66}
            items={goalList.slice(0, 3).map((goal) => {
              const overdue = Boolean(goal.status !== 'DONE' && goal.targetDate && new Date(goal.targetDate).getTime() < Date.now());
              return {
                key: String(goal.id),
                label: overdue ? `${goal.name} · Overdue` : goal.name,
                valueLabel: `${Math.round(goal.percentComplete)}% saved`,
                progress: Math.min(1, goal.percentComplete / 100),
                color: overdue ? colors.expense : colors.savings,
                onPress: () => router.push('/(tabs)/plan'),
              };
            })}
          />
        )}
      </Card>
    </View>
  ) : null;

  const allocationCard = allocation.length > 0 ? (
    <View style={{ gap: space.md }}>
      <SectionHeader title="Where it sits" eyebrow="Allocation" icon="pie-chart-outline" iconTone={colors.investments} />
      <Card entering>
        <View style={[styles.donutRow, compact ? { gap: space.md } : null]}>
          <ChartDonut
            size={compact ? 104 : 128}
            thickness={compact ? 12 : 14}
            segments={allocation.slice(0, 5).map((slice, index) => ({
              label: slice.label,
              value: Number(slice.value),
              color: colors.categories[index % colors.categories.length],
            }))}
            centerLabel="Assets"
            centerValue={formatPaise(totals.assets, { currency, locale, compact: true })}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <ChartLegend
              items={allocation.slice(0, 5).map((slice, index) => ({
                label: slice.label,
                color: colors.categories[index % colors.categories.length],
                value: formatPercent(slice.share * 100),
                onPress: () =>
                  setDrilldown({
                    kind: 'accounts',
                    title: slice.label,
                    subtitle: 'Ledgers in this asset group',
                    total: slice.value,
                    totalLabel: slice.label,
                    tone: 'assets',
                    accounts: accountsList.filter(
                      (a) => a.type === 'ASSET' && (a.subType ?? 'other').toLowerCase() === slice.key,
                    ),
                    footerLabel: 'Open Accounts',
                    footerRoute: '/(tabs)/accounts',
                  }),
              }))}
            />
          </View>
        </View>
      </Card>
    </View>
  ) : null;

  const recentCard = (
    <View style={{ gap: space.md }}>
      <SectionHeader
        title="Recent activity"
        eyebrow="Latest five"
        icon="receipt-outline"
        iconTone={colors.info}
        info="transactions"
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
              .filter(Boolean);
            const credits = entry.splits
              .filter((split) => BigInt(split.amount) < 0n && split.account)
              .map((split) => split.account?.name)
              .filter(Boolean);
            const flow =
              credits.length && debits.length
                ? `${credits.join(', ')} → ${debits.join(', ')}`
                : debits.join(', ') || credits.join(', ');
            return (
              <ListItem
                key={entry.id}
                title={
                  entry.description ||
                  (kind === 'EXPENSE'
                    ? debits[0] || 'Expense'
                    : kind === 'INCOME'
                      ? credits[0] || 'Income'
                      : debits[0] || credits[0] || 'Transaction')
                }
                subtitle={flow ? `${flow} · ${relativeDay(entry.date, locale)}` : relativeDay(entry.date, locale)}
                icon={kind === 'INCOME' ? 'arrow-down' : kind === 'EXPENSE' ? 'arrow-up' : 'swap-horizontal'}
                iconTone={kind === 'INCOME' ? colors.income : kind === 'EXPENSE' ? colors.expense : colors.primary}
                divider={index !== recent.length - 1}
                onPress={() => router.push(`/edit-transaction/${entry.id}`)}
                trailing={
                  <View style={{ alignItems: 'flex-end', gap: 3 }}>
                    <Money
                      value={kind === 'EXPENSE' ? -amount : amount}
                      signed
                      tone={kind === 'INCOME' ? 'income' : kind === 'EXPENSE' ? 'expense' : 'default'}
                    />
                    <SourceBadge source={entry.source} />
                  </View>
                }
              />
            );
          })}
        </Card>
      )}
    </View>
  );

  const topCategoriesCard = topCategories.length > 0 ? (
    <View style={{ gap: space.md }}>
      <SectionHeader
        title="Top spending"
        eyebrow="This month"
        icon="flame-outline"
        iconTone={colors.expense}
      />
      <Card style={{ gap: space.xs }}>
        {topCategories.map((row, idx) => (
          <Pressable
            key={row.account.id}
            accessibilityRole="button"
            accessibilityLabel={`Inspect ${row.account.name} spending`}
            onPress={() => {
              void selectionHaptic();
              const matching = monthTx.filter((tx) =>
                tx.splits.some((s) => s.accountId === row.account.id),
              );
              setDrilldown({
                kind: 'transactions',
                title: row.account.name,
                subtitle: 'This month · Tap any entry to edit',
                total: row.total,
                totalLabel: 'Spent',
                tone: 'expense',
                transactions: matching,
                footerLabel: 'Open ledger',
                footerRoute: `/ledger/${row.account.id}`,
              });
            }}
            style={({ pressed }) => [
              { gap: 5, paddingVertical: space.xs, borderRadius: radius.xs, opacity: pressed ? 0.68 : 1 },
            ]}
          >
            <View style={styles.categoryRow}>
              <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
                {row.account.name}
              </Text>
              <Text variant="caption" tone="muted" tabular>
                {formatPercent(row.share * 100)}
              </Text>
              <Money value={row.total} size="body" />
              <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
            </View>
            <ProgressBar
              value={Math.max(0.04, Math.min(1, row.share))}
              tone={colors.categories[idx % colors.categories.length]}
              height={6}
            />
          </Pressable>
        ))}
      </Card>
    </View>
  ) : null;

  const insightsCard = insightList.length > 0 ? (
    <Card accent={colors.primary} variant="tonal">
      <View style={{ gap: space.sm }}>
        <Text variant="caption" color={colors.primaryStrong}>
          {insightList[0].title ?? 'Insight'}
        </Text>
        <Text variant="body">{insightList[0].detail}</Text>
        <Pressable
          onPress={() => router.push('/insights')} accessibilityRole="button" accessibilityLabel="Open insights"
          hitSlop={8}
          android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
          style={({ pressed }) => [{ minHeight: 40, justifyContent: 'center', alignSelf: 'flex-start', opacity: pressed ? 0.6 : 1 }]}
        >
          <Text variant="label" color={colors.primaryStrong}>
            All insights
          </Text>
        </Pressable>
      </View>
    </Card>
  ) : null;

  const cardNodes: Record<OverviewCardId, React.ReactNode> = {
    netWorth: netWorthCard,
    cashFlow: cashFlowCard,
    safeToSpend: (
      <View style={{ gap: space.md }}>
        {safeToSpendCard}
        {(() => {
          const nowMs = Date.now();
          const horizonMs = nowMs + 14 * 86_400_000;
          const accList = accounts.data ?? [];
          const typeById = new Map(accList.map((a) => [a.id, a.type]));
          const dueItems: Array<{
            id: string;
            title: string;
            dueLabel: string;
            amount: bigint;
            urgent: boolean;
            route: string;
          }> = [];

          for (const rule of recurringRules.data?.data ?? []) {
            if (!rule.isActive) continue;
            const lines = rule.template?.lines ?? [];
            const hasExpense = lines.some((l) => typeById.get(l.accountId) === 'EXPENSE');
            if (!hasExpense) continue;
            const dueMs = new Date(rule.nextRunAt).getTime();
            if (!Number.isFinite(dueMs) || dueMs > horizonMs) continue;
            const daysAway = Math.ceil((dueMs - nowMs) / 86_400_000);
            const expenseTotal = lines
              .filter((l) => typeById.get(l.accountId) === 'EXPENSE' && minor(l.amountPaise) > 0n)
              .reduce((sum, l) => sum + minor(l.amountPaise), 0n);
            dueItems.push({
              id: `r-${rule.id}`,
              title: rule.name,
              dueLabel: daysAway < 0 ? 'Overdue' : daysAway === 0 ? 'Today' : `In ${daysAway}d`,
              amount: expenseTotal,
              urgent: daysAway <= 2,
              route: `/recurring/${rule.id}`,
            });
          }

          const cardById = new Map((cards.data ?? []).map((c) => [c.accountId, c]));
          for (const acc of accList) {
            if (acc.type !== 'LIABILITY') continue;
            const card = cardById.get(acc.id);
            const rawDueDate = acc.dueDate ?? card?.nextDue ?? null;
            if (!rawDueDate) continue;
            const emi = acc.emiPaise ? minor(acc.emiPaise) : 0n;
            const owed = -minor(acc.balance);
            const hasStatement = emi <= 0n && Boolean(card?.statementDate);
            const dueAmount = emi > 0n
              ? (owed > 0n && emi > owed ? owed : emi)
              : hasStatement && card?.statementDue != null
                ? decimalToMinor(card.statementDue, currency)
                : owed;
            if (dueAmount <= 0n) continue;
            const dueMs = new Date(rawDueDate).getTime();
            if (!Number.isFinite(dueMs) || dueMs > horizonMs) continue;
            const daysAway = Math.ceil((dueMs - nowMs) / 86_400_000);
            const baseDueLabel = daysAway < 0 ? 'Overdue' : daysAway === 0 ? 'Today' : `In ${daysAway}d`;
            const dueLabel = hasStatement && card?.statementDate
              ? `${baseDueLabel} · Bill till ${new Date(`${card.statementDate}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })}`
              : baseDueLabel;
            dueItems.push({
              id: `d-${acc.id}`,
              title: acc.name,
              dueLabel,
              amount: dueAmount,
              urgent: daysAway <= 2,
              route: '/(tabs)/debts',
            });
          }

          if (dueItems.length === 0) return null;
          dueItems.sort((a, b) => (a.urgent === b.urgent ? 0 : a.urgent ? -1 : 1));
          const shown = dueItems.slice(0, 4);
          return (
            <Card padding={0} style={{ overflow: 'hidden' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  DUE SOON (14 DAYS)
                </Text>
                <Pressable onPress={() => router.push('/recurring')} accessibilityRole="button">
                  <Text variant="caption" weight="700" color={colors.primaryStrong}>
                    View all
                  </Text>
                </Pressable>
              </View>
              {shown.map((item, idx) => (
                <ListItem
                  key={item.id}
                  title={item.title}
                  subtitle={item.dueLabel}
                  icon={item.urgent ? 'alarm-outline' : 'calendar-outline'}
                  iconTone={item.urgent ? colors.expense : colors.warning}
                  trailing={item.amount > 0n ? <Money value={item.amount} size="body" tone="expense" /> : undefined}
                  divider={idx < shown.length - 1}
                  chevron
                  onPress={() => router.push(item.route as never)}
                />
              ))}
            </Card>
          );
        })()}
      </View>
    ),
    goals: goalsCard,
    allocation: allocationCard,
    recent: recentCard,
    topCategories: topCategoriesCard,
    insights: insightsCard,
  };

  const heroFirstVisible = visibleOrder[0] === 'netWorth';

  return (
    <Screen
      title="Overview"
      subtitle={new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
      refreshing={accounts.isRefetching || transactions.isRefetching || timeline.isRefetching}
      onSwipeLeft={swipeNextTab}
      onSwipeRight={swipePrevTab}
      onRefresh={() => {
        void Promise.all([
          accounts.refetch(),
          transactions.refetch(),
          timeline.refetch(),
          points.refetch(),
          budgets.refetch(),
          budgetPlans.refetch(),
          safeToSpend.refetch(),
          goals.refetch(),
          insights.refetch(),
          digest.refetch(),
        ]);
      }}
      right={
        <>
          <AppBarAction icon="search" label="Search" onPress={() => router.push('/search')} />
          <AppBarAction
            icon={privacy ? 'eye-off' : 'eye'}
            label={privacy ? 'Show balances' : 'Hide balances'}
            onPress={togglePrivacy}
          />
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

      {!heroFirstVisible ? actionAndOnboarding : null}

      {visibleOrder.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon="grid-outline"
            title="All overview cards are hidden"
            body="Bring back any card or reset to the default arrangement."
            actionLabel="Customise cards"
            onAction={() => setOverviewCustomiseOpen(true)}
          />
        </Card>
      ) : (
        visibleOrder.map((cardId, idx) => (
          <React.Fragment key={cardId}>
            <StaggerView index={idx}>{cardNodes[cardId]}</StaggerView>
            {heroFirstVisible && idx === 0 ? actionAndOnboarding : null}
          </React.Fragment>
        ))
      )}

      <Sheet
        visible={overviewCustomiseOpen}
        onClose={() => setOverviewCustomiseOpen(false)}
        title="Customise overview"
        description="Reorder or hide cards on your Overview tab. Saved on this device."
        footer={
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button
              label="Reset layout"
              variant="outline"
              style={{ flex: 1 }}
              onPress={() => {
                resetOverviewLayout();
                snackbar.show({ message: 'Overview layout reset' });
              }}
            />
            <Button
              label="Done"
              style={{ flex: 1 }}
              onPress={() => setOverviewCustomiseOpen(false)}
            />
          </View>
        }
      >
        <View style={{ gap: space.md }}>
          <Button
            label="Rearrange tabs & screens"
            variant="outline"
            icon="options-outline"
            onPress={() => {
              setOverviewCustomiseOpen(false);
              router.push('/customize-navigation');
            }}
          />
          <Card padding={0}>
            {overviewLayout.order.map((cardId, idx, arr) => {
              const meta = OVERVIEW_CARD_META[cardId];
              const visible = !hiddenSet.has(cardId);
              return (
                <ListItem
                  key={cardId}
                  title={meta.title}
                  subtitle={meta.subtitle}
                  divider={idx < arr.length - 1}
                  trailing={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <IconButton
                        icon="arrow-up"
                        label={`Move ${meta.title} up`}
                        variant="ghost"
                        size={36}
                        disabled={idx === 0}
                        onPress={() => setOverviewLayout((prev) => moveOverviewCard(prev, cardId, -1))}
                      />
                      <IconButton
                        icon="arrow-down"
                        label={`Move ${meta.title} down`}
                        variant="ghost"
                        size={36}
                        disabled={idx === arr.length - 1}
                        onPress={() => setOverviewLayout((prev) => moveOverviewCard(prev, cardId, 1))}
                      />
                      <Switch
                        accessibilityLabel={`Show ${OVERVIEW_CARD_META[cardId].title} card`}
                        value={visible}
                        onValueChange={() => setOverviewLayout((prev) => toggleOverviewCardVisibility(prev, cardId))}
                        trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                        thumbColor={colors.onPrimary}
                      />
                    </View>
                  }
                />
              );
            })}
          </Card>
        </View>
      </Sheet>
      <DrilldownSheet data={drilldown} onClose={() => setDrilldown(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    borderRadius: 22,
    borderCurve: 'continuous',
    overflow: 'hidden',
    padding: space.xl,
    gap: space.lg,
  },
  heroTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm },
  flowLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6, rowGap: 2 },
  splitRow: { flexDirection: 'row', alignItems: 'stretch', gap: space.sm },
  splitCell: { flex: 1, minWidth: 0, gap: 2 },
  splitTile: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  rule: { width: 1, height: 28 },
  caps: { textTransform: 'uppercase' },
  safeRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  paceDot: { paddingHorizontal: space.sm, paddingVertical: 3, borderRadius: radius.pill },
  donutRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  quickActionRow: { flexDirection: 'row', gap: space.xs + 2 },
  quickTile: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xs,
    gap: 5,
    overflow: 'hidden',
  },
  quickTileIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default function HomeScreen() {
  return (
    <TabScene routeName="index">
      <HomeScreenContent />
    </TabScene>
  );
}
