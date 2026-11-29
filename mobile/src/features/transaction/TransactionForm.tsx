import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  DetailRow,
  Dialog,
  Divider,
  InlineBanner,
  Money,
  SectionHeader,
  SegmentedControl,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../design-system';
import { radius, space } from '../../design-system/tokens';
import {
  Transaction,
  transactionAmount,
  transactionKind,
  useAddTransaction,
  useDeleteTransaction,
  useEditTransaction,
  useGetAccounts,
  useGetTransactions,
  useRestoreTransaction,
} from '../../hooks/useQueries';
import {
  currencySymbol,
  formatPaise,
  majorToMinor,
  minor,
  minorToDecimal,
  splitEvenly,
  sumPaise,
  Paise,
} from '../../lib/money';
import { errorMessage, notifyError } from '../../lib/notify';
import { selectionHaptic } from '../../lib/haptics';

type Kind = 'EXPENSE' | 'INCOME' | 'TRANSFER';

interface CategoryLine {
  accountId: number | null;
  amount: string;
}

export interface TransactionFormProps {
  mode: 'create' | 'edit';
  initial?: Transaction;
  defaultKind?: Kind;
  onDone?: () => void;
}

/**
 * Amount-first transaction entry shared by create and edit. Double-entry is built here: the category
 * lines are debits, the funding account line is the balancing credit, so the ledger always sums to
 * zero before anything is sent.
 */
