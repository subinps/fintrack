import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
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
  EmptyState,
  ErrorState,
  Fab,
  InfoButton,
  Screen,
  SegmentedControl,
  Sheet,
  SkeletonList,
  SwipeableRow,
  Text,
  TextField,
  fontScaleFactor,
  lockParentSwipe,
  parseLocalIsoDate,
  screenFontScale,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, fontFamily, radius, space } from '../../src/design-system/tokens';
import {
  type Transaction,
  transactionAmount,
  transactionKind,
  useAddAccount,
  useDeleteTransaction,
  useGetAccounts,
  useRestoreTransaction,
  useTransactionDrafts,
  useTransactionFeed,
  useTransactionSources,
  useTransactionTags,
} from '../../src/hooks/useQueries';
import { cashFlow, monthBounds } from '../../src/lib/finance';
import { currencySymbol, formatPaise, majorToMinor, sanitizeAmountInput } from '../../src/lib/money';
import { relativeDay } from '../../src/lib/format';
import { errorMessage, notifyError } from '../../src/lib/notify';
import { ImpactFeedbackStyle, impactHaptic } from '../../src/lib/haptics';
import { transactionSourceLabel } from '../../src/lib/transactionSources';
import { AccountPickerSheet } from '../../src/components/AccountPickerSheet';
import { SourceBadge } from '../../src/components/SourceBadge';
import { DraftsInboxView } from '../../src/features/transaction/DraftsInboxView';
import { useDraftAccountProposals } from '../../src/features/automation/useAccountProposals';

type ActivityView = 'LEDGER' | 'DRAFTS';
type Kind = 'ALL' | 'EXPENSE' | 'INCOME' | 'TRANSFER';
type Period = 'MONTH' | 'DAYS30' | 'DAYS90' | 'ALL' | 'CUSTOM';

type Row =
  | { type: 'header'; key: string; label: string; total: bigint }
  | { type: 'tx'; key: string; transaction: Transaction };

const KIND_OPTIONS: { value: Kind; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'EXPENSE', label: 'Expense' },
  { value: 'INCOME', label: 'Income' },
  { value: 'TRANSFER', label: 'Move money' },
];

const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: 'MONTH', label: 'This month' },
  { value: 'DAYS30', label: '30 days' },
  { value: 'DAYS90', label: '90 days' },
  { value: 'ALL', label: 'All time' },
];

