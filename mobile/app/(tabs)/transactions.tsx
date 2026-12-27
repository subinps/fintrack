import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import {
  AppBarAction,
  Button,
  CalendarSheet,
  Card,
  Chip,
  ChipRow,
  EmptyState,
  ErrorState,
  Fab,
  GroupedItem,
  InfoButton,
  MultiSelectField,
  Screen,
  SegmentedControl,
  SelectField,
  Sheet,
  SkeletonList,
  SwipeableRow,
  Text,
  TextField,
  effectiveFontScale,
  groupPosition,
  lockParentSwipe,
  parseLocalIsoDate,
  useSnackbar,
  useTheme,
  type GroupPosition,
  type SelectOption,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { useSuppressFloatingActions } from '../../src/components/FloatingAiButton';
import { useNativeBackHandler } from '../../src/lib/navigationBack';
import { useTabNavigation } from '../../src/lib/tabNavigation';
import {
  type Transaction,
  transactionAmount,
  transactionKind,
  useDeleteTransaction,
  useGetAccounts,
  useRestoreTransaction,
  useTransactionDrafts,
  useTransactionFeed,
  useTransactionSources,
  useTransactionTags,
} from '../../src/hooks/useQueries';
import { cashFlow, isFutureDate, monthBounds } from '../../src/lib/finance';
import { currencySymbol, formatPaise, majorToMinor, sanitizeAmountInput } from '../../src/lib/money';
import { relativeDay } from '../../src/lib/format';
import { errorMessage, notifyError } from '../../src/lib/notify';
import { ImpactFeedbackStyle, impactHaptic } from '../../src/lib/haptics';
import { iconForAccount } from '../../src/components/AccountPickerSheet';
import { SourceBadge } from '../../src/components/SourceBadge';
import { TRANSACTION_SOURCES } from '../../src/lib/transactionSources';
import { DraftsInboxView } from '../../src/features/transaction/DraftsInboxView';
import { useDraftAccountProposals } from '../../src/features/automation/useAccountProposals';

type ActivityView = 'LEDGER' | 'DRAFTS';
type EntryTypeFilter = 'EXPENSE' | 'INCOME';
type Period = 'MONTH' | 'DAYS30' | 'DAYS90' | 'ALL' | 'CUSTOM';

type Row =
  | { type: 'header'; key: string; label: string; count: number; total: bigint }
  | { type: 'tx'; key: string; transaction: Transaction; position: GroupPosition };

const TYPE_OPTIONS: SelectOption<EntryTypeFilter>[] = [
  { value: 'EXPENSE', label: 'Expense', subtitle: 'Spending, bills & purchases', icon: 'arrow-up-circle-outline' },
  { value: 'INCOME', label: 'Income', subtitle: 'Salary, refunds & earnings', icon: 'arrow-down-circle-outline' },
];

const PERIOD_OPTIONS: SelectOption<Period>[] = [
  { value: 'MONTH', label: 'This month', icon: 'calendar-outline' },
  { value: 'DAYS30', label: 'Last 30 days', icon: 'time-outline' },
  { value: 'DAYS90', label: 'Last 90 days', icon: 'layers-outline' },
  { value: 'ALL', label: 'All time', icon: 'infinite-outline' },
  { value: 'CUSTOM', label: 'Custom date range', icon: 'calendar-number-outline' },
];

function shortIso(iso: string, locale: string) {
  return parseLocalIsoDate(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}

function ActivityScreenContent() {
  const router = useRouter();
  const params = useLocalSearchParams<{ view?: string }>();
  const { colors, dark, shadow, currency, locale, screenWidth, textScale } = useTheme();
  const { swipeNextTab, swipePrevTab } = useTabNavigation('transactions');
  const { height: windowHeight } = useWindowDimensions();
  const compact = screenWidth < 360;
  const largeFont = effectiveFontScale(textScale) >= 1.5;
  const symbol = currencySymbol(currency, locale);
  const snackbar = useSnackbar();

  const [view, setView] = useState<ActivityView>(
    params.view?.toLowerCase() === 'drafts' ? 'DRAFTS' : 'LEDGER',
  );
  useEffect(() => {
    if (params.view?.toLowerCase() === 'drafts') {
      setView('DRAFTS');
    }
  }, [params.view]);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedTypes, setSelectedTypes] = useState<EntryTypeFilter[]>([]);
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [period, setPeriod] = useState<Period>('MONTH');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [calendarTarget, setCalendarTarget] = useState<'from' | 'to' | null>(null);

  const accounts = useGetAccounts();
  const tagsQuery = useTransactionTags();
  const sourcesQuery = useTransactionSources();
  const draftsQuery = useTransactionDrafts();
  useSuppressFloatingActions(searchOpen);
  useNativeBackHandler(searchOpen, () => {
    setSearch('');
    setSearchOpen(false);
    return true;
  });
  const { count: accountProposalCount } = useDraftAccountProposals();

  const accountFilterIds = useMemo(
    () => selectedAccountIds.map(Number).filter((id) => Number.isFinite(id) && id > 0),
    [selectedAccountIds],
  );

  const accountOptions = useMemo<SelectOption[]>(
    () =>
      (accounts.data ?? []).map((acc) => ({
        value: String(acc.id),
        label: acc.name,
        subtitle: acc.subType ?? acc.type,
        icon: iconForAccount(acc),
        tone:
          acc.type === 'EXPENSE'
            ? colors.expense
            : acc.type === 'INCOME'
              ? colors.income
              : colors.primary,
      })),
    [accounts.data, colors.expense, colors.income, colors.primary],
  );

  const tagOptions = useMemo<SelectOption[]>(
    () =>
      (tagsQuery.data ?? []).map((t) => ({
        value: t.name,
        label: `#${t.name}`,
        subtitle: `${t.count} ${t.count === 1 ? 'entry' : 'entries'}`,
        icon: 'pricetag-outline',
      })),
    [tagsQuery.data],
  );

  const sourceOptions = useMemo<SelectOption[]>(() => {
    const countMap = new Map<string, { label: string; count: number }>();
    for (const [key, meta] of Object.entries(TRANSACTION_SOURCES)) {
      countMap.set(key, { label: meta.label, count: 0 });
    }
    for (const s of sourcesQuery.data ?? []) {
      countMap.set(s.source, { label: s.label, count: s.count });
    }
    return [...countMap.entries()]
      .sort((a, b) => b[1].count - a[1].count || a[1].label.localeCompare(b[1].label))
      .map(([source, info]) => ({
        value: source,
        label: info.label,
        subtitle: `${info.count} ${info.count === 1 ? 'entry' : 'entries'}`,
        icon: 'git-network-outline',
      }));
  }, [sourcesQuery.data]);

  const fromDate = useMemo(() => {
    if (period === 'ALL') return undefined;
    if (period === 'CUSTOM') return customFrom ? parseLocalIsoDate(customFrom) : undefined;
    if (period === 'MONTH') return monthBounds(0).from;
    const days = period === 'DAYS90' ? 90 : 30;
    const date = new Date();
    date.setDate(date.getDate() - days);
    date.setHours(0, 0, 0, 0);
    return date;
  }, [period, customFrom]);

  const toDateStr = period === 'CUSTOM' && customTo ? customTo : undefined;

  const minPaise = useMemo(() => (minAmount ? majorToMinor(minAmount, currency) : null), [minAmount, currency]);
  const maxPaise = useMemo(() => (maxAmount ? majorToMinor(maxAmount, currency) : null), [maxAmount, currency]);

  const feed = useTransactionFeed({
    search,
    types: selectedTypes.length > 0 ? selectedTypes : undefined,
    sources: selectedSources.length > 0 ? selectedSources : undefined,
    tags: selectedTags.length > 0 ? selectedTags : undefined,
    from: fromDate ? fromDate.toISOString() : undefined,
    to: toDateStr,
    accountIds: accountFilterIds.length > 0 ? accountFilterIds : undefined,
    minAmount: minPaise,
    maxAmount: maxPaise,
    limit: 200,
    enabled: view === 'LEDGER',
  });
  const rows = useMemo(() => feed.data ?? [], [feed.data]);
  const flow = useMemo(
    () => cashFlow(rows, fromDate, toDateStr ? new Date(`${toDateStr}T23:59:59`) : undefined),
    [rows, fromDate, toDateStr],
  );
  const remove = useDeleteTransaction();
  const restore = useRestoreTransaction();

  useFocusEffect(
    useCallback(() => {
      if (feed.isStale) void feed.refetch();
      if (draftsQuery.isStale) void draftsQuery.refetch();
    }, [feed.isStale, feed.refetch, draftsQuery.isStale, draftsQuery.refetch]),
  );

  const handleRefresh = useCallback(() => {
    void impactHaptic(ImpactFeedbackStyle.Light);
    void Promise.all([feed.refetch(), draftsQuery.refetch(), accounts.refetch()]);
  }, [feed, draftsQuery, accounts]);

  const refreshControl = (
    <RefreshControl
      refreshing={feed.isRefetching}
      onRefresh={handleRefresh}
      tintColor={colors.primary}
      colors={[colors.primary]}
      progressBackgroundColor={colors.card}
    />
  );

  const sections = useMemo<Row[]>(() => {
    const groups = new Map<string, Transaction[]>();
    for (const entry of rows) {
      const key = relativeDay(entry.date, locale);
      const bucket = groups.get(key);
      if (bucket) bucket.push(entry);
      else groups.set(key, [entry]);
    }
    const list: Row[] = [];
    for (const [label, entries] of groups) {
      const total = entries.reduce((sum, entry) => {
        const amount = transactionAmount(entry);
        const entryKind = transactionKind(entry);
        return sum + (entryKind === 'EXPENSE' ? -amount : entryKind === 'INCOME' ? amount : 0n);
      }, 0n);
      list.push({ type: 'header', key: `h-${label}`, label, count: entries.length, total });
      entries.forEach((entry, index) =>
        list.push({
          type: 'tx',
          key: `t-${entry.id}`,
          transaction: entry,
          position: groupPosition(index, entries.length),
        }),
      );
    }
    return list;
  }, [rows, locale]);

  const openEditTx = useCallback(
    (id: number) => {
      router.push(`/edit-transaction/${id}`);
    },
    [router],
  );

  const openRecurringTx = useCallback(
    (id: number) => {
      router.push(`/recurring?fromTransactionId=${id}`);
    },
    [router],
  );

  const onDelete = useCallback(
    (entry: Transaction) => {
      remove.mutate(entry.id, {
        onSuccess: () => {
          snackbar.show({
            message: `"${entry.description || 'Transaction'}" moved to trash`,
            actionLabel: 'Undo',
            tone: 'expense',
            icon: 'trash-outline',
            onAction: () => restore.mutate(entry.id),
          });
        },
        onError: (error) => notifyError(errorMessage(error, 'Could not delete that transaction')),
      });
    },
    [remove, restore, snackbar],
  );

  const renderLedgerItem = useCallback(
    ({ item }: { item: Row }) => {
      if (item.type === 'header') {
        return <DayHeaderRow label={item.label} count={item.count} total={item.total} />;
      }
      return (
        <TransactionRow
          entry={item.transaction}
          position={item.position}
          compact={compact}
          onPress={openEditTx}
          onRecurring={openRecurringTx}
          onDelete={onDelete}
        />
      );
    },
    [compact, openEditTx, openRecurringTx, onDelete],
  );

  const resetAllFilters = () => {
    setSelectedTypes([]);
    setSelectedSources([]);
    setPeriod('MONTH');
    setCustomFrom('');
    setCustomTo('');
    setSelectedAccountIds([]);
    setSelectedTags([]);
    setMinAmount('');
    setMaxAmount('');
    setSearch('');
  };

  const activeFilterCount =
    (selectedTypes.length > 0 ? 1 : 0) +
    (selectedSources.length > 0 ? 1 : 0) +
    (period !== 'MONTH' ? 1 : 0) +
    (selectedAccountIds.length > 0 ? 1 : 0) +
    (selectedTags.length > 0 ? 1 : 0) +
    (minAmount || maxAmount ? 1 : 0);

  const periodLabel =
    period === 'CUSTOM'
      ? customFrom || customTo
        ? `${customFrom ? shortIso(customFrom, locale) : '…'} – ${customTo ? shortIso(customTo, locale) : '…'}`
        : 'Custom dates'
      : PERIOD_OPTIONS.find((p) => p.value === period)?.label ?? 'Period';

  return (
    <Screen
      title="Activity"
      subtitle={`${rows.length} ${rows.length === 1 ? 'entry' : 'entries'} · ${periodLabel}`}
      refreshing={feed.isRefetching}
      onRefresh={() => void feed.refetch()}
      onSwipeLeft={swipeNextTab}
      onSwipeRight={swipePrevTab}
      scroll={false}
      right={
        <>
          <AppBarAction
            icon={searchOpen ? 'close' : 'search'}
            label={searchOpen ? 'Close search' : 'Search entries'}
            onPress={() => {
              setSearchOpen((open) => !open);
              if (searchOpen) setSearch('');
            }}
          />
          <AppBarAction
            icon="options-outline"
            label="Filter entries"
            badge={activeFilterCount}
            color={activeFilterCount > 0 ? colors.primaryStrong : undefined}
            onPress={() => {
              Keyboard.dismiss();
              setFiltersOpen(true);
            }}
          />
          <AppBarAction
            icon="trash-outline"
            label="Trash"
            onPress={() => router.push('/trash')}
          />
          <InfoButton topic="transactions" size="xs" />
        </>
      }
      contentStyle={{ flex: 1, gap: space.sm }}
    >
      <SegmentedControl<ActivityView>
        variant="tabs"
        value={view}
        onChange={setView}
        dense
        accessibilityLabel="Activity view"
        options={[
          { value: 'LEDGER', label: 'Ledger' },
          {
            value: 'DRAFTS',
            label: 'Drafts',
            count: (draftsQuery.data?.total ?? 0) + accountProposalCount,
          },
        ]}
      />

      {view === 'DRAFTS' ? (
        <DraftsInboxView />
      ) : (
        <>
          {searchOpen ? (
        <TextField
          icon="search"
          placeholder="Payee, note, tag, amount or account"
          value={search}
          onChangeText={setSearch}
          accessibilityLabel="Search transactions"
          autoCorrect={false}
          autoFocus
          returnKeyType="search"
          trailing={
            search ? (
              <Pressable onPress={() => setSearch('')} hitSlop={13} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
              </Pressable>
            ) : null
          }
        />
      ) : null}

      <ChipRow
        onScrollBeginDrag={() => lockParentSwipe(500)}
        style={styles.filterStripScroll}
        contentContainerStyle={styles.chipRow}
      >
        <Chip
          label="Filters"
          icon="options-outline"
          compact
          selected={activeFilterCount > 0}
          trailing={activeFilterCount > 0 ? String(activeFilterCount) : undefined}
          onPress={() => setFiltersOpen(true)}
        />
        <MultiSelectField<EntryTypeFilter>
          values={selectedTypes}
          options={TYPE_OPTIONS}
          onChange={setSelectedTypes}
          searchable={false}
          sheetTitle="Entry type"
          sheetDescription="Filter by spending, income, or both."
          renderTrigger={({ open, count, summary }) => (
            <Chip
              label={count === 0 ? 'All types' : summary}
              icon="swap-vertical-outline"
              compact
              selected={count > 0}
              trailing={count > 1 ? String(count) : undefined}
              onPress={open}
            />
          )}
        />
        <Chip
          label={periodLabel}
          icon="calendar-outline"
          compact
          selected={period !== 'MONTH'}
          onPress={() => setFiltersOpen(true)}
        />
        <MultiSelectField
          values={selectedAccountIds}
          options={accountOptions}
          onChange={setSelectedAccountIds}
          placeholder="Accounts"
          sheetTitle="Filter by accounts"
          sheetDescription="Pick one or more accounts or categories."
          emptyLabel="No accounts loaded yet"
          renderTrigger={({ open, count, summary }) => (
            <Chip
              label={count === 0 ? 'Accounts' : summary}
              icon="wallet-outline"
              compact
              selected={count > 0}
              trailing={count > 1 ? String(count) : undefined}
              onPress={open}
            />
          )}
        />
        <MultiSelectField
          values={selectedTags}
          options={tagOptions}
          onChange={setSelectedTags}
          placeholder="Tags"
          sheetTitle="Filter by tags"
          sheetDescription="Match entries containing any selected tag."
          emptyLabel="No tags created yet"
          renderTrigger={({ open, count, summary }) => (
            <Chip
              label={count === 0 ? 'Tags' : summary}
              icon="pricetags-outline"
              compact
              selected={count > 0}
              trailing={count > 1 ? String(count) : undefined}
              onPress={open}
            />
          )}
        />
        <MultiSelectField
          values={selectedSources}
          options={sourceOptions}
          onChange={setSelectedSources}
          placeholder="Sources"
          sheetTitle="Filter by source"
          sheetDescription="See entries typed manually or detected by rules, imports, or AI."
          emptyLabel="No sources yet"
          renderTrigger={({ open, count, summary }) => (
            <Chip
              label={count === 0 ? 'Sources' : summary}
              icon="git-network-outline"
              compact
              selected={count > 0}
              trailing={count > 1 ? String(count) : undefined}
              onPress={open}
            />
          )}
        />
        <Chip
          label="Clear"
          icon="close"
          compact
          disabled={activeFilterCount === 0 && !search}
          onPress={resetAllFilters}
        />
      </ChipRow>

      <View
        style={[
          styles.summary,
          largeFont ? { flexDirection: 'column', alignItems: 'stretch', gap: space.sm, paddingVertical: space.md } : null,
          {
            backgroundColor: colors.card,
            borderColor: alpha(colors.foreground, dark ? 0.1 : 0.06),
            borderWidth: StyleSheet.hairlineWidth,
            overflow: 'hidden',
          },
        ]}
      >
        <Stat label="IN" value={flow.income} tone={colors.income} stacked={largeFont} />
        {!largeFont ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
        <Stat label="OUT" value={flow.expense} tone={colors.expense} stacked={largeFont} />
        {!largeFont ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
        <Stat label="NET" value={flow.net} tone={flow.net >= 0n ? colors.income : colors.expense} signed stacked={largeFont} />
      </View>

      {feed.isLoading ? (
        <SkeletonList rows={6} />
      ) : feed.error ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 168 }}
          refreshControl={refreshControl}
        >
          <ErrorState message="Transactions could not load." onRetry={() => void feed.refetch()} />
        </ScrollView>
      ) : rows.length === 0 ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 168 }}
          refreshControl={refreshControl}
        >
          <Card>
            <EmptyState
              icon="receipt-outline"
              title={search || activeFilterCount > 0 ? 'Nothing matched those filters' : "You're all caught up"}
              body={
                search || activeFilterCount > 0
                  ? 'Try widening your filters or clearing a chip.'
                  : 'Record your first expense or income and it will show up here, grouped by day.'
              }
              actionLabel={search || activeFilterCount > 0 ? 'Reset filters' : 'Add transaction'}
              onAction={() => (search || activeFilterCount > 0 ? resetAllFilters() : router.push('/add-transaction'))}
            />
          </Card>
        </ScrollView>
      ) : (
        <View style={styles.listWrap}>
          <FlashList
            data={sections}
            extraData={`${currency}:${locale}:${compact ? 1 : 0}`}
            keyExtractor={(item) => item.key}
            getItemType={(item) => item.type}
            overrideItemLayout={(layout, item) => {
              layout.size =
                item.type === 'header'
                  ? 42
                  : item.position === 'last' || item.position === 'single'
                    ? 80
                    : 72;
            }}
            estimatedItemSize={72}
            estimatedListSize={{
              width: Math.max(280, screenWidth - space.lg * 2),
              height: Math.max(320, windowHeight - 280),
            }}
            keyboardShouldPersistTaps="always"
            refreshControl={refreshControl}
            contentContainerStyle={{ paddingBottom: 168 }}
            renderItem={renderLedgerItem}
          />
        </View>
      )}
        </>
      )}

      <Fab
        label="Add"
        hidden={searchOpen}
        onPress={() => router.push('/add-transaction')}
        style={{ position: 'absolute', right: space.lg, bottom: space.lg }}
      />

      <Sheet
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filter activity"
        description="Narrow your activity with dropdowns and multi-select filters."
        footer={
          <View style={styles.filterActions}>
            <Button label="Reset all" variant="outline" onPress={resetAllFilters} />
            <Button label="Apply" onPress={() => setFiltersOpen(false)} style={{ flex: 1 }} />
          </View>
        }
      >
        <View style={{ gap: space.lg }}>
          <MultiSelectField<EntryTypeFilter>
            label="Entry types"
            values={selectedTypes}
            options={TYPE_OPTIONS}
            onChange={setSelectedTypes}
            placeholder="All types (Expense & Income)"
            icon="swap-vertical-outline"
            searchable={false}
            sheetTitle="Filter by type"
          />

          <View style={{ gap: space.xs }}>
            <SelectField<Period>
              label="Date range"
              value={period}
              options={PERIOD_OPTIONS}
              onChange={(nextPeriod) => setPeriod(nextPeriod)}
              icon="calendar-outline"
              sheetTitle="Choose period"
            />
            {period === 'CUSTOM' ? (
              <View style={styles.dateRangeRow}>
                <Chip
                  field
                  label={customFrom ? `From: ${shortIso(customFrom, locale)}` : 'From date'}
                  icon="calendar-outline"
                  onPress={() => {
                    setFiltersOpen(false);
                    setCalendarTarget('from');
                  }}
                />
                <Chip
                  field
                  label={customTo ? `To: ${shortIso(customTo, locale)}` : 'To date'}
                  icon="calendar-outline"
                  onPress={() => {
                    setFiltersOpen(false);
                    setCalendarTarget('to');
                  }}
                />
              </View>
            ) : null}
          </View>

          <MultiSelectField
            label="Accounts & categories"
            values={selectedAccountIds}
            options={accountOptions}
            onChange={setSelectedAccountIds}
            placeholder="All accounts"
            icon="wallet-outline"
            sheetTitle="Filter by accounts"
            emptyLabel="No accounts loaded yet"
          />

          <View style={{ gap: space.xs }}>
            <Text variant="caption" tone="muted">
              Amount range
            </Text>
            <View style={styles.amountRangeRow}>
              <View style={{ flex: 1 }}>
                <TextField
                  label="Min"
                  prefix={symbol}
                  placeholder="0"
                  value={minAmount}
                  onChangeText={(t) => setMinAmount(sanitizeAmountInput(t))}
                  keyboardType="decimal-pad"
                />
              </View>
              <View style={{ flex: 1 }}>
                <TextField
                  label="Max"
                  prefix={symbol}
                  placeholder="Any"
                  value={maxAmount}
                  onChangeText={(t) => setMaxAmount(sanitizeAmountInput(t))}
                  keyboardType="decimal-pad"
                />
              </View>
            </View>
          </View>

          <MultiSelectField
            label="Entered by"
            values={selectedSources}
            options={sourceOptions}
            onChange={setSelectedSources}
            placeholder="Any source"
            icon="git-network-outline"
            sheetTitle="Filter by source"
            emptyLabel="No sources recorded yet"
          />

          <MultiSelectField
            label="Tags"
            values={selectedTags}
            options={tagOptions}
            onChange={setSelectedTags}
            placeholder="All tags"
            icon="pricetags-outline"
            sheetTitle="Filter by tags"
            emptyLabel="No tags created yet"
          />

        </View>
      </Sheet>

      <CalendarSheet
        visible={calendarTarget !== null}
        value={
          calendarTarget === 'from'
            ? customFrom || new Date().toISOString().slice(0, 10)
            : customTo || new Date().toISOString().slice(0, 10)
        }
        title={calendarTarget === 'from' ? 'From date' : 'To date'}
        onSelect={(iso) => {
          if (calendarTarget === 'from') setCustomFrom(iso);
          else if (calendarTarget === 'to') setCustomTo(iso);
          setPeriod('CUSTOM');
          setCalendarTarget(null);
          setFiltersOpen(true);
        }}
        onClose={() => {
          setCalendarTarget(null);
          setFiltersOpen(true);
        }}
      />
    </Screen>
  );
}

