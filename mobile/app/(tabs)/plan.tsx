import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  ChartDonut,
  ChartLegend,
  ChartLine,
  ChartPillHistogram,
  ChartRingsRow,
  Chip,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  IconButton,
  InfoButton,
  ListItem,
  MeterRow,
  Money,
  ProgressBar,
  Screen,
  SectionHeader,
  SegmentedControl,
  SelectField,
  Sheet,
  SkeletonList,
  SubTabScene,
  Text,
  TextField,
  effectiveFontScale,
  paceColor,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { useAuth } from '../../src/context/AuthContext';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { useTabNavigation } from '../../src/lib/tabNavigation';
import { useGetAccounts, useTransactionFeed } from '../../src/hooks/useQueries';
import { DrilldownSheet, type DrilldownData } from '../../src/components/DrilldownSheet';
import {
  type BudgetStatus,
  type Goal,
  useBudgets,
  useBudgetTemplates,
  useDeleteGoal,
  useGoalDetail,
  useGoalInvites,
  useGoals,
  useInviteGoalMember,
  useLeaveGoal,
  useRemoveGoalMember,
  useRespondGoalInvite,
  useSafeToSpend,
  useUpdateMyGoalAccount,
} from '../../src/hooks/useBudgets';
import {
  type PlanLineStatus,
  type PlanStatus,
  useAcknowledgeWarning,
  useBudgetPlans,
  useDeletePlan,
  usePlanCategories,
} from '../../src/hooks/useBudgetPlans';
import { useRecurringRules } from '../../src/hooks/useRecurring';
import { useCards } from '../../src/hooks/useFinance';
import { decimalToMinor, formatPaise, minor } from '../../src/lib/money';
import { errorMessage, notifyError } from '../../src/lib/notify';
import {
  BudgetFormSheet,
  ContributeGoalSheet,
  GoalFormSheet,
  NewPlanSheet,
  PlanLinesSheet,
  WeeklyIncomeSheet,
} from '../../src/features/plan/PlanSheets';
import {
  EditPlanLineSheet,
  PlanLineAnalyticsSheet,
  PlanOverviewAnalyticsSheet,
  UnbudgetedAccountsSheet,
} from '../../src/features/plan/PlanAnalyticsSheets';
import { selectionHaptic } from '../../src/lib/haptics';

type Tab = 'BUDGETS' | 'GOALS' | 'BILLS';
const PLAN_TABS: readonly Tab[] = ['BUDGETS', 'GOALS', 'BILLS'];

const PERIOD_LABEL: Record<string, string> = {
  WEEKLY: 'Every week',
  MONTHLY: 'Every month',
  QUARTERLY: 'Every quarter',
  YEARLY: 'Every year',
  CUSTOM: 'Custom period',
};

const PACE_LABEL: Record<string, string> = {
  ON_TRACK: 'On track',
  WATCH: 'Watch pace',
  OVER: 'Over budget',
};

function shortDate(value: string, locale: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}