function shortIso(iso: string, locale: string) {
  return parseLocalIsoDate(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}

function ActivityScreenContent() {
  const router = useRouter();
  const params = useLocalSearchParams<{ view?: string }>();
  const { colors, dark, shadow, currency, locale, screenWidth } = useTheme();
  const compact = screenWidth < 360;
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
  const [kind, setKind] = useState<Kind>('ALL');
  const [source, setSource] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>('MONTH');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);
  const [tagSheetOpen, setTagSheetOpen] = useState(false);
  const [sourceSheetOpen, setSourceSheetOpen] = useState(false);
  const [calendarTarget, setCalendarTarget] = useState<'from' | 'to' | null>(null);

  const accounts = useGetAccounts();
  const tagsQuery = useTransactionTags();
  const sourcesQuery = useTransactionSources();
  const draftsQuery = useTransactionDrafts();
  const { count: accountProposalCount } = useDraftAccountProposals();
  const addAccount = useAddAccount();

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
    type: kind,
    source,
    tag: tag ?? undefined,
    from: fromDate ? fromDate.toISOString() : undefined,
    to: toDateStr,
    accountId,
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

  const selectedAccount = useMemo(
    () => (accounts.data ?? []).find((a) => a.id === accountId) ?? null,
    [accounts.data, accountId],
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
      list.push({ type: 'header', key: `h-${label}`, label, total });
      for (const entry of entries) list.push({ type: 'tx', key: `t-${entry.id}`, transaction: entry });
    }
    return list;
  }, [rows, locale]);

  const onDelete = (entry: Transaction) => {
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
  };

  const resetAllFilters = () => {
    setKind('ALL');
    setSource(null);
    setPeriod('MONTH');
    setCustomFrom('');
    setCustomTo('');
    setAccountId(null);
    setTag(null);
    setMinAmount('');
    setMaxAmount('');
    setSearch('');
  };

  const activeFilterCount =
    (kind !== 'ALL' ? 1 : 0) +
    (source !== null ? 1 : 0) +
    (period !== 'MONTH' ? 1 : 0) +
    (accountId !== null ? 1 : 0) +
    (tag !== null ? 1 : 0) +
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
      onSwipeLeft={() => router.navigate('/(tabs)/plan')}
      onSwipeRight={() => router.navigate('/(tabs)')}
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
              <Pressable onPress={() => setSearch('')} hitSlop={8} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
              </Pressable>
            ) : null
          }
        />
      ) : null}

      <ScrollView
        horizontal
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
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
        <Chip
          label={kind === 'ALL' ? 'All types' : KIND_OPTIONS.find((k) => k.value === kind)?.label ?? kind}
          compact
          selected={kind !== 'ALL'}
          onPress={() => {
            const idx = KIND_OPTIONS.findIndex((k) => k.value === kind);
            setKind(KIND_OPTIONS[(idx + 1) % KIND_OPTIONS.length].value);
          }}
        />
        <Chip
          label={periodLabel}
          icon="calendar-outline"
          compact
          selected={period !== 'MONTH'}
          onPress={() => setFiltersOpen(true)}
        />
        {selectedAccount ? (
          <Chip
            label={selectedAccount.name}
            icon="wallet-outline"
            compact
            selected
            onPress={() => {
              Keyboard.dismiss();
              setAccountPickerOpen(true);
            }}
          />
        ) : null}
        {source ? (
          <Chip
            label={transactionSourceLabel(source)}
            icon="git-network-outline"
            compact
            selected
            onPress={() => {
              Keyboard.dismiss();
              setSourceSheetOpen(true);
            }}
          />
        ) : null}
        {tag ? (
          <Chip
            label={`#${tag}`}
            icon="pricetag-outline"
            compact
            selected
            onPress={() => {
              Keyboard.dismiss();
              setTagSheetOpen(true);
            }}
          />
        ) : null}
        {activeFilterCount > 0 || search ? (
          <Chip label="Clear" icon="close" compact onPress={resetAllFilters} />
        ) : null}
      </ScrollView>

      <View
        style={[
          styles.summary,
          {
            backgroundColor: colors.card,
            borderColor: alpha(colors.foreground, dark ? 0.08 : 0.05),
            borderWidth: StyleSheet.hairlineWidth,
          },
          shadow(1),
        ]}
      >
        <Stat label="IN" value={flow.income} tone={colors.income} />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Stat label="OUT" value={flow.expense} tone={colors.expense} />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Stat label="NET" value={flow.net} tone={flow.net >= 0n ? colors.income : colors.expense} signed />
      </View>

      {feed.isLoading ? (
        <SkeletonList rows={6} />
      ) : feed.error ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 96 }}
          refreshControl={refreshControl}
        >
          <ErrorState message="Transactions could not load." onRetry={() => void feed.refetch()} />
        </ScrollView>
      ) : rows.length === 0 ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 96 }}
          refreshControl={refreshControl}
        >
          <Card>
            <EmptyState
              icon="receipt-outline"
              title={search || activeFilterCount > 0 ? 'No matching entries' : 'No transactions here'}
              body={
                search || activeFilterCount > 0
                  ? 'Try clearing or widening your active filters.'
                  : 'Record a double-entry transaction and it shows up here, grouped by day.'
              }
              actionLabel={search || activeFilterCount > 0 ? 'Reset filters' : 'Add transaction'}
              onAction={() => (search || activeFilterCount > 0 ? resetAllFilters() : router.push('/add-transaction'))}
            />
          </Card>
        </ScrollView>
      ) : (
        <FlashList
          data={sections}
          extraData={sections}
          keyExtractor={(item) => item.key}
          estimatedItemSize={68}
          keyboardShouldPersistTaps="always"
          refreshControl={refreshControl}
          contentContainerStyle={{ paddingBottom: 96 }}
          renderItem={({ item }) => {
            if (item.type === 'header') {
              return (
                <View style={styles.dayHeader}>
                  <Text variant="eyebrow" tone="muted">
                    {item.label}
                  </Text>
                  <Text
                    style={[styles.dayTotal, { color: item.total >= 0n ? colors.income : colors.mutedForeground }]}
                  >
                    {formatPaise(item.total, { currency, locale, signed: true })}
                  </Text>
                </View>
              );
            }
            const entry = item.transaction;
            const entryKind = transactionKind(entry);
            const amount = transactionAmount(entry);
            const debits = entry.splits.filter(
              (split) => split.account && BigInt(split.amount) > 0n,
            );
            const credits = entry.splits.filter(
              (split) => split.account && BigInt(split.amount) < 0n,
            );
            const accent =
              entryKind === 'INCOME' ? colors.income : entryKind === 'EXPENSE' ? colors.expense : colors.primary;
            return (
              <SwipeableRow
                actions={[
                  {
                    label: 'Recurring',
                    icon: 'repeat-outline',
                    tone: colors.primary,
                    onPress: () => router.push(`/recurring?fromTransactionId=${entry.id}`),
                  },
                  {
                    label: 'Delete',
                    icon: 'trash-outline',
                    tone: colors.expense,
                    onPress: () => onDelete(entry),
                  },
                ]}
              >
                <View style={{ backgroundColor: colors.card }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${entry.description || 'transaction'}, ${formatPaise(amount)}`}
                    android_ripple={{ color: colors.borderStrong }}
                    onPress={() => router.push(`/edit-transaction/${entry.id}`)}
                    style={[styles.row, compact ? { paddingHorizontal: space.md, minHeight: 60, gap: space.sm + 2 } : null]}
                  >
                    <View style={[styles.rowIcon, { backgroundColor: `${accent}1F` }]}>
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
                      <View style={[styles.rowTitleWrap, { flexWrap: 'wrap' }]}>
                        <Text variant="title" numberOfLines={2} style={{ flexShrink: 1, minWidth: 0 }}>
                          {entry.description || 'Untitled'}
                        </Text>
                        <SourceBadge source={entry.source} />
                      </View>
                      <Text variant="caption" tone="muted" numberOfLines={2} style={styles.legs}>
                        {debits.length === 1 && credits.length === 1
                          ? `${credits[0].account?.name ?? 'Account'} → ${debits[0].account?.name ?? 'Category'}`
                          : entry.splits.length > 2
                            ? `Split across ${entry.splits.length} accounts`
                            : [
                                credits.map((s) => s.account?.name).filter(Boolean).join(', '),
                                debits.map((s) => s.account?.name).filter(Boolean).join(', '),
                              ]
                                .filter(Boolean)
                                .join(' → ')}
                      </Text>
                    </View>
                    <View style={styles.rowRight}>
                      <Text
                        style={[styles.amount, { color: entryKind === 'INCOME' ? colors.income : colors.foreground }]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.65}
                      >
                        {formatPaise(entryKind === 'EXPENSE' ? -amount : amount, {
                          currency,
                          locale,
                          signed: true,
                        })}
                      </Text>
                      {entry.date.includes('T') ? (
                        <Text variant="caption" tone="muted" style={styles.time}>
                          {new Date(entry.date).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}
                        </Text>
                      ) : null}
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={15}
                      color={colors.mutedForeground}
                    />
                  </Pressable>
                </View>
              </SwipeableRow>
            );
          }}
        />
      )}
        </>
      )}

      <Fab
        label="Add"
        onPress={() => router.push('/add-transaction')}
        style={{ position: 'absolute', right: space.lg, bottom: space.lg }}
      />

      <Sheet
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filter activity"
        description="Narrow your ledger by type, period, account, tag or amount."
      >
        <View style={{ gap: space.lg }}>
          <View style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              TYPE
            </Text>
            <SegmentedControl
              options={KIND_OPTIONS}
              value={kind}
              onChange={setKind}
              dense
            />
          </View>

          <View style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              DATE RANGE
            </Text>
            <View style={styles.wrapRow}>
              {PERIOD_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  compact
                  selected={period === option.value}
                  onPress={() => setPeriod(option.value)}
                />
              ))}
              <Chip
                label="Custom"
                icon="calendar-outline"
                compact
                selected={period === 'CUSTOM'}
                onPress={() => setPeriod('CUSTOM')}
              />
            </View>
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

          <View style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              ACCOUNT
            </Text>
            <View style={styles.wrapRow}>
              <Chip
                field
                label={selectedAccount ? selectedAccount.name : 'All accounts'}
                icon="wallet-outline"
                onPress={() => {
                  setFiltersOpen(false);
                  setAccountPickerOpen(true);
                }}
              />
              {accountId !== null ? (
                <Chip label="Clear" icon="close" compact onPress={() => setAccountId(null)} />
              ) : null}
            </View>
          </View>

          <View style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              AMOUNT RANGE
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

          <View style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              ENTERED BY
            </Text>
            <View style={styles.wrapRow}>
              <Chip label="Any source" compact selected={source === null} onPress={() => setSource(null)} />
              {(sourcesQuery.data ?? []).map((s) => (
                <Chip
                  key={s.source}
                  label={s.label}
                  trailing={String(s.count)}
                  compact
                  selected={source === s.source}
                  onPress={() => setSource(source === s.source ? null : s.source)}
                />
              ))}
            </View>
          </View>

          <View style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              TAG
            </Text>
            <View style={styles.wrapRow}>
              <Chip label="All tags" compact selected={tag === null} onPress={() => setTag(null)} />
              {(tagsQuery.data ?? []).map((t) => (
                <Chip
                  key={t.name}
                  label={`#${t.name}`}
                  trailing={String(t.count)}
                  compact
                  selected={tag === t.name}
                  onPress={() => setTag(tag === t.name ? null : t.name)}
                />
              ))}
            </View>
          </View>

          <View style={styles.filterActions}>
            <Button label="Reset all" variant="outline" onPress={resetAllFilters} />
            <Button label="Show results" onPress={() => setFiltersOpen(false)} style={{ flex: 1 }} />
          </View>
        </View>
      </Sheet>

      <AccountPickerSheet
        visible={accountPickerOpen}
        accounts={accounts.data ?? []}
        title="Filter by account"
        selectedId={accountId}
        onClose={() => setAccountPickerOpen(false)}
        onPick={(acc) => {
          setAccountId(acc.id);
          setAccountPickerOpen(false);
        }}
        onCreate={async (input) => addAccount.mutateAsync({ ...input, subType: input.subType ?? 'category' })}
      />

      <Sheet
        visible={tagSheetOpen}
        onClose={() => setTagSheetOpen(false)}
        title="Filter by tag"
        description="Tap a tag to filter matching entries."
      >
        <View style={styles.wrapRow}>
          <Chip
            label="All tags"
            compact
            selected={tag === null}
            onPress={() => {
              setTag(null);
              setTagSheetOpen(false);
            }}
          />
          {(tagsQuery.data ?? []).map((t) => (
            <Chip
              key={t.name}
              label={`#${t.name}`}
              trailing={String(t.count)}
              compact
              selected={tag === t.name}
              onPress={() => {
                setTag(tag === t.name ? null : t.name);
                setTagSheetOpen(false);
              }}
            />
          ))}
        </View>
      </Sheet>

      <Sheet
        visible={sourceSheetOpen}
        onClose={() => setSourceSheetOpen(false)}
        title="Filter by source"
        description="See entries typed manually or posted by rules, imports, and agents."
      >
        <View style={styles.wrapRow}>
          <Chip
            label="Any source"
            compact
            selected={source === null}
            onPress={() => {
              setSource(null);
              setSourceSheetOpen(false);
            }}
          />
          {(sourcesQuery.data ?? []).map((s) => (
            <Chip
              key={s.source}
              label={s.label}
              trailing={String(s.count)}
              compact
              selected={source === s.source}
              onPress={() => {
                setSource(source === s.source ? null : s.source);
                setSourceSheetOpen(false);
              }}
            />
          ))}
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
        }}
        onClose={() => setCalendarTarget(null)}
      />
    </Screen>
  );
}

