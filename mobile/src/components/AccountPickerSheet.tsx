import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  ChipRow,
  KeyboardScrollProvider,
  ListItem,
  Sheet,
  Text,
  TextField,
  useKeyboardScrollHost,
  useTheme,
} from '../design-system';
import { radius, space, type Colors } from '../design-system/tokens';
import type { Account } from '../hooks/useQueries';
import { formatPaise, minor } from '../lib/money';
import { selectionHaptic } from '../lib/haptics';

const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'] as const;

const TYPE_LABEL: Record<string, string> = {
  ASSET: 'Asset',
  LIABILITY: 'Liability',
  INCOME: 'Income',
  EXPENSE: 'Expense',
  EQUITY: 'Equity',
};

const DEFAULT_SUBTYPES: Record<string, string[]> = {
  ASSET: ['Savings', 'Current', 'Wallet', 'Cash', 'Stock', 'Mutual Fund', 'Crypto', 'ETF', 'Bond', 'Property', 'Other Asset'],
  LIABILITY: ['Credit Card', 'Loan', 'Mortgage', 'Payable', 'Other Liability'],
  INCOME: ['Salary', 'Freelance', 'Business', 'Dividend', 'Interest', 'Rental', 'Refund', 'Gift', 'Other Income'],
  EXPENSE: ['Food', 'Groceries', 'Rent', 'Utilities', 'Transportation', 'Entertainment', 'Health', 'Shopping', 'Travel', 'Education', 'Insurance', 'Tax', 'Other Expense'],
  EQUITY: ['Opening Balance', 'Capital', 'Retained Earnings'],
};

const ACCOUNT_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  bank: 'business-outline',
  savings: 'wallet-outline',
  current: 'card-outline',
  cash: 'cash-outline',
  wallet: 'wallet-outline',
  'credit-card': 'card-outline',
  credit: 'card-outline',
  stock: 'trending-up-outline',
  'mutual-fund': 'pie-chart-outline',
  crypto: 'logo-bitcoin',
  ASSET: 'wallet-outline',
  LIABILITY: 'card-outline',
  INCOME: 'trending-up-outline',
  EXPENSE: 'trending-down-outline',
  EQUITY: 'pie-chart-outline',
};

export function iconForAccount(account?: Account): keyof typeof Ionicons.glyphMap {
  if (!account) return 'ellipse-outline';
  return (
    ACCOUNT_ICON[(account.subType ?? '').toLowerCase()] ??
    ACCOUNT_ICON[account.type] ??
    'ellipse-outline'
  );
}

const AccountRow = React.memo(function AccountRow({
  account,
  active,
  balanceLabel,
  colors,
  onSelect,
}: {
  account: Account;
  active: boolean;
  balanceLabel: string;
  colors: Colors;
  onSelect: (account: Account) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={account.name}
      unstable_pressDelay={0}
      pressRetentionOffset={8}
      android_ripple={{ color: colors.borderStrong }}
      onPress={() => {
        void selectionHaptic();
        onSelect(account);
      }}
      style={({ pressed }) => [
        styles.item,
        {
          borderColor: active ? colors.primary : colors.border,
          backgroundColor: pressed
            ? colors.surfaceStrong
            : active
              ? colors.primarySoft
              : colors.surface,
        },
      ]}
    >
      <View
        style={[
          styles.itemIcon,
          {
            backgroundColor: active ? colors.card : colors.surfaceStrong,
            borderColor: colors.border,
          },
        ]}
      >
        <Ionicons
          name={iconForAccount(account)}
          size={17}
          color={active ? colors.primaryStrong : colors.primary}
        />
      </View>
      <View style={styles.itemMeta}>
        <Text variant="body" numberOfLines={1} color={active ? colors.primaryStrong : colors.foreground}>
          {account.name}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {account.subType ?? TYPE_LABEL[account.type] ?? account.type}
        </Text>
      </View>
      <Text variant="caption" tabular monoSize="caption" tone="muted">
        {balanceLabel}
      </Text>
    </Pressable>
  );
});

