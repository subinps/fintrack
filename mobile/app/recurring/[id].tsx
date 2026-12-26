import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonList,
  Text,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import {
  useDeleteRecurringRule,
  useRecurringAction,
  useRecurringEstimate,
  useRecurringOccurrences,
  useRecurringRules,
  useUpdateRecurringRule,
  type RecurringRule,
} from '../../src/hooks/useRecurring';
import { useGetAccounts } from '../../src/hooks/useQueries';
import { minor } from '../../src/lib/money';
import { errorMessage, notify } from '../../src/lib/notify';
import { RuleEditorSheet } from '../../src/features/recurring/RuleEditorSheet';

function friendlyRule(rule: RecurringRule) {
  const upper = rule.rrule.toUpperCase();
  if (upper.includes('WEEKLY')) return 'Every week';
  if (upper.includes('INTERVAL=3')) return 'Every quarter';
  if (upper.includes('YEARLY')) return 'Every year';
  if (upper.includes('DAILY')) return 'Every day';
  return 'Every month';
}

export default function RecurringRuleDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, locale } = useTheme();
  const snackbar = useSnackbar();

  const rulesQuery = useRecurringRules();
  const accountsQuery = useGetAccounts();
  const occurrencesQuery = useRecurringOccurrences(id ?? null);
  const action = useRecurringAction();
  const update = useUpdateRecurringRule();
  const remove = useDeleteRecurringRule();

  const [editorOpen, setEditorOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const rule = useMemo(
    () => (rulesQuery.data?.data ?? []).find((r) => String(r.id) === String(id)) ?? null,
    [rulesQuery.data?.data, id],
  );
  const estimateQuery = useRecurringEstimate(
    rule && rule.amountMode === 'FORMULA' && rule.formula
      ? {
          template: rule.template,
          amountMode: 'FORMULA',
          formula: rule.formula,
          allocation: rule.allocation ?? null,
          rrule: rule.rrule,
          startDate: rule.startDate,
          endDate: rule.endDate,
          dueDate: rule.nextRunAt,
          timezone: rule.timezone,
        }
      : null,
  );
  const accountById = useMemo(
    () => new Map((accountsQuery.data ?? []).map((acc) => [acc.id, acc])),
    [accountsQuery.data],
  );

  const runAction = async (next: 'pause' | 'resume' | 'skip-next' | 'run-now') => {
    if (!rule) return;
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
    } catch (cause) {
      notify(errorMessage(cause, 'Could not run that action'));
    }
  };

  if (rulesQuery.isLoading) {
    return (
      <Screen title="Recurring rule" eyebrow="Schedule">
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  if (rulesQuery.isError) {
    return (
      <Screen title="Recurring rule" eyebrow="Schedule">
        <ErrorState message="Could not load recurring rule." onRetry={() => void rulesQuery.refetch()} />
      </Screen>
    );
  }

  if (!rule) {
    return (
      <Screen title="Rule not found" eyebrow="Recurring">
        <EmptyState
          icon="repeat-outline"
          title="Rule missing"
          body="This recurring rule may have been deleted."
          actionLabel="Back to recurring"
          onAction={() => router.back()}
        />
      </Screen>
    );
  }

  const isFormula = rule.amountMode === 'FORMULA';
  const isAsk = rule.amountMode === 'ASK';
  const formulaLabel = isFormula
    ? rule.formula?.kind === 'PERCENT_OF_BALANCE'
      ? `${rule.formula.percent}% of balance`
      : rule.formula?.kind === 'INTEREST_ON_BALANCE'
        ? `${rule.formula.annualRatePercent}% p.a. interest`
        : 'Computed by formula'
    : null;
  const estimateTotal = estimateQuery.data ? minor(estimateQuery.data.totalPaise) : null;
  const primaryAmount = isFormula
    ? estimateTotal
    : isAsk
      ? null
      : minor(
          rule.template.lines.find((line) => BigInt(line.amountPaise) > 0n)?.amountPaise ??
            rule.template.lines[0]?.amountPaise,
        );
  const nextDateLabel = new Date(rule.nextRunAt).toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <Screen
      title={rule.name}
      eyebrow={friendlyRule(rule)}
      refreshing={occurrencesQuery.isRefetching}
      onRefresh={() => {
        void rulesQuery.refetch();
        void occurrencesQuery.refetch();
      }}
      right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Button
            label="Edit"
            variant="tonal"
            size="sm"
            icon="create-outline"
            onPress={() => setEditorOpen(true)}
          />
          <IconButton
            icon="ellipsis-vertical"
            label="More actions"
            onPress={() => setMoreOpen(true)}
          />
        </View>
      }
    >
      <Card padding={space.xl} style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
          <View style={{ gap: 2 }}>
            <Text variant="eyebrow" tone="muted">
              {isFormula ? 'ESTIMATED AMOUNT' : isAsk ? 'VARIABLE AMOUNT' : 'SCHEDULED AMOUNT'}
            </Text>
            {primaryAmount !== null ? (
              <Money value={primaryAmount < 0n ? -primaryAmount : primaryAmount} size="display" />
            ) : (
              <Text variant="h2">
                {isFormula ? (estimateQuery.isLoading ? 'Calculating…' : formulaLabel ?? 'Formula') : 'Entered at run'}
              </Text>
            )}
            {isFormula && formulaLabel && primaryAmount !== null ? (
              <Text variant="caption" tone="muted">
                {formulaLabel}
              </Text>
            ) : null}
          </View>
          <Chip
            label={rule.isActive ? 'Active' : 'Paused'}
            selected={rule.isActive}
            tone={rule.isActive ? colors.income : colors.warning}
            toneText={colors.surface}
            compact
          />
        </View>
        <View style={{ gap: space.xs }}>
          <Text variant="body" tone="muted">
            Next run: <Text variant="label">{nextDateLabel}</Text>
          </Text>
          <Text variant="caption" tone="muted">
            {rule.mode === 'AUTO_POST' ? 'Posts automatically' : 'Asks you first'} · {rule.runCount} run{rule.runCount === 1 ? '' : 's'} completed
          </Text>
        </View>
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Account splits" />
        <Card padding={0}>
          {rule.template.lines.map((line, index) => {
            const acc = accountById.get(line.accountId);
            const amt = minor(line.amountPaise);
            return (
              <ListItem
                key={`${line.accountId}-${index}`}
                title={acc?.name ?? `Account #${line.accountId}`}
                subtitle={amt >= 0n ? 'Debit (+)' : 'Credit (-)'}
                icon={amt >= 0n ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'}
                iconTone={amt >= 0n ? colors.income : colors.expense}
                divider={index < rule.template.lines.length - 1}
                trailing={
                  isFormula ? (
                    <Text variant="caption" tone="muted">
                      Formula
                    </Text>
                  ) : isAsk ? (
                    <Text variant="caption" tone="muted">
                      Ask
                    </Text>
                  ) : (
                    <Money value={amt < 0n ? -amt : amt} size="body" />
                  )
                }
              />
            );
          })}
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Actions" />
        <Card padding={0}>
          <ListItem
            title="Post the next one now"
            subtitle="Create this occurrence immediately"
            icon="play-outline"
            iconTone={colors.income}
            divider
            onPress={() => void runAction('run-now')}
          />
          <ListItem
            title="Skip the next one"
            subtitle="Advance schedule without posting"
            icon="play-skip-forward-outline"
            iconTone={colors.primary}
            divider
            onPress={() => void runAction('skip-next')}
          />
          <ListItem
            title={rule.isActive ? 'Pause rule' : 'Resume rule'}
            subtitle={rule.isActive ? 'Temporarily stop upcoming runs' : 'Resume scheduled runs'}
            icon={rule.isActive ? 'pause-outline' : 'play-circle-outline'}
            iconTone={colors.warning}
            divider
            onPress={() => void runAction(rule.isActive ? 'pause' : 'resume')}
          />
          <ListItem
            title={rule.mode === 'AUTO_POST' ? 'Switch to: Ask me first' : 'Switch to: Post automatically'}
            subtitle="Change confirmation mode for future runs"
            icon="swap-horizontal-outline"
            iconTone={colors.info}
            onPress={async () => {
              try {
                await update.mutateAsync({
                  id: rule.id,
                  mode: rule.mode === 'AUTO_POST' ? 'CONFIRM' : 'AUTO_POST',
                });
                snackbar.show({ message: 'Updated posting mode', tone: 'income' });
              } catch (cause) {
                notify(errorMessage(cause, 'Could not change mode'));
              }
            }}
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Run history" hint="Past occurrences generated by this rule" />
        {occurrencesQuery.isLoading ? (
          <SkeletonList rows={3} />
        ) : (occurrencesQuery.data?.length ?? 0) === 0 ? (
          <Card padding={space.lg}>
            <Text variant="body" tone="muted" align="center">
              Nothing has run for this rule yet.
            </Text>
          </Card>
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

      <RuleEditorSheet
        visible={editorOpen}
        editing={rule}
        seed={null}
        onClose={() => setEditorOpen(false)}
        accounts={accountsQuery.data ?? []}
      />

      <Sheet visible={moreOpen} onClose={() => setMoreOpen(false)} title="More actions">
        <Card padding={0}>
          <ListItem
            title="Edit schedule"
            subtitle="Change frequency, amount, or accounts"
            icon="create-outline"
            iconTone={colors.primaryStrong}
            divider
            onPress={() => {
              setMoreOpen(false);
              setEditorOpen(true);
            }}
          />
          <ListItem
            title="Delete rule"
            subtitle="Past posted transactions remain in your ledger"
            icon="trash-outline"
            iconTone={colors.expense}
            titleStyle={{ color: colors.expense }}
            onPress={() => {
              setMoreOpen(false);
              setConfirmDelete(true);
            }}
          />
        </Card>
      </Sheet>

      <Dialog
        visible={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${rule.name}?`}
        message="Future reminders and auto-posts will stop. Existing transactions in your ledger stay intact."
        actions={[
          { label: 'Keep it', onPress: () => setConfirmDelete(false) },
          {
            label: 'Delete',
            variant: 'danger',
            onPress: async () => {
              try {
                await remove.mutateAsync(rule.id);
                setConfirmDelete(false);
                snackbar.show({ message: `${rule.name} deleted` });
                router.back();
              } catch (cause) {
                notify(errorMessage(cause, 'Could not delete rule'));
              }
            },
          },
        ]}
      />
    </Screen>
  );
}