export default function TransactionsScreen() {
  return (
    <TabScene>
      <ActivityScreenContent />
    </TabScene>
  );
}

function Stat({ label, value, tone, signed }: { label: string; value: bigint; tone: string; signed?: boolean }) {
  const { currency, locale, screenWidth } = useTheme();
  return (
    <View style={[styles.stat, screenWidth < 360 ? { paddingHorizontal: space.sm } : null]}>
      <Text variant="eyebrow" tone="muted">
        {label}
      </Text>
      <Text
        style={[styles.statValue, { color: tone }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.65}
      >
        {formatPaise(value, { currency, locale, signed, compact: true })}
      </Text>
    </View>
  );
}

const FONT_MULT = fontScaleFactor() * screenFontScale();

const styles = StyleSheet.create({
  filterStripScroll: { flexGrow: 0 },
  chipRow: { flexDirection: 'row', gap: space.sm, paddingRight: space.md },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  dateRangeRow: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap', marginTop: space.xs },
  amountRangeRow: { flexDirection: 'row', gap: space.sm },
  filterActions: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    paddingVertical: space.md,
  },
  stat: { flex: 1, minWidth: 0, paddingHorizontal: space.md, gap: 2 },
  statValue: { fontFamily: fontFamily.mono, fontSize: 15 * FONT_MULT, lineHeight: 20 * FONT_MULT },
  divider: { width: 1, height: 28 },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space.lg + 2,
    paddingBottom: space.xs + 2,
  },
  dayTotal: { fontFamily: fontFamily.mono, fontSize: 12 * FONT_MULT, lineHeight: 16 * FONT_MULT },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md + 2,
    minHeight: 66,
    paddingHorizontal: space.lg + 2,
    paddingVertical: space.md,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowMain: { flex: 1, minWidth: 0, gap: 2 },
  rowTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  legs: { fontSize: 11.5 * FONT_MULT, lineHeight: 15 * FONT_MULT },
  rowRight: { alignItems: 'flex-end', gap: 1, flexShrink: 0, maxWidth: '42%' },
  amount: { fontFamily: fontFamily.mono, fontSize: 15 * FONT_MULT, lineHeight: 20 * FONT_MULT },
  time: { fontSize: 10.5 * FONT_MULT, lineHeight: 14 * FONT_MULT },
});
