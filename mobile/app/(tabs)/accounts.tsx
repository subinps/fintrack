import React, { useCallback, useMemo } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Card,
  EmptyState,
  ErrorState,
  Fab,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { space } from '../../src/design-system/tokens';
import { useGetBankAccounts, type Account } from '../../src/hooks/useQueries';
import { minor, sumPaise, type Paise } from '../../src/lib/money';

const LABELS: Record<string, string> = {
  'bank-account': 'Bank accounts',
  'credit-card': 'Credit cards',
  cash: 'Cash',
  wallet: 'Wallets',
  savings: 'Savings',
  checking: 'Checking',
  other: 'Other',
};

function groupLabel(subType?: string) {
  if (!subType) return 'Other';
  const key = subType.toLowerCase();
  if (LABELS[key]) return LABELS[key];
  return key.replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function AccountsScreenContent() {
  const router = useRouter();
  const { colors } = useTheme();
  const { data: accounts, isLoading, isRefetching, error, refetch } = useGetBankAccounts();

  const groups = useMemo(() => {
    const buckets = new Map<string, Account[]>();
    (accounts ?? []).forEach((account) => {
      const label = groupLabel(account.subType);
      buckets.set(label, [...(buckets.get(label) ?? []), account]);
    });
    return [...buckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, rows]) => ({
        label,
        rows,
        total: sumPaise(rows.map((row) => minor(row.balance))),
      }));
  }, [accounts]);

  const liquidity = useMemo<Paise>(() => sumPaise(groups.map((group) => group.total)), [groups]);

  const onRefresh = useCallback(() => {
    void refetch();
  }, [refetch]);

  return (
    <Screen
      title="Accounts"
      eyebrow="Liquidity"
      refreshing={isRefetching}
      onRefresh={onRefresh}
      headerExtra={
        <Card padding={space.xl} style={{ gap: space.xs }}>
          <Text variant="eyebrow" tone="muted">
            TOTAL LIQUIDITY
          </Text>
          <Money value={liquidity} size="display" animate />
          <Text variant="caption" tone="muted">
            {accounts?.length ?? 0} accounts across {groups.length} {groups.length === 1 ? 'group' : 'groups'}
          </Text>
        </Card>
      }
    >
      {error ? (
        <ErrorState message="We could not load your accounts." onRetry={onRefresh} />
      ) : isLoading ? (
        <SkeletonList rows={5} />
      ) : (accounts?.length ?? 0) === 0 ? (
        <EmptyState
          icon="wallet-outline"
          title="No accounts yet"
          body="Add a bank account, card or cash pot and your balances start here."
          actionLabel="Add an account"
          onAction={() => router.push('/add-account')}
        />
      ) : (
        groups.map((group) => (
          <View key={group.label} style={{ gap: space.sm }}>
            <SectionHeader
              title={group.label}
              action={<Money value={group.total} size="caption" tone={group.total < 0n ? 'expense' : 'muted'} />}
            />
            <Card padding={0}>
              {group.rows.map((account, index) => {
                const balance = minor(account.balance);
                return (
                  <ListItem
                    key={account.id}
                    title={account.name}
                    subtitle={account.subType ? account.subType.replace(/[-_]/g, ' ') : account.type.toLowerCase()}
                    icon={account.type === 'LIABILITY' ? 'card-outline' : 'wallet-outline'}
                    iconTone={account.type === 'LIABILITY' ? colors.expense : colors.income}
                    trailing={<Money value={balance} size="body" tone={balance < 0n ? 'expense' : 'muted'} />}
                    chevron
                    divider={index < group.rows.length - 1}
                    onPress={() => router.push({ pathname: '/ledger/[id]', params: { id: account.id } })}
                  />
                );
              })}
            </Card>
          </View>
        ))
      )}
      <Fab label="Add account" onPress={() => router.push('/add-account')} style={{ alignSelf: 'flex-start' }} />
    </Screen>
  );
}

export default function AccountsScreen() {
  return (
    <TabScene>
      <AccountsScreenContent />
    </TabScene>
  );
}
