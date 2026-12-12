import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  CalendarSheet,
  Card,
  ChartLine,
  Chip,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  IconButton,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonList,
  Text,
  TextField,
  toLocalIsoDate,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import {
  RecurringRule,
  RecurringSuggestion,
  useCreateRecurringRule,
  useCreateRuleFromTransaction,
  useDeleteRecurringRule,
  useRecurringAction,
  useRecurringForecast,
  useRecurringOccurrences,
  useRecurringRules,
  useRecurringSuggestions,
  useUpdateRecurringRule,
} from '../src/hooks/useRecurring';
import { transactionAmount, transactionKind, useGetAccounts, useGetTransaction } from '../src/hooks/useQueries';
import { decimalToMinor, minor, Paise } from '../src/lib/money';
import { errorMessage, notify } from '../src/lib/notify';
import { RuleEditorSheet } from '../src/features/recurring/RuleEditorSheet';

type Tab = 'UPCOMING' | 'RULES' | 'SUGGESTED';
type RuleKind = 'INCOME' | 'EXPENSE' | 'TRANSFER';
type RuleFilter = 'ALL' | RuleKind;

const RRULE_LABEL: Record<string, string> = {
  WEEKLY: 'Every week',
  MONTHLY: 'Every month',
  QUARTERLY: 'Every quarter',
  YEARLY: 'Every year',
  DAILY: 'Every day',
};

const FREQ_OPTIONS = [
  { value: 'FREQ=DAILY;INTERVAL=1', label: 'Daily' },
  { value: 'FREQ=WEEKLY;INTERVAL=1', label: 'Weekly' },
  { value: 'FREQ=MONTHLY;INTERVAL=1', label: 'Monthly' },
  { value: 'FREQ=MONTHLY;INTERVAL=3', label: 'Quarterly' },
  { value: 'FREQ=YEARLY;INTERVAL=1', label: 'Yearly' },
] as const;

const MODE_OPTIONS: { value: 'CONFIRM' | 'AUTO_POST'; label: string }[] = [
  { value: 'CONFIRM', label: 'Ask me first' },
  { value: 'AUTO_POST', label: 'Post automatically' },
];

function friendlyRule(rule: RecurringRule) {
  const upper = rule.rrule.toUpperCase();
  const freq = upper.includes('WEEKLY')
    ? 'WEEKLY'
    : upper.includes('INTERVAL=3')
      ? 'QUARTERLY'
      : upper.includes('YEARLY')
        ? 'YEARLY'
        : upper.includes('DAILY')
          ? 'DAILY'
          : 'MONTHLY';
  return RRULE_LABEL[freq] ?? 'Repeating';
}

function classifyRule(
  rule: RecurringRule,
  accountById: Map<number, { type: string }>,
): RuleKind {
  let hasExpense = false;
  for (const line of rule.template.lines) {
    const type = accountById.get(line.accountId)?.type;
    if (type === 'INCOME') return 'INCOME';
    if (type === 'EXPENSE') hasExpense = true;
  }
  return hasExpense ? 'EXPENSE' : 'TRANSFER';
}

function primaryRuleAmountPaise(rule: RecurringRule): bigint {
  const positive = rule.template.lines.find((line) => BigInt(line.amountPaise) > 0n);
  const raw = minor(positive?.amountPaise ?? rule.template.lines[0]?.amountPaise);
  return raw < 0n ? -raw : raw;
}

function monthlyEquivalentPaise(rule: RecurringRule): bigint {
  const absBase = primaryRuleAmountPaise(rule);
  const upper = rule.rrule.toUpperCase();
  if (upper.includes('DAILY')) return absBase * 30n;
  if (upper.includes('WEEKLY')) return (absBase * 52n) / 12n;
  if (upper.includes('INTERVAL=3')) return absBase / 3n;
  if (upper.includes('YEARLY')) return absBase / 12n;
  return absBase;
}

type StatModalKind = 'active' | 'commitment' | 'next' | 'balance' | null;

