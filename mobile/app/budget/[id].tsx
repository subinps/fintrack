import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  MeterRow,
  Money,
  ProgressBar,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonList,
  Text,
  TextField,
  paceColor,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useBudgetItems, useBudgets, useDeleteBudget } from '../../src/hooks/useBudgets';
import { majorToMinor, minor, sanitizeAmountInput } from '../../src/lib/money';
import { errorMessage, notify } from '../../src/lib/notify';

export default function BudgetDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors, currency, locale } = useTheme();
  const snackbar = useSnackbar();
  const budgets = useBudgets();
  const budget = useMemo(() => budgets.data?.find((row) => row.id === id), [budgets.data, id]);
  const items = useBudgetItems(id ?? '');
  const removeBudget = useDeleteBudget();

  const [sheet, setSheet] = useState(false);
  const [name, setName] = useState('');
  const [limit, setLimit] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fmt = (paise: bigint) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(
      Number(paise) / 100,
    );

  if (budgets.isLoading) {
    return (
      <Screen title="Budget">
        <SkeletonList rows={4} />
      </Screen>
    );
  }

  if (!budget) {
    return (
      <Screen title="Budget">
        <EmptyState
          icon="layers-outline"
          title="This budget is gone"
          body="It may have been deleted on another device."
          actionLabel="Back to Plan"
          onAction={() => router.back()}
        />
      </Screen>
    );
  }

  const spent = minor(budget.totalSpentPaise);
  const limitPaise = minor(budget.totalLimitPaise);
  const remaining = minor(budget.totalRemainingPaise);
  const perDay = budget.daysLeft > 0 ? remaining / BigInt(budget.daysLeft) : 0n;
  const tone = paceColor(colors, budget.pace);

  async function submitItem() {
    const trimmed = name.trim();
    const amount = Number(limit);
    if (!trimmed || !Number.isFinite(amount) || amount <= 0) {
      notify('Name the category and set a limit');
      return;
    }
    setBusy(true);
    try {
      await items.add.mutateAsync({
        name: trimmed,
        amountPaise: majorToMinor(limit, currency).toString(),
      });
      setSheet(false);
      setName('');
      setLimit('');
      snackbar.show({ message: `${trimmed} added`, tone: 'income' });
    } catch (cause) {
      notify(errorMessage(cause, 'Could not add that category'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      title={budget.name}
      eyebrow={`${budget.period.toLowerCase()} · resets ${new Date(budget.periodEnd).toLocaleDateString(locale, {
        day: 'numeric',
        month: 'short',
      })}`}
      right={<IconButton icon="add" label="Add a category" variant="solid" onPress={() => setSheet(true)} />}
      refreshing={budgets.isRefetching}
      onRefresh={() => void budgets.refetch()}
    >
      <Card padding={space.xl} style={{ gap: space.md, borderColor: budget.pace === 'OVER' ? tone : colors.border }}>
        <View style={styles.head}>
          <Text variant="eyebrow" tone="muted">
            SPENT OF LIMIT
          </Text>
          <Chip label={budget.pace.replace('_', ' ').toLowerCase()} tone={budget.pace === 'OVER' ? 'expense' : 'default'} compact />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
          <Money value={spent} size="display" />
          <Text variant="label" tone="muted" style={{ paddingBottom: 6 }}>
            of {fmt(limitPaise)}
          </Text>
        </View>
        <ProgressBar value={budget.percentUsed / 100} tone={tone} height={10} />
        <View style={styles.statRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="caption" tone="muted">
              Left
            </Text>
            <Money value={remaining < 0n ? 0n : remaining} size="title" color={remaining < 0n ? colors.expense : colors.income} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="caption" tone="muted">
              Per day left
            </Text>
            <Money value={perDay} size="title" />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="caption" tone="muted">
              Days left
            </Text>
            <Text variant="title" tabular>
              {budget.daysLeft}
            </Text>
          </View>
        </View>
        {minor(budget.projectedOverspendPaise) > 0n ? (
          <Text variant="caption" color={colors.warning}>
            At this pace this budget ends {fmt(minor(budget.projectedOverspendPaise))} over.
          </Text>
        ) : null}
      </Card>

      <SectionHeader title="Categories" hint="Limits inside this budget" />
      {items.add.isPending ? null : null}
      {budget.items.length === 0 ? (
        <EmptyState
          icon="grid-outline"
          title="No categories yet"
          body="Add the pots inside this budget so every rupee has a job."
          actionLabel="Add a category"
          onAction={() => setSheet(true)}
        />
      ) : (
        <Card padding={space.lg} style={{ gap: space.md }}>
          {budget.items.map((item) => {
            const itemLimit = minor(item.limitPaise);
            const itemSpent = minor(item.spentPaise);
            return (
              <Pressable
                key={item.id}
                onLongPress={() => {
                  void items.remove
                    .mutateAsync(item.id)
                    .then(() => snackbar.show({ message: `${item.name} removed`, tone: 'default' }))
                    .catch((cause) => notify(errorMessage(cause, 'Could not remove that category')));
                }}
                accessibilityRole="button"
                accessibilityHint="Long press to remove this category"
              
      style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
                <View style={{ gap: space.xs }}>
                  <MeterRow
                    label={item.name}
                    valueLabel={`${fmt(itemSpent)} / ${fmt(itemLimit)}`}
                    value={itemLimit === 0n ? 0 : Math.min(1, Number(itemSpent) / Number(itemLimit))}
                    tone={paceColor(colors, item.pace)}
                  />
                  {item.accountName || item.tag ? (
                    <Text variant="caption" tone="muted">
                      {item.accountName ?? `tag ${item.tag}`}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
          <Text variant="caption" tone="muted">
            Long press a category to remove it.
          </Text>
        </Card>
      )}

      <Button
        label="Delete this budget"
        variant="ghost"
        icon="trash-outline"
        onPress={() => setConfirmDelete(true)}
      />

      <Sheet
        visible={sheet}
        onClose={() => setSheet(false)}
        title="Add a category"
        footer={
          <Button label={busy ? 'Adding…' : 'Add category'} onPress={submitItem} loading={busy} disabled={busy} size="lg" />
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <TextField label="Category" placeholder="Groceries" value={name} onChangeText={setName} autoFocus />
          <TextField
            label="Limit"
            placeholder="0"
            keyboardType="decimal-pad"
            value={limit}
            onChangeText={(text) => setLimit(sanitizeAmountInput(text))}
            amount
            prefix="₹"
          />
        </View>
      </Sheet>

      <Dialog
        visible={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${budget.name}?`}
        message="Categories and their limits go with it. Transactions stay in the ledger."
        actions={[
          { label: 'Keep', onPress: () => setConfirmDelete(false) },
          {
            label: 'Delete',
            variant: 'danger',
            onPress: async () => {
              try {
                await removeBudget.mutateAsync(budget.id);
                snackbar.show({ message: `${budget.name} deleted`, tone: 'default' });
                router.back();
              } catch (cause) {
                notify(errorMessage(cause, 'Could not delete that budget'));
              } finally {
                setConfirmDelete(false);
              }
            },
          },
        ]}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statRow: { flexDirection: 'row', gap: space.md },
});
