import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useGetAccounts } from '../src/hooks/useQueries';
import { useCompleteRecon, useReconLines, useReconSummary, useUndoRecon } from '../src/hooks/useFinance';
import { decimalToMinor, minor } from '../src/lib/money';
import { formatDate } from '../src/lib/format';

export default function ReconcileScreen() {
  const { colors, locale, currency } = useTheme();
  const snackbar = useSnackbar();
  const { data: accounts, isError: accountsError, isRefetching: accountsRefetching, refetch: refetchAccounts } = useGetAccounts();
  const [accountId, setAccountId] = useState<number | null>(null);
  const [showAccounts, setShowAccounts] = useState(true);
  const [status, setStatus] = useState<'all' | 'cleared' | 'uncleared'>('uncleared');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [statement, setStatement] = useState('');

  const summary = useReconSummary(accountId);
  const lines = useReconLines(accountId, status);
  const complete = useCompleteRecon();
  const undo = useUndoRecon();

  const account = accounts?.find((entry) => entry.id === accountId);
  const bankAccounts = useMemo(
    () => (accounts ?? []).filter((entry) => entry.type === 'ASSET' || entry.type === 'LIABILITY'),
    [accounts],
  );

  const toggle = (splitId: number) => {
    const next = new Set(selected);
    if (next.has(splitId)) next.delete(splitId);
    else next.add(splitId);
    setSelected(next);
  };

  const confirmComplete = async () => {
    if (!accountId) return;
    if (selected.size === 0) {
      snackbar.show({ message: 'Tick the entries that appear on the statement' });
      return;
    }
    try {
      await complete.mutateAsync({
        accountId,
        splitIds: [...selected],
        statementBalance: statement ? statement.replace(/,/g, '') : undefined,
      });
      setSelected(new Set());
      setStatement('');
      snackbar.show({ message: 'Reconciliation saved' });
    } catch (error) {
      snackbar.show({ message: 'Could not save the reconciliation', tone: 'expense' });
    }
  };

  const undoSelected = async () => {
    if (!accountId || selected.size === 0) return;
    try {
      await undo.mutateAsync({ accountId, splitIds: [...selected] });
      setSelected(new Set());
      snackbar.show({ message: 'Marked as uncleared again' });
    } catch (error) {
      snackbar.show({ message: 'Could not undo those entries', tone: 'expense' });
    }
  };

  const rows = lines.data ?? [];
  const difference = useMemo(() => {
    if (!summary.data || !statement) return null;
    const statementMinor = decimalToMinor(statement.replace(/,/g, '') || '0', currency);
    return statementMinor - minor(summary.data.ledgerBalance);
  }, [summary.data, statement, currency]);

  return (
    <Screen
      title={account ? account.name : 'Reconcile'}
      eyebrow="Against the statement"
      info="reconcile"
      refreshing={accountsRefetching || lines.isRefetching}
      onRefresh={() => {
        void refetchAccounts();
        if (accountId) {
          void summary.refetch();
          void lines.refetch();
        }
      }}
      right={
        <Button
          label={account ? 'Change' : 'Pick account'}
          variant="ghost"
          size="sm"
          icon="swap-horizontal"
          onPress={() => setShowAccounts(true)}
        />
      }
      headerExtra={
        accountId ? (
          <Card padding={space.xl} style={{ gap: space.sm }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <View style={{ gap: 2 }}>
                <Text variant="eyebrow" tone="muted">
                  LEDGER BALANCE
                </Text>
                <Money value={minor(summary.data?.ledgerBalance ?? 0)} size="title" />
              </View>
              <View style={{ gap: 2, alignItems: 'flex-end' }}>
                <Text variant="eyebrow" tone="muted">
                  UNCLEARED
                </Text>
                <Money
                  value={minor(summary.data?.unclearedBalance ?? 0)}
                  size="title"
                  tone={minor(summary.data?.unclearedBalance ?? 0) < 0n ? 'expense' : 'muted'}
                />
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
              <Chip label={`${summary.data?.clearedCount ?? 0} cleared`} tone={colors.surfaceStrong} toneText={colors.income} />
              <Chip label={`${summary.data?.unclearedCount ?? 0} uncleared`} />
              {summary.data?.lastReconciledAt ? (
                <Chip label={`Last ${formatDate(summary.data.lastReconciledAt, locale)}`} />
              ) : null}
            </View>
          </Card>
        ) : undefined
      }
    >
      {accountsError ? (
        <ErrorState message="Could not load accounts." onRetry={() => void refetchAccounts()} />
      ) : !accountId ? (
        <EmptyState
          icon="checkmark-done-outline"
          title="Choose an account"
          body="Reconciliation compares your ledger with a bank statement, entry by entry."
          actionLabel="Pick an account"
          onAction={() => setShowAccounts(true)}
        />
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
            <Chip label="Uncleared" selected={status === 'uncleared'} onPress={() => setStatus('uncleared')} />
            <Chip label="Cleared" selected={status === 'cleared'} onPress={() => setStatus('cleared')} />
            <Chip label="All" selected={status === 'all'} onPress={() => setStatus('all')} />
          </View>

          {lines.isError ? (
            <ErrorState message="Could not load statement entries." onRetry={() => void lines.refetch()} />
          ) : lines.isLoading ? (
            <SkeletonList rows={6} />
          ) : rows.length === 0 ? (
            <EmptyState
              icon="sparkles-outline"
              title={status === 'uncleared' ? 'Everything is reconciled' : 'No entries here'}
              body={
                status === 'uncleared'
                  ? 'Every posting on this account has been matched to a statement.'
                  : 'Try another filter, or post a transaction first.'
              }
            />
          ) : (
            <View style={{ gap: space.sm }}>
              <SectionHeader title={`${rows.length} entries`} hint="Tick what the bank already shows" />
              <Card padding={0}>
                {rows.map((line, index) => {
                  const amount = decimalToMinor(line.amount);
                  const isSelected = selected.has(line.splitId);
                  return (
                    <ListItem
                      key={line.splitId}
                      title={line.description}
                      subtitle={formatDate(line.date, locale)}
                      meta={line.status.toLowerCase()}
                      icon={isSelected ? 'checkbox' : 'square-outline'}
                      iconTone={isSelected ? colors.primary : colors.mutedForeground}
                      trailing={<Money value={amount} size="body" tone={amount >= 0n ? 'income' : 'expense'} />}
                      divider={index < rows.length - 1}
                      onPress={() => toggle(line.splitId)}
                    />
                  );
                })}
              </Card>
            </View>
          )}

          <Card padding={space.lg} style={{ gap: space.md }}>
            <TextField
              label="Statement closing balance"
              value={statement}
              onChangeText={setStatement}
              placeholder="0.00"
              keyboardType="decimal-pad"
              amount
              hint="Optional. We compare it with the ledger and show the gap."
            />
            {difference !== null ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text variant="caption" tone="muted">
                  Difference
                </Text>
                <Money value={difference} size="title" tone={difference === 0n ? 'income' : 'expense'} />
              </View>
            ) : null}
            <Button
              label={complete.isPending ? 'Saving…' : `Mark ${selected.size} cleared`}
              fullWidth
              size="lg"
              icon="checkmark-done"
              loading={complete.isPending}
              disabled={selected.size === 0}
              onPress={() => void confirmComplete()}
            />
            <Button
              label="Undo selected"
              variant="ghost"
              icon="arrow-undo-outline"
              disabled={selected.size === 0}
              onPress={() => void undoSelected()}
            />
          </Card>
        </>
      )}

      <Sheet
        visible={showAccounts}
        onClose={() => setShowAccounts(false)}
        title="Which account?"
        description="Assets and liabilities can be reconciled."
      >
        <Card padding={0}>
          {bankAccounts.map((entry, index) => (
            <ListItem
              key={entry.id}
              title={entry.name}
              subtitle={entry.type.toLowerCase()}
              icon={entry.type === 'LIABILITY' ? 'card-outline' : 'wallet-outline'}
              iconTone={entry.id === accountId ? colors.primary : colors.mutedForeground}
              trailing={<Money value={minor(entry.balance)} size="body" />}
              divider={index < bankAccounts.length - 1}
              onPress={() => {
                setAccountId(entry.id);
                setSelected(new Set());
                setShowAccounts(false);
              }}
            />
          ))}
        </Card>
      </Sheet>
    </Screen>
  );
}
