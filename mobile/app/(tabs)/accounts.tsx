import React, { useCallback, useMemo } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Card,
  EmptyState,
  ErrorState,
  Fab,
  InfoButton,
  ListItem,
  Money,
  ScreenList,
  SectionHeader,
  SegmentedControl,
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

type Row =
  | { kind: 'section'; key: string; label: string; total: Paise }
  | { kind: 'account'; key: string; account: Account; divider: boolean };

function AccountsScreenContent() {
  const router = useRouter();
  const { colors, enabledModules } = useTheme();
  const wealthOptions = [
    { value: 'ACCOUNTS', label: 'Accounts' },
    ...(enabledModules.investments ? [{ value: 'INVESTMENTS', label: 'Investments' }] : []),
    ...(enabledModules.debts ? [{ value: 'DEBTS', label: 'Debts' }] : []),
  ];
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

  const rows = useMemo<Row[]>(() => {
    const next: Row[] = [];
    groups.forEach((group) => {
      next.push({ kind: 'section', key: `s-${group.label}`, label: group.label, total: group.total });
      group.rows.forEach((account, index) =>
        next.push({ kind: 'account', key: String(account.id), account, divider: index < group.rows.length - 1 }),
      );
    });
    return next;
  }, [groups]);

  const liquidity = useMemo<Paise>(() => sumPaise(groups.map((group) => group.total)), [groups]);

  const onRefresh = useCallback(() => {
    void refetch();
  }, [refetch]);

  return (
    <View style={{ flex: 1 }}>
      <ScreenList
        title="Accounts"
      eyebrow="Liquidity"
      refreshing={isRefetching}
      onRefresh={onRefresh}
      onSwipeLeft={() => router.navigate('/(tabs)/investments')}
      onSwipeRight={() => router.navigate('/(tabs)/plan')}
      headerExtra={
        <View style={{ gap: space.md }}>
          {wealthOptions.length > 1 ? (
            <SegmentedControl
              variant="tabs"
              value="ACCOUNTS"
              onChange={(next) => {
                if (next === 'INVESTMENTS') router.navigate('/(tabs)/investments');
                else if (next === 'DEBTS') router.navigate('/(tabs)/debts');
              }}
              accessibilityLabel="Wealth sections"
              options={wealthOptions}
            />
          ) : null}
          <Card padding={space.xl} style={{ gap: space.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text variant="eyebrow" tone="muted">
                TOTAL LIQUIDITY
              </Text>
              <InfoButton topic="wealthAndAccounts" size="xs" />
            </View>
            <Money value={liquidity} size="display" animate />
            <Text variant="caption" tone="muted">
              {accounts?.length ?? 0} {(accounts?.length ?? 0) === 1 ? 'account' : 'accounts'} across {groups.length}{' '}
              {groups.length === 1 ? 'group' : 'groups'}
            </Text>
          </Card>
        </View>
      }
      data={error || isLoading ? [] : rows}
      estimatedItemSize={64}
      keyExtractor={(row) => row.key}
      getItemType={(row) => row.kind}
      empty={
        error ? (
          <ErrorState message="We could not load your accounts." onRetry={onRefresh} />
        ) : isLoading ? (
          <SkeletonList rows={5} />
        ) : (
          <EmptyState
            icon="wallet-outline"
            title="No accounts yet"
            body="Add a bank account, card or cash pot and your balances start here."
            actionLabel="Add an account"
            onAction={() => router.push('/add-account')}
          />
        )
      }
      footer={<View style={{ height: 76 }} />}
      renderItem={(row) => {
        if (row.kind === 'section') {
          return (
            <SectionHeader
              title={row.label}
              action={<Money value={row.total} size="caption" tone={row.total < 0n ? 'expense' : 'muted'} />}
            />
          );
        }
        const account = row.account;
        const balance = minor(account.balance);
        return (
          <ListItem
            padded={false}
            title={account.name}
            subtitle={account.subType ? account.subType.replace(/[-_]/g, ' ') : account.type.toLowerCase()}
            icon={account.type === 'LIABILITY' ? 'card-outline' : 'wallet-outline'}
            iconTone={account.type === 'LIABILITY' ? colors.expense : colors.income}
            trailing={<Money value={balance} size="body" tone={balance < 0n ? 'expense' : 'muted'} />}
            chevron
            divider={row.divider}
            onPress={() => router.push({ pathname: '/ledger/[id]', params: { id: account.id } })}
          />
        );
      }}
      />
      <Fab
        label="Add account"
        onPress={() => router.push('/add-account')}
        style={{ position: 'absolute', right: space.lg, bottom: space.xl }}
      />
    </View>
  );
}

export default function AccountsScreen() {
  return (
    <TabScene>
      <AccountsScreenContent />
    </TabScene>
  );
}