export default function TransactionsScreen() {
  return (
    <TabScene routeName="transactions">
      <ActivityScreenContent />
    </TabScene>
  );
}

const DayHeaderRow = React.memo(function DayHeaderRow({
  label,
  count,
  total,
}: {
  label: string;
  count: number;
  total: bigint;
}) {
  const { colors, currency, locale, textScale } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5;
  return (
    <View
      style={[
        styles.dayHeader,
        largeFont ? { flexDirection: 'column', alignItems: 'flex-start', gap: 2 } : null,
      ]}
    >
      <View style={styles.dayLeft}>
        <Text variant="eyebrow" tone="muted" style={{ letterSpacing: 0.7 }}>
          {label}
        </Text>
        <View style={[styles.dayCount, { backgroundColor: colors.surfaceStrong }]}>
          <Text variant="eyebrow" tone="muted" style={{ letterSpacing: 0 }}>
            {count}
          </Text>
        </View>
      </View>
      <Text
        variant="caption"
        tabular
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.78}
        color={total > 0n ? colors.income : colors.mutedForeground}
      >
        {formatPaise(total, { currency, locale, signed: true })}
      </Text>
    </View>
  );
});

const TransactionRow = React.memo(function TransactionRow({
  entry,
  position,
  compact,
  onPress,
  onRecurring,
  onDelete,
}: {
  entry: Transaction;
  position: GroupPosition;
  compact: boolean;
  onPress: (id: number) => void;
  onRecurring: (id: number) => void;
  onDelete: (entry: Transaction) => void;
}) {
  const { colors, currency, locale, textScale } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5;
  const entryKind = transactionKind(entry);
  const amount = transactionAmount(entry);
  const isFuture = isFutureDate(entry.date);
  const debits = entry.splits.filter((split) => split.account && BigInt(split.amount) > 0n);
  const credits = entry.splits.filter((split) => split.account && BigInt(split.amount) < 0n);
  const accent =
    entryKind === 'INCOME' ? colors.income : entryKind === 'EXPENSE' ? colors.expense : colors.primary;

  const flowLabel =
    debits.length === 1 && credits.length === 1
      ? `${credits[0].account?.name ?? 'Account'} → ${debits[0].account?.name ?? 'Ledger'}`
      : entry.splits.length > 2
        ? `Split across ${entry.splits.length} accounts`
        : [
            credits.map((s) => s.account?.name).filter(Boolean).join(', '),
            debits.map((s) => s.account?.name).filter(Boolean).join(', '),
          ]
            .filter(Boolean)
            .join(' → ');

  const actions = useMemo(
    () => [
      {
        label: 'Recurring',
        icon: 'repeat-outline' as const,
        tone: colors.primary,
        onPress: () => onRecurring(entry.id),
      },
      {
        label: 'Delete',
        icon: 'trash-outline' as const,
        tone: colors.expense,
        onPress: () => onDelete(entry),
      },
    ],
    [colors.primary, colors.expense, entry, onRecurring, onDelete],
  );

  return (
    <GroupedItem position={position} gapAfter={space.xs + 2}>
      <SwipeableRow rowKey={entry.id} groupPosition={position} actions={actions}>
        <View style={{ backgroundColor: colors.card }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Edit ${entry.description || 'transaction'}, ${formatPaise(amount, { currency, locale })}`}
            unstable_pressDelay={0}
            android_ripple={{ color: colors.borderStrong }}
            onPress={() => onPress(entry.id)}
            style={({ pressed }) => [
              styles.row,
              compact ? { paddingHorizontal: space.md, minHeight: 62, gap: space.sm + 2 } : null,
              pressed ? { backgroundColor: alpha(colors.foreground, 0.03) } : null,
            ]}
          >
            <View
              style={[
                styles.rowIcon,
                {
                  backgroundColor: alpha(accent, 0.13),
                  borderColor: alpha(accent, 0.24),
                },
              ]}
            >
              <Ionicons
                name={
                  entryKind === 'INCOME'
                    ? 'arrow-down'
                    : entryKind === 'EXPENSE'
                      ? 'arrow-up'
                      : 'swap-horizontal'
                }
                size={16}
                color={accent}
              />
            </View>
            <View style={styles.rowMain}>
              <Text variant="title" numberOfLines={largeFont ? 2 : 1}>
                {entry.description ||
                  (entryKind === 'EXPENSE'
                    ? debits[0]?.account?.name || 'Expense'
                    : entryKind === 'INCOME'
                      ? credits[0]?.account?.name || 'Income'
                      : debits[0]?.account?.name || credits[0]?.account?.name || 'Transaction')}
              </Text>
              <View style={styles.rowMetaLine}>
                <Text variant="caption" tone="muted" numberOfLines={largeFont ? 2 : 1} style={styles.rowFlow}>
                  {flowLabel}
                </Text>
                <SourceBadge source={entry.source} />
                {isFuture ? (
                  <View
                    style={{
                      paddingHorizontal: 6,
                      paddingVertical: 1,
                      borderRadius: 6,
                      backgroundColor: alpha(colors.warning, 0.16),
                    }}
                  >
                    <Text variant="eyebrow" color={colors.warning} style={{ letterSpacing: 0.3 }}>
                      Future
                    </Text>
                  </View>
                ) : null}
              </View>
              {largeFont ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap', marginTop: 2 }}>
                  <Text
                    variant="title"
                    tabular
                    color={entryKind === 'INCOME' ? colors.income : colors.foreground}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.62}
                  >
                    {formatPaise(entryKind === 'EXPENSE' ? -amount : amount, {
                      currency,
                      locale,
                      signed: true,
                    })}
                  </Text>
                  {entry.date.includes('T') ? (
                    <Text variant="eyebrow" tone="muted" style={{ letterSpacing: 0.2 }}>
                      {new Date(entry.date).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
            {!largeFont ? (
              <View style={styles.rowRight}>
                <Text
                  variant="title"
                  tabular
                  color={entryKind === 'INCOME' ? colors.income : colors.foreground}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.62}
                >
                  {formatPaise(entryKind === 'EXPENSE' ? -amount : amount, {
                    currency,
                    locale,
                    signed: true,
                  })}
                </Text>
                {entry.date.includes('T') ? (
                  <Text variant="eyebrow" tone="muted" style={{ letterSpacing: 0.2 }}>
                    {new Date(entry.date).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}
                  </Text>
                ) : null}
              </View>
            ) : null}
            <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
          </Pressable>
        </View>
      </SwipeableRow>
    </GroupedItem>
  );
});

function Stat({
  label,
  value,
  tone,
  signed,
  stacked = false,
}: {
  label: string;
  value: bigint;
  tone: string;
  signed?: boolean;
  stacked?: boolean;
}) {
  const { currency, locale, screenWidth } = useTheme();
  return (
    <View style={[stacked ? styles.statStacked : styles.stat, !stacked && screenWidth < 360 ? { paddingHorizontal: space.sm } : null]}>
      <View style={styles.statLabelRow}>
        <View style={[styles.statDot, { backgroundColor: tone }]} />
        <Text variant="eyebrow" tone="muted">
          {label}
        </Text>
      </View>
      <Text
        variant="title"
        tabular
        color={tone}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.62}
      >
        {formatPaise(value, { currency, locale, signed, compact: true })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  listWrap: { flex: 1, minHeight: 0, width: '100%' },
  filterStripScroll: { flexGrow: 0 },
  chipRow: { flexDirection: 'row', gap: space.sm, paddingLeft: 2, paddingRight: space.xl },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  dateRangeRow: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap', marginTop: space.xs },
  amountRangeRow: { flexDirection: 'row', gap: space.sm },
  filterActions: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.md,
  },
  stat: { flex: 1, minWidth: 0, paddingHorizontal: space.md, gap: 3 },
  statStacked: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    gap: space.sm,
  },
  statLabelRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  statDot: { width: 6, height: 6, borderRadius: 3 },
  divider: { width: 1, height: 28 },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space.md + 2,
    paddingBottom: space.xs + 2,
    paddingHorizontal: space.xs,
  },
  dayLeft: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  dayCount: {
    minWidth: 20,
    height: 18,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 68,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowMain: { flex: 1, minWidth: 0, gap: 3 },
  rowMetaLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minWidth: 0 },
  rowFlow: { flexShrink: 1, minWidth: 0 },
  rowRight: { alignItems: 'flex-end', gap: 2, flexShrink: 0, maxWidth: '38%' },
});
