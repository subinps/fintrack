import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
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
  Text,
  TextField,
  paceColor,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { space } from '../../src/design-system/tokens';
import {
  BudgetStatus,
  Goal,
  useBudgets,
  useContributeToGoal,
  useCreateBudget,
  useCreateGoal,
  useGoals,
  useSafeToSpend,
} from '../../src/hooks/useBudgets';
import { useRecurringRules } from '../../src/hooks/useRecurring';
import { errorMessage, notify, notifyError } from '../../src/lib/notify';
import { majorToMinor, minor, sanitizeAmountInput } from '../../src/lib/money';

type Tab = 'BUDGETS' | 'GOALS' | 'BILLS';

const PERIOD_LABEL: Record<string, string> = {
  WEEKLY: 'Week',
  MONTHLY: 'Month',
  QUARTERLY: 'Quarter',
  YEARLY: 'Year',
  CUSTOM: 'Custom',
};

const PACE_LABEL: Record<string, string> = { ON_TRACK: 'On track', WATCH: 'Watch', OVER: 'Over' };

function shortDate(value: string, locale: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}

function money(paise: bigint, currency: string, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(
    Number(paise) / 100,
  );
}

function PlanScreenContent() {
  const router = useRouter();
  const { colors, currency, locale, privacy } = useTheme();
  const snackbar = useSnackbar();

  const [tab, setTab] = useState<Tab>('BUDGETS');
  const [budgetSheet, setBudgetSheet] = useState(false);
  const [goalSheet, setGoalSheet] = useState(false);
  const [fundGoal, setFundGoal] = useState<Goal | null>(null);

  const safe = useSafeToSpend(30);
  const budgets = useBudgets();
  const goals = useGoals();
  const rules = useRecurringRules();

  const createBudget = useCreateBudget();
  const createGoal = useCreateGoal();
  const contribute = useContributeToGoal();

  const [budgetName, setBudgetName] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('');
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [contribution, setContribution] = useState('');
  const [busy, setBusy] = useState(false);

  const activeRules = useMemo(() => (rules.data?.data ?? []).filter((rule) => rule.isActive), [rules.data]);
  const safePerDay = useMemo(() => {
    const total = minor(safe.data?.safeToSpendPaise);
    const days = BigInt(Math.max(1, safe.data?.horizonDays ?? 30));
    return total / days;
  }, [safe.data]);

  const refreshing =
    safe.isRefetching || budgets.isRefetching || goals.isRefetching || rules.isRefetching;
  const onRefresh = () => {
    void safe.refetch();
    void budgets.refetch();
    void goals.refetch();
    void rules.refetch();
  };

  const error = budgets.error || goals.error;

  async function submitBudget() {
    const name = budgetName.trim();
    const amount = Number(budgetAmount);
    if (!name || !Number.isFinite(amount) || amount <= 0) {
      notifyError('Give the budget a name and a monthly limit');
      return;
    }
    setBusy(true);
    try {
      await createBudget.mutateAsync({
        name,
        period: 'MONTHLY',
        type: 'ENVELOPE',
        startDate: new Date().toISOString(),
        items: [{ name, amountPaise: majorToMinor(budgetAmount, currency).toString() }],
      });
      setBudgetSheet(false);
      setBudgetName('');
      setBudgetAmount('');
      snackbar.show({ message: `${name} is set for this month`, tone: 'income' });
    } catch (cause) {
      notify(errorMessage(cause, 'Could not create that budget'));
    } finally {
      setBusy(false);
    }
  }

  async function submitGoal() {
    const name = goalName.trim();
    const target = Number(goalTarget);
    if (!name || !Number.isFinite(target) || target <= 0) {
      notifyError('Give the goal a name and a target amount');
      return;
    }
    setBusy(true);
    try {
      await createGoal.mutateAsync({
        name,
        targetAmountPaise: majorToMinor(goalTarget, currency).toString(),
      });
      setGoalSheet(false);
      setGoalName('');
      setGoalTarget('');
      snackbar.show({ message: `${name} added to your goals`, tone: 'income' });
    } catch (cause) {
      notify(errorMessage(cause, 'Could not create that goal'));
    } finally {
      setBusy(false);
    }
  }

  async function submitContribution() {
    if (!fundGoal) return;
    const amount = Number(contribution);
    if (!Number.isFinite(amount) || amount <= 0) {
      notifyError('Enter how much to put away');
      return;
    }
    setBusy(true);
    try {
      await contribute.mutateAsync({
        id: fundGoal.id,
        amountPaise: majorToMinor(contribution, currency).toString(),
      });
      setFundGoal(null);
      setContribution('');
      snackbar.show({ message: `Added to ${fundGoal.name}`, tone: 'income' });
    } catch (cause) {
      notify(errorMessage(cause, 'Could not add to that goal'));
    } finally {
      setBusy(false);
    }
  }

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
            label={tab === 'GOALS' ? 'New goal' : 'New budget'}
            variant="solid"
            onPress={() => (tab === 'GOALS' ? setGoalSheet(true) : setBudgetSheet(true))}
          />
        </>
      }
      refreshing={refreshing}
      onRefresh={onRefresh}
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
              : `About ${money(safePerDay, currency, locale)} a day once budgets and bills are set aside`}
          </Text>
        </View>
        <View style={[styles.statStrip, { borderTopColor: colors.border }]}>
          {[
            { label: 'Liquid', value: safe.data?.liquidPaise, tone: colors.assets },
            { label: 'Budgeted', value: safe.data?.reservedBudgetPaise, tone: colors.warning },
            { label: 'Bills due', value: safe.data?.upcomingBillsPaise, tone: colors.expense },
          ].map((cell) => (
            <View key={cell.label} style={{ flex: 1, gap: space.xxs }}>
              <Text variant="caption" tone="muted">
                {cell.label}
              </Text>
              <Money value={minor(cell.value)} size="title" color={cell.tone} numberOfLines={1} />
            </View>
          ))}
        </View>
      </Card>

      <SegmentedControl
        options={[
          { value: 'BUDGETS', label: 'Budgets', count: budgets.data?.length },
          { value: 'GOALS', label: 'Goals', count: goals.data?.length },
          { value: 'BILLS', label: 'Bills', count: activeRules.length },
        ]}
        value={tab}
        onChange={(value) => setTab(value)}
        accessibilityLabel="Plan sections"
      />

      {error ? (
        <ErrorState
          message="Your plan did not load. Check the connection and try again."
          onRetry={() => {
            void budgets.refetch();
            void goals.refetch();
          }}
        />
      ) : tab === 'BUDGETS' ? (
        <View style={{ gap: space.md }}>
          {budgets.isLoading ? (
            <SkeletonList rows={3} />
          ) : (budgets.data?.length ?? 0) === 0 ? (
            <EmptyState
              icon="layers-outline"
              title="No budgets yet"
              body="Give each pot a monthly limit and the app tracks pace, overspend and what is left per day."
              actionLabel="Create your first budget"
              onAction={() => setBudgetSheet(true)}
            />
          ) : (
            budgets.data?.map((budget) => (
              <BudgetCard key={budget.id} budget={budget} onOpen={() => router.push(`/budget/${budget.id}`)} />
            ))
          )}
        </View>
      ) : tab === 'GOALS' ? (
        <View style={{ gap: space.md }}>
          {goals.isLoading ? (
            <SkeletonList rows={3} />
          ) : (goals.data?.length ?? 0) === 0 ? (
            <EmptyState
              icon="flag-outline"
              title="Nothing saved towards yet"
              body="Set a target and the monthly amount it needs, then watch the bar fill as you put money aside."
              actionLabel="Add a goal"
              onAction={() => setGoalSheet(true)}
            />
          ) : (
            goals.data?.map((goal) => (
              <GoalCard
                key={goal.id}
                goal={goal}
                onFund={() => {
                  setContribution('');
                  setFundGoal(goal);
                }}
              />
            ))
          )}
        </View>
      ) : (
        <View style={{ gap: space.sm }}>
          {rules.isLoading ? (
            <SkeletonList rows={4} />
          ) : activeRules.length === 0 ? (
            <EmptyState
              icon="repeat-outline"
              title="No repeating bills"
              body="Rent, subscriptions and salaries can post themselves on a schedule and show up here before they hit."
              actionLabel="Set up a bill"
              onAction={() => router.push('/recurring')}
            />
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
          <Button
            label="Manage bills and forecast"
            variant="tonal"
            icon="calendar-outline"
            onPress={() => router.push('/recurring')}
          />
        </View>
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

      <Sheet
        visible={budgetSheet}
        onClose={() => setBudgetSheet(false)}
        title="New budget"
        description="A monthly envelope. Add categories to it after it is created."
        footer={
          <Button
            label={busy ? 'Creating…' : 'Create budget'}
            onPress={submitBudget}
            disabled={busy}
            loading={busy}
            size="lg"
          />
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <TextField
            label="Name"
            placeholder="Groceries"
            value={budgetName}
            onChangeText={setBudgetName}
            autoFocus
          />
          <TextField
            label="Monthly limit"
            placeholder="0"
            keyboardType="decimal-pad"
            value={budgetAmount}
            onChangeText={(text) => setBudgetAmount(sanitizeAmountInput(text))}
            amount
            prefix="₹"
            suffix="per month"
          />
        </View>
      </Sheet>

      <Sheet
        visible={goalSheet}
        onClose={() => setGoalSheet(false)}
        title="New goal"
        description="Save towards something with a date attached."
        footer={
          <Button
            label={busy ? 'Saving…' : 'Create goal'}
            onPress={submitGoal}
            disabled={busy}
            loading={busy}
            size="lg"
          />
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <TextField
            label="Goal"
            placeholder="Emergency fund"
            value={goalName}
            onChangeText={setGoalName}
            autoFocus
          />
          <TextField
            label="Target"
            placeholder="0"
            keyboardType="decimal-pad"
            value={goalTarget}
            onChangeText={(text) => setGoalTarget(sanitizeAmountInput(text))}
            amount
            prefix="₹"
          />
        </View>
      </Sheet>

      <Sheet
        visible={fundGoal !== null}
        onClose={() => setFundGoal(null)}
        title={fundGoal ? `Add to ${fundGoal.name}` : 'Add to goal'}
        description="Moves money into the account linked to this goal."
        footer={
          <Button
            label={busy ? 'Adding…' : 'Add money'}
            onPress={submitContribution}
            disabled={busy}
            loading={busy}
            size="lg"
          />
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <TextField
            label="Amount"
            placeholder="0"
            keyboardType="decimal-pad"
            value={contribution}
            onChangeText={(text) => setContribution(sanitizeAmountInput(text))}
            amount
            prefix="₹"
            autoFocus
          />
          {fundGoal?.requiredMonthlyPaise ? (
            <Text variant="caption" tone="muted">
              {money(minor(fundGoal.requiredMonthlyPaise), currency, locale)} a month keeps this goal on schedule.
            </Text>
          ) : null}
        </View>
      </Sheet>
    </Screen>
  );
}

function BudgetCard({ budget, onOpen }: { budget: BudgetStatus; onOpen: () => void }) {
  const { colors, currency, locale } = useTheme();
  const tone = paceColor(colors, budget.pace);
  const overspend = minor(budget.projectedOverspendPaise);
  const remaining = minor(budget.totalRemainingPaise);
  const perDay = budget.daysLeft > 0 ? remaining / BigInt(budget.daysLeft) : 0n;

  return (
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open ${budget.name} budget`}>
      {({ pressed }) => (
        <Card
          padding={space.xl}
          style={{
            gap: space.md,
            opacity: pressed ? 0.85 : 1,
            borderColor: budget.pace === 'OVER' ? tone : colors.border,
          }}
        >
          <View style={styles.cardHead}>
            <View style={{ flex: 1, gap: 2 }}>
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
              of {money(minor(budget.totalLimitPaise), currency, locale)}
            </Text>
          </View>

          <ProgressBar value={budget.percentUsed / 100} tone={tone} height={10} />

          <Text variant="caption" tone="muted">
            {budget.daysLeft === 0
              ? 'Last day of this period'
              : `${money(perDay, currency, locale)} a day for ${budget.daysLeft} more days`}
            {overspend > 0n ? ` · heading for ${money(overspend, currency, locale)} over` : ''}
          </Text>

          {budget.items.length > 0 ? (
            <View style={{ gap: space.sm, marginTop: space.xs }}>
              {budget.items.map((item) => {
                const limit = minor(item.limitPaise);
                const spent = minor(item.spentPaise);
                return (
                  <MeterRow
                    key={item.id}
                    label={item.name}
                    valueLabel={`${money(spent, currency, locale)} / ${money(limit, currency, locale)}`}
                    value={limit === 0n ? 0 : Math.min(1, Number(spent) / Number(limit))}
                    tone={paceColor(colors, item.pace)}
                  />
                );
              })}
            </View>
          ) : null}
        </Card>
      )}
    </Pressable>
  );
}

function GoalCard({ goal, onFund }: { goal: Goal; onFund: () => void }) {
  const { colors, currency, locale } = useTheme();
  const done = goal.status === 'DONE';
  const tone = done ? colors.income : goal.status === 'BEHIND' ? colors.warning : colors.primary;

  return (
    <Card padding={space.xl} style={{ gap: space.md }}>
      <View style={styles.cardHead}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title" numberOfLines={1}>
            {goal.name}
          </Text>
          <Text variant="caption" tone="muted">
            {done
              ? 'Fully funded'
              : goal.targetDate
                ? `${Math.max(0, goal.monthsLeft ?? 0)} months left · due ${shortDate(goal.targetDate, locale)}`
                : 'No deadline set'}
          </Text>
        </View>
        <Text variant="h3" tabular color={tone}>
          {Math.round(goal.percentComplete)}%
        </Text>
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
              {money(minor(goal.requiredMonthlyPaise), currency, locale)} a month keeps it on schedule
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

export default function PlanScreen() {
  return (
    <TabScene>
      <PlanScreenContent />
    </TabScene>
  );
}
