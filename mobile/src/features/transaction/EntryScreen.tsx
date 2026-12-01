import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppBar,
  AppBarAction,
  Button,
  Chip,
  Dialog,
  ErrorState,
  SegmentedControl,
  SkeletonCard,
  Text,
  TextField,
  fontScaleFactor,
  useTheme,
} from '../../design-system';
import { fontFamily, radius, space } from '../../design-system/tokens';
import {
  useAddAccount,
  useAddTransaction,
  useDeleteTransaction,
  useEditTransaction,
  useGetAccounts,
  useGetTransaction,
  type Account,
} from '../../hooks/useQueries';
import {
  entryAmount,
  isInvestmentAccount,
  journalFromSplits,
  keypadReduce,
  REALIZED_GAIN_ACCOUNT,
  REALIZED_GAIN_PREVIEW_ID,
  simpleLegs,
  type KeypadKey,
} from '../../lib/journal';
import { formatPaise, minor, minorToDecimal, type Paise } from '../../lib/money';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';
import { AmountKeypad } from './AmountKeypad';
import { JournalView } from './JournalView';

export type EntryKind = 'EXPENSE' | 'INCOME' | 'TRANSFER';

export interface EntryScreenProps {
  mode: 'create' | 'edit';
  transactionId?: number;
  /** Opens straight on the splits tab, used by the Home shortcut. */
  initialTab?: 'simple' | 'advanced';
  /**
   * Home's Expense/Income/Transfer shortcuts. Expense presets From to the first asset and limits
   * To to expense accounts; Income is the mirror; Transfer keeps both sides to assets.
   */
  initialKind?: EntryKind;
}

type Tab = 'simple' | 'advanced';
type Side = 'debit' | 'credit';

interface Row {
  key: string;
  accountId: number | null;
  debit: string;
  credit: string;
  units: string;
}

const TYPE_LABEL: Record<string, string> = {
  ASSET: 'Asset',
  LIABILITY: 'Liability',
  INCOME: 'Income',
  EXPENSE: 'Expense',
  EQUITY: 'Equity',
};

let rowSeq = 0;
const newRow = (): Row => ({ key: `row-${++rowSeq}`, accountId: null, debit: '', credit: '', units: '' });

const today = () => new Date().toISOString().slice(0, 10);
const abs = (value: Paise): Paise => (value < 0n ? -value : value);

const isInvestment = isInvestmentAccount;

/**
 * Transaction entry, following the web dialog's model rather than a fixed expense/income/transfer
 * shape: `Simple` is the web's From (credit) → To (debit) transfer, `Advanced` is its splits tab
 * with one row per account and a debit or credit on each. Amounts are typed on the keypad (a pad of
 * buttons, never a controlled TextInput), so digits land without an input round-trip, and the
 * journal underneath is the exact payload that will be posted: DR on the left, CR on the right,
 * balanced only when both sides agree to the paisa.
 */