const LIQUID_ASSET_KEYS = new Set(['savings', 'current', 'bank', 'bank-account', 'savings-account', 'current-account', 'checking', 'wallet', 'cash']);
const EXPENSE_PAYMENT_LIABILITY_KEYS = new Set(['credit-card', 'creditcard', 'credit', 'cc', 'card', 'overdraft']);

export function isExpensePaymentAccount(account: Account): boolean {
  const sub = (account.subType ?? '').trim().toLowerCase();
  if (account.type === 'ASSET') return LIQUID_ASSET_KEYS.has(sub);
  if (account.type === 'LIABILITY') return EXPENSE_PAYMENT_LIABILITY_KEYS.has(sub);
  return false;
}

export function isIncomeDepositAccount(account: Account): boolean {
  const sub = (account.subType ?? '').trim().toLowerCase();
  return account.type === 'ASSET' && LIQUID_ASSET_KEYS.has(sub);
}

export interface AccountPickerSheetProps {
  visible: boolean;
  accounts: Account[];
  title: string;
  selectedId?: number | null;
  excludeIds?: number[];
  recentIds?: number[];
  types?: string[];
  defaultFilter?: string;
  preferredFilter?: (account: Account) => boolean;
  preferredLabel?: string;
  onClose: () => void;
  onPick: (account: Account) => void;
  onCreate: (input: { name: string; type: string; subType?: string }) => Promise<Account | null>;
}

/**
 * Searchable bottom-sheet account selector rendered in a non-virtualized ScrollView with
 * `keyboardShouldPersistTaps="always"` so every row - including bottom items in "All" - registers
 * taps cleanly on the first touch on Android Fabric.
 */