export default function RecurringScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ fromTransactionId?: string; create?: string }>();
  const sourceTxId = params.fromTransactionId ? Number(params.fromTransactionId) : 0;
  const { colors, locale, currency } = useTheme();
  const snackbar = useSnackbar();

  const [tab, setTab] = useState<Tab>('RULES');
  const [ruleFilter, setRuleFilter] = useState<RuleFilter>('ALL');
  const [statView, setStatView] = useState<StatModalKind>(null);
  const [selected, setSelected] = useState<RecurringRule | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<RecurringRule | null>(null);
  const [historyRule, setHistoryRule] = useState<RecurringRule | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<RecurringRule | null>(null);
  const [seedSuggestion, setSeedSuggestion] = useState<RecurringSuggestion | null>(null);

  const [setupSheetOpen, setSetupSheetOpen] = useState(false);
  const [setupName, setSetupName] = useState('');
  const [setupRrule, setSetupRrule] = useState<string>(FREQ_OPTIONS[2].value);
  const [setupMode, setSetupMode] = useState<'CONFIRM' | 'AUTO_POST'>('CONFIRM');
  const [setupStartDate, setSetupStartDate] = useState(() => toLocalIsoDate(new Date()));
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [handledSourceId, setHandledSourceId] = useState<number>(0);

  const accountsQuery = useGetAccounts();
  const sourceTx = useGetTransaction(sourceTxId);
  const rules = useRecurringRules();
  const forecast = useRecurringForecast(30);
  const suggestions = useRecurringSuggestions();
  const occurrencesQuery = useRecurringOccurrences(historyRule?.id ?? null);
  const action = useRecurringAction();
  const update = useUpdateRecurringRule();
  const remove = useDeleteRecurringRule();
  const create = useCreateRecurringRule();
  const createFromTransaction = useCreateRuleFromTransaction();

  useEffect(() => {
    if (params.create === '1') {
      setEditingRule(null);
      setSeedSuggestion(null);
      setEditorOpen(true);
      router.setParams({ create: '' });
    }
  }, [params.create, router]);

  useEffect(() => {
    if (!sourceTxId || !Number.isFinite(sourceTxId) || sourceTxId === handledSourceId) return;
    if (!sourceTx.data) return;
    setSetupName(sourceTx.data.description || 'Recurring payment');
    setSetupRrule(FREQ_OPTIONS[2].value);
    setSetupMode('CONFIRM');
    setSetupStartDate((sourceTx.data.date ?? toLocalIsoDate(new Date())).slice(0, 10));
    setHandledSourceId(sourceTxId);
    setSetupSheetOpen(true);
  }, [sourceTxId, sourceTx.data, handledSourceId]);

  const closeSetupSheet = () => {
    setSetupSheetOpen(false);
    if (params.fromTransactionId) router.setParams({ fromTransactionId: '' });
  };

  async function saveFromTransaction() {
    if (!sourceTxId) return;
    try {
      const rule = await createFromTransaction.mutateAsync({
        transactionId: sourceTxId,
        name: setupName.trim() || sourceTx.data?.description || 'Recurring payment',
        rrule: setupRrule,
        mode: setupMode,
        startDate: setupStartDate,
      });
      closeSetupSheet();
      setTab('RULES');
      snackbar.show({ message: `"${rule.name}" added to recurring rules`, tone: 'income' });
    } catch (cause) {
      notify(errorMessage(cause, 'Could not schedule that transaction'));
    }
  }

  const points = forecast.data ?? [];
  const forecastPoints = useMemo(
    () =>
      points.map((point) => ({
        label: new Date(`${point.date}T00:00:00`).toLocaleDateString(locale, {
          day: 'numeric',
          month: 'short',
        }),
        value: Number(decimalToMinor(point.balance)) / 100,
      })),
    [points, locale],
  );
  const lowest = useMemo(
    () =>
      points.reduce((min: Paise, point) => {
        const value = decimalToMinor(point.balance);
        return value < min ? value : min;
      }, decimalToMinor(points[0]?.balance)),
    [points],
  );
  const lowDay = points.find((point) => decimalToMinor(point.balance) === lowest)?.date;
  const accountById = useMemo(
    () => new Map((accountsQuery.data ?? []).map((acc) => [acc.id, acc])),
    [accountsQuery.data],
  );
  const allRules = rules.data?.data ?? [];
  const classifiedRules = useMemo(
    () => allRules.map((rule) => ({ rule, kind: classifyRule(rule, accountById) })),
    [allRules, accountById],
  );
  const activeClassified = useMemo(
    () => classifiedRules.filter(({ rule }) => rule.isActive),
    [classifiedRules],
  );
  const activeRules = useMemo(() => activeClassified.map(({ rule }) => rule), [activeClassified]);
  const monthlyIncome = useMemo(
    () => activeClassified.filter((item) => item.kind === 'INCOME').reduce((sum, item) => sum + monthlyEquivalentPaise(item.rule), 0n),
    [activeClassified],
  );
  const monthlyExpense = useMemo(
    () => activeClassified.filter((item) => item.kind === 'EXPENSE').reduce((sum, item) => sum + monthlyEquivalentPaise(item.rule), 0n),
    [activeClassified],
  );
  const monthlyTransfer = useMemo(
    () => activeClassified.filter((item) => item.kind === 'TRANSFER').reduce((sum, item) => sum + monthlyEquivalentPaise(item.rule), 0n),
    [activeClassified],
  );
  const monthlyNet = monthlyIncome - monthlyExpense;
  const filteredRules = useMemo(
    () => (ruleFilter === 'ALL' ? classifiedRules : classifiedRules.filter((item) => item.kind === ruleFilter)),
    [classifiedRules, ruleFilter],
  );
  const nextRule = useMemo(
    () =>
      [...activeRules].sort(
        (a, b) => new Date(a.nextRunAt).getTime() - new Date(b.nextRunAt).getTime(),
      )[0] ?? null,
    [activeRules],
  );
  const forecastSummary = useMemo(() => {
    const first = points[0];
    const last = points[points.length - 1];
    const scheduledIn = points.reduce((sum, pt) => sum + decimalToMinor(pt.inflow), 0n);
    const scheduledOut = points.reduce((sum, pt) => sum + decimalToMinor(pt.outflow), 0n);
    return {
      opening: first ? decimalToMinor(first.balance) : 0n,
      closing: last ? decimalToMinor(last.balance) : 0n,
      scheduledIn,
      scheduledOut,
    };
  }, [points]);

  async function runRule(rule: RecurringRule, next: 'pause' | 'resume' | 'skip-next' | 'run-now') {
    try {
      await action.mutateAsync({ id: rule.id, action: next });
      snackbar.show({
        message:
          next === 'run-now'
            ? `${rule.name} posted`
            : next === 'skip-next'
              ? `Next ${rule.name} skipped`
              : next === 'pause'
                ? `${rule.name} paused`
                : `${rule.name} resumed`,
        tone: next === 'pause' ? 'expense' : 'income',
      });
      setSelected(null);
    } catch (cause) {
      notify(errorMessage(cause, 'That action did not go through'));
    }
  }

  async function acceptSuggestion(suggestionId: string) {
    const suggestion = suggestions.data?.find((item) => item.id === suggestionId);
    if (!suggestion) return;
    try {
      await create.mutateAsync({
        name: suggestion.description,
        startDate: suggestion.startDate,
        rrule: suggestion.rrule,
        mode: 'CONFIRM',
        catchUp: 'LATEST',
        weekendPolicy: 'SAME',
        amountMode: 'FIXED',
        remindDaysBefore: 1,
        template: { description: suggestion.description, lines: suggestion.lines },
      });
      snackbar.show({ message: `${suggestion.description} is now tracked`, tone: 'income' });
      setTab('RULES');
    } catch (cause) {
      notify(errorMessage(cause, 'Could not track that one'));
    }
  }

  const openNewRule = () => {
    setEditingRule(null);
    setSeedSuggestion(null);
    setEditorOpen(true);
  };

  return (
    <Screen
      title="Recurring"
      eyebrow="Scheduled cash flow"
      right={<IconButton icon="add" label="New recurring rule" variant="solid" onPress={openNewRule} />}
      refreshing={rules.isRefetching || forecast.isRefetching}
      onRefresh={() => {
        void rules.refetch();
        void forecast.refetch();
        void suggestions.refetch();
      }}
    >
      <View style={styles.statGrid}>
        <View style={styles.statRow}>
          <Card padding={space.md} onPress={() => setStatView('active')} style={styles.statCard}>
            <View style={styles.statHead}>
              <Text variant="eyebrow" tone="muted" style={{ flex: 1 }}>
                ACTIVE RULES
              </Text>
              <View style={[styles.statIcon, { backgroundColor: alpha(colors.primary, 0.14) }]}>
                <Ionicons name="repeat-outline" size={14} color={colors.primaryStrong} />
              </View>
            </View>
            <Text variant="h2" tabular numberOfLines={1}>
              {activeRules.length}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {allRules.length} total
            </Text>
          </Card>
          <Card padding={space.md} onPress={() => setStatView('commitment')} style={styles.statCard}>
            <View style={styles.statHead}>
              <Text variant="eyebrow" tone="muted" style={{ flex: 1 }} numberOfLines={1}>
                {monthlyIncome > 0n && monthlyExpense > 0n
                  ? 'MONTHLY NET'
                  : monthlyIncome > 0n
                    ? 'MONTHLY INFLOW'
                    : 'MONTHLY OUTFLOW'}
              </Text>
              <View style={[styles.statIcon, { backgroundColor: alpha(colors.income, 0.14) }]}>
                <Ionicons name="swap-vertical-outline" size={14} color={colors.income} />
              </View>
            </View>
            <Money
              value={monthlyIncome > 0n ? (monthlyExpense > 0n ? monthlyNet : monthlyIncome) : monthlyExpense}
              signed={monthlyIncome > 0n}
              size="h2"
              compact
              color={
                monthlyIncome > 0n && monthlyExpense === 0n
                  ? colors.income
                  : monthlyNet < 0n && monthlyIncome > 0n
                    ? colors.expense
                    : colors.foreground
              }
            />
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {monthlyIncome > 0n && monthlyExpense > 0n ? 'Inflow minus bills' : 'Normalised / mo'}
            </Text>
          </Card>
        </View>
        <View style={styles.statRow}>
          <Card padding={space.md} onPress={() => setStatView('next')} style={styles.statCard}>
            <View style={styles.statHead}>
              <Text variant="eyebrow" tone="muted" style={{ flex: 1 }}>
                NEXT RUN
              </Text>
              <View style={[styles.statIcon, { backgroundColor: alpha(colors.warning, 0.14) }]}>
                <Ionicons name="time-outline" size={14} color={colors.warning} />
              </View>
            </View>
            <Text variant="title" numberOfLines={1}>
              {nextRule ? nextRule.name : 'None'}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {nextRule
                ? new Date(nextRule.nextRunAt).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
                : 'Create a rule'}
            </Text>
          </Card>
          <Card padding={space.md} onPress={() => setStatView('balance')} style={styles.statCard}>
            <View style={styles.statHead}>
              <Text variant="eyebrow" tone="muted" style={{ flex: 1 }}>
                30D CLOSING
              </Text>
              <View style={[styles.statIcon, { backgroundColor: alpha(colors.investments, 0.14) }]}>
                <Ionicons name="wallet-outline" size={14} color={colors.investments} />
              </View>
            </View>
            <Money
              value={forecastSummary.closing}
              size="h2"
              compact
              color={forecastSummary.closing < 0n ? colors.expense : colors.foreground}
            />
            <Text variant="caption" tone="muted" numberOfLines={1}>
              Tap for cash breakdown
            </Text>
          </Card>
        </View>
      </View>

      <SegmentedControl
        options={[
          { value: 'RULES', label: 'Rules', count: activeRules.length },
          { value: 'UPCOMING', label: 'Upcoming' },
          { value: 'SUGGESTED', label: 'Suggested', count: suggestions.data?.length },
        ]}
        value={tab}
        onChange={(value) => setTab(value)}
        accessibilityLabel="Recurring views"
      />

      {rules.error ? (
        <ErrorState
          message="Recurring rules did not load."
          onRetry={() => {
            void rules.refetch();
            void forecast.refetch();
          }}
        />
      ) : tab === 'UPCOMING' ? (
        <View style={{ gap: space.md }}>
          {forecast.isLoading ? (
            <SkeletonList rows={2} />
          ) : points.length === 0 ? (
            <Card>
              <EmptyState
                icon="analytics-outline"
                title="No forecast yet"
                body="Set up rent, salary or subscriptions to project your balance over the next 30 days."
                actionLabel="Create recurring rule"
                onAction={openNewRule}
              />
            </Card>
          ) : (
            <>
              <Card padding={space.xl} style={{ gap: space.sm }}>
                <Text variant="eyebrow" tone="muted">
                  LOWEST POINT IN 30 DAYS
                </Text>
                <Money value={lowest} size="display" color={lowest < 0n ? colors.expense : colors.foreground} animate />
                <Text variant="caption" tone="muted">
                  {lowDay
                    ? new Date(`${lowDay}T00:00:00`).toLocaleDateString(locale, {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'short',
                      })
                    : ''}{' '}
                  · {activeRules.length} active {activeRules.length === 1 ? 'rule' : 'rules'}
                </Text>
                <ChartLine
                  data={forecastPoints}
                  variant="nodes"
                  height={152}
                  color={lowest < 0n ? colors.expense : colors.primary}
                  formatValue={(value) =>
                    new Intl.NumberFormat(locale, {
                      style: 'currency',
                      currency,
                      maximumFractionDigits: 0,
                    }).format(value)
                  }
                />
              </Card>

              <SectionHeader title="Next 30 days" hint="Days where a bill or salary lands" />
              <Card padding={0}>
                {points
                  .filter((point) => decimalToMinor(point.inflow) > 0n || decimalToMinor(point.outflow) > 0n)
                  .slice(0, 10)
                  .map((point, index, list) => {
                    const inflow = decimalToMinor(point.inflow);
                    const outflow = decimalToMinor(point.outflow);
                    const delta = inflow - outflow;
                    return (
                      <ListItem
                        key={point.date}
                        title={new Date(`${point.date}T00:00:00`).toLocaleDateString(locale, {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                        })}
                        subtitle={
                          inflow > 0n && outflow > 0n
                            ? 'Scheduled income & expenses'
                            : inflow > 0n
                              ? 'Scheduled income'
                              : 'Scheduled expense'
                        }
                        icon={inflow > 0n && outflow === 0n ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'}
                        iconTone={inflow > outflow ? colors.income : colors.expense}
                        divider={index < list.length - 1}
                        trailing={
                          <Money
                            value={delta}
                            signed
                            decimals={0}
                            size="title"
                            color={delta >= 0n ? colors.income : colors.expense}
                          />
                        }
                      />
                    );
                  })}
              </Card>
            </>
          )}
        </View>
      ) : tab === 'RULES' ? (
        <View style={{ gap: space.md }}>
          {rules.isLoading ? (
            <SkeletonList rows={4} />
          ) : allRules.length === 0 ? (
            <Card>
              <EmptyState
                icon="repeat-outline"
                title="Nothing repeating yet"
                body="Set salary, rent, SIPs and subscriptions once and they post or remind on schedule."
                actionLabel="Create recurring rule"
                onAction={openNewRule}
              />
            </Card>
          ) : (
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
              >
                {(
                  [
                    { key: 'ALL', label: `All (${classifiedRules.length})` },
                    { key: 'EXPENSE', label: `Expenses (${classifiedRules.filter((r) => r.kind === 'EXPENSE').length})` },
                    { key: 'INCOME', label: `Income (${classifiedRules.filter((r) => r.kind === 'INCOME').length})` },
                    { key: 'TRANSFER', label: `Transfers (${classifiedRules.filter((r) => r.kind === 'TRANSFER').length})` },
                  ] as const
                ).map((chip) => (
                  <Chip
                    key={chip.key}
                    label={chip.label}
                    compact
                    selected={ruleFilter === chip.key}
                    onPress={() => setRuleFilter(chip.key)}
                  />
                ))}
              </ScrollView>

              {filteredRules.length === 0 ? (
                <Card padding={space.lg}>
                  <Text variant="body" tone="muted" align="center">
                    No {ruleFilter.toLowerCase()} recurring rules yet.
                  </Text>
                </Card>
              ) : (
                <Card padding={0}>
                  {filteredRules.map(({ rule, kind }, index) => {
                    const amountPaise = primaryRuleAmountPaise(rule);
                    const signedAmount = kind === 'INCOME' ? amountPaise : kind === 'EXPENSE' ? -amountPaise : amountPaise;
                    const kindLabel = kind === 'INCOME' ? 'Income' : kind === 'EXPENSE' ? 'Expense' : 'Transfer';
                    const nextDateLabel = new Date(rule.nextRunAt).toLocaleDateString(locale, {
                      day: 'numeric',
                      month: 'short',
                    });
                    return (
                      <ListItem
                        key={rule.id}
                        title={rule.name}
                        subtitle={`${kindLabel} · ${friendlyRule(rule)} · next ${nextDateLabel} · ${
                          !rule.isActive ? 'Paused' : rule.mode === 'AUTO_POST' ? 'Auto' : 'Confirm'
                        }`}
                        icon={
                          !rule.isActive
                            ? 'pause-outline'
                            : kind === 'INCOME'
                              ? 'trending-up-outline'
                              : kind === 'TRANSFER'
                                ? 'swap-horizontal-outline'
                                : rule.mode === 'AUTO_POST'
                                  ? 'flash-outline'
                                  : 'receipt-outline'
                        }
                        iconTone={
                          !rule.isActive
                            ? colors.mutedForeground
                            : kind === 'INCOME'
                              ? colors.income
                              : kind === 'TRANSFER'
                                ? colors.primaryStrong
                                : colors.expense
                        }
                        divider={index < filteredRules.length - 1}
                        trailing={
                          rule.amountMode === 'FORMULA' ? (
                            <Chip label="Formula" compact />
                          ) : (
                            <Money
                              value={signedAmount}
                              signed={kind !== 'TRANSFER'}
                              size="title"
                              color={
                                kind === 'INCOME'
                                  ? colors.income
                                  : kind === 'EXPENSE'
                                    ? colors.expense
                                    : colors.foreground
                              }
                            />
                          )
                        }
                        onPress={() => setSelected(rule)}
                        chevron
                      />
                    );
                  })}
                </Card>
              )}
            </>
          )}
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          {suggestions.isLoading ? (
            <SkeletonList rows={3} />
          ) : (suggestions.data?.length ?? 0) === 0 ? (
            <Card>
              <EmptyState
                icon="sparkles-outline"
                title="Nothing to suggest"
                body="When the same payment shows up on a rhythm, it appears here so you can track it in one tap."
              />
            </Card>
          ) : (
            suggestions.data?.map((suggestion) => (
              <Card key={suggestion.id} padding={space.lg} style={{ gap: space.sm }}>
                <View style={styles.row}>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text variant="title">{suggestion.description}</Text>
                    <Text variant="caption" tone="muted">
                      Seen {suggestion.occurrences} times · every {Math.round(suggestion.averageIntervalDays)} days ·{' '}
                      {Math.round(suggestion.confidence * 100)}% sure
                    </Text>
                  </View>
                  <Money value={minor(suggestion.lines[0]?.amountPaise)} size="title" />
                </View>
                <View style={{ flexDirection: 'row', gap: space.sm }}>
                  <Button
                    label="Track this"
                    variant="tonal"
                    size="sm"
                    icon="add"
                    onPress={() => void acceptSuggestion(suggestion.id)}
                  />
                  <Button
                    label="Customize"
                    variant="outline"
                    size="sm"
                    icon="create-outline"
                    onPress={() => {
                      setEditingRule(null);
                      setSeedSuggestion(suggestion);
                      setEditorOpen(true);
                    }}
                  />
                </View>
              </Card>
            ))
          )}
        </View>
      )}

      {/* Interactive Summary Breakdown Sheet */}
      <Sheet
        visible={statView !== null}
        onClose={() => setStatView(null)}
        title={
          statView === 'active'
            ? 'Active recurring rules'
            : statView === 'commitment'
              ? 'Monthly cash flow pace'
              : statView === 'next'
                ? 'Next scheduled runs'
                : '30-day cash breakdown'
        }
        description={
          statView === 'active'
            ? 'Every scheduled rule and whether it posts automatically.'
            : statView === 'commitment'
              ? 'Income and expenses normalised per month so weekly, monthly and yearly rules compare fairly.'
              : statView === 'next'
                ? 'Earliest upcoming scheduled runs in order.'
                : 'Liquid balance today plus every scheduled inflow and outflow over the next 30 days.'
        }
      >
        <View style={{ gap: space.sm, paddingBottom: space.xl }}>
          {statView === 'active' ? (
            activeRules.length === 0 ? (
              <Text variant="body" tone="muted">
                No active rules yet.
              </Text>
            ) : (
              activeRules.map((rule, index) => (
                <ListItem
                  key={rule.id}
                  padded={false}
                  title={rule.name}
                  subtitle={`${friendlyRule(rule)} · ${rule.mode === 'AUTO_POST' ? 'Auto-posts' : 'Asks first'}`}
                  divider={index < activeRules.length - 1}
                  trailing={<Money value={minor(rule.template.lines[0]?.amountPaise)} size="body" />}
                  onPress={() => {
                    setStatView(null);
                    setSelected(rule);
                  }}
                />
              ))
            )
          ) : statView === 'commitment' ? (
            <>
              {activeClassified.map(({ rule, kind }, index) => {
                const eq = monthlyEquivalentPaise(rule);
                return (
                  <ListItem
                    key={rule.id}
                    padded={false}
                    title={rule.name}
                    subtitle={`${kind === 'INCOME' ? 'Income' : kind === 'EXPENSE' ? 'Expense' : 'Transfer'} · ${friendlyRule(rule)}`}
                    divider={index < activeClassified.length - 1}
                    trailing={
                      <Money
                        value={kind === 'INCOME' ? eq : kind === 'EXPENSE' ? -eq : eq}
                        signed={kind !== 'TRANSFER'}
                        size="body"
                        color={kind === 'INCOME' ? colors.income : kind === 'EXPENSE' ? colors.expense : colors.foreground}
                      />
                    }
                  />
                );
              })}
              <Divider />
              {monthlyIncome > 0n ? (
                <ListItem
                  padded={false}
                  title="Monthly income"
                  trailing={<Money value={monthlyIncome} signed size="body" color={colors.income} />}
                />
              ) : null}
              {monthlyExpense > 0n ? (
                <ListItem
                  padded={false}
                  title="Monthly expenses"
                  trailing={<Money value={-monthlyExpense} signed size="body" color={colors.expense} />}
                />
              ) : null}
              {monthlyTransfer > 0n ? (
                <ListItem
                  padded={false}
                  title="Monthly transfers"
                  trailing={<Money value={monthlyTransfer} size="body" />}
                />
              ) : null}
              <ListItem
                padded={false}
                title="Monthly net (income − expenses)"
                trailing={
                  <Money
                    value={monthlyNet}
                    signed
                    size="title"
                    color={monthlyNet >= 0n ? colors.income : colors.expense}
                  />
                }
              />
            </>
          ) : statView === 'next' ? (
            [...activeRules]
              .sort((a, b) => new Date(a.nextRunAt).getTime() - new Date(b.nextRunAt).getTime())
              .map((rule, index, list) => (
                <ListItem
                  key={rule.id}
                  padded={false}
                  title={rule.name}
                  subtitle={new Date(rule.nextRunAt).toLocaleDateString(locale, {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                  })}
                  divider={index < list.length - 1}
                  trailing={<Money value={minor(rule.template.lines[0]?.amountPaise)} size="body" />}
                  onPress={() => {
                    setStatView(null);
                    setSelected(rule);
                  }}
                />
              ))
          ) : statView === 'balance' ? (
            <>
              <ListItem padded={false} title="Liquid today" divider trailing={<Money value={forecastSummary.opening} size="body" />} />
              <ListItem
                padded={false}
                title="Scheduled in"
                divider
                trailing={<Money value={forecastSummary.scheduledIn} signed size="body" color={colors.income} />}
              />
              <ListItem
                padded={false}
                title="Scheduled out"
                divider
                trailing={<Money value={-forecastSummary.scheduledOut} signed size="body" color={colors.expense} />}
              />
              <ListItem
                padded={false}
                title="Closing balance (30d)"
                trailing={
                  <Money
                    value={forecastSummary.closing}
                    size="title"
                    color={forecastSummary.closing < 0n ? colors.expense : colors.foreground}
                  />
                }
              />
            </>
          ) : null}
        </View>
      </Sheet>

      {/* Selected Rule Actions Sheet */}
      <Sheet
        visible={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.name}
        description={
          selected
            ? `${friendlyRule(selected)} · ${selected.runCount} runs · ${
                selected.mode === 'AUTO_POST' ? 'posts automatically' : 'asks you first'
              }`
            : undefined
        }
      >
        <View style={{ gap: space.sm, paddingBottom: space.xl }}>
          <Button
            label="Edit schedule & splits"
            variant="tonal"
            icon="create-outline"
            onPress={() => {
              const target = selected;
              setSelected(null);
              if (target) {
                setSeedSuggestion(null);
                setEditingRule(target);
                setEditorOpen(true);
              }
            }}
          />
          <Button
            label="Run history"
            variant="tonal"
            icon="time-outline"
            onPress={() => {
              const target = selected;
              setSelected(null);
              if (target) setHistoryRule(target);
            }}
          />
          <Button
            label="Post the next one now"
            variant="tonal"
            icon="play"
            onPress={() => selected && void runRule(selected, 'run-now')}
          />
          <Button
            label="Skip the next one"
            variant="tonal"
            icon="play-skip-forward"
            onPress={() => selected && void runRule(selected, 'skip-next')}
          />
          <Button
            label={selected?.isActive ? 'Pause this rule' : 'Resume this rule'}
            variant="tonal"
            icon={selected?.isActive ? 'pause' : 'play'}
            onPress={() => selected && void runRule(selected, selected.isActive ? 'pause' : 'resume')}
          />
          <Button
            label={selected?.mode === 'AUTO_POST' ? 'Switch to: Ask me first' : 'Switch to: Post automatically'}
            variant="ghost"
            icon="swap-horizontal"
            onPress={async () => {
              if (!selected) return;
              try {
                await update.mutateAsync({
                  id: selected.id,
                  mode: selected.mode === 'AUTO_POST' ? 'CONFIRM' : 'AUTO_POST',
                });
                snackbar.show({ message: 'Updated how this rule posts', tone: 'income' });
                setSelected(null);
              } catch (cause) {
                notify(errorMessage(cause, 'Could not change that'));
              }
            }}
          />
          <Button
            label="Delete this rule"
            variant="danger"
            icon="trash-outline"
            onPress={() => {
              setConfirmDelete(selected);
              setSelected(null);
            }}
          />
        </View>
      </Sheet>

      {/* Run History Sheet */}
      <Sheet
        visible={historyRule !== null}
        onClose={() => setHistoryRule(null)}
        title={historyRule ? `${historyRule.name} history` : 'Run history'}
        description="Every scheduled occurrence generated for this rule."
      >
        <View style={{ paddingBottom: space.xl }}>
          {occurrencesQuery.isLoading ? (
            <SkeletonList rows={3} />
          ) : (occurrencesQuery.data?.length ?? 0) === 0 ? (
            <Text variant="body" tone="muted" align="center" style={{ paddingVertical: space.lg }}>
              Nothing has run for this rule yet.
            </Text>
          ) : (
            <Card padding={0}>
              {(occurrencesQuery.data ?? []).map((occ, idx, arr) => (
                <ListItem
                  key={occ.id}
                  title={occ.dueDate.slice(0, 10)}
                  subtitle={occ.error ?? occ.note ?? occ.status}
                  icon={
                    occ.status === 'POSTED'
                      ? 'checkmark-circle'
                      : occ.status === 'FAILED'
                        ? 'alert-circle'
                        : 'time-outline'
                  }
                  iconTone={
                    occ.status === 'POSTED'
                      ? colors.income
                      : occ.status === 'FAILED'
                        ? colors.expense
                        : colors.mutedForeground
                  }
                  divider={idx < arr.length - 1}
                  trailing={occ.amountPaise ? <Money value={minor(occ.amountPaise)} size="body" /> : <Chip label={occ.status} compact />}
                />
              ))}
            </Card>
          )}
        </View>
      </Sheet>

      {/* Quick Setup from Activity Swipe */}
      <Sheet
        visible={setupSheetOpen}
        onClose={closeSetupSheet}
        title="Set up recurring"
        description={
          sourceTx.data
            ? `Repeats the exact splits from "${sourceTx.data.description || 'this entry'}".`
            : undefined
        }
        footer={
          <Button
            label="Save recurring rule"
            icon="repeat-outline"
            loading={createFromTransaction.isPending}
            disabled={createFromTransaction.isPending}
            onPress={() => void saveFromTransaction()}
            size="lg"
          />
        }
      >
        <View style={{ gap: space.md, paddingBottom: space.xl }}>
          {sourceTx.data ? (
            <Card padding={space.md} variant="tonal" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text variant="label" tone="muted">
                Template amount
              </Text>
              <Money
                value={transactionAmount(sourceTx.data)}
                size="title"
                tone={transactionKind(sourceTx.data) === 'INCOME' ? 'income' : 'expense'}
              />
            </Card>
          ) : null}

          <TextField
            label="Rule name"
            placeholder="e.g. Salary, Monthly rent, SIP"
            value={setupName}
            onChangeText={setSetupName}
          />

          <View style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              FREQUENCY
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {FREQ_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  compact
                  selected={setupRrule === option.value}
                  onPress={() => setSetupRrule(option.value)}
                />
              ))}
            </View>
          </View>

          <View style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              START DATE
            </Text>
            <Chip
              field
              label={setupStartDate}
              icon="calendar-outline"
              onPress={() => setDatePickerOpen(true)}
            />
          </View>

          <View style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              POSTING MODE
            </Text>
            <SegmentedControl
              options={MODE_OPTIONS}
              value={setupMode}
              onChange={setSetupMode}
              dense
            />
          </View>
        </View>
      </Sheet>

      <CalendarSheet
        visible={datePickerOpen}
        value={setupStartDate}
        title="Schedule start date"
        onSelect={setSetupStartDate}
        onClose={() => setDatePickerOpen(false)}
      />

      <RuleEditorSheet
        visible={editorOpen}
        editing={editingRule}
        seed={seedSuggestion}
        accounts={accountsQuery.data ?? []}
        onClose={() => {
          setEditorOpen(false);
          setEditingRule(null);
          setSeedSuggestion(null);
        }}
      />

      <Dialog
        visible={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Delete this rule?"
        message={`${confirmDelete?.name ?? 'This rule'} stops posting. Transactions it already created stay in the ledger.`}
        actions={[
          { label: 'Keep it', onPress: () => setConfirmDelete(null) },
          {
            label: 'Delete',
            variant: 'danger',
            onPress: async () => {
              if (!confirmDelete) return;
              try {
                await remove.mutateAsync(confirmDelete.id);
                snackbar.show({ message: `${confirmDelete.name} deleted`, tone: 'default' });
              } catch (cause) {
                notify(errorMessage(cause, 'Could not delete that rule'));
              } finally {
                setConfirmDelete(null);
              }
            },
          },
        ]}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  statGrid: { width: '100%', gap: space.sm },
  statRow: { width: '100%', flexDirection: 'row', alignItems: 'stretch', gap: space.sm },
  statCard: { flex: 1, minWidth: 0, minHeight: 104, justifyContent: 'space-between', gap: 6 },
  statHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.xs },
  statIcon: { width: 24, height: 24, borderRadius: radius.xs, alignItems: 'center', justifyContent: 'center' },
  filterRow: { flexDirection: 'row', gap: space.xs },
});
