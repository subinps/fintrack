import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  Dialog,
  EmptyState,
  ErrorState,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonList,
  Sparkline,
  Text,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import {
  RecurringRule,
  useCreateRecurringRule,
  useDeleteRecurringRule,
  useRecurringAction,
  useRecurringForecast,
  useRecurringRules,
  useRecurringSuggestions,
  useUpdateRecurringRule,
} from '../src/hooks/useRecurring';
import { decimalToMinor, minor, Paise } from '../src/lib/money';
import { errorMessage, notify } from '../src/lib/notify';

type Tab = 'UPCOMING' | 'BILLS' | 'SUGGESTED';

const RRULE_LABEL: Record<string, string> = {
  WEEKLY: 'Every week',
  MONTHLY: 'Every month',
  QUARTERLY: 'Every quarter',
  YEARLY: 'Every year',
  DAILY: 'Every day',
};

function friendlyRule(rule: RecurringRule) {
  const freq = rule.rrule.toUpperCase().includes('WEEKLY')
    ? 'WEEKLY'
    : rule.rrule.toUpperCase().includes('QUARTERLY')
      ? 'QUARTERLY'
      : rule.rrule.toUpperCase().includes('YEARLY')
        ? 'YEARLY'
        : rule.rrule.toUpperCase().includes('DAILY')
          ? 'DAILY'
          : 'MONTHLY';
  return RRULE_LABEL[freq] ?? 'Repeating';
}