export const AccountPickerSheet = React.memo(function AccountPickerSheet({
  visible,
  accounts,
  title,
  selectedId,
  excludeIds = [],
  recentIds = [],
  types,
  defaultFilter,
  preferredFilter,
  preferredLabel = 'Bank & cash',
  onClose,
  onPick,
  onCreate,
}: AccountPickerSheetProps) {
  const { colors, currency, locale, privacy } = useTheme();
  const listScrollRef = useRef<ScrollView>(null);
  const createScrollRef = useRef<ScrollView>(null);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [showAllAccounts, setShowAllAccounts] = useState(false);
  const [step, setStep] = useState<'list' | 'create' | 'category'>('list');
  const createKeyboard = useKeyboardScrollHost({
    scrollRef: createScrollRef,
    enabled: visible && step === 'create',
  });
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<string>(types?.[0] ?? 'EXPENSE');
  const [newSubType, setNewSubType] = useState<string>('Food');
  const [catQuery, setCatQuery] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;
  const typesRef = useRef(types);
  typesRef.current = types;
  const wasVisibleRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      wasVisibleRef.current = false;
      return;
    }
    if (wasVisibleRef.current) return;
    wasVisibleRef.current = true;

    const currentAccounts = accountsRef.current;
    const currentTypes = typesRef.current;
    setQuery('');
    setShowAllAccounts(false);
    const hasFilter =
      defaultFilter && defaultFilter !== 'ALL' && currentAccounts.some((a) => a.type === defaultFilter);
    setTypeFilter(hasFilter ? defaultFilter : 'ALL');
    setStep('list');
    setNewName('');
    setCatQuery('');
    const defaultType = (hasFilter ? defaultFilter : undefined) ?? currentTypes?.[0] ?? 'EXPENSE';
    setNewType(defaultType);
    setNewSubType(DEFAULT_SUBTYPES[defaultType]?.[0] ?? 'Other');
  }, [visible, defaultFilter]);

  useEffect(() => {
    if (!visible || step !== 'list') return;
    listScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [visible, step, typeFilter, query]);

  const excludeKey = excludeIds.join(',');
  const recentKey = recentIds.join(',');

  const scoped = useMemo(() => {
    if (!visible) return [];
    const excludeSet = new Set(excludeIds);
    const byAllowed = types ? accounts.filter((a) => types.includes(a.type)) : accounts;
    return byAllowed.filter((a) => !excludeSet.has(a.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, accounts, types, excludeKey]);

  const recents = useMemo(() => {
    if (!visible || query.trim() || typeFilter !== 'ALL') return [];
    const byId = new Map(scoped.map((a) => [a.id, a]));
    return recentIds.map((id) => byId.get(id)).filter((a): a is Account => !!a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, scoped, recentKey, query, typeFilter]);

  const filtered = useMemo(() => {
    if (!visible) return [];
    const q = query.trim().toLowerCase();
    const base = scoped.filter((account) => {
      if (typeFilter !== 'ALL' && account.type !== typeFilter) return false;
      if (!q) return true;
      return (
        account.name.toLowerCase().includes(q) ||
        (account.subType ?? '').toLowerCase().includes(q) ||
        account.type.toLowerCase().includes(q)
      );
    });
    if (preferredFilter && !showAllAccounts && !q && typeFilter === 'ALL') {
      const common = base.filter((a) => preferredFilter(a) || a.id === selectedId);
      if (common.length > 0) return common;
    }
    return base;
  }, [visible, scoped, typeFilter, query, preferredFilter, showAllAccounts, selectedId]);

  const hiddenOtherCount = useMemo(() => {
    if (!visible || !preferredFilter) return 0;
    return scoped.filter((a) => !preferredFilter(a) && a.id !== selectedId).length;
  }, [visible, scoped, preferredFilter, selectedId]);

  const sections = useMemo(() => {
    if (!visible) return [] as Array<{ type: string; label: string; accounts: Account[] }>;
    const known = types ?? [...ACCOUNT_TYPES];
    const extras = Array.from(new Set(filtered.map((a) => a.type))).filter((t) => !known.includes(t));
    const order = [...known, ...extras];
    const list: Array<{ type: string; label: string; accounts: Account[] }> = [];
    for (const accountType of order) {
      const items = filtered.filter((a) => a.type === accountType);
      if (items.length === 0) continue;
      list.push({
        type: accountType,
        label: TYPE_LABEL[accountType] ?? accountType,
        accounts: items,
      });
    }
    return list;
  }, [visible, types, filtered]);

  const filteredSubtypes = useMemo(() => {
    const list = DEFAULT_SUBTYPES[newType] ?? ['Other'];
    const q = catQuery.trim().toLowerCase();
    return q ? list.filter((s) => s.toLowerCase().includes(q)) : list;
  }, [newType, catQuery]);

  const handleSelect = useCallback(
    (account: Account) => {
      Keyboard.dismiss();
      void selectionHaptic();
      onPick(account);
    },
    [onPick],
  );

  const openCreate = (seed = '') => {
    Keyboard.dismiss();
    setNewName(seed);
    setCreateError(null);
    setStep('create');
  };

  const submitCreate = async () => {
    if (busy) return;
    if (!newName.trim()) {
      setCreateError('Enter a name for this account or category.');
      return;
    }
    Keyboard.dismiss();
    setCreateError(null);
    setBusy(true);
    try {
      const created = await onCreate({
        name: newName.trim(),
        type: newType,
        subType: newSubType || 'category',
      });
      if (created) {
        onPick(created);
      } else {
        setCreateError('Could not create that ledger. Check the name and try again.');
      }
    } catch (err) {
      setCreateError(
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'Could not create that ledger. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={() => {
        Keyboard.dismiss();
        onClose();
      }}
      title={
        step === 'create'
          ? 'New account'
          : step === 'category'
            ? 'Choose group'
            : title
      }
      description={
        step === 'create'
          ? 'Appears in your pickers straight away.'
          : step === 'category'
            ? `Suggestions for ${TYPE_LABEL[newType] ?? newType}`
            : scoped.length === 0
              ? 'No accounts yet. Create one to continue.'
              : `${scoped.length} accounts available`
      }
      height="84%"
      scroll={false}
      footer={
        step === 'create' ? (
          <View style={styles.createActions}>
            <Button label="Back" variant="outline" onPress={() => setStep('list')} />
            <Button
              label={busy ? 'Creating…' : 'Create & select'}
              icon="checkmark"
              onPress={() => void submitCreate()}
              loading={busy}
              disabled={busy}
              style={{ flex: 1 }}
            />
          </View>
        ) : undefined
      }
    >
      {step === 'category' ? (
        <View style={styles.body}>
          <TextField
            placeholder="Search or enter custom group…"
            value={catQuery}
            onChangeText={setCatQuery}
            icon="search-outline"
            onSubmitEditing={() => {
              if (catQuery.trim()) {
                setNewSubType(catQuery.trim());
                setCatQuery('');
                setStep('create');
              }
            }}
          />
          <ScrollView
            style={styles.list}
            keyboardShouldPersistTaps="always"
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
          >
            <Card padding={0}>
              {filteredSubtypes.map((sub, index) => (
                <ListItem
                  key={sub}
                  title={sub}
                  icon={newSubType === sub ? 'checkmark-circle' : 'ellipse-outline'}
                  iconTone={newSubType === sub ? colors.primary : colors.mutedForeground}
                  divider={index < filteredSubtypes.length - 1}
                  onPress={() => {
                    Keyboard.dismiss();
                    setNewSubType(sub);
                    setCatQuery('');
                    setStep('create');
                  }}
                />
              ))}
            </Card>
          </ScrollView>
          <View style={styles.createActions}>
            <Button label="Back" variant="outline" onPress={() => setStep('create')} />
            {catQuery.trim() ? (
              <Button
                label={`Use “${catQuery.trim()}”`}
                onPress={() => {
                  Keyboard.dismiss();
                  setNewSubType(catQuery.trim());
                  setCatQuery('');
                  setStep('create');
                }}
              />
            ) : null}
          </View>
        </View>
      ) : step === 'create' ? (
        <View ref={createKeyboard.viewportRef} collapsable={false} style={styles.flex}>
          <KeyboardScrollProvider value={createKeyboard.contextValue}>
            <ScrollView
              ref={createScrollRef}
              onScroll={createKeyboard.onScrollTrack}
              scrollEventThrottle={16}
              keyboardShouldPersistTaps="always"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={
                createKeyboard.extraPaddingBottom > 0
                  ? { paddingBottom: space.lg + createKeyboard.extraPaddingBottom }
                  : undefined
              }
            >
              <View style={styles.createForm}>
            <TextField
              label="Name"
              placeholder="e.g. Groceries, HDFC Savings"
              value={newName}
              onChangeText={(next) => {
                setNewName(next);
                if (createError) setCreateError(null);
              }}
              error={createError ?? undefined}
              autoFocus
            />
            <View style={{ gap: space.xs }}>
              <Text variant="caption" tone="muted">
                Type
              </Text>
              <View style={styles.chipWrap}>
                {(types ?? [...ACCOUNT_TYPES]).map((option) => (
                  <Chip
                    key={option}
                    label={TYPE_LABEL[option] ?? option}
                    compact
                    selected={newType === option}
                    onPress={() => {
                      setNewType(option);
                      setNewSubType(DEFAULT_SUBTYPES[option]?.[0] ?? 'Other');
                    }}
                  />
                ))}
              </View>
            </View>
            <View style={{ gap: space.xs }}>
              <Text variant="caption" tone="muted">
                Ledger group
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Ledger group, ${newSubType}`}
                unstable_pressDelay={0}
                pressRetentionOffset={8}
                android_ripple={{ color: colors.borderStrong }}
                onPress={() => {
                  Keyboard.dismiss();
                  void selectionHaptic();
                  setCatQuery('');
                  setStep('category');
                }}
                style={({ pressed }) => [
                  styles.catTrigger,
                  {
                    borderColor: colors.border,
                    backgroundColor: pressed ? colors.surfaceStrong : colors.surface,
                  },
                ]}
              >
                <Ionicons name="pricetags-outline" size={18} color={colors.mutedForeground} />
                <Text variant="body" style={styles.flex}>
                  {newSubType || 'Choose group'}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
              </Pressable>
            </View>
          </View>
            </ScrollView>
          </KeyboardScrollProvider>
        </View>
      ) : (
        <View style={styles.body}>
          <TextField
            placeholder="Search ledger or account…"
            value={query}
            onChangeText={setQuery}
            icon="search-outline"
            autoCorrect={false}
          />
          {!types || types.length > 1 ? (
            <ChipRow
              fadeColor={colors.popover}
              contentContainerStyle={styles.filterRow}
              style={styles.filterScroll}
            >
              {preferredFilter && hiddenOtherCount > 0 && !query.trim() && typeFilter === 'ALL' ? (
                <Chip
                  label={showAllAccounts ? `${preferredLabel} only` : `Show all (+${hiddenOtherCount})`}
                  selected={!showAllAccounts}
                  compact
                  onPress={() => setShowAllAccounts((prev) => !prev)}
                />
              ) : null}
              <Chip label="All" compact selected={typeFilter === 'ALL'} onPress={() => setTypeFilter('ALL')} />
              {(types ?? [...ACCOUNT_TYPES]).map((t) => (
                <Chip
                  key={t}
                  label={TYPE_LABEL[t] ?? t}
                  compact
                  selected={typeFilter === t}
                  onPress={() => setTypeFilter(typeFilter === t ? 'ALL' : t)}
                />
              ))}
            </ChipRow>
          ) : null}

          <ScrollView
            ref={listScrollRef}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="always"
            removeClippedSubviews={false}
            overScrollMode="never"
            showsVerticalScrollIndicator={false}
          >
            {recents.length > 0 ? (
              <View style={styles.group}>
                <Text variant="eyebrow" tone="muted">
                  RECENT
                </Text>
                <View style={styles.recentWrap}>
                  {recents.map((acc) => (
                    <Chip
                      key={`recent-${acc.id}`}
                      label={acc.name}
                      icon={iconForAccount(acc)}
                      compact
                      selected={acc.id === selectedId}
                      onPress={() => handleSelect(acc)}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            {sections.length === 0 && recents.length === 0 ? (
              <View style={styles.empty}>
                <Text variant="body" tone="muted" style={{ textAlign: 'center' }}>
                  {query
                    ? `No ledger matches “${query}”.`
                    : scoped.length === 0
                      ? 'No ledgers yet. Create one below to record your entry.'
                      : 'No ledgers in this filter.'}
                </Text>
                <Button
                  label={query.trim() ? `Create “${query.trim()}”` : 'Create ledger'}
                  icon="add"
                  size="sm"
                  onPress={() => openCreate(query.trim())}
                  style={{ marginTop: space.md }}
                />
              </View>
            ) : (
              sections.map((section) => (
                <View key={section.type} style={styles.sectionBlock}>
                  <Text variant="eyebrow" tone="muted" style={styles.sectionHeading}>
                    {section.label}
                  </Text>
                  <View style={styles.sectionItems}>
                    {section.accounts.map((account) => {
                      const balanceLabel = formatPaise(minor(account.balance), {
                        currency,
                        locale,
                        compact: true,
                        privacy,
                      });
                      return (
                        <AccountRow
                          key={account.id}
                          account={account}
                          active={account.id === selectedId}
                          balanceLabel={balanceLabel}
                          colors={colors}
                          onSelect={handleSelect}
                        />
                      );
                    })}
                  </View>
                </View>
              ))
            )}
          </ScrollView>

          <Button
            label={query.trim() ? `Create “${query.trim()}”` : 'New ledger'}
            variant="outline"
            icon="add"
            fullWidth
            style={{ flexShrink: 0 }}
            onPress={() => openCreate(query.trim())}
          />
        </View>
      )}
    </Sheet>
  );
});

const styles = StyleSheet.create({
  body: { flex: 1, minHeight: 0, gap: space.sm },
  flex: { flex: 1 },
  filterScroll: { flexGrow: 0 },
  filterRow: { flexDirection: 'row', gap: space.xs, paddingRight: space.md },
  list: { flex: 1, minHeight: 0 },
  listContent: { gap: space.xs + 2, paddingBottom: space.lg },
  sectionBlock: { gap: space.xs + 2 },
  sectionItems: { gap: space.xs + 2 },
  group: { gap: space.xs + 2, marginTop: space.xs },
  sectionHeading: { marginTop: space.sm },
  recentWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 52,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderRadius: radius.sm,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
  },
  itemIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.xs,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemMeta: { flex: 1, minWidth: 0 },
  empty: { paddingVertical: space.xl, alignItems: 'center' },
  createForm: { gap: space.md },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  catTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 52,
    paddingHorizontal: space.lg,
    borderWidth: 1,
    borderRadius: radius.sm,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  createActions: { flexDirection: 'row', gap: space.sm, justifyContent: 'flex-end', marginTop: space.sm },
});
