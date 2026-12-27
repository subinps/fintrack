import React from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  GroupedItem,
  ListItem,
  Money,
  ScreenList,
  SectionHeader,
  SkeletonList,
  Text,
  groupPosition,
  useTheme,
} from '../../src/design-system';
import { alpha, space } from '../../src/design-system/tokens';
import { useGetAccounts, useGetLedger } from '../../src/hooks/useQueries';
import { decimalToMinor, minor } from '../../src/lib/money';
import { formatDate } from '../../src/lib/format';

type Entry = {
  id: number;
  description?: string;
  date: string;
  debit?: string | null;
  credit?: string | null;
  balance?: string | number | null;
  transactionId?: number | null;
  accountInvolved?: string | null;
};

export default function LedgerScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const router = useRouter();
  const { colors, locale } = useTheme();
  const rawId = Array.isArray(id) ? id[0] : id;
  const parsedId = rawId ? Number(rawId) : NaN;
  const accountId = Number.isInteger(parsedId) && parsedId > 0 ? parsedId : 0;

  const { data: accounts, isLoading: accountsLoading } = useGetAccounts();
  const account = accountId > 0 ? accounts?.find((entry) => entry.id === accountId) : undefined;
  // Deleted or archived elsewhere, or malformed link: do not strand the user on an empty ledger.
  const accountMissing = accountId <= 0 || (!accountsLoading && accounts !== undefined && !account);
  const { data: ledger, isLoading, error, isRefetching, refetch } = useGetLedger(accountId);

  const isCreditNormal = account?.type === 'LIABILITY' || account?.type === 'INCOME';
  const entries = (ledger ?? []) as Entry[];

  return (
    <ScreenList
      title={account?.name ?? 'Ledger'}
      eyebrow={account?.subType ? account.subType.replace(/[-_]/g, ' ') : (account?.type ?? 'Account').toLowerCase()}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      right={
        accountId > 0 && !accountMissing ? (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button
              label="History"
              variant="ghost"
              size="sm"
              icon="time-outline"
              onPress={() => router.push(`/account-history/${accountId}`)}
            />
            <Button
              label="Edit"
              variant="outline"
              size="sm"
              icon="create-outline"
              onPress={() => router.push(`/edit-account/${accountId}`)}
            />
          </View>
        ) : undefined
      }
      headerExtra={
        (() => {
          const rawBalance = minor(account?.balance ?? 0);
          const isLiability = account?.type === 'LIABILITY';
          const displayBalance = isLiability ? -rawBalance : rawBalance;
          const isCreditBalance = isLiability && rawBalance > 0n;
          return (
            <Card padding={space.xl} style={{ gap: space.xs }}>
              <Text variant="eyebrow" tone="muted">
                {isLiability ? (isCreditBalance ? 'CREDIT BALANCE' : 'AMOUNT OWED') : 'CURRENT BALANCE'}
              </Text>
              <Money
                value={isCreditBalance ? rawBalance : displayBalance}
                size="display"
                tone={
                  isCreditBalance
                    ? 'income'
                    : isLiability
                      ? displayBalance > 0n ? 'expense' : 'muted'
                      : account?.type === 'EXPENSE'
                        ? 'expense'
                        : 'income'
                }
                animate
              />
              <View style={{ flexDirection: 'row', gap: space.xs }}>
                <Chip label={`${entries.length} entries`} />
                <Chip
                  label={isCreditBalance ? 'Credit balance' : isCreditNormal ? 'Owed increases on credit' : 'Balance increases on debit'}
                  tone={isCreditBalance ? alpha(colors.income, 0.14) : colors.primarySoft}
                  toneText={isCreditBalance ? colors.income : colors.primary}
                />
              </View>
            </Card>
          );
        })()
      }
      data={isLoading ? [] : entries}
      estimatedItemSize={72}
      keyExtractor={(entry) => String(entry.id)}
      overrideItemLayout={(layout) => {
        layout.size = 72;
      }}
      extraData={isCreditNormal}
      header={
        entries.length > 0 ? (
          <SectionHeader title="Entries" hint="Newest first · tap to open the transaction" />
        ) : null
      }
      empty={
        accountMissing ? (
          <EmptyState
            icon="wallet-outline"
            title="This account no longer exists"
            body="It may have been deleted or archived. Your other accounts are unchanged."
            actionLabel="Back to accounts"
            onAction={() => router.replace('/(tabs)/accounts')}
          />
        ) : error ? (
          <ErrorState message="Could not load ledger entries." onRetry={() => void refetch()} />
        ) : isLoading ? (
          <SkeletonList rows={6} />
        ) : (
          <EmptyState
            icon="documents-outline"
            title="No entries yet"
            body="Transactions that touch this account land here in the order they were posted."
            actionLabel="Add transaction"
            onAction={() => router.push('/add-transaction')}
          />
        )
      }
      footer={
        entries.length > 0 ? (
          <Card padding={0}>
            <ListItem
              title="Reconcile this account"
              subtitle="Match entries against a bank statement"
              icon="checkmark-done-outline"
              iconTone={colors.primary}
              chevron
              onPress={() => router.push('/reconcile')}
            />
          </Card>
        ) : null
      }
      renderItem={(entry, index) => {
        const debit = entry.debit ? decimalToMinor(entry.debit) : 0n;
        const credit = entry.credit ? decimalToMinor(entry.credit) : 0n;
        const inflow = isCreditNormal ? credit : debit;
        const outflow = isCreditNormal ? debit : credit;
        const amount = inflow > 0n ? inflow : -outflow;
        const position = groupPosition(index, entries.length);
        const rawTxId = Number(entry.transactionId);
        const validTxId = Number.isInteger(rawTxId) && rawTxId > 0 ? rawTxId : null;
        return (
          <GroupedItem position={position} gapAfter={space.sm}>
            <ListItem
              title={entry.description ?? 'Entry'}
              subtitle={[formatDate(entry.date, locale), entry.accountInvolved].filter(Boolean).join(' · ')}
              icon={amount >= 0n ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'}
              iconTone={amount >= 0n ? colors.income : colors.expense}
              trailing={<Money value={amount} size="body" tone={amount >= 0n ? 'income' : 'expense'} />}
              chevron={validTxId !== null}
              onPress={
                validTxId !== null
                  ? () => router.push(`/edit-transaction/${validTxId}`)
                  : undefined
              }
            />
          </GroupedItem>
        );
      }}
    />
  );
}