export default function RecurringScreen() {
  const { colors, locale, currency } = useTheme();
  const snackbar = useSnackbar();
  const [tab, setTab] = useState<Tab>('UPCOMING');
  const [selected, setSelected] = useState<RecurringRule | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<RecurringRule | null>(null);

  const rules = useRecurringRules();
  const forecast = useRecurringForecast(30);
  const suggestions = useRecurringSuggestions();
  const action = useRecurringAction();
  const update = useUpdateRecurringRule();
  const remove = useDeleteRecurringRule();
  const create = useCreateRecurringRule();

  const points = forecast.data ?? [];
  const balances = useMemo(
    () => points.map((point) => Number(decimalToMinor(point.balance)) / 100).reverse(),
    [points],
  );
  const lowest = useMemo(
    () => points.reduce((min: Paise, point) => {
      const value = decimalToMinor(point.balance);
      return value < min ? value : min;
    }, decimalToMinor(points[0]?.balance)),
    [points],
  );
  const lowDay = points.find((point) => decimalToMinor(point.balance) === lowest)?.date;

  const activeRules = (rules.data?.data ?? []).filter((rule) => rule.isActive);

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
    } catch (cause) {
      notify(errorMessage(cause, 'Could not track that one'));
    }
  }

  async function dismissSuggestion() {
    snackbar.show({ message: 'Suggestion dismissed for now', tone: 'default' });
  }

  return (
    <Screen
      title="Bills"
      eyebrow="Repeating money, handled"
      refreshing={rules.isRefetching || forecast.isRefetching}
      onRefresh={() => {
        void rules.refetch();
        void forecast.refetch();
        void suggestions.refetch();
      }}
    >
      <SegmentedControl
        options={[
          { value: 'UPCOMING', label: 'Upcoming' },
          { value: 'BILLS', label: 'Bills', count: activeRules.length },
          { value: 'SUGGESTED', label: 'Suggested', count: suggestions.data?.length },
        ]}
        value={tab}
        onChange={(value) => setTab(value)}
        accessibilityLabel="Bills views"
      />

      {rules.error ? (
        <ErrorState
          message="Bills did not load."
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
            <EmptyState
              icon="analytics-outline"
              title="No forecast yet"
              body="With bills set up, this shows the balance line for the next 30 days and the tightest day."
            />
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
                  · {activeRules.length} active {activeRules.length === 1 ? 'bill' : 'bills'}
                </Text>
                <Sparkline data={balances} height={64} />
              </Card>

              <SectionHeader title="Next 30 days" hint="Days where a bill or salary lands" />
              <Card padding={0}>
                {points
                  .filter((point) => decimalToMinor(point.inflow) > 0n || decimalToMinor(point.outflow) > 0n)
                  .slice(0, 10)
                  .map((point, index, list) => {
                    const inflow = decimalToMinor(point.inflow);
                    const outflow = decimalToMinor(point.outflow);
                    return (
                      <ListItem
                        key={point.date}
                        title={new Date(`${point.date}T00:00:00`).toLocaleDateString(locale, {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                        })}
                        subtitle={inflow > 0n && outflow > 0n ? 'Money in and out' : inflow > 0n ? 'Money in' : 'Bill due'}
                        icon={inflow > 0n && outflow === 0n ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'}
                        iconTone={inflow > outflow ? colors.income : colors.expense}
                        divider={index < list.length - 1}
                        trailing={
                          <Text variant="title" tabular color={inflow - outflow >= 0n ? colors.income : colors.expense}>
                            {`${inflow - outflow >= 0n ? '+' : '−'}${new Intl.NumberFormat(locale, {
                              style: 'currency',
                              currency,
                              maximumFractionDigits: 0,
                            }).format(Number((inflow > outflow ? inflow - outflow : outflow - inflow)) / 100)}`}
                          </Text>
                        }
                      />
                    );
                  })}
              </Card>
            </>
          )}
        </View>
      ) : tab === 'BILLS' ? (
        <View style={{ gap: space.md }}>
          {rules.isLoading ? (
            <SkeletonList rows={4} />
          ) : (rules.data?.data.length ?? 0) === 0 ? (
            <EmptyState
              icon="repeat-outline"
              title="Nothing repeating yet"
              body="Set rent, salary and subscriptions once and they post on schedule."
            />
          ) : (
            <Card padding={0}>
              {rules.data?.data.map((rule, index) => (
                <ListItem
                  key={rule.id}
                  title={rule.name}
                  subtitle={`${friendlyRule(rule)} · next ${new Date(rule.nextRunAt).toLocaleDateString(locale, {
                    day: 'numeric',
                    month: 'short',
                  })}${rule.isActive ? '' : ' · paused'}`}
                  icon={rule.isActive ? (rule.mode === 'AUTO_POST' ? 'flash-outline' : 'hand-left-outline') : 'pause-outline'}
                  iconTone={rule.isActive ? colors.primaryStrong : colors.mutedForeground}
                  divider={index < (rules.data?.data.length ?? 0) - 1}
                  trailing={<Money value={minor(rule.template.lines[0]?.amountPaise)} size="title" />}
                  onPress={() => setSelected(rule)}
                  chevron
                />
              ))}
            </Card>
          )}
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          {suggestions.isLoading ? (
            <SkeletonList rows={3} />
          ) : (suggestions.data?.length ?? 0) === 0 ? (
            <EmptyState
              icon="sparkles-outline"
              title="Nothing to suggest"
              body="When the same payment shows up on a rhythm, it appears here so you can track it in one tap."
            />
          ) : (
            suggestions.data?.map((suggestion) => (
              <Card key={suggestion.id} padding={space.lg} style={{ gap: space.sm }}>
                <View style={styles.row}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="title">{suggestion.description}</Text>
                    <Text variant="caption" tone="muted">
                      Seen {suggestion.occurrences} times, about every {Math.round(suggestion.averageIntervalDays)} days ·{' '}
                      {Math.round(suggestion.confidence * 100)}% sure
                    </Text>
                  </View>
                  <Money value={minor(suggestion.lines[0]?.amountPaise)} size="title" />
                </View>
                <View style={{ flexDirection: 'row', gap: space.sm }}>
                  <Button label="Track this" variant="tonal" size="sm" icon="add" onPress={() => acceptSuggestion(suggestion.id)} />
                  <Button label="Not now" variant="ghost" size="sm" onPress={dismissSuggestion} />
                </View>
              </Card>
            ))
          )}
        </View>
      )}

      <Sheet
        visible={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.name}
        description={
          selected
            ? `${friendlyRule(selected)} · ${selected.runCount} runs so far · ${selected.mode === 'AUTO_POST' ? 'posts automatically' : 'asks you first'}`
            : undefined
        }
      >
        <View style={{ gap: space.sm, paddingBottom: space.xl }}>
          <Button
            label="Post the next one now"
            variant="tonal"
            icon="play"
            onPress={() => selected && runRule(selected, 'run-now')}
          />
          <Button
            label="Skip the next one"
            variant="tonal"
            icon="play-skip-forward"
            onPress={() => selected && runRule(selected, 'skip-next')}
          />
          <Button
            label={selected?.isActive ? 'Pause this bill' : 'Resume this bill'}
            variant="tonal"
            icon={selected?.isActive ? 'pause' : 'play'}
            onPress={() => selected && runRule(selected, selected.isActive ? 'pause' : 'resume')}
          />
          <Button
            label={
              selected?.mode === 'AUTO_POST' ? 'Ask me before posting' : 'Post automatically'
            }
            variant="ghost"
            icon="swap-horizontal"
            onPress={async () => {
              if (!selected) return;
              try {
                await update.mutateAsync({
                  id: selected.id,
                  mode: selected.mode === 'AUTO_POST' ? 'CONFIRM' : 'AUTO_POST',
                });
                snackbar.show({ message: 'Updated how this bill posts', tone: 'income' });
                setSelected(null);
              } catch (cause) {
                notify(errorMessage(cause, 'Could not change that'));
              }
            }}
          />
          <Button
            label="Delete this bill"
            variant="danger"
            icon="trash-outline"
            onPress={() => {
              setConfirmDelete(selected);
              setSelected(null);
            }}
          />
        </View>
      </Sheet>

      <Dialog
        visible={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Delete this bill?"
        message={`${confirmDelete?.name ?? 'This bill'} stops posting. Transactions it already created stay in the ledger.`}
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
                notify(errorMessage(cause, 'Could not delete that bill'));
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
});
