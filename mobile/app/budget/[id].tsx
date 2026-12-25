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
  LocalPrivacyScope,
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
import { categoryLabel, defaultCategoryRows, slugify } from '../../src/lib/categories';

export default function BudgetDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors, currency, locale, privacy } = useTheme();
  const symbol = currencySymbol(currency, locale);
  const snackbar = useSnackbar();

  const budgets = useBudgets();
  const accountsQuery = useGetAccounts();
  const txFeed = useTransactionFeed({ limit: 300 });
  const [inspectItem, setInspectItem] = useState<BudgetItemStatus | null>(null);
  const [inspectRevealed, setInspectRevealed] = useState(false);
  const budget = useMemo(() => budgets.data?.find((row) => row.id === id), [budgets.data, id]);
  const otherBudgets = useMemo(() => (budgets.data ?? []).filter((row) => row.id !== id), [budgets.data, id]);
  const activeAccounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);

  const items = useBudgetItems(id ?? '');
  const updateBudget = useUpdateBudget();
  const removeBudget = useDeleteBudget();
  const copyItems = useCopyBudgetItems();

  const [itemSheetOpen, setItemSheetOpen] = useState(false);
  const [itemStep, setItemStep] = useState<'form' | 'pickAccounts' | 'pickCategories'>('form');
  const [trackMode, setTrackMode] = useState<'CATEGORIES' | 'ACCOUNTS'>('CATEGORIES');
  const [editingItem, setEditingItem] = useState<BudgetItemStatus | null>(null);
  const [name, setName] = useState('');
  const [limit, setLimit] = useState('');
  const [percent, setPercent] = useState('');
  const [accountIds, setAccountIds] = useState<number[]>([]);
  const [categoryKeys, setCategoryKeys] = useState<string[]>([]);
  const [tag, setTag] = useState('');
  const [accountSearch, setAccountSearch] = useState('');

  const [editBudgetOpen, setEditBudgetOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPeriod, setEditPeriod] = useState<BudgetPeriod>('MONTHLY');
  const [editRollover, setEditRollover] = useState(false);
  const [editRolloverCap, setEditRolloverCap] = useState('');

  const [copySheetOpen, setCopySheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fmt = (paise: bigint) => formatPaise(paise, { currency, locale, decimals: 0 });

  const filteredAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    const list = q
      ? activeAccounts.filter((a) => a.name.toLowerCase().includes(q) || (a.subType ?? '').toLowerCase().includes(q))
      : activeAccounts;
    return [...list].sort((a, b) => {
      if (a.type === 'EXPENSE' && b.type !== 'EXPENSE') return -1;
      if (a.type !== 'EXPENSE' && b.type === 'EXPENSE') return 1;
      return a.name.localeCompare(b.name);
    });
  }, [activeAccounts, accountSearch]);

  const categoryOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; type: string; count: number; accountNames: string[] }>();
    for (const row of defaultCategoryRows()) {
      if (row.type !== 'EXPENSE') continue;
      map.set(row.key, { key: row.key, label: row.name, type: 'EXPENSE', count: 0, accountNames: [] });
    }
    for (const acc of activeAccounts) {
      const k = acc.subType ? slugify(acc.subType) : '';
      if (!k || k === 'category') continue;
      const existing = map.get(k) ?? { key: k, label: categoryLabel(acc.subType), type: acc.type, count: 0, accountNames: [] };
      existing.count += 1;
      existing.accountNames.push(acc.name);
      map.set(k, existing);
    }
    const q = accountSearch.trim().toLowerCase();
    return [...map.values()]
      .filter((item) => !q || item.label.toLowerCase().includes(q) || item.key.includes(q))
      .sort((a, b) => (a.type === 'EXPENSE' && b.type !== 'EXPENSE' ? -1 : a.type !== 'EXPENSE' && b.type === 'EXPENSE' ? 1 : b.count - a.count || a.label.localeCompare(b.label)));
  }, [activeAccounts, accountSearch]);

  const selectedAccounts = useMemo(
    () => activeAccounts.filter((a) => accountIds.includes(a.id)),
    [activeAccounts, accountIds],
  );

  const toggleItemAccount = (accId: number) => {
    setAccountIds((cur) => (cur.includes(accId) ? cur.filter((x) => x !== accId) : [...cur, accId]));
  };

  const toggleItemCategory = (key: string) => {
    setCategoryKeys((cur) => (cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key]));
  };

  const openAddItem = () => {
    setEditingItem(null);
    setItemStep('form');
    setTrackMode('CATEGORIES');
    setName('');
    setLimit('');
    setPercent('');
    setAccountIds([]);
    setCategoryKeys([]);
    setTag('');
    setAccountSearch('');
    setItemSheetOpen(true);
  };

  const openEditItem = (item: BudgetItemStatus) => {
    setEditingItem(item);
    setItemStep('form');
    const initCats = item.categoryKeys ?? [];
    const initIds = item.accountIds?.length ? item.accountIds : item.accountId ? [item.accountId] : [];
    setTrackMode(initCats.length > 0 ? 'CATEGORIES' : initIds.length > 0 ? 'ACCOUNTS' : 'CATEGORIES');
    setName(item.name);
    const val = minor(item.amountPaise);
    const dec = val > 0n ? minorToDecimal(val, currency) : '';
    setLimit(dec.includes('.') ? dec.replace(/\.?0+$/, '') : dec);
    setPercent(item.percent != null ? String(item.percent) : '');
    setAccountIds(initIds);
    setCategoryKeys(initCats);
    setTag(item.tag ?? '');
    setAccountSearch('');
    setItemSheetOpen(true);
  };

  const openEditBudget = () => {
    if (!budget) return;
    setEditName(budget.name);
    setEditPeriod(budget.period);
    setEditRollover(budget.rollover);
    setEditRolloverCap(budget.rolloverCapPaise ? String(minor(budget.rolloverCapPaise) / 100n) : '');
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
    const fallbackLabel =
      categoryKeys.length > 0
        ? categoryKeys.map((k) => categoryLabel(k)).join(', ')
        : selectedAccounts.length > 0
          ? selectedAccounts.map((a) => a.name).join(', ')
          : '';
    const trimmed = name.trim() || fallbackLabel || (tag.trim() ? `#${tag.trim()}` : '');
    const amountNum = Number(limit);
    const pctNum = Number(percent);
    if (!trimmed) {
      notify('Name the category or select accounts to track');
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
    if (accountIds.length === 0 && categoryKeys.length === 0 && !tag.trim()) {
      notify('Link at least one category, account, or #tag so spending is tracked');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        name: trimmed,
        accountIds,
        categoryKeys,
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
        type: editRollover ? 'ENVELOPE' : 'FIXED',
        rollover: editRollover,
        rolloverCapPaise: editRollover && editRolloverCap.trim() ? majorToMinor(editRolloverCap, currency).toString() : null,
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
          <IconButton icon="add" label="Add a category" variant="solid" onPress={openAddItem} />
          <IconButton icon="ellipsis-vertical" label="More budget actions" onPress={() => setMoreOpen(true)} />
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
                      <Text variant="caption" tone="muted" numberOfLines={2}>
                        {(() => {
                          const cats = item.categoryNames ?? [];
                          const accs = item.accountNames?.length ? item.accountNames : item.accountName ? [item.accountName] : [];
                          const parts = [...cats, ...accs, ...(item.tag ? [`#${item.tag}`] : [])];
                          return parts.length > 0 ? `Tracks ${parts.join(', ')}` : 'No category, account, or tag linked yet';
                        })()}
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
        const trackedIdSet = new Set<number>([
          ...(inspectItem.accountIds ?? []),
          ...(inspectItem.accountId ? [inspectItem.accountId] : []),
        ]);
        const catKeySet = new Set(inspectItem.categoryKeys ?? []);
        if (catKeySet.size > 0) {
          for (const acc of activeAccounts) {
            const k = acc.subType ? slugify(acc.subType) : '';
            if (k && catKeySet.has(k)) trackedIdSet.add(acc.id);
          }
        }
        const matchingTx = (txFeed.data ?? [])
          .filter((tx) => {
            const t = new Date(tx.date).getTime();
            if (Number.isNaN(t) || t < pStart || t > pEnd) return false;
            if (trackedIdSet.size > 0 && tx.splits.some((s) => trackedIdSet.has(s.accountId))) return true;
            if (inspectItem.tag && (tx.tags ?? []).some((tg) => tg.toLowerCase() === inspectItem.tag!.toLowerCase())) return true;
            return false;
          })
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        return (
          <Sheet
            visible
            onClose={() => {
              setInspectRevealed(false);
              setInspectItem(null);
            }}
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
                      setInspectRevealed(false);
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
                    setInspectRevealed(false);
                    setInspectItem(null);
                    openEditItem(target);
                  }}
                />
              </View>
            }
          >
            <View style={{ gap: space.md }}>
              {privacy ? (
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                  <Chip
                    label={inspectRevealed ? 'Hide balances' : 'Tap to reveal'}
                    icon={inspectRevealed ? 'eye-off-outline' : 'eye-outline'}
                    compact
                    selected={inspectRevealed}
                    onPress={() => setInspectRevealed((v) => !v)}
                  />
                </View>
              ) : null}
              <LocalPrivacyScope revealed={inspectRevealed}>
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
              </LocalPrivacyScope>
            </View>
          </Sheet>
        );
      })()}

      <Sheet
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        title={budget.name}
        description="Budget settings and actions"
      >
        <View style={{ gap: space.sm, paddingBottom: space.xl }}>
          <Card padding={0}>
            <ListItem
              title="Edit budget settings"
              subtitle="Name, period and rollover"
              icon="settings-outline"
              divider={otherBudgets.length > 0}
              chevron
              onPress={() => {
                setMoreOpen(false);
                openEditBudget();
              }}
            />
            {otherBudgets.length > 0 ? (
              <ListItem
                title="Copy categories from another budget"
                icon="copy-outline"
                chevron
                onPress={() => {
                  setMoreOpen(false);
                  setCopySheetOpen(true);
                }}
              />
            ) : null}
          </Card>
          <Divider />
          <Button
            label="Delete this budget"
            variant="ghost"
            icon="trash-outline"
            accent={colors.expense}
            fullWidth
            onPress={() => {
              setMoreOpen(false);
              setConfirmDelete(true);
            }}
          />
        </View>
      </Sheet>

      {/* Add / Edit Category Item Sheet */}
      <Sheet
        visible={itemSheetOpen}
        onClose={() => {
          if (itemStep !== 'form') {
            setItemStep('form');
            return;
          }
          setItemSheetOpen(false);
        }}
        height={itemStep !== 'form' ? '82%' : undefined}
        scroll={itemStep === 'form'}
        title={
          itemStep === 'pickAccounts'
            ? 'Accounts to track'
            : itemStep === 'pickCategories'
              ? 'Categories to track'
              : editingItem
                ? `Edit ${editingItem.name}`
                : 'Add a bucket'
        }
        footer={
          itemStep !== 'form' ? (
            <Button label="Done" onPress={() => setItemStep('form')} size="lg" />
          ) : (
            <View style={{ gap: space.sm }}>
              <Button
                label={busy ? 'Saving…' : editingItem ? 'Save changes' : 'Add bucket'}
                onPress={submitItem}
                loading={busy}
                disabled={busy}
                size="lg"
              />
              {editingItem ? (
                <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.xs }}>
                  <Button
                    label="Remove bucket"
                    variant="ghost"
                    icon="trash-outline"
                    accent={colors.expense}
                    fullWidth
                    onPress={() => {
                      void items.remove
                        .mutateAsync(editingItem.id)
                        .then(() => {
                          setItemSheetOpen(false);
                          snackbar.show({ message: `${editingItem.name} removed`, tone: 'default' });
                        })
                        .catch((cause) => notify(errorMessage(cause, 'Could not remove that bucket')));
                    }}
                  />
                </View>
              ) : null}
            </View>
          )
        }
      >
        {itemStep === 'pickCategories' ? (
          <View style={{ flex: 1, minHeight: 0, gap: space.sm }}>
            <TextField
              placeholder="Search categories…"
              value={accountSearch}
              onChangeText={setAccountSearch}
              icon="search-outline"
              autoCorrect={false}
            />
            <ScrollView style={{ flex: 1, minHeight: 0 }} keyboardShouldPersistTaps="always" removeClippedSubviews={false}>
              <Card padding={0}>
                {categoryOptions.map((cat, idx) => {
                  const picked = categoryKeys.includes(cat.key);
                  return (
                    <ListItem
                      key={cat.key}
                      title={cat.label}
                      subtitle={cat.count === 0 ? '0 accounts yet (dynamic)' : `${cat.count} account${cat.count === 1 ? '' : 's'} · ${cat.accountNames.slice(0, 2).join(', ')}`}
                      icon={picked ? 'checkmark-circle' : 'sparkles-outline'}
                      iconTone={picked ? colors.primary : colors.mutedForeground}
                      divider={idx < categoryOptions.length - 1}
                      onPress={() => toggleItemCategory(cat.key)}
                    />
                  );
                })}
              </Card>
            </ScrollView>
          </View>
        ) : itemStep === 'pickAccounts' ? (
          <View style={{ flex: 1, minHeight: 0, gap: space.sm }}>
            <TextField
              placeholder="Search accounts…"
              value={accountSearch}
              onChangeText={setAccountSearch}
              icon="search-outline"
              autoCorrect={false}
            />
            <ScrollView style={{ flex: 1, minHeight: 0 }} keyboardShouldPersistTaps="always" removeClippedSubviews={false}>
              <Card padding={0}>
                {filteredAccounts.map((acc, idx) => {
                  const picked = accountIds.includes(acc.id);
                  return (
                    <ListItem
                      key={acc.id}
                      title={acc.name}
                      subtitle={`${acc.type.toLowerCase()} · ${acc.subType ?? 'Other'}`}
                      icon={picked ? 'checkmark-circle' : 'pricetag-outline'}
                      iconTone={picked ? colors.primary : colors.expense}
                      divider={idx < filteredAccounts.length - 1}
                      onPress={() => toggleItemAccount(acc.id)}
                    />
                  );
                })}
              </Card>
            </ScrollView>
          </View>
        ) : (
          <View style={{ gap: space.md, paddingBottom: space.xl }}>
            <View style={{ gap: space.xs }}>
              <Text variant="eyebrow" tone="muted">
                TRACKING MODE
              </Text>
              <SegmentedControl<'CATEGORIES' | 'ACCOUNTS'>
                dense
                value={trackMode}
                onChange={setTrackMode}
                options={[
                  { value: 'CATEGORIES', label: 'Categories (dynamic)' },
                  { value: 'ACCOUNTS', label: 'Specific accounts' },
                ]}
              />
            </View>

            <View style={{ gap: space.xs }}>
              <Text variant="eyebrow" tone="muted">
                {trackMode === 'CATEGORIES' ? 'CATEGORIES TO TRACK' : 'ACCOUNTS TO TRACK'}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  Keyboard.dismiss();
                  setAccountSearch('');
                  setItemStep(trackMode === 'CATEGORIES' ? 'pickCategories' : 'pickAccounts');
                }}
                style={({ pressed }) => [
                  styles.accountBtn,
                  { borderColor: colors.border, backgroundColor: colors.surfaceStrong, opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Ionicons
                  name={trackMode === 'CATEGORIES' ? 'sparkles-outline' : 'pricetag-outline'}
                  size={16}
                  color={
                    (trackMode === 'CATEGORIES' ? categoryKeys.length : selectedAccounts.length) > 0
                      ? colors.primary
                      : colors.mutedForeground
                  }
                />
                <Text
                  variant="label"
                  color={
                    (trackMode === 'CATEGORIES' ? categoryKeys.length : selectedAccounts.length) > 0
                      ? colors.foreground
                      : colors.mutedForeground
                  }
                  style={{ flex: 1 }}
                  numberOfLines={1}
                >
                  {trackMode === 'CATEGORIES'
                    ? categoryKeys.length > 0
                      ? categoryKeys.map((k) => categoryLabel(k)).join(', ')
                      : 'Select one or more categories…'
                    : selectedAccounts.length > 0
                      ? selectedAccounts.map((a) => a.name).join(', ')
                      : 'Select one or more accounts…'}
                </Text>
                <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} />
              </Pressable>
            </View>

            <TextField label="Bucket name" placeholder="Groceries" value={name} onChangeText={setName} />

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
              accessibilityLabel="Carry over unused balance"
              value={editRollover}
              onValueChange={setEditRollover}
              trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
              thumbColor={colors.onPrimary}
            />
          </View>
          {editRollover ? (
            <TextField
              label="Rollover cap (optional)"
              placeholder="No cap"
              keyboardType="decimal-pad"
              value={editRolloverCap}
              onChangeText={(text) => setEditRolloverCap(sanitizeAmountInput(text))}
              amount
              prefix={symbol}
            />
          ) : null}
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