export function EntryScreen({ mode, transactionId, initialTab, initialKind }: EntryScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, currency, locale, mode: themeMode } = useTheme();

  const accountsQuery = useGetAccounts();
  const addAccount = useAddAccount();
  const addTransaction = useAddTransaction();
  const editTransaction = useEditTransaction();
  const deleteTransaction = useDeleteTransaction();
  const loaded = useGetTransaction(mode === 'edit' ? transactionId ?? 0 : 0);

  const createAccount = async (name: string, type: string) => {
    try {
      return await addAccount.mutateAsync({ name, type, subType: type === 'ASSET' ? 'bank' : undefined });
    } catch (error) {
      notifyError(errorMessage(error, 'Could not create that account'));
      return null;
    }
  };

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const accountById = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts]);
  const nameOf = (id: number | null) =>
    id === null
      ? '—'
      : id === REALIZED_GAIN_PREVIEW_ID
        ? REALIZED_GAIN_ACCOUNT
        : accountById.get(id)?.name ?? `Account ${id}`;

  const [tab, setTab] = useState<Tab>(mode === 'edit' ? 'advanced' : 'simple');
  const [fromId, setFromId] = useState<number | null>(null);
  const [toId, setToId] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [units, setUnits] = useState('');
  const [rows, setRows] = useState<Row[]>(() => [newRow(), newRow()]);
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(today);
  const [tags, setTags] = useState('');
  const [active, setActive] = useState('amount');
  const [picker, setPicker] = useState<null | { target: 'from' | 'to' | string }>(null);
  const [dateOpen, setDateOpen] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [seeded, setSeeded] = useState(mode === 'create');

  // The platform date picker works on a Date; the ledger stores YYYY-MM-DD in local time.
  const dateValue = useMemo(() => {
    const parsed = new Date(`${date}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }, [date]);

  const onDatePicked = (event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') setDateOpen(false);
    if (event.type === 'dismissed' || !selected) return;
    const pad = (value: number) => String(value).padStart(2, '0');
    setDate(`${selected.getFullYear()}-${pad(selected.getMonth() + 1)}-${pad(selected.getDate())}`);
  };

  // Default the funding side to the first bank/wallet account, like the web form pre-selects.
  useEffect(() => {
    if (accounts.length === 0) return;
    const firstBank = accounts.find(
      (account) =>
        account.type === 'ASSET' &&
        ['bank', 'savings', 'current', 'wallet', 'other', 'cash'].includes((account.subType ?? '').toLowerCase()),
    );
    const firstOf = (type: string) => accounts.find((account) => account.type === type);

    if (initialKind === 'INCOME') {
      const bank = firstBank ?? firstOf('ASSET');
      const income = firstOf('INCOME');
      if (bank) setToId((current) => current ?? bank.id);
      if (income) setFromId((current) => current ?? income.id);
      return;
    }
    const bank = firstBank ?? firstOf('ASSET');
    if (bank) setFromId((current) => current ?? bank.id);
    if (initialKind === 'EXPENSE') {
      const expense = firstOf('EXPENSE');
      if (expense) setToId((current) => current ?? expense.id);
    }
  }, [accounts, initialKind]);

  useEffect(() => {
    const transaction = loaded.data;
    if (seeded || !transaction) return;
    setDescription(transaction.description ?? '');
    setDate((transaction.date ?? today()).slice(0, 10));
    setTags((transaction.tags ?? []).join(', '));
    const seededRows: Row[] = transaction.splits.map((split) => {
      const value = minor(split.amount);
      const row = newRow();
      return {
        ...row,
        accountId: split.accountId,
        debit: value > 0n ? minorToDecimal(value, currency) : '',
        credit: value < 0n ? minorToDecimal(-value, currency) : '',
        units: '',
      };
    });
    if (seededRows.length > 0) setRows(seededRows);
    setSeeded(true);
  }, [loaded.data, seeded, currency]);

  const amountValue = entryAmount(amount, currency);
  const unitsValue = units === '' ? undefined : Math.abs(Number(units));

  const gainAccount = useMemo(
    () => accounts.find((account) => account.name === REALIZED_GAIN_ACCOUNT) ?? null,
    [accounts],
  );

  const splits = useMemo(() => {
    if (tab === 'simple') {
      if (amountValue <= 0n || fromId === null || toId === null) return [];
      return simpleLegs({
        fromId,
        toId,
        amount: amountValue,
        units: unitsValue,
        fromAccount: accountById.get(fromId),
        toAccount: accountById.get(toId),
        gainAccountId: gainAccount?.id ?? REALIZED_GAIN_PREVIEW_ID,
      });
    }
    return rows
      .filter((row) => row.accountId !== null && (row.debit !== '' || row.credit !== '' || row.units !== ''))
      .map((row) => ({
        accountId: row.accountId as number,
        amount: entryAmount(row.debit, currency) - entryAmount(row.credit, currency),
        units: row.units === '' ? undefined : Number(row.units),
      }));
  }, [tab, amountValue, fromId, toId, unitsValue, rows, currency, accountById, gainAccount]);

  const journal = useMemo(
    () => journalFromSplits(splits.filter((split) => split.amount !== 0n)),
    [splits],
  );

  const problem = useMemo(() => {
    if (tab === 'simple') {
      if (fromId === null) return 'Pick the account the money leaves';
      if (toId === null) return 'Pick the account the money goes to';
      if (fromId === toId) return 'From and To must be different accounts';
      if (amountValue <= 0n) return 'Enter an amount';
      return null;
    }
    if (rows.length < 2) return 'A journal needs at least two lines';
    if (rows.some((row) => (row.debit !== '' || row.credit !== '' || row.units !== '') && row.accountId === null)) {
      return 'Every line needs an account';
    }
    if (journal.debitTotal === 0n) return 'Enter a debit and a credit';
    if (!journal.balanced) {
      return `Debits and credits are off by ${formatPaise(abs(journal.difference), { currency, locale })}`;
    }
    return null;
  }, [tab, fromId, toId, amountValue, rows, journal, currency, locale]);

  const saving = addTransaction.isPending || editTransaction.isPending;

  const save = async () => {
    setAttempted(true);
    if (problem) {
      notifyError(problem);
      return;
    }
    let posted = splits;
    const gainLeg = posted.find((split) => split.accountId === REALIZED_GAIN_PREVIEW_ID);
    if (gainLeg) {
      try {
        const created = await addAccount.mutateAsync({
          name: REALIZED_GAIN_ACCOUNT,
          type: gainLeg.amount < 0n ? 'INCOME' : 'EXPENSE',
          subType: 'Investment',
        });
        posted = posted.map((split) =>
          split.accountId === REALIZED_GAIN_PREVIEW_ID ? { ...split, accountId: created.id } : split,
        );
      } catch (error) {
        notifyError(errorMessage(error, 'Could not open the Realized Gain/Loss account'));
        return;
      }
    }
    const body = {
      description: description.trim() || 'Transaction',
      date,
      tags: tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      splits: posted.map((split) => ({
        accountId: split.accountId,
        amount: split.amount.toString(),
        ...(split.units !== undefined && Number.isFinite(split.units) ? { units: String(split.units) } : {}),
      })),
    };
    try {
      if (mode === 'edit' && transactionId) {
        await editTransaction.mutateAsync({ id: transactionId, ...body });
        notifySuccess('Transaction updated');
      } else {
        await addTransaction.mutateAsync(body);
        notifySuccess('Transaction saved');
      }
      router.back();
    } catch (error) {
      notifyError(errorMessage(error, 'Could not save that transaction'));
    }
  };

  const remove = async () => {
    if (!transactionId) return;
    try {
      await deleteTransaction.mutateAsync(transactionId);
      setDeleteOpen(false);
      notifySuccess('Transaction deleted');
      router.back();
    } catch (error) {
      notifyError(errorMessage(error, 'Could not delete that transaction'));
    }
  };

  const applyKey = (key: KeypadKey) => {
    setAttempted(false);
    if (active === 'amount') return setAmount((value) => keypadReduce(value, key, currency));
    if (active === 'units') return setUnits((value) => keypadReduce(value, key, currency));
    const [, rowKey, side] = active.split(':');
    setRows((list) =>
      list.map((row) =>
        row.key === rowKey ? { ...row, [side as Side]: keypadReduce(row[side as Side], key, currency) } : row,
      ),
    );
  };

  const activeRow = active.startsWith('row:') ? rows.find((row) => row.key === active.split(':')[1]) : undefined;
  const targetLabel =
    active === 'amount'
      ? 'Editing: amount'
      : active === 'units'
        ? 'Editing: units'
        : activeRow
          ? `Editing: ${nameOf(activeRow.accountId)} · ${active.endsWith('debit') ? 'debit' : 'credit'}`
          : undefined;

  const pickAccount = (account: Account) => {
    if (picker?.target === 'from') setFromId(account.id);
    else if (picker?.target === 'to') setToId(account.id);
    else if (picker?.target?.startsWith('row:')) {
      const rowKey = picker.target.slice(4);
      setRows((list) => list.map((row) => (row.key === rowKey ? { ...row, accountId: account.id } : row)));
      setActive(`row:${rowKey}:debit`);
    }
    setPicker(null);
  };

  const errorText = attempted ? problem : null;

  const loading = accountsQuery.isLoading || (mode === 'edit' && loaded.isLoading);

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <AppBar
        title={mode === 'edit' ? 'Edit transaction' : 'New transaction'}
        onBack={() => router.back()}
        border
        actions={
          mode === 'edit' ? (
            <AppBarAction icon="trash-outline" label="Delete transaction" onPress={() => setDeleteOpen(true)} />
          ) : undefined
        }
      />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: space.lg }]}
        keyboardShouldPersistTaps="handled"
      >
        {loading ? (
          <>
            <SkeletonCard height={92} />
            <SkeletonCard height={180} />
          </>
        ) : accountsQuery.isError ? (
          <ErrorState
            title="Could not load your accounts"
            message="The accounts list is needed before anything can be posted."
            onRetry={() => void accountsQuery.refetch()}
          />
        ) : (
          <>
            {mode === 'create' ? (
              <SegmentedControl
                options={[
                  { value: 'simple', label: 'Simple transfer', icon: 'swap-horizontal-outline' },
                  { value: 'advanced', label: 'Advanced (splits)', icon: 'git-compare-outline' },
                ]}
                value={tab}
                onChange={(next) => {
                  setTab(next);
                  setActive(next === 'simple' ? 'amount' : `row:${rows[0]?.key}:debit`);
                  setAttempted(false);
                }}
                accessibilityLabel="Entry mode"
              />
            ) : null}

            <View style={styles.fields}>
              <View style={styles.dateRow}>
                <Text variant="eyebrow" tone="muted">
                  DATE
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.dateChips}
                  style={styles.flex}
                >
                  {[
                    { label: 'Today', value: today() },
                    {
                      label: 'Yesterday',
                      value: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
                    },
                  ].map((option) => (
                    <Chip
                      key={option.label}
                      label={option.label}
                      compact
                      selected={date === option.value}
                      onPress={() => setDate(option.value)}
                    />
                  ))}
                  <Chip
                    label={date === today() ? 'Pick a date' : formatDate(date, locale)}
                    icon="calendar-outline"
                    compact
                    selected={date !== today() && date !== new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)}
                    onPress={() => setDateOpen(true)}
                  />
                </ScrollView>
              </View>

              <TextField
                label="Description"
                placeholder="What is this entry for?"
                value={description}
                onChangeText={setDescription}
                icon="create-outline"
              />
              <TextField
                label="Tags"
                placeholder="rent, work (comma separated)"
                value={tags}
                onChangeText={setTags}
                icon="pricetags-outline"
              />
            </View>

            {tab === 'simple' ? (
              <View style={styles.fields}>
                <View style={styles.amountCard}>
                  <Text variant="eyebrow" tone="muted">
                    AMOUNT
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Amount ${amount === '' ? '0' : amount}`}
                    onPress={() => setActive('amount')}
                  
      style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
                    <Text
                      style={[
                        styles.amountValue,
                        { color: amountValue > 0n ? colors.foreground : colors.mutedForeground },
                      ]}
                      numberOfLines={1}
                    >
                      {amount === '' ? formatPaise(0n, { currency, locale }) : formatPaise(amountValue, { currency, locale })}
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.transferRow}>
                  <View style={styles.accountColumn}>
                    <Text variant="eyebrow" tone="muted">
                      FROM (CREDIT)
                    </Text>
                    <Chip
                      field
                      label={fromId === null ? 'Pick account' : nameOf(fromId)}
                      icon={fromId === null ? 'add' : 'arrow-up-circle-outline'}
                      onPress={() => setPicker({ target: 'from' })}
                    />
                  </View>
                  <Ionicons name="arrow-forward" size={20} color={colors.mutedForeground} />
                  <View style={styles.accountColumn}>
                    <Text variant="eyebrow" tone="muted">
                      TO (DEBIT)
                    </Text>
                    <Chip
                      field
                      label={toId === null ? 'Pick account' : nameOf(toId)}
                      icon={toId === null ? 'add' : 'arrow-down-circle-outline'}
                      onPress={() => setPicker({ target: 'to' })}
                    />
                  </View>
                </View>

                {isInvestment(accountById.get(fromId ?? -1)) || isInvestment(accountById.get(toId ?? -1)) ? (
                  <View style={styles.unitsRow}>
                    <Text variant="caption" tone="muted" style={styles.flex}>
                      Units bought or sold (optional)
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Units ${units === '' ? '0' : units}`}
                      onPress={() => setActive('units')}
                      style={({ pressed }) => [ styles.unitsCell, { borderColor: active === 'units' ? colors.primary : colors.border }, { opacity: pressed ? 0.6 : 1 } ]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
                      <Text style={{ color: units === '' ? colors.mutedForeground : colors.foreground, fontFamily: fontFamily.mono }}>
                        {units === '' ? '0' : units}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={styles.fields}>
                <View style={styles.linesHeader}>
                  <Text variant="eyebrow" tone="muted">
                    LINES · {rows.length}
                  </Text>
                  <Text variant="caption" tone="muted">
                    Debit one side, credit the other
                  </Text>
                </View>
                {rows.map((row, index) => (
                  <View key={row.key} style={[styles.lineCard, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                    <View style={styles.lineTop}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Account for line ${index + 1}`}
                        onPress={() => setPicker({ target: row.key })}
                        style={({ pressed }) => [ styles.flex, { opacity: pressed ? 0.6 : 1 } ]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
                        <Text variant="label" numberOfLines={1} color={row.accountId === null ? colors.mutedForeground : colors.foreground}>
                          {row.accountId === null ? 'Pick account' : nameOf(row.accountId)}
                        </Text>
                        <Text variant="caption" tone="muted" numberOfLines={1}>
                          {row.accountId === null
                            ? `${index + 1}. nothing posted yet`
                            : accountById.get(row.accountId)?.type
                              ? TYPE_LABEL[accountById.get(row.accountId)!.type] ?? accountById.get(row.accountId)!.type
                              : ''}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove line ${index + 1}`}
                        disabled={rows.length <= 2}
                        onPress={() => setRows((list) => list.filter((item) => item.key !== row.key))}
                        style={({ pressed }) => [ styles.remove, { opacity: pressed ? 0.6 : 1 } ]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
                        <Ionicons
                          name="close"
                          size={18}
                          color={rows.length <= 2 ? colors.mutedForeground : colors.expense}
                        />
                      </Pressable>
                    </View>
                    <View style={styles.cells}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Debit for line ${index + 1}`}
                        onPress={() => setActive(`row:${row.key}:debit`)}
                        style={({ pressed }) => [
                          styles.cell,
                          { borderColor: active === `row:${row.key}:debit` ? colors.primary : colors.border, opacity: pressed ? 0.6 : 1 },
                        ]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
                        <Text variant="eyebrow" tone="muted">
                          DR
                        </Text>
                        <Text style={[styles.cellValue, { color: row.debit === '' ? colors.mutedForeground : colors.foreground }]} numberOfLines={1}>
                          {row.debit === '' ? '0.00' : row.debit}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Credit for line ${index + 1}`}
                        onPress={() => setActive(`row:${row.key}:credit`)}
                        style={({ pressed }) => [
                          styles.cell,
                          { borderColor: active === `row:${row.key}:credit` ? colors.primary : colors.border, opacity: pressed ? 0.6 : 1 },
                        ]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
                        <Text variant="eyebrow" tone="muted">
                          CR
                        </Text>
                        <Text style={[styles.cellValue, { color: row.credit === '' ? colors.mutedForeground : colors.foreground }]} numberOfLines={1}>
                          {row.credit === '' ? '0.00' : row.credit}
                        </Text>
                      </Pressable>
                    </View>
                    {isInvestment(accountById.get(row.accountId ?? -1)) || row.units !== '' ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Units for line ${index + 1}`}
                        onPress={() => setActive('units')}
                        style={({ pressed }) => [ styles.unitsCell, styles.unitsWide, { borderColor: colors.border }, { opacity: pressed ? 0.6 : 1 } ]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
                        <Text variant="caption" tone="muted">
                          units
                        </Text>
                        <Text style={{ color: row.units === '' ? colors.mutedForeground : colors.foreground }}>
                          {row.units === '' ? '0' : row.units}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ))}
                <Button
                  label="Add split"
                  variant="outline"
                  icon="add-circle-outline"
                  onPress={() => setRows((list) => [...list, newRow()])}
                />
              </View>
            )}

            {errorText ? (
              <Text variant="caption" color={colors.expense} accessibilityLiveRegion="polite">
                {errorText}
              </Text>
            ) : null}
          </>
        )}
      </ScrollView>

      <View style={[styles.footer, { borderColor: colors.border, backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, space.sm) }]}>
        <JournalView
          journal={journal}
          nameOf={nameOf}
          currency={currency}
          locale={locale}
          compact
          emptyLabel="Fill both sides to see the journal"
        />
        <AmountKeypad
          currency={currency}
          decimals
          target={targetLabel}
          onKey={applyKey}
          onSave={() => void save()}
          saveLabel={mode === 'edit' ? 'Update' : 'Post'}
          saveHint={
            journal.debitTotal > 0n
              ? formatPaise(journal.debitTotal, {
                  currency,
                  locale,
                  bare: true,
                  decimals: journal.debitTotal % 100n === 0n ? 0 : undefined,
                })
              : undefined
          }
          disabled={saving}
          saving={saving}
        />
      </View>

      <AccountPicker
        visible={picker !== null}
        accounts={accounts}
        title={
          picker?.target === 'from'
            ? 'From (credit)'
            : picker?.target === 'to'
              ? 'To (debit)'
              : 'Line account'
        }
        types={pickerTypes(initialKind, tab, picker?.target)}
        onClose={() => setPicker(null)}
        onPick={pickAccount}
        onCreate={createAccount}
      />

      <Dialog
        visible={dateOpen && Platform.OS !== 'android'}
        title="Entry date"
        message="Pick the day this transaction happened."
        icon="calendar-outline"
        onClose={() => setDateOpen(false)}
        actions={[{ label: 'Done', onPress: () => setDateOpen(false), variant: 'filled' }]}
      >
        <DateTimePicker
          value={dateValue}
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          themeVariant={themeMode === 'light' ? 'light' : 'dark'}
          onChange={onDatePicked}
          accentColor={colors.primary}
        />
      </Dialog>

      {dateOpen && Platform.OS === 'android' ? (
        <DateTimePicker
          value={dateValue}
          mode="date"
          display="default"
          onChange={onDatePicked}
        />
      ) : null}

      <Dialog
        visible={deleteOpen}
        title="Delete this transaction?"
        message="The whole journal is removed and account balances go back."
        icon="trash-outline"
        iconColor={colors.expense}
        onClose={() => setDeleteOpen(false)}
        actions={[
          { label: 'Keep it', onPress: () => setDeleteOpen(false), variant: 'outline' },
          { label: 'Delete', onPress: () => void remove(), variant: 'danger', loading: deleteTransaction.isPending },
        ]}
      />
    </View>
  );
}

