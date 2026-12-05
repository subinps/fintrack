import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  ChartRingsRow,
  Chip,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  ListItem,
  MeterRow,
  Money,
  ProgressBar,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonList,
  SubTabScene,
  Text,
  paceColor,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { space } from '../../src/design-system/tokens';
import { useGetAccounts } from '../../src/hooks/useQueries';
import {
  type BudgetStatus,
  type Goal,
  useBudgets,
  useBudgetTemplates,
  useDeleteGoal,
  useGoalDetail,
  useGoals,
  useSafeToSpend,
} from '../../src/hooks/useBudgets';
import {
  type PlanStatus,
  useAcknowledgeWarning,
  useBudgetPlans,
  useDeletePlan,
  usePlanCategories,
} from '../../src/hooks/useBudgetPlans';
import { useRecurringRules } from '../../src/hooks/useRecurring';
import { formatPaise, minor } from '../../src/lib/money';
import { errorMessage, notifyError } from '../../src/lib/notify';
import {
  BudgetFormSheet,
  ContributeGoalSheet,
  GoalFormSheet,
  NewPlanSheet,
  PlanLinesSheet,
  WeeklyIncomeSheet,
} from '../../src/features/plan/PlanSheets';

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
  const { colors, currency, locale, privacy, reduceMotion } = useTheme();
  const snackbar = useSnackbar();

  const [tab, setTab] = useState<Tab>('BUDGETS');
  const [tabDir, setTabDir] = useState<'next' | 'prev' | 'none'>('none');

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
      router.navigate('/(tabs)/accounts');
    }
  };

  const swipePrevTab = () => {
    const idx = PLAN_TABS.indexOf(tab);
    if (idx > 0) {
      selectTab(PLAN_TABS[idx - 1]);
    } else {
      router.navigate('/(tabs)/transactions');
    }
  };
  const [newPlanOpen, setNewPlanOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanStatus | null>(null);
  const [addPlanAccountId, setAddPlanAccountId] = useState<number | null>(null);
  const [weeklyPlan, setWeeklyPlan] = useState<PlanStatus | null>(null);
  const [deletingPlan, setDeletingPlan] = useState<PlanStatus | null>(null);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);

  const [budgetSheetOpen, setBudgetSheetOpen] = useState(false);

  const [goalSheetOpen, setGoalSheetOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [fundGoal, setFundGoal] = useState<Goal | null>(null);
  const [detailGoal, setDetailGoal] = useState<Goal | null>(null);
  const [deletingGoal, setDeletingGoal] = useState<Goal | null>(null);

  const accountsQuery = useGetAccounts();
  const safe = useSafeToSpend(30);
  const plansQuery = useBudgetPlans();
  const planCategories = usePlanCategories();
  const budgets = useBudgets();
  const templatesQuery = useBudgetTemplates();
  const goals = useGoals();
  const goalDetail = useGoalDetail(detailGoal?.id ?? null);
  const rules = useRecurringRules();

  const deletePlan = useDeletePlan();
  const acknowledgeWarning = useAcknowledgeWarning(plansQuery.data?.[0]?.id ?? null);
  const deleteGoal = useDeleteGoal();

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const plans = useMemo(() => plansQuery.data ?? [], [plansQuery.data]);
  const activePlan = plans[0] ?? null;
  const envelopeBudgets = useMemo(() => budgets.data ?? [], [budgets.data]);
  const activeRules = useMemo(() => (rules.data?.data ?? []).filter((rule) => rule.isActive), [rules.data]);
  const unbudgeted = useMemo(
    () => (planCategories.data ?? []).filter((c) => !c.budgeted && c.spentPaise !== '0').slice(0, 5),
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
      eyebrow="Budgets, goals and bills"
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
      onSwipeLeft={swipeNextTab}
      onSwipeRight={swipePrevTab}
    >
      <Card padding={space.xl} style={{ gap: space.lg }}>
        <View style={styles.heroHead}>
          <Text variant="eyebrow" tone="muted">
            SAFE TO SPEND
          </Text>
          <Chip
            label={`${safe.data?.horizonDays ?? 30} days`}
            icon="calendar-clear-outline"
            compact
            onPress={() => router.push('/recurring')}
            accessibilityLabel="See upcoming bills for the next 30 days"
          />
        </View>
        <View style={{ gap: space.xs }}>
          <Money value={minor(safe.data?.safeToSpendPaise)} size="display" animate />
          <Text variant="label" tone="muted">
            {privacy
              ? 'Hidden while privacy mode is on'
              : `About ${fmt(safePerDay)} a day once budgets and bills are set aside`}
          </Text>
        </View>
        <View style={[styles.statStrip, { borderTopColor: colors.border }]}>
          {[
            { label: 'Liquid', value: safe.data?.liquidPaise, tone: colors.assets },
            { label: 'Budgeted', value: safe.data?.reservedBudgetPaise, tone: colors.warning },
            { label: 'Bills due', value: safe.data?.upcomingBillsPaise, tone: colors.expense },
          ].map((cell) => (
            <View key={cell.label} style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
              <Text variant="caption" tone="muted">
                {cell.label}
              </Text>
              <Money value={minor(cell.value)} size="title" color={cell.tone} />
            </View>
          ))}
        </View>
      </Card>

      <SegmentedControl
        options={[
          { value: 'BUDGETS', label: 'Budgets', count: plans.length + envelopeBudgets.length },
          { value: 'GOALS', label: 'Goals', count: goals.data?.length },
          { value: 'BILLS', label: 'Bills', count: activeRules.length },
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
        <SubTabScene tabKey="BUDGETS" direction={tabDir} style={{ gap: space.md }}>
          {plansQuery.isLoading || budgets.isLoading ? (
            <SkeletonList rows={3} />
          ) : (
            <>
              {/* Monthly / Income Budget Plan (matches web BudgetsTab) */}
              {activePlan ? (
                <View style={{ gap: space.md }}>
                  {activePlan.warnings
                    .filter((w) => !w.acknowledgedAt)
                    .map((warning) => (
                      <Card
                        key={warning.id}
                        padding={space.md}
                        variant="tonal"
                        style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, borderColor: colors.warning }}
                      >
                        <Ionicons name="warning-outline" size={18} color={colors.warning} />
                        <Text variant="caption" style={{ flex: 1 }}>
                          {warning.lineLabel ?? activePlan.name}{' '}
                          {warning.level === 'HARD'
                            ? 'is over budget.'
                            : warning.level === 'WATCH'
                              ? 'is past 80% used.'
                              : 'has used half its budget.'}
                        </Text>
                        <Chip
                          label="Dismiss"
                          compact
                          onPress={() => void acknowledgeWarning.mutateAsync(warning.id)}
                        />
                      </Card>
                    ))}

                  <Card padding={space.xl} style={{ gap: space.md }}>
                    <View style={styles.cardHead}>
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text variant="eyebrow" tone="muted">
                          {activePlan.monthKey} · {activePlan.mode} PLAN
                        </Text>
                        <Text variant="h3" numberOfLines={1}>
                          {activePlan.name}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', gap: space.xs }}>
                        <Chip
                          label="Edit lines"
                          icon="create-outline"
                          compact
                          onPress={() => {
                            setAddPlanAccountId(null);
                            setEditingPlan(activePlan);
                          }}
                        />
                        <IconButton
                          icon="trash-outline"
                          label={`Delete ${activePlan.name}`}
                          size={34}
                          color={colors.expense}
                          onPress={() => setDeletingPlan(activePlan)}
                        />
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
                      <Money value={minor(activePlan.totalSpentPaise)} size="h2" />
                      <Text variant="label" tone="muted" style={{ paddingBottom: 3 }}>
                        of {fmt(minor(activePlan.totalTargetPaise))}
                      </Text>
                    </View>

                    <ProgressBar
                      value={
                        minor(activePlan.totalTargetPaise) > 0n
                          ? Math.min(1, Number(activePlan.totalSpentPaise) / Number(activePlan.totalTargetPaise))
                          : 0
                      }
                      tone={
                        minor(activePlan.totalSpentPaise) > minor(activePlan.totalTargetPaise)
                          ? colors.expense
                          : colors.primary
                      }
                      height={10}
                    />

                    <View style={[styles.statStrip, { borderTopColor: colors.border }]}>
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text variant="caption" tone="muted">
                          Income
                        </Text>
                        <Money value={minor(activePlan.incomePaise)} size="body" />
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text variant="caption" tone="muted">
                          Remaining
                        </Text>
                        <Money
                          value={minor(activePlan.totalRemainingPaise)}
                          size="body"
                          color={minor(activePlan.totalRemainingPaise) < 0n ? colors.expense : colors.income}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text variant="caption" tone="muted">
                          {activePlan.mode !== 'FIXED' ? `${activePlan.totalPercent}% split` : `${activePlan.daysLeft}d left`}
                        </Text>
                        <Money value={minor(activePlan.unallocatedPaise)} size="body" tone="muted" />
                      </View>
                    </View>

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
                        <ChartRingsRow
                          items={activePlan.lines.slice(0, 3).map((line) => {
                            const target = minor(line.effectiveTargetPaise);
                            const spent = minor(line.spentPaise);
                            const title = line.label ?? (line.accountNames.join(', ') || 'Line');
                            return {
                              key: String(line.id),
                              label: title,
                              valueLabel: fmt(spent),
                              progress: target === 0n ? 0 : Math.min(1, Number(spent) / Number(target)),
                              color: paceColor(colors, line.pace),
                              onPress: () => {
                                setAddPlanAccountId(null);
                                setEditingPlan(activePlan);
                              },
                            };
                          })}
                        />
                        <View style={{ gap: space.sm }}>
                        {activePlan.lines.map((line) => {
                          const target = minor(line.effectiveTargetPaise);
                          const spent = minor(line.spentPaise);
                          const title = line.label ?? (line.accountNames.join(', ') || 'Line');
                          return (
                            <Pressable
                              key={line.id}
                              onPress={() => {
                                setAddPlanAccountId(null);
                                setEditingPlan(activePlan);
                              }}
                              style={({ pressed }) => [{ opacity: pressed ? 0.75 : 1 }]}
                            >
                              <MeterRow
                                label={
                                  activePlan.mode !== 'FIXED' && line.percent != null
                                    ? `${title} · ${line.percent}%`
                                    : title
                                }
                                valueLabel={`${fmt(spent)} / ${fmt(target)}`}
                                value={target === 0n ? 0 : Math.min(1, Number(spent) / Number(target))}
                                tone={paceColor(colors, line.pace)}
                              />
                            </Pressable>
                          );
                        })}
                        </View>
                      </View>
                    )}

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
                            setAddPlanAccountId(unbudgeted[0].accountId);
                            setEditingPlan(activePlan);
                          }}
                        />
                      ) : null}
                    </View>
                  </Card>
                </View>
              ) : null}

              {/* Classic Envelope / Category Budgets */}
              {envelopeBudgets.length > 0 ? (
                <View style={{ gap: space.sm }}>
                  {activePlan ? (
                    <SectionHeader
                      title="Category envelopes"
                      action={<Chip label="+ Envelope" compact onPress={() => setBudgetSheetOpen(true)} />}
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
        <SubTabScene tabKey="GOALS" direction={tabDir} style={{ gap: space.md }}>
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
            goals.data?.map((goal) => (
              <GoalCard
                key={goal.id}
                goal={goal}
                onOpen={() => setDetailGoal(goal)}
                onFund={() => setFundGoal(goal)}
                onEdit={() => {
                  setEditingGoal(goal);
                  setGoalSheetOpen(true);
                }}
                onDelete={() => setDeletingGoal(goal)}
              />
            ))
          )}
        </SubTabScene>
      ) : (
        <SubTabScene tabKey="BILLS" direction={tabDir} style={{ gap: space.sm }}>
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
                  trailing={<Money value={minor(rule.template.lines[0]?.amountPaise)} size="title" />}
                  onPress={() => router.push('/recurring')}
                  chevron
                />
              ))}
            </Card>
          )}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button
              label="Manage bills"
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

      <SectionHeader title="Shared and owed" hint="Split group balances and tax set-asides" />
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <ShortcutTile
          icon="people-outline"
          label="Splits"
          caption="Who owes whom"
          onPress={() => router.push('/splits')}
        />
        <ShortcutTile
          icon="document-text-outline"
          label="Tax"
          caption="Advance tax and set-aside"
          onPress={() => router.push('/tax')}
        />
      </View>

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
            subtitle="Split income by % or fixed amounts (synced with web)"
            icon="layers-outline"
            iconTone={colors.primary}
            divider
            chevron
            onPress={() => {
              setCreateMenuOpen(false);
              setNewPlanOpen(true);
            }}
          />
          <ListItem
            title="Envelope / category budget"
            subtitle="Track an expense category, #tag, or template (50/30/20)"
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

      <NewPlanSheet visible={newPlanOpen} monthKey={currentMonthKey} onClose={() => setNewPlanOpen(false)} />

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
        ) : goalDetail.data ? (
          <View style={{ gap: space.md }}>
            <Card padding={space.lg} style={{ gap: space.sm }}>
              <View style={styles.goalRow}>
                <View style={{ gap: 2 }}>
                  <Text variant="caption" tone="muted">
                    Saved
                  </Text>
                  <Money value={minor(goalDetail.data.progressPaise)} size="h2" />
                </View>
                <View style={{ gap: 2, alignItems: 'flex-end' }}>
                  <Text variant="caption" tone="muted">
                    Remaining
                  </Text>
                  <Money value={minor(goalDetail.data.remainingPaise)} size="h2" />
                </View>
              </View>
              <ProgressBar value={goalDetail.data.percentComplete / 100} tone={colors.primary} height={8} />
              {minor(goalDetail.data.untrackedPaise) > 0n ? (
                <Text variant="caption" tone="muted">
                  Includes {fmt(minor(goalDetail.data.untrackedPaise))} recorded without dated entries.
                </Text>
              ) : null}
            </Card>

            {goalDetail.data.series.length > 0 ? (
              <Card padding={space.lg} style={{ gap: space.sm }}>
                <Text variant="eyebrow" tone="muted">
                  MONTHLY CUMULATIVE
                </Text>
                {goalDetail.data.series.map((point) => (
                  <View key={point.month} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text variant="body" tone="muted">
                      {point.label} ({point.month})
                    </Text>
                    <Money value={minor(point.cumulativePaise)} size="body" />
                  </View>
                ))}
              </Card>
            ) : null}

            <View style={{ gap: space.xs }}>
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
                      subtitle={shortDate(entry.date, locale) || entry.date}
                      trailing={<Money value={minor(entry.amountPaise)} size="title" tone="income" />}
                      divider={idx < goalDetail.data.history.length - 1}
                    />
                  ))}
                </Card>
              )}
            </View>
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
    <TabScene>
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
      onPress={onOpen}
      accessibilityLabel={`Open ${budget.name} budget`}
      padding={space.xl}
      style={{
        gap: space.md,
        borderColor: budget.pace === 'OVER' ? tone : colors.border,
      }}
    >
      <View style={styles.cardHead}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text variant="title" numberOfLines={1}>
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
        <View style={{ gap: space.sm, marginTop: space.xs }}>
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
      ) : null}
    </Card>
  );
}

