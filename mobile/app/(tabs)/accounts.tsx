import React, { useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Fab,
  GroupedItem,
  InfoButton,
  ListItem,
  Money,
  ScreenList,
  SectionHeader,
  SegmentedControl,
  SkeletonList,
  Text,
  groupPosition,
  useTheme,
  type GroupPosition,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, space } from '../../src/design-system/tokens';
import { useGetBankAccounts, type Account } from '../../src/hooks/useQueries';
import { isLiquidAssetAccount } from '../../src/lib/finance';
import { useTabNavigation } from '../../src/lib/tabNavigation';
import { minor, sumPaise, type Paise } from '../../src/lib/money';
import { humanizeSubType } from '../../src/lib/format';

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
  | { kind: 'account'; key: string; account: Account; position: GroupPosition };

function AccountsScreenContent() {
  const router = useRouter();
  const { colors, dark, enabledModules } = useTheme();
  const { goToTab, swipeNextTab, swipePrevTab } = useTabNavigation('accounts');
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
        next.push({
          kind: 'account',
          key: String(account.id),
          account,
          position: groupPosition(index, group.rows.length),
        }),
      );
    });
    return next;
  }, [groups]);

  const liquidAccounts = useMemo(
    () => (accounts ?? []).filter(isLiquidAssetAccount),
    [accounts],
  );
  const liquidity = useMemo<Paise>(
    () => sumPaise(liquidAccounts.map((account) => minor(account.balance))),
    [liquidAccounts],
  );

  const onRefresh = useCallback(() => {
    void refetch();
  }, [refetch]);

  return (
    <View style={{ flex: 1 }}>
      <ScreenList
        title="Accounts"
      eyebrow="Cash & cards"
      right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Button label="Reports" icon="bar-chart-outline" size="sm" variant="ghost" onPress={() => router.push('/reports')} />
          <Button label="Add" icon="add" size="sm" variant="tonal" onPress={() => router.push('/add-account')} />
        </View>
      }
      refreshing={isRefetching}
      onRefresh={onRefresh}
      onSwipeLeft={swipeNextTab}
      onSwipeRight={swipePrevTab}
      headerExtra={
        <View style={{ gap: space.md }}>
          {wealthOptions.length > 1 ? (
            <SegmentedControl
              variant="tabs"
              value="ACCOUNTS"
              onChange={(next) => {
                if (next === 'INVESTMENTS') goToTab('investments');
                else if (next === 'DEBTS') goToTab('debts');
              }}
              accessibilityLabel="Wealth sections"
              options={wealthOptions}
            />
          ) : null}
          <Card padding={space.xl} style={{ gap: space.xs }} onPress={() => router.push('/reports?kind=BALANCE')} accessibilityLabel="Open balance sheet report">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text variant="eyebrow" tone="muted">
                AVAILABLE BALANCE
              </Text>
              <InfoButton topic="wealthAndAccounts" size="xs" />
            </View>
            <Money value={liquidity} size="display" animate />
            <Text variant="caption" tone="muted">
              {liquidAccounts.length} liquid {liquidAccounts.length === 1 ? 'account' : 'accounts'} (credit cards shown separately)
            </Text>
            {liquidity < 0n ? (
              <Text variant="caption" color={colors.expense}>
                Cash is negative because spending exceeds your recorded opening balance or deposits.
              </Text>
            ) : null}
          </Card>
          <View style={{ flexDirection: 'row', gap: space.xs }}>
            <Button
              label="Chart of accounts"
              icon="git-branch-outline"
              variant="outline"
              size="sm"
              onPress={() => router.push('/chart-of-accounts' as never)}
              style={{ flex: 1 }}
            />
            <Button
              label="Add account"
              icon="add"
              variant="tonal"
              size="sm"
              onPress={() => router.push('/add-account' as never)}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      }
      data={error || isLoading ? [] : rows}
      estimatedItemSize={68}
      keyExtractor={(row) => row.key}
      getItemType={(row) => row.kind}
      overrideItemLayout={(layout, row) => {
        layout.size =
          row.kind === 'section'
            ? 44
            : row.position === 'last' || row.position === 'single'
              ? 76
              : 66;
      }}
      empty={
        error ? (
          <ErrorState message="We could not load your accounts." onRetry={onRefresh} />
        ) : isLoading ? (
          <SkeletonList rows={5} />
        ) : (
          <View style={{ gap: space.sm }}>
            <EmptyState
              icon="wallet-outline"
              title="No accounts yet"
              body="Add a bank account, card or cash pot, or run the guided setup."
              actionLabel="Start guided setup"
              onAction={() => router.push('/setup-modules')}
            />
            <Button
              label="Add account manually"
              variant="outline"
              size="sm"
              onPress={() => router.push('/add-account')}
              style={{ alignSelf: 'center' }}
            />
          </View>
        )
      }
      footer={<View style={{ height: 96 }} />}
      renderItem={(row) => {
        if (row.kind === 'section') {
          return (
            <SectionHeader
              title={row.label}
              style={{ marginBottom: space.xs }}
              action={<Money value={row.total} size="caption" tone={row.total < 0n ? 'expense' : 'muted'} />}
            />
          );
        }
        const account = row.account;
        const balance = minor(account.balance);
        return (
          <GroupedItem position={row.position} gapAfter={space.sm}>
            <ListItem
              title={account.name}
              subtitle={humanizeSubType(account.subType, account.type.toLowerCase())}
              icon={account.type === 'LIABILITY' ? 'card-outline' : 'wallet-outline'}
              iconTone={account.type === 'LIABILITY' ? colors.expense : colors.income}
              trailing={<Money value={balance} size="body" tone={balance < 0n ? 'expense' : 'muted'} />}
              chevron
              onPress={() => router.push({ pathname: '/ledger/[id]', params: { id: account.id } })}
            />
          </GroupedItem>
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
    <TabScene routeName="accounts">
      <AccountsScreenContent />
    </TabScene>
  );
}