function formatDate(value: string, locale: string) {
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
}

const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'];

/** Which account types a Home shortcut should offer on each side. */
function pickerTypes(kind: EntryKind | undefined, tab: Tab, target: string | undefined): string[] | undefined {
  if (!kind || tab !== 'simple') return undefined;
  if (kind === 'EXPENSE') return target === 'to' ? ['EXPENSE'] : ['ASSET'];
  if (kind === 'INCOME') return target === 'from' ? ['INCOME'] : ['ASSET'];
  return ['ASSET'];
}

const ACCOUNT_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  bank: 'business-outline',
  savings: 'wallet-outline',
  current: 'card-outline',
  cash: 'cash-outline',
  wallet: 'wallet-outline',
  credit: 'card-outline',
  ASSET: 'wallet-outline',
  LIABILITY: 'card-outline',
  INCOME: 'trending-up-outline',
  EXPENSE: 'trending-down-outline',
  EQUITY: 'pie-chart-outline',
};

function accountIcon(account: Account): keyof typeof Ionicons.glyphMap {
  return (
    ACCOUNT_ICON[(account.subType ?? '').toLowerCase()] ??
    ACCOUNT_ICON[account.type] ??
    'ellipse-outline'
  );
}

function AccountPicker({
  visible,
  accounts,
  title,
  types,
  onClose,
  onPick,
  onCreate,
}: {
  visible: boolean;
  accounts: Account[];
  title: string;
  /** Limits the list, e.g. to expense accounts when recording an expense. */
  types?: string[];
  onClose: () => void;
  onPick: (account: Account) => void;
  onCreate: (name: string, type: string) => Promise<Account | null>;
}) {
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState(types?.[0] ?? 'ASSET');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setQuery('');
    setCreating(false);
    setName('');
    setType(types?.[0] ?? 'ASSET');
  }, [visible, types]);

  const scoped = types ? accounts.filter((account) => types.includes(account.type)) : accounts;
  const filtered = scoped.filter((account) => account.name.toLowerCase().includes(query.trim().toLowerCase()));
  const groups = (types ?? ACCOUNT_TYPES).filter((accountType) =>
    filtered.some((account) => account.type === accountType),
  );

  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const created = await onCreate(name.trim(), type);
    setBusy(false);
    if (created) onPick(created);
  };

  return (
    <Dialog
      visible={visible}
      title={title}
      message={creating ? 'New account' : `${scoped.length} accounts available`}
      onClose={onClose}
      actions={[{ label: 'Close', onPress: onClose, variant: 'outline' }]}
    >
      {creating ? (
        <View style={styles.createForm}>
          <TextField placeholder="Account name" value={name} onChangeText={setName} autoFocus />
          <View style={styles.chipWrap}>
            {(types ?? ACCOUNT_TYPES).map((option) => (
              <Chip
                key={option}
                label={TYPE_LABEL[option] ?? option}
                selected={type === option}
                onPress={() => setType(option)}
              />
            ))}
          </View>
          <View style={styles.createActions}>
            <Button label="Cancel" variant="outline" onPress={() => setCreating(false)} />
            <Button
              label="Create"
              icon="add"
              onPress={() => void submit()}
              loading={busy}
              disabled={!name.trim()}
            />
          </View>
        </View>
      ) : (
        <>
          <TextField placeholder="Search accounts" value={query} onChangeText={setQuery} icon="search-outline" bare />
          <ScrollView
            style={styles.accountList}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            {groups.map((accountType) => (
              <View key={accountType} style={styles.accountGroup}>
                <Text variant="eyebrow" tone="muted">
                  {TYPE_LABEL[accountType] ?? accountType}
                </Text>
                {filtered
                  .filter((account) => account.type === accountType)
                  .map((account) => (
                    <Pressable
                      key={account.id}
                      accessibilityRole="button"
                      accessibilityLabel={account.name}
                      onPress={() => onPick(account)}
                      style={({ pressed }) => [
                        styles.accountItem,
                        { borderColor: colors.border, backgroundColor: pressed ? colors.surfaceStrong : 'transparent' },
                      ]}
                    >
                      <View
                        style={[
                          styles.accountIcon,
                          { backgroundColor: colors.surfaceStrong, borderColor: colors.border },
                        ]}
                      >
                        <Ionicons name={accountIcon(account)} size={17} color={colors.primaryStrong} />
                      </View>
                      <Text variant="body" numberOfLines={1} style={styles.flex}>
                        {account.name}
                      </Text>
                      <Text variant="caption" tone="muted">
                        {account.subType ?? TYPE_LABEL[account.type] ?? account.type}
                      </Text>
                    </Pressable>
                  ))}
              </View>
            ))}
            {filtered.length === 0 ? (
              <Text variant="caption" tone="muted" style={styles.accountEmpty}>
                {query ? `No account matches “${query}”.` : 'No accounts of this kind yet.'}
              </Text>
            ) : null}
          </ScrollView>
          <Button label="New account" variant="outline" icon="add" onPress={() => setCreating(true)} />
        </>
      )}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.md, gap: space.md },
  fields: { gap: space.sm },
  flex: { flex: 1 },
  dateRow: { gap: 6 },
  dateChips: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: space.sm },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  amountCard: {
    gap: 2,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  amountValue: { fontFamily: fontFamily.mono, fontSize: 32 * fontScaleFactor(), lineHeight: 40 * fontScaleFactor() },
  transferRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  accountColumn: { flex: 1, gap: 6 },
  unitsRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  unitsCell: {
    minWidth: 96,
    paddingHorizontal: space.sm,
    paddingVertical: 8,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
  },
  unitsWide: { flexDirection: 'row', gap: 8, justifyContent: 'space-between', alignSelf: 'flex-start' },
  linesHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lineCard: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, padding: space.sm, gap: space.sm },
  lineTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  remove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  cells: { flexDirection: 'row', gap: space.sm },
  cell: {
    flex: 1,
    minHeight: 52,
    paddingHorizontal: space.sm,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
    justifyContent: 'center',
    gap: 2,
  },
  cellValue: { fontFamily: fontFamily.mono, fontSize: 16 * fontScaleFactor(), lineHeight: 20 * fontScaleFactor() },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.xs },
  accountList: { maxHeight: 320 },
  accountGroup: { gap: 6, marginTop: space.sm },
  accountItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 44,
    paddingHorizontal: space.sm,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  accountEmpty: { paddingVertical: space.md, textAlign: 'center' },
  accountIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.xs,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createForm: { gap: space.md },
  createActions: { flexDirection: 'row', gap: space.sm, justifyContent: 'flex-end' },
});
