import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Card,
  Chip,
  EmptyState,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SkeletonList,
  SwipeableRow,
  Text,
  TextField,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useDeleteAccount, useGetAccounts, type Account } from '../src/hooks/useQueries';
import { useAlert } from '../src/context/AlertContext';
import { minor, sumPaise } from '../src/lib/money';

const TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
type AccountType = (typeof TYPES)[number];

const LABELS: Record<AccountType, string> = {
  ASSET: 'Assets',
  LIABILITY: 'Liabilities',
  EQUITY: 'Equity',
  INCOME: 'Income',
  EXPENSE: 'Expenses',
};

const kindLabel = (subType?: string) => {
  if (!subType) return '';
  return subType.replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
};

export default function ChartOfAccountsScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const { initialSearch } = useLocalSearchParams<{ initialSearch?: string }>();
  const { colors } = useTheme();
  const { data: accounts, isLoading, isRefetching, refetch } = useGetAccounts();
  const removeAccount = useDeleteAccount();
  const [query, setQuery] = useState('');
  const [type, setType] = useState<AccountType>(
    initialSearch && TYPES.includes(initialSearch as AccountType) ? (initialSearch as AccountType) : 'ASSET',
  );

  const groups = useMemo(() => {
    const term = query.trim().toLowerCase();
    const filtered = (accounts ?? []).filter((account) => {
      if (account.type !== type) return false;
      if (!term) return true;
      return (
        account.name.toLowerCase().includes(term) ||
        (account.subType ?? '').toLowerCase().includes(term)
      );
    });
    const buckets = new Map<string, Account[]>();
    filtered.forEach((account) => {
      const key = kindLabel(account.subType) || 'Unclassified';
      buckets.set(key, [...(buckets.get(key) ?? []), account]);
    });
    return [...buckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, rows]) => ({
        label,
        rows,
        total: sumPaise(rows.map((row) => minor(row.balance))),
      }));
  }, [accounts, query, type]);

  const total = useMemo(() => sumPaise(groups.map((group) => group.total)), [groups]);

  const confirmDelete = (account: Account) => {
    showAlert('Delete account', `${account.name} and its ledger links will be removed. This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await removeAccount.mutateAsync(account.id);
          } catch (error) {
            showAlert('Could not delete', 'This account still has transactions attached.');
          }
        },
      },
    ]);
  };

  const tone = type === 'LIABILITY' || type === 'EXPENSE' ? 'expense' : 'income';

  return (
    <Screen
      title={LABELS[type]}
      eyebrow="Chart of accounts"
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      headerExtra={
        <View style={{ gap: space.md }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
            {TYPES.map((entry) => (
              <Chip
                key={entry}
                label={LABELS[entry]}
                selected={entry === type}
                onPress={() => setType(entry)}
              />
            ))}
          </ScrollView>
          <TextField
            value={query}
            onChangeText={setQuery}
            placeholder={`Search ${LABELS[type].toLowerCase()}`}
            icon="search"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
          <Card padding={space.lg} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text variant="caption" tone="muted">
              {groups.reduce((count, group) => count + group.rows.length, 0)} ledgers
            </Text>
            <Money value={total} size="title" tone={tone} />
          </Card>
        </View>
      }
    >
      {isLoading ? (
        <SkeletonList rows={6} />
      ) : groups.length === 0 ? (
        <EmptyState
          icon="git-branch-outline"
          title={query ? 'Nothing matches' : `No ${LABELS[type].toLowerCase()} yet`}
          body={query ? 'Try a shorter search.' : 'Add an account and it shows up in this ledger tree.'}
          actionLabel={query ? undefined : 'Add account'}
          onAction={query ? undefined : () => router.push('/add-account')}
        />
      ) : (
        groups.map((group) => (
          <View key={group.label} style={{ gap: space.sm }}>
            <SectionHeader
              title={group.label}
              action={<Money value={group.total} size="caption" tone={group.total < 0n ? 'expense' : 'muted'} />}
            />
            <Card padding={0}>
              {group.rows.map((account, index) => (
                <SwipeableRow
                  key={account.id}
                  actions={[
                    {
                      label: 'Delete',
                      icon: 'trash-outline',
                      tone: colors.expense,
                      onPress: () => confirmDelete(account),
                    },
                  ]}
                >
                  <ListItem
                    title={account.name}
                    subtitle={kindLabel(account.subType) || LABELS[type].slice(0, -1)}
                    icon={type === 'ASSET' ? 'wallet-outline' : type === 'LIABILITY' ? 'card-outline' : 'list-outline'}
                    iconTone={tone === 'expense' ? colors.expense : colors.income}
                    trailing={<Money value={minor(account.balance)} size="body" tone={tone} />}
                    chevron
                    divider={index < group.rows.length - 1}
                    onPress={() => router.push({ pathname: '/ledger/[id]', params: { id: account.id } })}
                  />
                </SwipeableRow>
              ))}
            </Card>
          </View>
        ))
      )}
    </Screen>
  );
}