function GoalCard({
  goal,
  onOpen,
  onFund,
  onEdit,
  onDelete,
}: {
  goal: Goal;
  onOpen: () => void;
  onFund: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { colors, currency, locale } = useTheme();
  const fmt = (p: bigint) => formatPaise(p, { currency, locale, decimals: 0 });
  const done = goal.status === 'DONE';
  const tone = done ? colors.income : goal.status === 'BEHIND' ? colors.warning : colors.primary;

  return (
    <Card padding={space.xl} onPress={onOpen} style={{ gap: space.md }}>
      <View style={styles.cardHead}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
              {goal.name}
            </Text>
            {goal.recurringRuleId ? <Chip label="Auto" compact tone={colors.primary} /> : null}
          </View>
          <Text variant="caption" tone="muted">
            {done
              ? 'Fully funded'
              : goal.targetDate
                ? `${Math.max(0, goal.monthsLeft ?? 0)} months left · due ${shortDate(goal.targetDate, locale)}`
                : 'No deadline set'}
            {goal.linkedAccountName ? ` · ${goal.linkedAccountName}` : ''}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Text variant="h3" tabular color={tone}>
            {Math.round(goal.percentComplete)}%
          </Text>
          <IconButton icon="create-outline" label={`Edit ${goal.name}`} size={32} onPress={onEdit} />
          <IconButton
            icon="trash-outline"
            label={`Delete ${goal.name}`}
            size={32}
            color={colors.expense}
            onPress={onDelete}
          />
        </View>
      </View>

      <ProgressBar value={goal.percentComplete / 100} tone={tone} height={10} />

      <View style={styles.goalRow}>
        <View style={{ gap: 2 }}>
          <Text variant="caption" tone="muted">
            Saved
          </Text>
          <Money value={minor(goal.progressPaise)} size="title" />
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

function ShortcutTile({
  icon,
  label,
  caption,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  caption: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${caption}`}
      style={({ pressed }) => [{ flex: 1, opacity: pressed ? 0.8 : 1 }]}
    >
      <Card padding={space.lg} style={{ gap: space.sm, height: '100%' }}>
        <View style={[styles.tileIcon, { backgroundColor: colors.primarySoft }]}>
          <Ionicons name={icon} size={20} color={colors.primaryStrong} />
        </View>
        <Text variant="title">{label}</Text>
        <Text variant="caption" tone="muted">
          {caption}
        </Text>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heroHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statStrip: {
    flexDirection: 'row',
    gap: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.md,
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
  tileIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