export function TransactionForm({ mode, initial, defaultKind, onDone }: TransactionFormProps) {
  const router = useRouter();
  const { colors, currency, locale } = useTheme();
  const snackbar = useSnackbar();
  const accounts = useGetAccounts();
  const history = useGetTransactions();
  const add = useAddTransaction();
  const edit = useEditTransaction();
  const remove = useDeleteTransaction();
  const restore = useRestoreTransaction();

  const assetAccounts = useMemo(
    () => (accounts.data ?? []).filter((account) => account.type === 'ASSET'),
    [accounts.data],
  );
  const expenseAccounts = useMemo(
    () => (accounts.data ?? []).filter((account) => account.type === 'EXPENSE'),
    [accounts.data],
  );
  const incomeAccounts = useMemo(
    () => (accounts.data ?? []).filter((account) => account.type === 'INCOME'),
    [accounts.data],
  );

  const initialKind: Kind = initial ? (transactionKind(initial) as Kind) : defaultKind ?? 'EXPENSE';
  const initialAmount = initial ? transactionAmount(initial) : 0n;
  const initialAsset = initial?.splits.find((split) => split.account?.type === 'ASSET')?.accountId ?? null;
  const initialCounter =
    initial?.splits.find((split) => split.account?.type === (initialKind === 'INCOME' ? 'INCOME' : 'EXPENSE'))
      ?.accountId ?? null;

  const [kind, setKind] = useState<Kind>(initialKind);
  const [amountText, setAmountText] = useState(initialAmount ? minorToDecimal(initialAmount, currency) : '');
  const [assetId, setAssetId] = useState<number | null>(initialAsset);
  const [counterId, setCounterId] = useState<number | null>(initialCounter);
  const [transferTo, setTransferTo] = useState<number | null>(
    initialKind === 'TRANSFER' && initial
      ? initial.splits.find((split) => split.account?.type === 'ASSET' && split.accountId !== initialAsset)?.accountId ?? null
      : null,
  );
  const [description, setDescription] = useState(initial?.description ?? '');
  const [date, setDate] = useState<Date>(initial ? new Date(initial.date) : new Date());
  const [splitting, setSplitting] = useState(false);
  const [lines, setLines] = useState<CategoryLine[]>([]);
  const [attempted, setAttempted] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const total = majorToMinor(amountText, currency);
  const lineAccounts = kind === 'INCOME' ? incomeAccounts : expenseAccounts;
  const lineTotal = sumPaise(lines.map((line) => majorToMinor(line.amount, currency)));
  const remaining = total - lineTotal;

  const errors = {
    amount: total <= 0n ? 'Enter an amount greater than zero' : null,
    asset: assetId === null ? (kind === 'INCOME' ? 'Choose the account it lands in' : 'Choose the account it leaves') : null,
    counter:
      counterId === null && !splitting ? (kind === 'INCOME' ? 'Choose an income head' : 'Choose a category') : null,
    transfer: kind === 'TRANSFER' && transferTo === null ? 'Choose the destination account' : null,
    lines:
      splitting && (lines.length === 0 || lines.some((line) => line.accountId === null || majorToMinor(line.amount, currency) <= 0n))
        ? 'Every split line needs an account and an amount'
        : splitting && remaining !== 0n
          ? `Split lines are ${formatPaise(remaining, { currency, locale })} away from the total`
          : null,
    transferSame:
      kind === 'TRANSFER' && transferTo !== null && transferTo === assetId
        ? 'Pick two different accounts'
        : null,
  };
  const valid = !Object.values(errors).some(Boolean);

  const suggestions = useMemo(() => {
    const seen = new Set<string>();
    for (const entry of history.data ?? []) {
      const label = entry.description?.trim();
      if (label && label.length > 2 && !seen.has(label.toLowerCase())) seen.add(label.toLowerCase());
      if (seen.size >= 6) break;
    }
    return [...seen].slice(0, 6).map((value) => value.replace(/\b\w/g, (char) => char.toUpperCase()));
  }, [history.data]);

  const buildSplits = () => {
    if (kind === 'TRANSFER') {
      return [
        { accountId: assetId as number, amount: (-total).toString() },
        { accountId: transferTo as number, amount: total.toString() },
      ];
    }
    const categorySplits = splitting && lines.length > 0
      ? lines.map((line) => ({
          accountId: line.accountId as number,
          amount: (kind === 'INCOME' ? -majorToMinor(line.amount, currency) : majorToMinor(line.amount, currency)).toString(),
        }))
      : [
          {
            accountId: counterId as number,
            amount: (kind === 'INCOME' ? -total : total).toString(),
          },
        ];
    const pool = sumPaise(categorySplits.map((split) => minor(split.amount)));
    const balancing = { accountId: assetId as number, amount: (-pool).toString() };
    return [...categorySplits, balancing];
  };

  const save = () => {
    setAttempted(true);
    if (!valid) {
      notifyError('Check the highlighted fields');
      return;
    }
    const payload = {
      description: description.trim() || lineAccounts.find((account) => account.id === counterId)?.name || (kind === 'TRANSFER' ? 'Transfer' : 'Transaction'),
      date,
      splits: buildSplits(),
      status: 'COMPLETED' as const,
    };
    if (mode === 'edit' && initial) {
      edit.mutate(
        { id: initial.id, ...payload },
        {
          onSuccess: () => {
            snackbar.show({ message: 'Transaction updated', tone: 'income' });
            onDone ? onDone() : router.back();
          },
          onError: (error) => notifyError(errorMessage(error, 'Could not save changes')),
        },
      );
    } else {
      add.mutate(payload, {
        onSuccess: () => {
          snackbar.show({ message: 'Transaction saved', tone: 'income' });
          onDone ? onDone() : router.back();
        },
        onError: (error) => notifyError(errorMessage(error, 'Could not save that transaction')),
      });
    }
  };

  const shiftDate = (days: number) => {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    setDate(next);
  };

  const symbol = currencySymbol(currency, locale);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <SegmentedControl
          options={[
            { value: 'EXPENSE', label: 'Expense' },
            { value: 'INCOME', label: 'Income' },
            { value: 'TRANSFER', label: 'Transfer' },
          ]}
          value={kind}
          onChange={(next) => {
            setKind(next);
            setCounterId(null);
            setSplitting(false);
            setLines([]);
          }}
        />

        <Card variant="tonal">
          <TextField
            label="Amount"
            amount
            autoFocus={mode === 'create'}
            prefix={symbol}
            placeholder="0.00"
            keyboardType="decimal-pad"
            value={amountText}
            onChangeText={(text) => setAmountText(text.replace(/[^\d.]/g, ''))}
            error={attempted ? errors.amount ?? undefined : undefined}
          />
          {total > 0n ? (
            <View style={{ marginTop: space.sm }}>
              <Text variant="caption" tone="muted">
                Recording {kind === 'TRANSFER' ? 'a transfer of' : kind === 'INCOME' ? 'income of' : 'an expense of'}{' '}
                <Text variant="caption" tone="default" tabular monoSize="caption">
                  {formatPaise(total, { currency, locale })}
                </Text>
              </Text>
            </View>
          ) : null}
        </Card>

        <SectionHeader
          title={kind === 'INCOME' ? 'Lands in' : kind === 'TRANSFER' ? 'From account' : 'Paid from'}
          eyebrow="Account"
        />
        <View style={styles.chips}>
          {assetAccounts.map((account) => (
            <Chip
              key={account.id}
              label={account.name}
              selected={assetId === account.id}
              onPress={() => setAssetId(account.id)}
              trailing={undefined}
            />
          ))}
          {assetAccounts.length === 0 ? (
            <Button label="Add an account first" variant="outline" size="sm" onPress={() => router.push('/add-account')} />
          ) : null}
        </View>

        {kind !== 'TRANSFER' ? (
          <>
            <SectionHeader
              title={kind === 'INCOME' ? 'Income head' : 'Category'}
              eyebrow={splitting ? 'Split across categories' : 'One category'}
              action={
                <Button
                  label={splitting ? 'Single' : 'Split'}
                  variant="ghost"
                  size="sm"
                  icon={splitting ? 'remove' : 'git-branch-outline'}
                  onPress={() => {
                    if (!splitting && total > 0n) {
                      const even = splitEvenly(total, 2);
                      setLines(even.map((part) => ({ accountId: null, amount: minorToDecimal(part, currency) })));
                    }
                    setSplitting((previous) => !previous);
                  }}
                />
              }
            />
            {splitting ? (
              <Card variant="outline">
                <View style={{ gap: space.md }}>
                  {lines.map((line, index) => (
                    <View key={index} style={{ gap: space.sm }}>
                      <View style={styles.lineHeader}>
                        <Text variant="caption" tone="muted">
                          Line {index + 1}
                        </Text>
                        {lines.length > 2 ? (
                          <Button
                            label="Remove"
                            variant="ghost"
                            size="sm"
                            onPress={() => setLines(lines.filter((_, position) => position !== index))}
                          />
                        ) : null}
                      </View>
                      <View style={styles.chips}>
                        {lineAccounts.slice(0, 8).map((account) => (
                          <Chip
                            key={account.id}
                            label={account.name}
                            selected={line.accountId === account.id}
                            compact
                            onPress={() =>
                              setLines(lines.map((entry, position) => (position === index ? { ...entry, accountId: account.id } : entry)))
                            }
                          />
                        ))}
                      </View>
                      <TextField
                        label=""
                        amount
                        prefix={symbol}
                        keyboardType="decimal-pad"
                        value={line.amount}
                        onChangeText={(text) =>
                          setLines(lines.map((entry, position) => (position === index ? { ...entry, amount: text.replace(/[^\d.]/g, '') } : entry)))
                        }
                        accessibilityLabel={`Split line ${index + 1} amount`}
                      />
                    </View>
                  ))}
                  <View style={{ flexDirection: 'row', gap: space.sm }}>
                    <Button
                      label="Add line"
                      variant="tonal"
                      size="sm"
                      icon="add"
                      onPress={() => setLines([...lines, { accountId: null, amount: '' }])}
                    />
                    <Button
                      label="Balance evenly"
                      variant="ghost"
                      size="sm"
                      onPress={() => {
                        const even = splitEvenly(total, lines.length);
                        setLines(lines.map((line, index) => ({ ...line, amount: minorToDecimal(even[index], currency) })));
                      }}
                    />
                  </View>
                  <Divider />
                  <DetailRow label="Entered" value={formatPaise(lineTotal, { currency, locale })} />
                  <DetailRow
                    label="Left to allocate"
                    value={formatPaise(remaining, { currency, locale })}
                    valueColor={remaining === 0n ? colors.income : colors.expense}
                  />
                  {attempted && errors.lines ? (
                    <Text variant="caption" tone="expense">
                      {errors.lines}
                    </Text>
                  ) : null}
                </View>
              </Card>
            ) : (
              <View style={styles.chips}>
                {lineAccounts.map((account) => (
                  <Chip
                    key={account.id}
                    label={account.name}
                    selected={counterId === account.id}
                    onPress={() => setCounterId(account.id)}
                  />
                ))}
                {lineAccounts.length === 0 ? (
                  <InlineBanner
                    title="No expense categories yet"
                    body="Create one in More → Categories, or set up the starter chart."
                  />
                ) : null}
              </View>
            )}
          </>
        ) : (
          <>
            <SectionHeader title="To account" eyebrow="Destination" />
            <View style={styles.chips}>
              {assetAccounts
                .filter((account) => account.id !== assetId)
                .map((account) => (
                  <Chip
                    key={account.id}
                    label={account.name}
                    selected={transferTo === account.id}
                    onPress={() => setTransferTo(account.id)}
                  />
                ))}
            </View>
          </>
        )}

        <SectionHeader title="Details" eyebrow="Optional, but it helps search" />
        <TextField
          label="Description"
          placeholder={kind === 'TRANSFER' ? 'Moving money between accounts' : 'What was this for?'}
          value={description}
          onChangeText={setDescription}
          maxLength={140}
        />
        {suggestions.length > 0 ? (
          <View style={styles.chips}>
            {suggestions.map((suggestion) => (
              <Chip key={suggestion} label={suggestion} compact onPress={() => setDescription(suggestion)} />
            ))}
          </View>
        ) : null}

        <View style={styles.dateRow}>
          <Button label="Yesterday" variant="ghost" size="sm" icon="arrow-back" onPress={() => shiftDate(-1)} />
          <Text variant="label">
            {date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })}
          </Text>
          <Button
            label={date.toDateString() === new Date().toDateString() ? 'Today' : 'Next day'}
            variant="ghost"
            size="sm"
            iconRight="arrow-forward"
            onPress={() => {
              void selectionHaptic();
              shiftDate(1);
            }}
          />
        </View>

        {attempted && !valid ? (
          <InlineBanner
            tone="expense"
            title="Almost there"
            body={Object.values(errors).filter(Boolean).join(' · ')}
          />
        ) : null}

        <Button
          label={mode === 'edit' ? 'Save changes' : 'Save transaction'}
          icon="checkmark"
          fullWidth
          size="lg"
          loading={add.isPending || edit.isPending}
          onPress={save}
        />
        {mode === 'edit' && initial ? (
          <Button label="Move to trash" variant="ghost" icon="trash-outline" fullWidth onPress={() => setConfirmDelete(true)} />
        ) : null}
        <View style={{ height: space.xxxl }} />
      </ScrollView>

      <Dialog
        visible={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Move to trash?"
        message="You can undo this right after, or restore it from Trash later."
        icon="trash-outline"
        iconColor={colors.expense}
        actions={[
          {
            label: 'Move to trash',
            variant: 'danger',
            loading: remove.isPending,
            onPress: () => {
              if (!initial) return;
              remove.mutate(initial.id, {
                onSuccess: () => {
                  setConfirmDelete(false);
                  snackbar.show({
                    message: 'Moved to trash',
                    actionLabel: 'Undo',
                    tone: 'expense',
                    onAction: () => restore.mutate(initial.id),
                  });
                  onDone ? onDone() : router.back();
                },
                onError: (error) => notifyError(errorMessage(error, 'Could not delete that transaction')),
              });
            },
          },
          { label: 'Keep it', variant: 'tonal', onPress: () => setConfirmDelete(false) },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.xl, gap: space.lg, paddingBottom: 160 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  lineHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: radius.md,
  },
});
