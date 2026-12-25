import React, { useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Switch, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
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
  Sheet,
  SkeletonList,
  Text,
  TextField,
  paceColor,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { radius, space } from '../../src/design-system/tokens';
import {
  type BudgetItemStatus,
  type BudgetPeriod,
  useBudgetItems,
  useBudgets,
  useCopyBudgetItems,
  useDeleteBudget,
  useUpdateBudget,
} from '../../src/hooks/useBudgets';
import { transactionAmount, transactionKind, useGetAccounts, useTransactionFeed } from '../../src/hooks/useQueries';
import { relativeDay } from '../../src/lib/format';
import { SourceBadge } from '../../src/components/SourceBadge';
import { selectionHaptic } from '../../src/lib/haptics';
import { currencySymbol, formatPaise, majorToMinor, minor, minorToDecimal, sanitizeAmountInput } from '../../src/lib/money';
import { errorMessage, notify } from '../../src/lib/notify';

export default function BudgetDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors, currency, locale } = useTheme();
  const symbol = currencySymbol(currency, locale);
  const snackbar = useSnackbar();

  const budgets = useBudgets();
  const accountsQuery = useGetAccounts();
  const txFeed = useTransactionFeed({ limit: 300 });
  const [inspectItem, setInspectItem] = useState<BudgetItemStatus | null>(null);
  const budget = useMemo(() => budgets.data?.find((row) => row.id === id), [budgets.data, id]);
  const otherBudgets = useMemo(() => (budgets.data ?? []).filter((row) => row.id !== id), [budgets.data, id]);
  const expenseAccounts = useMemo(
    () => (accountsQuery.data ?? []).filter((a) => a.type === 'EXPENSE'),
    [accountsQuery.data],
  );

  const items = useBudgetItems(id ?? '');
  const updateBudget = useUpdateBudget();
  const removeBudget = useDeleteBudget();
  const copyItems = useCopyBudgetItems();

  const [itemSheetOpen, setItemSheetOpen] = useState(false);
  const [itemStep, setItemStep] = useState<'form' | 'pickAccount'>('form');
  const [editingItem, setEditingItem] = useState<BudgetItemStatus | null>(null);
  const [name, setName] = useState('');
  const [limit, setLimit] = useState('');
  const [percent, setPercent] = useState('');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [tag, setTag] = useState('');
  const [accountSearch, setAccountSearch] = useState('');

  const [editBudgetOpen, setEditBudgetOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPeriod, setEditPeriod] = useState<BudgetPeriod>('MONTHLY');
  const [editRollover, setEditRollover] = useState(false);

  const [copySheetOpen, setCopySheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fmt = (paise: bigint) => formatPaise(paise, { currency, locale, decimals: 0 });

  const filteredExpenseAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    return q
      ? expenseAccounts.filter((a) => a.name.toLowerCase().includes(q) || (a.subType ?? '').toLowerCase().includes(q))
      : expenseAccounts;
  }, [expenseAccounts, accountSearch]);

  const selectedAccount = useMemo(
    () => expenseAccounts.find((a) => a.id === accountId) ?? null,
    [expenseAccounts, accountId],
  );

  const openAddItem = () => {
    setEditingItem(null);
    setItemStep('form');
    setName('');
    setLimit('');
    setPercent('');
    setAccountId(null);
    setTag('');
    setAccountSearch('');
    setItemSheetOpen(true);
  };

  const openEditItem = (item: BudgetItemStatus) => {
    setEditingItem(item);
    setItemStep('form');
    setName(item.name);
    const val = minor(item.amountPaise);
    const dec = val > 0n ? minorToDecimal(val, currency) : '';
    setLimit(dec.includes('.') ? dec.replace(/\.?0+$/, '') : dec);
    setPercent(item.percent != null ? String(item.percent) : '');
    setAccountId(item.accountId ?? null);
    setTag(item.tag ?? '');
    setAccountSearch('');
    setItemSheetOpen(true);
  };

  const openEditBudget = () => {
    if (!budget) return;
    setEditName(budget.name);
    setEditPeriod(budget.period);
    setEditRollover(budget.rollover);
    setEditBudgetOpen(true);
  };

  if (budgets.isLoading) {
    return (
      <Screen title="Budget">
        <SkeletonList rows={4} />
      </Screen>
    );
  }

  if (budgets.isError) {
    return (
      <Screen title="Budget">
        <ErrorState message="Could not load budget details." onRetry={() => void budgets.refetch()} />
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
  const usesPercent = budget.type === 'PERCENT_INCOME';

  async function submitItem() {
    Keyboard.dismiss();
    const trimmed = name.trim() || selectedAccount?.name || '';
    const amountNum = Number(limit);
    const pctNum = Number(percent);
    if (!trimmed) {
      notify('Name the category');
      return;
    }
    if (usesPercent) {
      if (!Number.isFinite(pctNum) || pctNum <= 0 || pctNum > 100) {
        notify('Enter a percentage between 1 and 100');
        return;
      }
    } else if (!Number.isFinite(amountNum) || amountNum <= 0) {
      notify('Set a limit above zero');
      return;
    }
    if (accountId === null && !tag.trim()) {
      notify('Link an expense category or tag so spending is tracked');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        name: trimmed,
        accountId,
        tag: tag.trim() || null,
        amountPaise: usesPercent ? '0' : majorToMinor(limit, currency).toString(),
        percent: usesPercent ? pctNum : null,
      };
      if (editingItem) {
        await items.update.mutateAsync({ itemId: editingItem.id, ...payload });
        snackbar.show({ message: `${trimmed} updated`, tone: 'income' });
      } else {
        await items.add.mutateAsync(payload);
        snackbar.show({ message: `${trimmed} added`, tone: 'income' });
      }
      setItemSheetOpen(false);
    } catch (cause) {
      notify(errorMessage(cause, 'Could not save that category'));
    } finally {
      setBusy(false);
    }
  }

  async function saveBudgetMeta() {
    if (!budget) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      notify('Budget name is required');
      return;
    }
    try {
      await updateBudget.mutateAsync({
        id: budget.id,
        name: trimmed,
        period: editPeriod,
        rollover: editRollover,
      });
      setEditBudgetOpen(false);
      snackbar.show({ message: 'Budget settings updated', tone: 'income' });
    } catch (cause) {
      notify(errorMessage(cause, 'Could not update budget'));
    }
  }

  return (
    <Screen
      title={budget.name}
      eyebrow={`${budget.period.toLowerCase()} · resets ${new Date(budget.periodEnd).toLocaleDateString(locale, {
        day: 'numeric',
        month: 'short',
      })}`}
      right={
        <>
          <IconButton icon="settings-outline" label="Edit budget settings" onPress={openEditBudget} />
          <IconButton icon="add" label="Add a category" variant="solid" onPress={openAddItem} />
        </>
      }
      refreshing={budgets.isRefetching}
      onRefresh={() => void budgets.refetch()}
    >
      <Card
        entering
        padding={space.xl}
        accent={budget.pace === 'OVER' ? tone : undefined}
        style={{ gap: space.lg }}
      >
        <View style={styles.head}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
            <Text variant="eyebrow" tone="muted">
              SPENT OF LIMIT
            </Text>
            <InfoButton topic="budgetPlans" size="xs" />
          </View>
          <Chip
            label={budget.pace.replace('_', ' ').toLowerCase()}
            tone={budget.pace === 'OVER' ? colors.expense : colors.primary}
            compact
          />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
          <Money value={spent} size="display" />
          <Text variant="label" tone="muted" style={{ paddingBottom: 6 }}>
            of {fmt(limitPaise)}
          </Text>
        </View>
        <ProgressBar value={budget.percentUsed / 100} tone={tone} height={10} />
        <View style={styles.statRow}>
          <View style={[styles.statTile, { backgroundColor: colors.surface }]}>
            <Text variant="caption" tone="muted">
              Left
            </Text>
            <Money value={remaining < 0n ? 0n : remaining} size="title" color={remaining < 0n ? colors.expense : colors.income} />
          </View>
          <View style={[styles.statTile, { backgroundColor: colors.surface }]}>
            <Text variant="caption" tone="muted">
              Per day
            </Text>
            <Money value={perDay} size="title" />
          </View>
          <View style={[styles.statTile, { backgroundColor: colors.surface }]}>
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

      <SectionHeader
        title="Categories"
        icon="layers-outline"
        iconTone={colors.primary}
        hint="Tap any category for transactions & insights"
        action={
          otherBudgets.length > 0 ? (
            <Chip label="Copy from…" compact icon="copy-outline" onPress={() => setCopySheetOpen(true)} />
          ) : undefined
        }
      />

      {budget.items.length === 0 ? (
        <EmptyState
          icon="grid-outline"
          title="No categories yet"
          body="Link expense accounts or tags so spending tracks automatically."
          actionLabel="Add a category"
          onAction={openAddItem}
        />
      ) : (
        <Card entering padding={space.lg} style={{ gap: space.md + 2 }}>
          {budget.items.map((item, idx) => {
            const itemLimit = minor(item.limitPaise);
            const itemSpent = minor(item.spentPaise);
            return (
              <React.Fragment key={item.id}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <Pressable
                    onPress={() => {
                      void selectionHaptic();
                      setInspectItem(item);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Inspect ${item.name} transactions`}
                    style={({ pressed }) => [{ flex: 1, minWidth: 0, opacity: pressed ? 0.68 : 1 }]}
                  >
                    <View style={{ gap: space.xs }}>
                      <MeterRow
                        label={item.name}
                        valueLabel={`${fmt(itemSpent)} / ${fmt(itemLimit)}`}
                        value={itemLimit === 0n ? 0 : Math.min(1, Number(itemSpent) / Number(itemLimit))}
                        tone={paceColor(colors, item.pace)}
                      />
                      <Text variant="caption" tone="muted">
                        {item.accountName
                          ? `Tracks ${item.accountName}`
                          : item.tag
                            ? `Tracks #${item.tag}`
                            : 'No category or tag linked yet - tap to link'}
                      </Text>
                    </View>
                  </Pressable>
                  <IconButton
                    icon="create-outline"
                    label={`Edit ${item.name}`}
                    variant="ghost"
                    size={34}
                    onPress={() => openEditItem(item)}
                  />
                </View>
                {idx < budget.items.length - 1 ? <Divider /> : null}
              </React.Fragment>
            );
          })}
        </Card>
      )}

      {/* Envelope Item Insights & Transactions Sheet */}
      {(() => {
        if (!inspectItem) return null;
        const itemLimit = minor(inspectItem.limitPaise);
        const itemSpent = minor(inspectItem.spentPaise);
        const itemRem = itemLimit - itemSpent;
        const itemPct = itemLimit > 0n ? Math.min(1, Number(itemSpent) / Number(itemLimit)) : 0;
        const itemTone = paceColor(colors, inspectItem.pace);
        const pStart = new Date(budget.periodStart).getTime();
        const pEnd = new Date(budget.periodEnd).getTime();
        const matchingTx = (txFeed.data ?? [])
          .filter((tx) => {
            const t = new Date(tx.date).getTime();
            if (Number.isNaN(t) || t < pStart || t > pEnd) return false;
            if (inspectItem.accountId && tx.splits.some((s) => s.accountId === inspectItem.accountId)) return true;
            if (inspectItem.tag && (tx.tags ?? []).some((tg) => tg.toLowerCase() === inspectItem.tag!.toLowerCase())) return true;
            return false;
          })
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        return (
          <Sheet
            visible
            onClose={() => setInspectItem(null)}
            title={inspectItem.name}
            description={`${matchingTx.length} ${matchingTx.length === 1 ? 'entry' : 'entries'} this period`}
            height="80%"
            footer={
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                {inspectItem.accountId ? (
                  <Button
                    label="Open ledger"
                    variant="outline"
                    icon="book-outline"
                    style={{ flex: 1 }}
                    onPress={() => {
                      const targetId = inspectItem.accountId!;
                      setInspectItem(null);
                      router.push(`/ledger/${targetId}`);
                    }}
                  />
                ) : null}
                <Button
                  label="Edit limit"
                  icon="create-outline"
                  style={{ flex: 1 }}
                  onPress={() => {
                    const target = inspectItem;
                    setInspectItem(null);
                    openEditItem(target);
                  }}
                />
              </View>
            }
          >
            <View style={{ gap: space.md }}>
              <Card padding={space.lg} style={{ gap: space.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
                  <Money value={itemSpent} size="h1" />
                  <Text variant="label" tone="muted" style={{ paddingBottom: 3 }}>
                    of {fmt(itemLimit)}
                  </Text>
                </View>
                <ProgressBar value={itemPct} tone={itemTone} height={10} />
                <Text variant="caption" color={itemRem < 0n ? colors.expense : colors.income}>
                  {itemRem < 0n ? `${fmt(-itemRem)} over limit` : `${fmt(itemRem)} left · ${budget.daysLeft}d remaining`}
                </Text>
              </Card>
              {matchingTx.length === 0 ? (
                <EmptyState compact icon="receipt-outline" title="No entries yet" body="Spending matching this category will show up here." />
              ) : (
                <Card padding={0}>
                  {matchingTx.map((tx, i) => {
                    const k = transactionKind(tx);
                    const amt = transactionAmount(tx);
                    return (
                      <ListItem
                        key={tx.id}
                        title={tx.description || inspectItem.name}
                        subtitle={relativeDay(tx.date, locale)}
                        icon={k === 'INCOME' ? 'arrow-down' : 'arrow-up'}
                        iconTone={k === 'INCOME' ? colors.income : colors.expense}
                        divider={i < matchingTx.length - 1}
                        chevron
                        trailing={
                          <View style={{ alignItems: 'flex-end', gap: 3 }}>
                            <Money value={k === 'EXPENSE' ? -amt : amt} signed size="body" tone={k === 'INCOME' ? 'income' : 'expense'} />
                            <SourceBadge source={tx.source} />
                          </View>
                        }
                        onPress={() => {
                          setInspectItem(null);
                          router.push(`/edit-transaction/${tx.id}`);
                        }}
                      />
                    );
                  })}
                </Card>
              )}
            </View>
          </Sheet>
        );
      })()}

      <Button
        label="Delete this budget"
        variant="ghost"
        icon="trash-outline"
        onPress={() => setConfirmDelete(true)}
      />

      {/* Add / Edit Category Item Sheet */}
      <Sheet
        visible={itemSheetOpen}
        onClose={() => {
          if (itemStep === 'pickAccount') {
            setItemStep('form');
            return;
          }
          setItemSheetOpen(false);
        }}
        height={itemStep === 'pickAccount' ? '80%' : undefined}
        scroll={itemStep === 'form'}
        title={
          itemStep === 'pickAccount'
            ? 'Expense account'
            : editingItem
              ? `Edit ${editingItem.name}`
              : 'Add a category'
        }
        footer={
          itemStep === 'form' ? (
            <View style={{ gap: space.sm }}>
              <Button
                label={busy ? 'Saving…' : editingItem ? 'Save category' : 'Add category'}
                onPress={submitItem}
                loading={busy}
                disabled={busy}
                size="lg"
              />
              {editingItem ? (
                <Button
                  label="Remove category"
                  variant="ghost"
                  icon="trash-outline"
                  onPress={() => {
                    void items.remove
                      .mutateAsync(editingItem.id)
                      .then(() => {
                        setItemSheetOpen(false);
                        snackbar.show({ message: `${editingItem.name} removed`, tone: 'default' });
                      })
                      .catch((cause) => notify(errorMessage(cause, 'Could not remove that category')));
                  }}
                />
              ) : null}
            </View>
          ) : undefined
        }
      >
        {itemStep === 'pickAccount' ? (
          <View style={{ flex: 1, minHeight: 0, gap: space.sm }}>
            <TextField
              placeholder="Search expense accounts…"
              value={accountSearch}
              onChangeText={setAccountSearch}
              icon="search-outline"
              autoCorrect={false}
            />
            <ScrollView
              style={{ flex: 1, minHeight: 0 }}
              keyboardShouldPersistTaps="always"
              removeClippedSubviews={false}
            >
              <Card padding={0}>
                <ListItem
                  title="None (track by tag only)"
                  icon={accountId === null ? 'checkmark-circle' : 'ellipse-outline'}
                  iconTone={accountId === null ? colors.primary : colors.mutedForeground}
                  divider={filteredExpenseAccounts.length > 0}
                  onPress={() => {
                    setAccountId(null);
                    setItemStep('form');
                  }}
                />
                {filteredExpenseAccounts.map((acc, idx) => (
                  <ListItem
                    key={acc.id}
                    title={acc.name}
                    subtitle={acc.subType ?? 'Expense'}
                    icon={accountId === acc.id ? 'checkmark-circle' : 'pricetag-outline'}
                    iconTone={accountId === acc.id ? colors.primary : colors.expense}
                    divider={idx < filteredExpenseAccounts.length - 1}
                    onPress={() => {
                      setAccountId(acc.id);
                      if (!name.trim()) setName(acc.name);
                      setItemStep('form');
                    }}
                  />
                ))}
              </Card>
            </ScrollView>
          </View>
        ) : (
          <View style={{ gap: space.md, paddingBottom: space.xl }}>
            <View style={{ gap: space.xs }}>
              <Text variant="eyebrow" tone="muted">
                EXPENSE ACCOUNT TO TRACK
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  Keyboard.dismiss();
                  setAccountSearch('');
                  setItemStep('pickAccount');
                }}
                style={({ pressed }) => [
                  styles.accountBtn,
                  { borderColor: colors.border, backgroundColor: colors.surfaceStrong, opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Ionicons
                  name="pricetag-outline"
                  size={16}
                  color={selectedAccount ? colors.expense : colors.mutedForeground}
                />
                <Text variant="label" color={selectedAccount ? colors.foreground : colors.mutedForeground} style={{ flex: 1 }}>
                  {selectedAccount ? selectedAccount.name : 'Choose expense account…'}
                </Text>
                <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} />
              </Pressable>
            </View>

            <TextField label="Category name" placeholder="Groceries" value={name} onChangeText={setName} />

            {usesPercent ? (
              <TextField
                label="Share of monthly income"
                placeholder="20"
                suffix="%"
                keyboardType="decimal-pad"
                value={percent}
                onChangeText={(t) => setPercent(sanitizeAmountInput(t))}
              />
            ) : (
              <TextField
                label="Limit"
                placeholder="0"
                keyboardType="decimal-pad"
                value={limit}
                onChangeText={(text) => setLimit(sanitizeAmountInput(text))}
                amount
                prefix={symbol}
              />
            )}

            <TextField
              label="Tag filter (optional)"
              placeholder="e.g. groceries"
              value={tag}
              onChangeText={(t) => setTag(t.replace(/^#/, ''))}
            />
          </View>
        )}
      </Sheet>

      {/* Edit Budget Metadata Sheet */}
      <Sheet
        visible={editBudgetOpen}
        onClose={() => setEditBudgetOpen(false)}
        title="Budget settings"
        footer={
          <Button
            label={updateBudget.isPending ? 'Saving…' : 'Save settings'}
            loading={updateBudget.isPending}
            disabled={updateBudget.isPending}
            onPress={() => void saveBudgetMeta()}
            size="lg"
          />
        }
      >
        <View style={{ gap: space.md, paddingBottom: space.xl }}>
          <TextField label="Budget name" value={editName} onChangeText={setEditName} />
          <View style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              PERIOD
            </Text>
            <SegmentedControl<BudgetPeriod>
              dense
              value={editPeriod}
              onChange={setEditPeriod}
              options={[
                { value: 'WEEKLY', label: 'Weekly' },
                { value: 'MONTHLY', label: 'Monthly' },
                { value: 'QUARTERLY', label: 'Quarterly' },
                { value: 'YEARLY', label: 'Yearly' },
              ]}
            />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text variant="label">Carry over unused balance</Text>
            <Switch
              value={editRollover}
              onValueChange={setEditRollover}
              trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
              thumbColor={colors.onPrimary}
            />
          </View>
        </View>
      </Sheet>

      {/* Copy Categories from Another Budget Sheet */}
      <Sheet visible={copySheetOpen} onClose={() => setCopySheetOpen(false)} title="Copy categories from">
        <Card padding={0}>
          {otherBudgets.map((source, idx) => (
            <ListItem
              key={source.id}
              title={source.name}
              subtitle={`${source.items.length} categories`}
              icon="copy-outline"
              divider={idx < otherBudgets.length - 1}
              chevron
              onPress={() => {
                void copyItems
                  .mutateAsync({ targetId: budget.id, fromBudgetId: source.id })
                  .then(() => {
                    setCopySheetOpen(false);
                    snackbar.show({ message: `Copied categories from ${source.name}`, tone: 'income' });
                  })
                  .catch((cause) => notify(errorMessage(cause, 'Could not copy categories')));
              }}
            />
          ))}
        </Card>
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
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: space.xs },
  statTile: {
    flex: 1,
    minWidth: 92,
    borderRadius: radius.md,
    paddingVertical: space.sm + 2,
    paddingHorizontal: space.md,
    gap: space.xxs,
  },
  accountBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 46,
    borderRadius: radius.sm,
    borderWidth: 1,
    paddingHorizontal: space.md,
  },
});
