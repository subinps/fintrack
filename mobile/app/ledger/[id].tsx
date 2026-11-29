import React from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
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
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors, locale } = useTheme();
  const accountId = Number(id);

  const { data: accounts } = useGetAccounts();
  const account = accounts?.find((entry) => entry.id === accountId);
  const { data: ledger, isLoading, isRefetching, refetch } = useGetLedger(accountId);

  const isCreditNormal = account?.type === 'LIABILITY' || account?.type === 'INCOME';
  const entries = (ledger ?? []) as Entry[];

  return (
    <Screen
      title={account?.name ?? 'Ledger'}
      eyebrow={account?.subType ? account.subType.replace(/[-_]/g, ' ') : (account?.type ?? 'Account').toLowerCase()}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      right={
        <View style={{ flexDirection: 'row', gap: space.xs }}>
          <Button
            label="History"
            variant="ghost"
            size="sm"
            icon="time-outline"
            onPress={() => router.push({ pathname: '/account-history/[id]', params: { id: accountId } })}
          />
          <Button
            label="Edit"
            variant="outline"
            size="sm"
            icon="create-outline"
            onPress={() => router.push({ pathname: '/edit-account/[id]', params: { id: accountId } })}
          />
        </View>
      }
      headerExtra={
        <Card padding={space.xl} style={{ gap: space.xs }}>
          <Text variant="eyebrow" tone="muted">
            CURRENT BALANCE
          </Text>
          <Money
            value={minor(account?.balance ?? 0)}
            size="display"
            tone={account?.type === 'LIABILITY' || account?.type === 'EXPENSE' ? 'expense' : 'income'}
            animate
          />
          <View style={{ flexDirection: 'row', gap: space.xs }}>
            <Chip label={`${entries.length} entries`} />
            <Chip
              label={isCreditNormal ? 'Credit normal' : 'Debit normal'}
              tone={colors.primarySoft}
              toneText={colors.primary}
            />
          </View>
        </Card>
      }
    >
      {isLoading ? (
        <SkeletonList rows={6} />
      ) : entries.length === 0 ? (
        <EmptyState
          icon="documents-outline"
          title="No entries yet"
          body="Transactions that touch this account land here in the order they were posted."
          actionLabel="Add transaction"
          onAction={() => router.push('/add-transaction')}
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader title="Entries" hint="Newest first · tap to open the transaction" />
          <Card padding={0}>
            {entries.map((entry, index) => {
              const debit = entry.debit ? decimalToMinor(entry.debit) : 0n;
              const credit = entry.credit ? decimalToMinor(entry.credit) : 0n;
              const inflow = isCreditNormal ? credit : debit;
              const outflow = isCreditNormal ? debit : credit;
              const amount = inflow > 0n ? inflow : -outflow;
              return (
                <ListItem
                  key={entry.id}
                  title={entry.description ?? 'Entry'}
                  subtitle={[formatDate(entry.date, locale), entry.accountInvolved].filter(Boolean).join(' · ')}
                  meta={entry.balance !== undefined && entry.balance !== null ? `Balance ${Number(entry.balance).toLocaleString(locale)}` : undefined}
                  icon={amount >= 0n ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'}
                  iconTone={amount >= 0n ? colors.income : colors.expense}
                  trailing={<Money value={amount} size="body" tone={amount >= 0n ? 'income' : 'expense'} />}
                  chevron={!!entry.transactionId}
                  divider={index < entries.length - 1}
                  onPress={
                    entry.transactionId
                      ? () => router.push({ pathname: '/edit-transaction/[id]', params: { id: entry.transactionId as number } })
                      : undefined
                  }
                />
              );
            })}
          </Card>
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
        </View>
      )}
    </Screen>
  );
}