function PlanScreenContent() {
  const router = useRouter();
  const { isLocalMode } = useAuth();
  const { colors, currency, locale, privacy, reduceMotion, screenWidth, textScale } = useTheme();
  const compact = screenWidth < 360;
  const largeFont = effectiveFontScale(textScale) >= 1.5;
  const snackbar = useSnackbar();

  const [tab, setTab] = useState<Tab>('BUDGETS');
  const [tabDir, setTabDir] = useState<'next' | 'prev' | 'none'>('none');
  const { swipeNextTab: goNextBottomTab, swipePrevTab: goPrevBottomTab } = useTabNavigation('plan');

  const selectTab = (next: Tab) => {
    if (next === tab) return;
    setTabDir(PLAN_TABS.indexOf(next) > PLAN_TABS.indexOf(tab) ? 'next' : 'prev');
    setTab(next);
  };

  const swipeNextTab = () => {
    const idx = PLAN_TABS.indexOf(tab);
    if (idx < PLAN_TABS.length - 1) {
      selectTab(PLAN_TABS[idx + 1]);
    } else {
      goNextBottomTab?.();
    }
  };

  const swipePrevTab = () => {
    const idx = PLAN_TABS.indexOf(tab);
    if (idx > 0) {
      selectTab(PLAN_TABS[idx - 1]);
    } else {
      goPrevBottomTab?.();
    }
  };
  const [newPlanOpen, setNewPlanOpen] = useState(false);
  const [editingPlanMeta, setEditingPlanMeta] = useState<PlanStatus | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [pendingEditPlanId, setPendingEditPlanId] = useState<string | null>(null);
  const [editingPlan, setEditingPlan] = useState<PlanStatus | null>(null);
  const [addPlanAccountId, setAddPlanAccountId] = useState<number | null>(null);
  const [dismissedWarningIds, setDismissedWarningIds] = useState<Set<string>>(() => new Set());
  const [weeklyPlan, setWeeklyPlan] = useState<PlanStatus | null>(null);
  const [planMoreOpen, setPlanMoreOpen] = useState(false);
  const [deletingPlan, setDeletingPlan] = useState<PlanStatus | null>(null);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [inspectLine, setInspectLine] = useState<PlanLineStatus | null>(null);
  const [editingLine, setEditingLine] = useState<PlanLineStatus | null>(null);
  const [planInsightMode, setPlanInsightMode] = useState<'overview' | 'income' | 'allocation' | null>(null);
  const [unbudgetedSheetOpen, setUnbudgetedSheetOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [showBudgetGuide, setShowBudgetGuide] = useState(false);
  const toggleGroupCollapsed = (lineId: string) =>
    setCollapsedGroups((cur) => {
      const next = new Set(cur);
      if (next.has(lineId)) next.delete(lineId);
      else next.add(lineId);
      return next;
    });
  const [drilldown, setDrilldown] = useState<DrilldownData | null>(null);
  const [duesSheetOpen, setDuesSheetOpen] = useState(false);

  const [budgetSheetOpen, setBudgetSheetOpen] = useState(false);

  const [goalSheetOpen, setGoalSheetOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [fundGoal, setFundGoal] = useState<Goal | null>(null);
  const [detailGoal, setDetailGoal] = useState<Goal | null>(null);
  const [goalMoreTarget, setGoalMoreTarget] = useState<Goal | null>(null);
  const [deletingGoal, setDeletingGoal] = useState<Goal | null>(null);

  const accountsQuery = useGetAccounts();
  const txFeed = useTransactionFeed({ limit: 300 });
  const safe = useSafeToSpend(30);
  const cards = useCards();
  const plansQuery = useBudgetPlans();
  const planCategories = usePlanCategories();
  const budgets = useBudgets();
  const templatesQuery = useBudgetTemplates();
  const goals = useGoals();
  const goalDetail = useGoalDetail(detailGoal?.id ?? null);
  const goalInvites = useGoalInvites();
  const respondGoalInvite = useRespondGoalInvite();
  const inviteGoalMember = useInviteGoalMember();
  const removeGoalMember = useRemoveGoalMember();
  const leaveGoal = useLeaveGoal();
  const updateMyGoalAccount = useUpdateMyGoalAccount();
  const [inviteEmail, setInviteEmail] = useState('');
  const assetAccounts = useMemo(() => (accountsQuery.data ?? []).filter((a) => a.type === 'ASSET'), [accountsQuery.data]);
  const rules = useRecurringRules();

  const deletePlan = useDeletePlan();
  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const transactions = useMemo(() => txFeed.data ?? [], [txFeed.data]);
  const liquidAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => a.type === 'ASSET' && ['bank', 'savings', 'current', 'cash', 'wallet'].includes((a.subType ?? '').toLowerCase()),
      ),
    [accounts],
  );
  const plans = useMemo(() => plansQuery.data ?? [], [plansQuery.data]);
  const activePlan = useMemo(
    () => plans.find((entry) => entry.id === selectedPlanId) ?? plans[0] ?? null,
    [plans, selectedPlanId],
  );

  useEffect(() => {
    if (!pendingEditPlanId) return;
    const found = plans.find((p) => p.id === pendingEditPlanId);
    if (found) {
      setAddPlanAccountId(null);
      setEditingPlan(found);
      setPendingEditPlanId(null);
    }
  }, [pendingEditPlanId, plans]);
  const acknowledgeWarning = useAcknowledgeWarning(activePlan?.id ?? null);
  const deleteGoal = useDeleteGoal();
  const envelopeBudgets = useMemo(() => budgets.data ?? [], [budgets.data]);
  const activeRules = useMemo(() => (rules.data?.data ?? []).filter((rule) => rule.isActive), [rules.data]);
  const unbudgeted = useMemo(
    () =>
      (planCategories.data ?? [])
        .filter((c) => !c.budgeted && c.spentPaise !== '0')
        .sort((a, b) => Number(minor(b.spentPaise) - minor(a.spentPaise))),
    [planCategories.data],
  );

  const safePerDay = useMemo(() => {
    const total = minor(safe.data?.safeToSpendPaise);
    const days = BigInt(Math.max(1, safe.data?.horizonDays ?? 30));
    return total / days;
  }, [safe.data]);

  const fmt = (paise: bigint) => formatPaise(paise, { currency, locale, decimals: 0 });

  const refreshing =
    safe.isRefetching || plansQuery.isRefetching || budgets.isRefetching || goals.isRefetching || rules.isRefetching;
  const onRefresh = () => {
    void safe.refetch();
    void plansQuery.refetch();
    void planCategories.refetch();
    void budgets.refetch();
    void goals.refetch();
    void rules.refetch();
  };

  const error = plansQuery.error && budgets.error && goals.error;
  const currentMonthKey = activePlan?.monthKey ?? new Date().toISOString().slice(0, 7);

  const handlePrimaryAdd = () => {
    if (tab === 'GOALS') {
      setEditingGoal(null);
      setGoalSheetOpen(true);
      return;
    }
    if (tab === 'BILLS') {
      router.push('/recurring?create=1');
      return;
    }
    setCreateMenuOpen(true);
  };

  return (
    <Screen
      title="Plan the month"
      eyebrow="Budgets, goals & recurring"
      right={
        <>
          <IconButton
            icon="receipt-outline"
            label="Bills and subscriptions"
            onPress={() => router.push('/recurring')}
          />
          <IconButton
            icon="add"
            label={tab === 'GOALS' ? 'New goal' : tab === 'BILLS' ? 'New recurring rule' : 'New plan or budget'}
            variant="solid"
            onPress={handlePrimaryAdd}
          />
        </>
      }
      refreshing={refreshing}
      onRefresh={onRefresh}
      onSwipeLeft={tab !== 'BILLS' || goNextBottomTab ? swipeNextTab : undefined}
      onSwipeRight={tab !== 'BUDGETS' || goPrevBottomTab ? swipePrevTab : undefined}
    >
      <Card
        entering
        padding={space.xl}
        style={{
          gap: space.lg + 2,
          overflow: 'hidden',
        }}
      >
        <View style={styles.heroHead}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
            <Text variant="eyebrow" tone="muted">
              {(() => {
                const safeVal = minor(safe.data?.safeToSpendPaise);
                const reserved = minor(safe.data?.reservedBudgetPaise);
                if (safeVal >= 0n) return 'SAFE TO SPEND';
                return reserved < 0n ? 'OVER BUDGET BY' : 'CASH SHORTFALL';
              })()}
            </Text>
            <InfoButton topic="safeToSpend" size="xs" />
          </View>
          <Chip
            label={`${safe.data?.horizonDays ?? 30} days`}
            icon="calendar-clear-outline"
            compact
            onPress={() => router.push('/recurring')}
            accessibilityLabel="See upcoming bills for the next 30 days"
          />
        </View>
        <View style={{ gap: space.xs + 2 }}>
          {minor(safe.data?.safeToSpendPaise) < 0n ? (() => {
            const safeVal = minor(safe.data?.safeToSpendPaise);
            const reserved = minor(safe.data?.reservedBudgetPaise);
            const liquid = minor(safe.data?.liquidPaise);
            const bills = minor(safe.data?.upcomingBillsPaise);
            const dues = minor(safe.data?.debtDuesPaise);
            const isOverBudget = reserved < 0n;
            return (
              <>
                <Money
                  value={-safeVal}
                  size="display"
                  color={isOverBudget ? colors.expense : colors.warning}
                  animate
                />
                <Text variant="label" tone="muted">
                  {privacy
                    ? 'Hidden while privacy mode is on'
                    : isOverBudget
                      ? `Budgets left (${fmt(reserved)}), upcoming bills (${fmt(bills)}) and card dues (${fmt(dues)}) exceed liquid cash (${fmt(liquid)}).`
                      : `Your budgets still have ${fmt(reserved)} left, but recorded cash (${fmt(liquid)}) is lower than what is planned. Add an opening balance or deposit in Accounts to fix this.`}
                </Text>
              </>
            );
          })() : (
            <>
              <Money value={minor(safe.data?.safeToSpendPaise)} size="display" animate />
              <Text variant="label" tone="muted">
                {privacy
                  ? 'Hidden while privacy mode is on'
                  : `About ${fmt(safePerDay)} a day once unspent budget limits and bills are set aside`}
              </Text>
            </>
          )}
        </View>
        <View style={[styles.statGrid, largeFont ? { flexDirection: 'column' } : null]}>
          {[
            {
              label: 'Liquid',
              value: safe.data?.liquidPaise,
              tone: colors.assets,
              onPress: () =>
                setDrilldown({
                  kind: 'accounts',
                  title: 'Liquid balance',
                  subtitle: 'Bank, savings, cash & wallet ledgers',
                  total: minor(safe.data?.liquidPaise),
                  totalLabel: 'Available liquid',
                  tone: 'assets',
                  accounts: liquidAccounts,
                  footerLabel: 'Open Accounts',
                  footerRoute: '/(tabs)/accounts',
                }),
            },
            {
              label: 'Budget left',
              value: safe.data?.reservedBudgetPaise,
              tone: colors.warning,
              onPress: () => {
                if (activePlan) setPlanInsightMode('overview');
                else selectTab('BUDGETS');
              },
            },
            {
              label: minor(safe.data?.debtDuesPaise) > 0n ? 'Bills & dues' : 'Bills due',
              value: (minor(safe.data?.upcomingBillsPaise) + minor(safe.data?.debtDuesPaise)).toString(),
              tone: colors.expense,
              onPress: () => setDuesSheetOpen(true),
            },
          ].map((cell) => (
            <Pressable
              key={cell.label}
              accessibilityRole="button"
              accessibilityLabel={`Inspect ${cell.label}`}
              onPress={() => {
                void selectionHaptic();
                cell.onPress();
              }}
              style={({ pressed }) => [
                styles.statTile,
                largeFont ? { width: '100%' } : null,
                {
                  backgroundColor: alpha(cell.tone, 0.08),
                  borderColor: alpha(cell.tone, 0.18),
                  borderWidth: StyleSheet.hairlineWidth,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {cell.label}
              </Text>
              <Money value={minor(cell.value)} size="body" color={cell.tone} />
            </Pressable>
          ))}
        </View>
        {!privacy &&
        minor(safe.data?.reservedBudgetPaise) === 0n &&
        ((activePlan && minor(activePlan.totalSpentPaise) > minor(activePlan.totalTargetPaise)) ||
          envelopeBudgets.some((b) => b.pace === 'OVER')) ? (
          <Text variant="caption" tone="muted">
            Budget left is {fmt(0n)} because current spending already reached or exceeded your budget limits for this period.
          </Text>
        ) : null}
      </Card>

      <SegmentedControl
        variant="tabs"
        options={[
          { value: 'BUDGETS', label: 'Budgets', count: plans.length + envelopeBudgets.length },
          { value: 'GOALS', label: 'Goals', count: goals.data?.length },
          { value: 'BILLS', label: 'Recurring', count: activeRules.length },
        ]}
        value={tab}
        onChange={selectTab}
        accessibilityLabel="Plan sections"
      />

      {error ? (
        <ErrorState
          message="Your plan did not load. Check the connection and try again."
          onRetry={onRefresh}
        />
      ) : tab === 'BUDGETS' ? (
        <SubTabScene tabKey="BUDGETS" direction={tabDir} style={{ gap: space.xl }}>
          {/* Plain-English collapsible guide explaining plans vs envelopes and how tracking works */}
          <Card padding={0}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showBudgetGuide }}
              onPress={() => {
                void selectionHaptic();
                setShowBudgetGuide((v) => !v);
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.sm,
                paddingHorizontal: space.md + 2,
                paddingVertical: space.sm + 4,
              }}
            >
              <Ionicons name="help-circle-outline" size={18} color={colors.primaryStrong} />
              <Text variant="label" weight="600" style={{ flex: 1 }}>
                How budgets work (plans vs envelopes)
              </Text>
              <Ionicons
                name={showBudgetGuide ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={colors.mutedForeground}
              />
            </Pressable>
            {showBudgetGuide ? (
              <View
                style={{
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                  padding: space.md + 2,
                  gap: space.md,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, flexWrap: 'wrap' }}>
                  {[
                    { step: '1', text: 'Link categories' },
                    { step: '2', text: 'Record expense' },
                    { step: '3', text: 'Bar updates live' },
                  ].map((item, i) => (
                    <React.Fragment key={item.step}>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          backgroundColor: colors.surfaceStrong,
                          paddingHorizontal: space.sm,
                          paddingVertical: 4,
                          borderRadius: radius.xs,
                        }}
                      >
                        <Text variant="caption" color={colors.primaryStrong} weight="700">
                          {item.step}.
                        </Text>
                        <Text variant="caption">{item.text}</Text>
                      </View>
                      {i < 2 ? (
                        <Ionicons name="arrow-forward" size={12} color={colors.mutedForeground} />
                      ) : null}
                    </React.Fragment>
                  ))}
                </View>

                <View style={{ gap: space.sm }}>
                  <View style={{ gap: 2 }}>
                    <Text variant="label" weight="600">
                      Income plan (like slicing a pie)
                    </Text>
                    <Text variant="caption" tone="muted">
                      Take your whole monthly salary and divide it into buckets (e.g. 50% Needs, 30% Wants, 20% Savings). Best if you want to plan your full month.
                    </Text>
                  </View>
                  <View style={{ gap: 2 }}>
                    <Text variant="label" weight="600">
                      Spending jar / Envelope (like a cash envelope)
                    </Text>
                    <Text variant="caption" tone="muted">
                      Put a fixed amount (say ₹5,000) in a jar for Dining or Travel. When it hits ₹0, stop spending. Unspent money stays in the jar for next month.
                    </Text>
                  </View>
                  <Text variant="caption" color={colors.primaryStrong}>
                    Tip: Showing ₹0? Tap the budget line and link at least one expense category or account so matching transactions count automatically.
                  </Text>
                </View>
              </View>
            ) : null}
          </Card>

          {plansQuery.isLoading || budgets.isLoading ? (
            <SkeletonList rows={3} />
          ) : (
            <>
              {/* Monthly / Income Budget Plan (matches web BudgetsTab) */}
              {plans.length > 1 ? (
                <View style={{ flexDirection: 'row', gap: space.xs + 2, flexWrap: 'wrap' }}>
                  {plans.map((entry) => (
                    <Chip
                      key={entry.id}
                      label={entry.name}
                      compact
                      selected={entry.id === activePlan?.id}
                      onPress={() => {
                        void selectionHaptic();
                        setSelectedPlanId(entry.id);
                      }}
                    />
                  ))}
                </View>
              ) : null}
              {activePlan && !(minor(activePlan.totalTargetPaise) === 0n && envelopeBudgets.length > 0) ? (
                <View style={{ gap: space.lg }}>
                  {activePlan.warnings
                    .filter((w) => !w.acknowledgedAt && !dismissedWarningIds.has(w.id))
                    .map((warning) => (
                      <Card
                        key={warning.id}
                        padding={space.md}
                        variant="tonal"
                        accent={colors.warning}
                        style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}
                      >
                        <Ionicons name="warning-outline" size={18} color={colors.warning} />
                        <Text variant="caption" style={{ flex: 1, minWidth: 140 }}>
                          {warning.lineLabel ?? activePlan.name}{' '}
                          {warning.level === 'HARD'
                            ? 'is over budget.'
                            : warning.level === 'WATCH'
                              ? 'is past 80% used.'
                              : 'has used half its budget.'}
                        </Text>
                        <Chip
                          label="Dismiss"
                          accessibilityLabel={`Dismiss warning for ${warning.lineLabel ?? activePlan.name}`}
                          onPress={() => {
                            setDismissedWarningIds((prev) => new Set(prev).add(warning.id));
                            void acknowledgeWarning.mutateAsync(warning.id).catch((cause) => {
                              setDismissedWarningIds((prev) => {
                                const next = new Set(prev);
                                next.delete(warning.id);
                                return next;
                              });
                              notifyError(errorMessage(cause, 'Could not dismiss warning'));
                            });
                          }}
                        />
                      </Card>
                    ))}

                  <Card entering padding={space.xl} style={{ gap: space.lg }}>
                    <View style={[styles.cardHead, { flexWrap: 'wrap' }]}>
                      <View style={{ flex: 1, minWidth: 150, gap: 2 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
                          <Text variant="eyebrow" tone="muted">
                            {(() => {
                              const [yr, mo] = activePlan.monthKey.split('-').map(Number);
                              const monthLabel =
                                Number.isFinite(yr) && Number.isFinite(mo) && mo >= 1 && mo <= 12
                                  ? new Date(yr, mo - 1, 1).toLocaleDateString(locale, {
                                      month: 'long',
                                      year: 'numeric',
                                    })
                                  : activePlan.monthKey;
                              const modeLabel =
                                activePlan.mode === 'PERCENT'
                                  ? 'Percentage split'
                                  : activePlan.mode === 'FIXED'
                                    ? 'Fixed amounts'
                                    : 'Mixed amounts';
                              return `${monthLabel} · ${modeLabel}`;
                            })()}
                          </Text>
                          <InfoButton topic="budgetPlans" size="xs" />
                        </View>
                        <Text variant="h3" numberOfLines={2}>
                          {activePlan.name}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                        <Chip
                          label="Edit"
                          icon="create-outline"
                          compact
                          onPress={() => {
                            setAddPlanAccountId(null);
                            setEditingPlan(activePlan);
                          }}
                        />
                        <IconButton
                          icon="ellipsis-vertical"
                          label={`More options for ${activePlan.name}`}
                          onPress={() => setPlanMoreOpen(true)}
                        />
                      </View>
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Inspect ${activePlan.name} analytics`}
                      onPress={() => {
                        void selectionHaptic();
                        setPlanInsightMode('overview');
                      }}
                      style={({ pressed }) => [{ gap: space.sm, opacity: pressed ? 0.78 : 1 }]}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, flexWrap: 'wrap' }}>
                        <Money value={minor(activePlan.totalSpentPaise)} size="h1" />
                        <Text variant="label" tone="muted" style={{ paddingBottom: 4 }}>
                          of {fmt(minor(activePlan.totalTargetPaise))}
                        </Text>
                      </View>

                      {minor(activePlan.totalTargetPaise) === 0n && minor(activePlan.totalSpentPaise) > 0n ? (
                        <Text variant="caption" tone="warning">
                          No spending limit set yet. Tap Edit to add monthly limits so this plan can track progress accurately.
                        </Text>
                      ) : null}

                      <ProgressBar
                        value={
                          minor(activePlan.totalTargetPaise) > 0n
                            ? Math.min(1, Number(activePlan.totalSpentPaise) / Number(activePlan.totalTargetPaise))
                            : 0
                        }
                        tone={
                          minor(activePlan.totalTargetPaise) === 0n
                            ? colors.mutedForeground
                            : minor(activePlan.totalSpentPaise) > minor(activePlan.totalTargetPaise)
                              ? colors.expense
                              : colors.primary
                        }
                        height={10}
                      />
                    </Pressable>

                    <View style={[styles.statGrid, largeFont ? { flexDirection: 'column' } : null]}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Inspect plan income transactions"
                        onPress={() => {
                          void selectionHaptic();
                          setPlanInsightMode('income');
                        }}
                        style={({ pressed }) => [
                          styles.statTile,
                          largeFont ? { width: '100%' } : null,
                          {
                            backgroundColor: colors.surface,
                            borderColor: alpha(colors.foreground, 0.06),
                            borderWidth: StyleSheet.hairlineWidth,
                            opacity: pressed ? 0.72 : 1,
                          },
                        ]}
                      >
                        <Text variant="caption" tone="muted" numberOfLines={1}>
                          Income
                        </Text>
                        <Money value={minor(activePlan.incomePaise)} size="body" />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Inspect remaining budget breakdown"
                        onPress={() => {
                          void selectionHaptic();
                          setPlanInsightMode('overview');
                        }}
                        style={({ pressed }) => [
                          styles.statTile,
                          largeFont ? { width: '100%' } : null,
                          {
                            backgroundColor: colors.surface,
                            borderColor: alpha(colors.foreground, 0.06),
                            borderWidth: StyleSheet.hairlineWidth,
                            opacity: pressed ? 0.72 : 1,
                          },
                        ]}
                      >
                        <Text variant="caption" tone="muted" numberOfLines={1}>
                          Remaining
                        </Text>
                        {minor(activePlan.totalTargetPaise) === 0n ? (
                          <Text variant="caption" tone="muted">
                            No limit set
                          </Text>
                        ) : (
                          <Money
                            value={minor(activePlan.totalRemainingPaise)}
                            size="body"
                            color={minor(activePlan.totalRemainingPaise) < 0n ? colors.expense : colors.income}
                          />
                        )}
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Inspect plan allocation split"
                        onPress={() => {
                          void selectionHaptic();
                          setPlanInsightMode('allocation');
                        }}
                        style={({ pressed }) => [
                          styles.statTile,
                          largeFont ? { width: '100%' } : null,
                          {
                            backgroundColor: colors.surface,
                            borderColor: alpha(colors.foreground, 0.06),
                            borderWidth: StyleSheet.hairlineWidth,
                            opacity: pressed ? 0.72 : 1,
                          },
                        ]}
                      >
                        <Text variant="caption" tone="muted" numberOfLines={1}>
                          {activePlan.mode !== 'FIXED' ? `${activePlan.totalPercent}% split` : `${activePlan.daysLeft}d left`}
                        </Text>
                        <Money value={minor(activePlan.unallocatedPaise)} size="body" tone="muted" />
                      </Pressable>
                    </View>

                    <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
                      <Chip
                        label="Weekly income"
                        icon="calendar-outline"
                        compact
                        onPress={() => setWeeklyPlan(activePlan)}
                      />
                      {unbudgeted.length > 0 ? (
                        <Chip
                          label={`${unbudgeted.length} unbudgeted`}
                          icon="sparkles-outline"
                          compact
                          onPress={() => {
                            void selectionHaptic();
                            setUnbudgetedSheetOpen(true);
                          }}
                        />
                      ) : null}
                    </View>

                    <Divider />

                    {(activePlan.lines?.length ?? 0) === 0 ? (
                      <Button
                        label="Add categories to this plan"
                        variant="tonal"
                        icon="add"
                        fullWidth
                        onPress={() => {
                          setAddPlanAccountId(null);
                          setEditingPlan(activePlan);
                        }}
                      />
                    ) : (
                      <View style={{ gap: space.md }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                          <View style={{ flex: 1 }}>
                            <Text variant="label" weight="600">
                              Budget lines
                            </Text>
                            <Text variant="caption" tone="muted">
                              Tap any line to inspect spending or link categories
                            </Text>
                          </View>
                          <Chip
                            label="Edit all"
                            compact
                            onPress={() => {
                              setAddPlanAccountId(null);
                              setEditingPlan(activePlan);
                            }}
                          />
                        </View>
                        <View style={{ gap: space.md + 2 }}>
                        {activePlan.lines.map((line, idx) => {
                          const hasSubs = (line.children?.length ?? 0) > 0;
                          const isExpanded = !collapsedGroups.has(line.id);
                          const renderLineRow = (entry: (typeof activePlan.lines)[number], isChild: boolean) => {
                            const target = minor(entry.effectiveTargetPaise) + minor(entry.rolloverCarryPaise);
                            const spent = minor(entry.spentPaise);
                            const categoryNames = entry.categoryNames ?? [];
                            const isDynamic = (entry.categoryKeys?.length ?? 0) > 0;
                            const hasChildren = !isChild && (entry.children?.length ?? 0) > 0;
                            const isAutoSummed = hasChildren && entry.baseTargetPaise === '0';
                            const matchedCount = entry.matchedAccountCount ?? entry.accountNames.length;
                            const baseTitle =
                              entry.label ??
                              (categoryNames.length > 0 ? categoryNames.join(', ') : entry.accountNames.join(', ') || 'Line');
                            const tag = hasChildren
                              ? ` · Group (${entry.children.length})`
                              : isChild
                                ? ''
                                : isDynamic
                                  ? ` · Dynamic (${matchedCount})`
                                  : '';
                            const label =
                              !isChild && activePlan.mode !== 'FIXED' && entry.percent != null
                                ? `${baseTitle}${tag} · ${entry.percent}%`
                                : `${baseTitle}${tag}`;
                            return (
                              <View
                                key={entry.id}
                                style={[
                                  { flexDirection: 'row', alignItems: 'center', gap: space.xs },
                                  isChild
                                    ? {
                                        marginLeft: space.lg,
                                        paddingLeft: space.sm + 2,
                                        borderLeftWidth: 2,
                                        borderLeftColor: alpha(colors.primary, 0.35),
                                      }
                                    : null,
                                ]}
                              >
                                {hasChildren ? (
                                  <IconButton
                                    icon={isExpanded ? 'chevron-down' : 'chevron-forward'}
                                    label={isExpanded ? `Collapse ${baseTitle}` : `Expand ${baseTitle}`}
                                    variant="ghost"
                                    size={30}
                                    onPress={() => {
                                      void selectionHaptic();
                                      toggleGroupCollapsed(entry.id);
                                    }}
                                  />
                                ) : null}
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={`View ${baseTitle} analytics and transactions`}
                                  onPress={() => {
                                    void selectionHaptic();
                                    setInspectLine(entry);
                                  }}
                                  style={({ pressed }) => [{ flex: 1, minWidth: 0, opacity: pressed ? 0.72 : 1 }]}
                                >
                                  <MeterRow
                                    label={label}
                                    valueLabel={`${fmt(spent)} / ${fmt(target)}${isAutoSummed ? ' · auto' : ''}`}
                                    value={target === 0n ? 0 : Math.min(1, Number(spent) / Number(target))}
                                    tone={paceColor(colors, entry.pace)}
                                  />
                                </Pressable>
                                <IconButton
                                  icon="create-outline"
                                  label={`Edit ${baseTitle}`}
                                  variant="ghost"
                                  size={34}
                                  onPress={() => setEditingLine(entry)}
                                />
                              </View>
                            );
                          };
                          return (
                            <React.Fragment key={line.id}>
                              <View style={{ gap: space.sm }}>
                                {renderLineRow(line, false)}
                                {hasSubs && isExpanded
                                  ? (line.children ?? []).map((child) => renderLineRow(child, true))
                                  : null}
                              </View>
                              {idx < activePlan.lines.length - 1 ? <Divider /> : null}
                            </React.Fragment>
                          );
                        })}
                        </View>
                      </View>
                    )}
                  </Card>
                </View>
              ) : null}

              {/* Classic Envelope / Category Budgets */}
              {envelopeBudgets.length > 0 ? (
                <View style={{ gap: space.md }}>
                  {activePlan && !(minor(activePlan.totalTargetPaise) === 0n && envelopeBudgets.length > 0) ? (
                    <SectionHeader
                      title="Spending jars (envelopes)"
                      icon="wallet-outline"
                      iconTone={colors.investments}
                      info="budgetPlans"
                      action={<Chip label="+ Jar" compact onPress={() => setBudgetSheetOpen(true)} />}
                    />
                  ) : null}
                  {envelopeBudgets.map((budget) => (
                    <BudgetCard
                      key={budget.id}
                      budget={budget}
                      onOpen={() => router.push(`/budget/${budget.id}`)}
                    />
                  ))}
                </View>
              ) : null}

              {!activePlan && envelopeBudgets.length === 0 ? (
                <Card>
                  <EmptyState
                    icon="layers-outline"
                    title="No budget plan yet"
                    body="Create an income plan that splits earnings across categories automatically, or set up envelope budgets."
                    actionLabel="Create budget plan"
                    onAction={() => setNewPlanOpen(true)}
                  />
                </Card>
              ) : null}
            </>
          )}
        </SubTabScene>
      ) : tab === 'GOALS' ? (
        <SubTabScene tabKey="GOALS" direction={tabDir} style={{ gap: space.xl }}>
          {(goalInvites.data?.length ?? 0) > 0 ? (
            <View style={{ gap: space.sm }}>
              <SectionHeader title="Shared goal invites" icon="people-outline" iconTone={colors.primary} />
              {goalInvites.data?.map((invite) => (
                <Card key={invite.memberId} padding={space.lg} style={{ gap: space.sm }}>
                  <View style={{ gap: 2 }}>
                    <Text variant="title">{invite.goalName}</Text>
                    <Text variant="caption" tone="muted">
                      {invite.ownerName} invited you · Target {fmt(minor(invite.targetAmount))} · Your accounts stay private
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: space.sm }}>
                    <Button
                      label="Accept"
                      size="sm"
                      icon="checkmark"
                      loading={respondGoalInvite.isPending}
                      onPress={async () => {
                        await respondGoalInvite.mutateAsync({ memberId: invite.memberId, accept: true });
                        snackbar.show({ message: `Joined "${invite.goalName}"`, tone: 'income' });
                      }}
                    />
                    <Button
                      label="Decline"
                      size="sm"
                      variant="ghost"
                      disabled={respondGoalInvite.isPending}
                      onPress={async () => {
                        await respondGoalInvite.mutateAsync({ memberId: invite.memberId, accept: false });
                        snackbar.show({ message: 'Invite declined', tone: 'default' });
                      }}
                    />
                  </View>
                </Card>
              ))}
            </View>
          ) : null}
          {goals.isLoading ? (
            <SkeletonList rows={3} />
          ) : (goals.data?.length ?? 0) === 0 ? (
            <Card>
              <EmptyState
                icon="flag-outline"
                title="Nothing saved towards yet"
                body="Set a target, an optional date, and link a savings account so progress updates automatically."
                actionLabel="Create a goal"
                onAction={() => {
                  setEditingGoal(null);
                  setGoalSheetOpen(true);
                }}
              />
            </Card>
          ) : (
            <>
              <SectionHeader title="Your goals" icon="flag-outline" iconTone={colors.income} info="goals" />
              {(goals.data?.length ?? 0) > 0 ? (() => {
                const list = goals.data ?? [];
                const totalSaved = list.reduce((sum, g) => sum + minor(g.progressPaise), 0n);
                const totalTarget = list.reduce((sum, g) => sum + minor(g.targetAmount), 0n);
                const overallPct = totalTarget > 0n ? Math.min(100, Number((totalSaved * 1000n) / totalTarget) / 10) : 0;
                return (
                  <Card padding={space.lg} style={{ gap: space.md }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: space.sm }}>
                      <View style={{ gap: 2 }}>
                        <Text variant="eyebrow" tone="muted">TOTAL SAVED ACROSS GOALS</Text>
                        <Money value={totalSaved} size="h2" />
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 2 }}>
                        <Text variant="caption" tone="muted">of {fmt(totalTarget)}</Text>
                        <Chip
                          label={`${Math.round(overallPct)}%`}
                          compact
                          tone={alpha(colors.income, 0.14)}
                          toneText={colors.income}
                        />
                      </View>
                    </View>
                    <ProgressBar value={overallPct / 100} tone={colors.income} height={8} />
                    <ChartRingsRow
                      size={58}
                      items={list.slice(0, 4).map((g) => ({
                        key: g.id,
                        label: g.name.length > 10 ? `${g.name.slice(0, 9)}...` : g.name,
                        valueLabel: `${Math.round(g.percentComplete)}%`,
                        progress: g.percentComplete / 100,
                        color: g.status === 'DONE' ? colors.income : g.status === 'BEHIND' ? colors.expense : colors.primary,
                        onPress: () => setDetailGoal(g),
                      }))}
                    />
                  </Card>
                );
              })() : null}
              {goals.data?.map((goal) => (
                <GoalCard
                  key={goal.id}
                  goal={goal}
                  onOpen={() => setDetailGoal(goal)}
                  onFund={() => setFundGoal(goal)}
                  onEdit={() => {
                    setEditingGoal(goal);
                    setGoalSheetOpen(true);
                  }}
                  onMore={() => setGoalMoreTarget(goal)}
                />
              ))}
            </>
          )}
        </SubTabScene>
      ) : (
        <SubTabScene tabKey="BILLS" direction={tabDir} style={{ gap: space.lg }}>
          <SectionHeader
            title="Recurring rules"
            icon="repeat-outline"
            iconTone={colors.warning}
            info="recurring"
            action={
              activeRules.length > 6 ? (
                <Chip
                  label={`See all ${activeRules.length}`}
                  compact
                  onPress={() => router.push('/recurring')}
                />
              ) : undefined
            }
          />
          {rules.isLoading ? (
            <SkeletonList rows={4} />
          ) : activeRules.length === 0 ? (
            <Card>
              <EmptyState
                icon="repeat-outline"
                title="No repeating bills"
                body="Rent, subscriptions and salaries can post themselves on a schedule and show up here before they hit."
                actionLabel="Create recurring rule"
                onAction={() => router.push('/recurring?create=1')}
              />
            </Card>
          ) : (
            <Card padding={0}>
              {activeRules.slice(0, 6).map((rule, index) => (
                <ListItem
                  key={rule.id}
                  title={rule.name}
                  subtitle={`Next ${shortDate(rule.nextRunAt, locale)} · ${
                    rule.mode === 'AUTO_POST' ? 'Posts itself' : 'Asks you first'
                  }`}
                  icon={rule.mode === 'AUTO_POST' ? 'flash-outline' : 'hand-left-outline'}
                  iconTone={rule.mode === 'AUTO_POST' ? colors.primaryStrong : colors.warning}
                  divider={index < Math.min(activeRules.length, 6) - 1}
                  trailing={
                    rule.amountMode === 'FORMULA' ? (
                      <Chip label="Formula" compact />
                    ) : rule.amountMode === 'ASK' ? (
                      <Chip label="Ask" compact />
                    ) : (
                      <Money value={minor(rule.template.lines[0]?.amountPaise)} size="title" />
                    )
                  }
                  onPress={() => router.push({ pathname: '/recurring/[id]', params: { id: rule.id } })}
                  chevron
                />
              ))}
            </Card>
          )}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button
              label="Manage recurring"
              variant="tonal"
              icon="calendar-outline"
              onPress={() => router.push('/recurring')}
              style={{ flex: 1 }}
            />
            <Button
              label="New rule"
              variant="outline"
              icon="add"
              onPress={() => router.push('/recurring?create=1')}
            />
          </View>
        </SubTabScene>
      )}

      {/* Choice Sheet for creating Plan vs Envelope */}
      <Sheet
        visible={createMenuOpen}
        onClose={() => setCreateMenuOpen(false)}
        title="Add to your plan"
        description="Choose how you want to budget."
      >
        <Card padding={0}>
          <ListItem
            title="Income budget plan"
            subtitle={isLocalMode ? 'Split income by % or fixed amounts (stored on this device)' : 'Split income by % or fixed amounts (synced with web)'}
            icon="layers-outline"
            iconTone={colors.primary}
            divider
            chevron
            onPress={() => {
              setCreateMenuOpen(false);
              setEditingPlanMeta(null);
              setNewPlanOpen(true);
            }}
          />
          <ListItem
            title="Envelope / category budget"
            subtitle="Cap spending on a category or #tag; unused money rolls into the next period"
            icon="wallet-outline"
            iconTone={colors.income}
            chevron
            onPress={() => {
              setCreateMenuOpen(false);
              setBudgetSheetOpen(true);
            }}
          />
        </Card>
      </Sheet>

      <NewPlanSheet
        visible={newPlanOpen}
        monthKey={currentMonthKey}
        plan={editingPlanMeta}
        onCreated={(id) => {
          setSelectedPlanId(id);
          setPendingEditPlanId(id);
        }}
        onClose={() => {
          setNewPlanOpen(false);
          setEditingPlanMeta(null);
        }}
      />

      <PlanLinesSheet
        visible={editingPlan !== null}
        plan={editingPlan}
        accounts={accounts}
        initialNewAccountId={addPlanAccountId}
        onClose={() => {
          setEditingPlan(null);
          setAddPlanAccountId(null);
        }}
      />

      <PlanLineAnalyticsSheet
        visible={inspectLine !== null}
        plan={activePlan}
        line={inspectLine}
        accounts={accounts}
        transactions={transactions}
        onClose={() => setInspectLine(null)}
        onEditLine={(line) => {
          setInspectLine(null);
          setEditingLine(line);
        }}
      />

      <EditPlanLineSheet
        visible={editingLine !== null}
        plan={activePlan}
        line={editingLine}
        accounts={accounts}
        onClose={() => setEditingLine(null)}
      />

      <PlanOverviewAnalyticsSheet
        visible={planInsightMode !== null}
        plan={activePlan}
        mode={planInsightMode ?? 'overview'}
        accounts={accounts}
        transactions={transactions}
        onClose={() => setPlanInsightMode(null)}
        onSelectLine={(line) => {
          setPlanInsightMode(null);
          setInspectLine(line);
        }}
      />

      <UnbudgetedAccountsSheet
        visible={unbudgetedSheetOpen}
        plan={activePlan}
        unbudgeted={unbudgeted}
        accounts={accounts}
        onClose={() => setUnbudgetedSheetOpen(false)}
      />

      <DrilldownSheet data={drilldown} onClose={() => setDrilldown(null)} />

      <Sheet
        visible={duesSheetOpen}
        onClose={() => setDuesSheetOpen(false)}
        title="Bills & dues (next 30 days)"
        description="Tap any item to inspect its recurring rule, credit card, or loan account."
        height="78%"
      >
        {(() => {
          const horizonMs = Date.now() + 30 * 86_400_000;
          const nowMs = Date.now();
          const rulesList = rules.data?.data ?? [];
          const accMap = new Map(accounts.map((a) => [a.id, a]));
          const dueRecurring = rulesList.filter((r) => {
            if (!r.isActive) return false;
            const lines = r.template?.lines ?? [];
            const isIncome = lines.some((l) => accMap.get(l.accountId)?.type === 'INCOME');
            if (isIncome) return false;
            const nextMs = new Date(r.nextRunAt).getTime();
            return Number.isFinite(nextMs) && nextMs <= horizonMs;
          });
          const cardById = new Map((cards.data ?? []).map((c) => [c.accountId, c]));
          const formatStatementDay = (iso: string) => {
            const date = new Date(`${iso}T00:00:00Z`);
            if (Number.isNaN(date.getTime())) return iso;
            return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
          };
          const dueDebts = accounts.filter((a) => {
            if (a.type !== 'LIABILITY') return false;
            const emi = minor(a.emiPaise);
            const owed = -minor(a.balance);
            const card = cardById.get(a.id);
            const hasStatement = emi <= 0n && Boolean(card?.statementDate);
            const statementDue = hasStatement && card?.statementDue != null ? decimalToMinor(card.statementDue, currency) : owed;
            const hasDueDate = Boolean(a.dueDate) && new Date(a.dueDate!).getTime() <= horizonMs;
            const hasDueDay = typeof a.dueDay === 'number' && a.dueDay >= 1 && a.dueDay <= 31;
            if (hasStatement) {
              return statementDue > 0n && (hasDueDate || hasDueDay);
            }
            const dueInWindow = Boolean(a.dueDate) && new Date(a.dueDate!).getTime() <= horizonMs && new Date(a.dueDate!).getTime() >= nowMs - 86_400_000;
            return emi > 0n || (owed > 0n && (dueInWindow || hasDueDay));
          });
          const billsTotal = minor(safe.data?.upcomingBillsPaise);
          const debtsTotal = minor(safe.data?.debtDuesPaise);
          return (
            <View style={{ gap: space.md, paddingBottom: space.xl }}>
              <Card padding={space.md} style={{ flexDirection: 'row', gap: space.sm }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="caption" tone="muted">Recurring bills</Text>
                  <Money value={billsTotal} size="title" tone={billsTotal > 0n ? 'expense' : 'muted'} />
                </View>
                <View style={{ flex: 1, gap: 2, alignItems: 'flex-end' }}>
                  <Text variant="caption" tone="muted">Card & loan dues</Text>
                  <Money value={debtsTotal} size="title" tone={debtsTotal > 0n ? 'expense' : 'muted'} />
                </View>
              </Card>

              {dueDebts.length > 0 ? (
                <View style={{ gap: space.xs }}>
                  <SectionHeader title="Credit cards & loans" icon="card-outline" iconTone={colors.expense} />
                  <Card padding={0}>
                    {dueDebts.map((acc, idx) => {
                      const emi = minor(acc.emiPaise);
                      const owed = -minor(acc.balance);
                      const card = cardById.get(acc.id);
                      const hasStatement = emi <= 0n && Boolean(card?.statementDate);
                      const statementDue = hasStatement && card?.statementDue != null ? decimalToMinor(card.statementDue, currency) : owed;
                      const unbilled = hasStatement && card?.unbilled != null ? decimalToMinor(card.unbilled, currency) : 0n;
                      const dueAmt = emi > 0n ? (owed > 0n && emi > owed ? owed : emi) : hasStatement ? statementDue : owed > 0n ? owed : 0n;
                      const dueText = acc.dueDate
                        ? `Due ${shortDate(acc.dueDate, locale)}`
                        : typeof acc.dueDay === 'number'
                          ? `Due day ${acc.dueDay}`
                          : 'Upcoming due';
                      const unbilledNote = hasStatement && unbilled > 0n && !privacy ? ` · ${fmt(unbilled)} unbilled` : '';
                      const subtitle = emi > 0n
                        ? `EMI · ${dueText}`
                        : hasStatement && card?.statementDate
                          ? `Bill till ${formatStatementDay(card.statementDate)} · ${dueText}${unbilledNote}`
                          : `Balance · ${dueText}`;
                      return (
                        <ListItem
                          key={acc.id}
                          title={acc.name}
                          subtitle={subtitle}
                          icon="card-outline"
                          iconTone={colors.expense}
                          trailing={<Money value={dueAmt} size="body" tone="expense" />}
                          chevron
                          divider={idx < dueDebts.length - 1}
                          onPress={() => {
                            setDuesSheetOpen(false);
                            router.push({ pathname: '/ledger/[id]', params: { id: acc.id } });
                          }}
                        />
                      );
                    })}
                  </Card>
                </View>
              ) : null}

              {dueRecurring.length > 0 ? (
                <View style={{ gap: space.xs }}>
                  <SectionHeader title="Upcoming recurring expenses" icon="repeat-outline" iconTone={colors.warning} />
                  <Card padding={0}>
                    {dueRecurring.map((rule, idx) => {
                      const isFormula = rule.amountMode === 'FORMULA';
                      const amt = (rule.template?.lines ?? []).reduce((sum, l) => {
                        const v = minor(l.amountPaise);
                        return v > 0n ? sum + v : sum;
                      }, 0n);
                      return (
                        <ListItem
                          key={rule.id}
                          title={rule.name}
                          subtitle={`Next ${shortDate(rule.nextRunAt, locale)}${isFormula ? ' · Formula' : ''}`}
                          icon="repeat-outline"
                          iconTone={colors.warning}
                          trailing={
                            isFormula ? (
                              <Chip label="Formula" compact />
                            ) : (
                              <Money value={amt} size="body" tone="expense" />
                            )
                          }
                          chevron
                          divider={idx < dueRecurring.length - 1}
                          onPress={() => {
                            setDuesSheetOpen(false);
                            router.push(`/recurring/${rule.id}`);
                          }}
                        />
                      );
                    })}
                  </Card>
                </View>
              ) : null}

              {dueDebts.length === 0 && dueRecurring.length === 0 ? (
                <EmptyState
                  compact
                  icon="calendar-outline"
                  title="No bills or dues in the next 30 days"
                  body="Add due dates on credit cards/loans or schedule recurring bills to track them here."
                />
              ) : null}

              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Button
                    label="Open Debts"
                    variant="outline"
                    icon="card-outline"
                    fullWidth
                    onPress={() => {
                      setDuesSheetOpen(false);
                      router.push('/(tabs)/debts');
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    label="Open Recurring"
                    variant="outline"
                    icon="repeat-outline"
                    fullWidth
                    onPress={() => {
                      setDuesSheetOpen(false);
                      router.push('/recurring');
                    }}
                  />
                </View>
              </View>
            </View>
          );
        })()}
      </Sheet>

      <WeeklyIncomeSheet
        visible={weeklyPlan !== null}
        plan={weeklyPlan}
        onClose={() => setWeeklyPlan(null)}
      />

      <BudgetFormSheet
        visible={budgetSheetOpen}
        accounts={accounts}
        templates={templatesQuery.data ?? []}
        onClose={() => setBudgetSheetOpen(false)}
      />

      <GoalFormSheet
        visible={goalSheetOpen}
        goal={editingGoal}
        accounts={accounts}
        onClose={() => {
          setGoalSheetOpen(false);
          setEditingGoal(null);
        }}
      />

      <ContributeGoalSheet
        goal={fundGoal}
        accounts={accounts}
        onClose={() => setFundGoal(null)}
      />

      <Sheet
        visible={detailGoal !== null}
        onClose={() => setDetailGoal(null)}
        title={detailGoal?.name ?? 'Goal progress'}
      >
        {goalDetail.isLoading ? (
          <SkeletonList rows={3} />
        ) : goalDetail.data ? (() => {
          const detail = goalDetail.data;
          const savedVal = Number(minor(detail.progressPaise)) / 100;
          const remainingVal = Number(minor(detail.remainingPaise)) / 100;
          const targetVal = minor(detail.targetAmount);
          const paceVal = minor(detail.pacePaise ?? '0');
          const neededVal = minor(detail.requiredMonthlyPaise ?? '0');
          const daysLeft = detail.targetDate
            ? Math.max(0, Math.ceil((new Date(detail.targetDate).getTime() - Date.now()) / 86_400_000))
            : null;
          const dailyNeeded =
            daysLeft !== null && daysLeft > 0 && minor(detail.remainingPaise) > 0n
              ? minor(detail.remainingPaise) / BigInt(daysLeft)
              : 0n;
          const cumulativePoints = detail.series.map((p) => ({
            label: p.label,
            value: Number(minor(p.cumulativePaise)) / 100,
          }));
          const monthlyDeltas = detail.series.map((p, idx) => {
            const cur = Number(minor(p.cumulativePaise)) / 100;
            const prev = idx > 0 ? Number(minor(detail.series[idx - 1].cumulativePaise)) / 100 : 0;
            return { label: p.label, value: Math.max(0, cur - prev) };
          });
          const statusTone =
            detail.status === 'DONE' ? colors.income : detail.status === 'BEHIND' ? colors.expense : colors.primary;
          const statusLabel =
            detail.status === 'DONE' ? 'Completed' : detail.status === 'BEHIND' ? 'Behind pace' : 'On track';
          const paceRatio = neededVal > 0n ? Math.min(1, Number(paceVal) / Number(neededVal)) : 0;
          return (
          <View style={{ gap: space.md }}>
            <Card padding={space.lg} style={{ gap: space.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text variant="eyebrow" tone="muted">GOAL PROGRESS</Text>
                <Chip
                  label={statusLabel}
                  compact
                  tone={alpha(statusTone, 0.14)}
                  toneText={statusTone}
                />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
                <ChartDonut
                  size={112}
                  thickness={12}
                  centerLabel="Saved"
                  centerValue={`${Math.round(detail.percentComplete)}%`}
                  segments={[
                    { label: 'Saved', value: Math.max(0, savedVal), color: statusTone },
                    { label: 'Remaining', value: Math.max(0, remainingVal), color: alpha(colors.foreground, 0.12) },
                  ]}
                />
                <View style={{ flex: 1, gap: space.xs }}>
                  <ChartLegend
                    items={[
                      { label: 'Saved', color: statusTone, value: fmt(minor(detail.progressPaise)) },
                      { label: 'Remaining', color: alpha(colors.foreground, 0.25), value: fmt(minor(detail.remainingPaise)) },
                      { label: 'Target', color: colors.mutedForeground, value: fmt(targetVal) },
                    ]}
                  />
                </View>
              </View>
              <ProgressBar value={detail.percentComplete / 100} tone={statusTone} height={8} />
              {minor(detail.untrackedPaise) > 0n ? (
                <Text variant="caption" tone="muted">
                  Includes {fmt(minor(detail.untrackedPaise))} recorded without dated entries.
                </Text>
              ) : null}
            </Card>

            <Card padding={space.lg} style={{ gap: space.sm }}>
              <Text variant="eyebrow" tone="muted">PACE & PROJECTION</Text>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="caption" tone="muted">Needed / mo</Text>
                  <Money value={neededVal} size="body" />
                </View>
                <View style={{ flex: 1, gap: 2, alignItems: 'center' }}>
                  <Text variant="caption" tone="muted">Your pace / mo</Text>
                  <Money value={paceVal} size="body" tone={paceVal > 0n ? 'income' : 'muted'} />
                </View>
                <View style={{ flex: 1, gap: 2, alignItems: 'flex-end' }}>
                  <Text variant="caption" tone="muted">Projected</Text>
                  <Text variant="label" numberOfLines={1}>
                    {detail.projectedDate
                      ? new Date(detail.projectedDate).toLocaleDateString(locale, { month: 'short', year: 'numeric' })
                      : detail.status === 'DONE'
                        ? 'Reached'
                        : 'Add funds'}
                  </Text>
                </View>
              </View>
              {neededVal > 0n ? (
                <View style={{ gap: 4, paddingTop: space.xs }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text variant="caption" tone="muted">Pace vs target rate</Text>
                    <Text variant="caption" tone="muted">{Math.round(paceRatio * 100)}%</Text>
                  </View>
                  <ProgressBar value={paceRatio} tone={statusTone} height={6} />
                </View>
              ) : null}
              {daysLeft !== null && detail.status !== 'DONE' ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: space.xs }}>
                  <Text variant="caption" tone="muted">
                    {daysLeft === 0 ? 'Target date reached' : `${daysLeft} days left`}
                  </Text>
                  {dailyNeeded > 0n ? (
                    <Text variant="caption" tone="muted">
                      {fmt(dailyNeeded)} / day needed
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </Card>

            {cumulativePoints.length > 0 ? (
              <Card padding={space.lg} style={{ gap: space.sm }}>
                <Text variant="eyebrow" tone="muted">
                  CUMULATIVE SAVINGS TREND
                </Text>
                <ChartLine
                  data={cumulativePoints}
                  height={160}
                  color={statusTone}
                  variant="nodes"
                  showDots
                  formatValue={(v) => fmt(BigInt(Math.round(v * 100)))}
                />
                {monthlyDeltas.some((d) => d.value > 0) ? (
                  <View style={{ gap: space.xs, paddingTop: space.sm }}>
                    <Text variant="eyebrow" tone="muted">
                      MONTHLY CONTRIBUTIONS
                    </Text>
                    <ChartPillHistogram
                      data={monthlyDeltas}
                      height={76}
                      color={colors.income}
                      showLabels
                    />
                  </View>
                ) : null}
                {detail.series.map((point) => (
                  <View key={point.month} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text variant="caption" tone="muted">
                      {point.label} ({point.month})
                    </Text>
                    <Money value={minor(point.cumulativePaise)} size="caption" />
                  </View>
                ))}
              </Card>
            ) : null}

            <View style={{ gap: space.sm }}>
              <SectionHeader
                title="Shared goal members"
                icon="people-outline"
                iconTone={colors.primary}
                action={
                  goalDetail.data.isOwner === false ? (
                    <Chip
                      label="Leave goal"
                      compact
                      tone={colors.expense}
                      toneText={colors.onExpense}
                      onPress={async () => {
                        try {
                          await leaveGoal.mutateAsync(goalDetail.data.id);
                          snackbar.show({ message: `Left "${goalDetail.data.name}"`, tone: 'default' });
                          setDetailGoal(null);
                        } catch (err) {
                          notifyError(errorMessage(err, 'Could not leave goal'));
                        }
                      }}
                    />
                  ) : undefined
                }
              />
              {(goalDetail.data.members?.length ?? 0) > 0 ? (
                <Card padding={0}>
                  {goalDetail.data.members!.map((member, idx) => {
                    const displayName = member.isMe ? 'You' : (member.name || member.email);
                    const statusTag = member.role === 'OWNER' ? 'Owner' : member.status === 'INVITED' ? 'Invited' : member.status === 'DECLINED' ? 'Declined' : 'Member';
                    return (
                      <ListItem
                        key={member.id}
                        title={`${displayName} · ${statusTag}`}
                        subtitle={`${member.email} · ${member.sharePercent}% share`}
                        icon={member.status === 'ACTIVE' ? 'person-outline' : 'mail-outline'}
                        iconTone={member.isMe ? colors.primary : colors.mutedForeground}
                        divider={idx < goalDetail.data.members!.length - 1}
                        trailing={
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                            <Money value={minor(member.contributedPaise)} size="title" />
                            {goalDetail.data.isOwner !== false && member.role !== 'OWNER' ? (
                              <IconButton
                                icon="close-circle-outline"
                                label={`Remove ${displayName}`}
                                onPress={async () => {
                                  try {
                                    await removeGoalMember.mutateAsync({ goalId: goalDetail.data.id, memberId: member.id });
                                    snackbar.show({ message: `Removed ${displayName}`, tone: 'default' });
                                  } catch (err) {
                                    notifyError(errorMessage(err, 'Could not remove member'));
                                  }
                                }}
                              />
                            ) : null}
                          </View>
                        }
                      />
                    );
                  })}
                </Card>
              ) : (
                <Text variant="caption" tone="muted">
                  Invite a partner or family member by their fynd.money email to save together. Your accounts stay private.
                </Text>
              )}
              {goalDetail.data.isOwner !== false ? (
                <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <TextField
                      value={inviteEmail}
                      onChangeText={setInviteEmail}
                      placeholder="Partner's fynd.money email"
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                  </View>
                  <Button
                    label="Invite"
                    size="sm"
                    variant="tonal"
                    icon="person-add-outline"
                    loading={inviteGoalMember.isPending}
                    disabled={!inviteEmail.trim()}
                    onPress={async () => {
                      const trimmed = inviteEmail.trim();
                      try {
                        await inviteGoalMember.mutateAsync({ goalId: goalDetail.data.id, email: trimmed });
                        setInviteEmail('');
                        snackbar.show({ message: `Invite sent to ${trimmed}`, tone: 'income' });
                      } catch (err) {
                        notifyError(errorMessage(err, 'Could not send invite'));
                      }
                    }}
                  />
                </View>
              ) : null}
              <SelectField
                label="Your tracking method"
                value={goalDetail.data.linkedAccountId ? String(goalDetail.data.linkedAccountId) : 'manual'}
                options={[
                  { value: 'manual', label: 'Manual tracking', subtitle: 'Record contributions without linking an account', icon: 'create-outline' },
                  ...assetAccounts.map((acc) => ({
                    value: String(acc.id),
                    label: acc.name,
                    subtitle: acc.subType ?? 'Asset account',
                    icon: 'wallet-outline' as const,
                  })),
                ]}
                onChange={async (val) => {
                  const linkedAccountId = val === 'manual' ? null : Number(val);
                  try {
                    await updateMyGoalAccount.mutateAsync({ goalId: goalDetail.data.id, linkedAccountId });
                    snackbar.show({
                      message: linkedAccountId ? 'Linked account updated (private to you)' : 'Switched to manual tracking',
                      tone: linkedAccountId ? 'income' : 'default',
                    });
                  } catch (err) {
                    notifyError(errorMessage(err, 'Could not update tracking method'));
                  }
                }}
                placeholder="Choose tracking method"
                icon="wallet-outline"
                searchable={assetAccounts.length > 5}
                sheetTitle="Your tracking method"
                sheetDescription="Private to you. Other members never see which account you link."
              />
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader title="Contribution history" />
              {goalDetail.data.history.length === 0 ? (
                <Text variant="caption" tone="muted">
                  No dated transfers yet. Link a savings account to track automatic or manual goal transfers.
                </Text>
              ) : (
                <Card padding={0}>
                  {goalDetail.data.history.map((entry, idx) => (
                    <ListItem
                      key={`${entry.date}-${idx}`}
                      title={entry.label}
                      subtitle={`${shortDate(entry.date, locale) || entry.date}${
                        entry.source === 'shared'
                          ? ` · ${entry.isMe ? 'You' : (entry.contributorName || 'Member')}`
                          : ''
                      }`}
                      trailing={<Money value={minor(entry.amountPaise)} size="title" tone="income" />}
                      divider={idx < goalDetail.data.history.length - 1}
                    />
                  ))}
                </Card>
              )}
            </View>
          </View>
        );
        })() : null}
      </Sheet>

      <Sheet
        visible={planMoreOpen && activePlan !== null}
        onClose={() => setPlanMoreOpen(false)}
        title={activePlan?.name ?? 'Plan options'}
        description="Manage plan settings or remove this plan."
      >
        {activePlan ? (
          <View style={{ gap: space.sm, paddingBottom: space.xl }}>
            <Card padding={0}>
              <ListItem
                title="Plan settings"
                subtitle="Name, rollover and income mode"
                icon="settings-outline"
                divider
                chevron
                onPress={() => {
                  setPlanMoreOpen(false);
                  setEditingPlanMeta(activePlan);
                  setNewPlanOpen(true);
                }}
              />
              <ListItem
                title="Edit plan categories"
                subtitle="Add, edit or reorder budget lines"
                icon="create-outline"
                chevron
                onPress={() => {
                  setPlanMoreOpen(false);
                  setAddPlanAccountId(null);
                  setEditingPlan(activePlan);
                }}
              />
            </Card>
            <Divider />
            <Button
              label={`Delete ${activePlan.name}`}
              variant="ghost"
              icon="trash-outline"
              accent={colors.expense}
              fullWidth
              onPress={() => {
                setPlanMoreOpen(false);
                setDeletingPlan(activePlan);
              }}
            />
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={goalMoreTarget !== null}
        onClose={() => setGoalMoreTarget(null)}
        title={goalMoreTarget?.name ?? 'Goal options'}
        description="Update this goal or add money."
      >
        {goalMoreTarget ? (
          <View style={{ gap: space.sm, paddingBottom: space.xl }}>
            <Card padding={0}>
              <ListItem
                title="Edit goal"
                subtitle="Target amount, deadline and linked account"
                icon="create-outline"
                divider={goalMoreTarget.status !== 'DONE'}
                chevron
                onPress={() => {
                  const target = goalMoreTarget;
                  setGoalMoreTarget(null);
                  setEditingGoal(target);
                  setGoalSheetOpen(true);
                }}
              />
              {goalMoreTarget.status !== 'DONE' ? (
                <ListItem
                  title="Add money"
                  subtitle="Record a contribution toward this goal"
                  icon="add-circle-outline"
                  chevron
                  onPress={() => {
                    const target = goalMoreTarget;
                    setGoalMoreTarget(null);
                    setFundGoal(target);
                  }}
                />
              ) : null}
            </Card>
            <Divider />
            <Button
              label={`Delete ${goalMoreTarget.name}`}
              variant="ghost"
              icon="trash-outline"
              accent={colors.expense}
              fullWidth
              onPress={() => {
                const target = goalMoreTarget;
                setGoalMoreTarget(null);
                setDeletingGoal(target);
              }}
            />
          </View>
        ) : null}
      </Sheet>

      <Dialog
        visible={deletingPlan !== null}
        onClose={() => setDeletingPlan(null)}
        title={`Delete ${deletingPlan?.name ?? 'plan'}?`}
        message="The plan and its lines are removed; transactions stay untouched."
        actions={[
          { label: 'Keep', onPress: () => setDeletingPlan(null) },
          {
            label: 'Delete',
            variant: 'danger',
            onPress: async () => {
              if (!deletingPlan) return;
              try {
                await deletePlan.mutateAsync(deletingPlan.id);
                snackbar.show({ message: 'Plan deleted', tone: 'default' });
              } catch (cause) {
                notifyError(errorMessage(cause, 'Could not delete that plan'));
              } finally {
                setDeletingPlan(null);
              }
            },
          },
        ]}
      />

      <Dialog
        visible={deletingGoal !== null}
        onClose={() => setDeletingGoal(null)}
        title={`Delete ${deletingGoal?.name ?? 'goal'}?`}
        message="Progress on this goal is removed; linked account balances stay untouched."
        actions={[
          { label: 'Keep', onPress: () => setDeletingGoal(null) },
          {
            label: 'Delete',
            variant: 'danger',
            onPress: async () => {
              if (!deletingGoal) return;
              try {
                await deleteGoal.mutateAsync(deletingGoal.id);
                snackbar.show({ message: `${deletingGoal.name} deleted`, tone: 'default' });
              } catch (cause) {
                notifyError(errorMessage(cause, 'Could not delete that goal'));
              } finally {
                setDeletingGoal(null);
              }
            },
          },
        ]}
      />
    </Screen>
  );
}

export default function PlanScreen() {
  return (
    <TabScene routeName="plan">
      <PlanScreenContent />
    </TabScene>
  );
}

function BudgetCard({ budget, onOpen }: { budget: BudgetStatus; onOpen: () => void }) {
  const { colors, currency, locale } = useTheme();
  const fmt = (p: bigint) => formatPaise(p, { currency, locale, decimals: 0 });
  const tone = paceColor(colors, budget.pace);
  const overspend = minor(budget.projectedOverspendPaise);
  const remaining = minor(budget.totalRemainingPaise);
  const perDay = budget.daysLeft > 0 ? remaining / BigInt(budget.daysLeft) : 0n;

  return (
    <Card
      entering
      onPress={onOpen}
      accessibilityLabel={`Open ${budget.name} budget`}
      padding={space.xl}
      accent={budget.pace === 'OVER' ? tone : undefined}
      style={{ gap: space.lg }}
    >
      <View style={styles.cardHead}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text variant="title" numberOfLines={2}>
            {budget.name}
          </Text>
          <Text variant="caption" tone="muted">
            {PERIOD_LABEL[budget.period] ?? budget.period} · resets {shortDate(budget.periodEnd, locale)}
          </Text>
        </View>
        <View style={[styles.pacePill, { backgroundColor: `${tone}22` }]}>
          <View style={[styles.dot, { backgroundColor: tone }]} />
          <Text variant="caption" color={tone}>
            {PACE_LABEL[budget.pace] ?? budget.pace}
          </Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
        <Money value={minor(budget.totalSpentPaise)} size="h2" />
        <Text variant="label" tone="muted" style={{ paddingBottom: 4 }}>
          of {fmt(minor(budget.totalLimitPaise))}
        </Text>
      </View>

      <ProgressBar value={budget.percentUsed / 100} tone={tone} height={10} />

      <Text variant="caption" tone="muted">
        {budget.daysLeft === 0
          ? 'Last day of this period'
          : `${fmt(perDay)} a day for ${budget.daysLeft} more days`}
        {overspend > 0n ? ` · heading for ${fmt(overspend)} over` : ''}
      </Text>

      {budget.items.length > 0 ? (
        <>
          <Divider />
          <View style={{ gap: space.md }}>
            {budget.items.map((item) => {
              const limit = minor(item.limitPaise);
              const spent = minor(item.spentPaise);
              return (
                <MeterRow
                  key={item.id}
                  label={item.accountName ? `${item.name}` : item.tag ? `${item.name} (#${item.tag})` : item.name}
                  valueLabel={`${fmt(spent)} / ${fmt(limit)}`}
                  value={limit === 0n ? 0 : Math.min(1, Number(spent) / Number(limit))}
                  tone={paceColor(colors, item.pace)}
                />
              );
            })}
          </View>
        </>
      ) : null}
    </Card>
  );
}

function GoalCard({
  goal,
  onOpen,
  onFund,
  onEdit,
  onMore,
}: {
  goal: Goal;
  onOpen: () => void;
  onFund: () => void;
  onEdit: () => void;
  onMore: () => void;
}) {
  const { colors, currency, locale } = useTheme();
  const fmt = (p: bigint) => formatPaise(p, { currency, locale, decimals: 0 });
  const done = goal.status === 'DONE';
  const overdue = Boolean(!done && goal.targetDate && new Date(goal.targetDate).getTime() < Date.now());
  const tone = done ? colors.income : overdue ? colors.expense : goal.status === 'BEHIND' ? colors.warning : colors.primary;

  return (
    <Card padding={space.xl} onPress={onOpen} style={{ gap: space.md }}>
      <View style={styles.cardHead}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xs }}>
            <Text variant="title" numberOfLines={2} style={{ flexShrink: 1 }}>
              {goal.name}
            </Text>
            {goal.isShared ? (
              <Chip label={`Shared · ${goal.memberCount ?? 2}`} compact tone={colors.primary} />
            ) : null}
            {goal.recurringRuleId ? <Chip label="Auto" compact tone={colors.primary} /> : null}
            {overdue ? <Chip label="Overdue" compact tone={colors.expense} toneText={colors.onExpense} /> : null}
          </View>
          <Text variant="caption" tone="muted">
            {done
              ? 'Fully funded'
              : overdue && goal.targetDate
                ? `Past due ${shortDate(goal.targetDate, locale)}`
                : goal.targetDate
                  ? `${Math.max(0, goal.monthsLeft ?? 0)} months left · due ${shortDate(goal.targetDate, locale)}`
                  : 'No deadline set'}
            {goal.linkedAccountName ? ` · ${goal.linkedAccountName}` : ' · Tracking only'}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Text variant="caption" weight="700" tabular color={tone}>
            {Math.round(goal.percentComplete)}% saved
          </Text>
          {goal.isOwner !== false ? (
            <>
              <IconButton icon="create-outline" label={`Edit ${goal.name}`} onPress={onEdit} />
              <IconButton
                icon="ellipsis-vertical"
                label={`More actions for ${goal.name}`}
                onPress={onMore}
              />
            </>
          ) : null}
        </View>
      </View>

      <ProgressBar value={goal.percentComplete / 100} tone={tone} height={10} />

      <View style={styles.goalRow}>
        <View style={{ gap: 2 }}>
          <Text variant="caption" tone="muted">
            Saved
          </Text>
          <Money
            value={minor(goal.targetAmount) > 0n && minor(goal.progressPaise) > minor(goal.targetAmount) ? minor(goal.targetAmount) : minor(goal.progressPaise)}
            size="title"
          />
          {goal.linkedAccountName && minor(goal.targetAmount) > 0n && minor(goal.progressPaise) > minor(goal.targetAmount) ? (
            <Text variant="caption" tone="muted">
              {fmt(minor(goal.progressPaise))} in {goal.linkedAccountName} ({fmt(minor(goal.progressPaise) - minor(goal.targetAmount))} above target)
            </Text>
          ) : null}
        </View>
        <View style={{ gap: 2, alignItems: 'flex-end' }}>
          <Text variant="caption" tone="muted">
            Target
          </Text>
          <Money value={minor(goal.targetAmount)} size="title" />
        </View>
      </View>

      {!done ? (
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
          <Button label="Add money" variant="tonal" icon="add" size="sm" onPress={onFund} />
          {goal.requiredMonthlyPaise ? (
            <Text variant="caption" tone="muted" style={{ flex: 1 }}>
              {fmt(minor(goal.requiredMonthlyPaise))} a month keeps it on schedule
            </Text>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  heroHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statStrip: {
    flexDirection: 'row',
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.md,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  statTile: {
    flex: 1,
    minWidth: 92,
    borderRadius: radius.md,
    paddingVertical: space.sm + 2,
    paddingHorizontal: space.md,
    gap: space.xxs,
  },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm },
  pacePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.sm,
    paddingVertical: 4,
    borderRadius: 999,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  goalRow: { flexDirection: 'row', justifyContent: 'space-between' },
});
