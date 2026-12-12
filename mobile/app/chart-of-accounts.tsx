import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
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
  SwipeableRow,
  Text,
  TextField,
  groupPosition,
  useTheme,
  type GroupPosition,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useDeleteAccount, useGetAccounts, type Account } from '../src/hooks/useQueries';
import { useAlert } from '../src/context/AlertContext';
import { minor, sumPaise } from '../src/lib/money';
import { categoryLabel } from '../src/lib/categories';

const TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
type AccountType = (typeof TYPES)[number];

const LABELS: Record<AccountType, string> = {
  ASSET: 'Assets',
  LIABILITY: 'Liabilities',
  EQUITY: 'Equity',
  INCOME: 'Income',
  EXPENSE: 'Expenses',
};

const kindLabel = (subType?: string) => (subType ? categoryLabel(subType) : '');

type Row =
  | { kind: 'section'; key: string; label: string; total: bigint }
  | { kind: 'account'; key: string; account: Account; position: GroupPosition };

export default function ChartOfAccountsScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const { initialSearch } = useLocalSearchParams<{ initialSearch?: string }>();
  const { colors } = useTheme();
  const { data: accounts, isLoading, error, isRefetching, refetch } = useGetAccounts();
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
    <ScreenList
      title={LABELS[type]}
      eyebrow="Chart of accounts"
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      headerExtra={
        <View style={{ gap: space.md }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
            {TYPES.map((entry) => (
              <Chip key={entry} label={LABELS[entry]} selected={entry === type} onPress={() => setType(entry)} />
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
              {groups.reduce((count, group) => count + group.rows.length, 0)}{' '}
              {groups.reduce((count, group) => count + group.rows.length, 0) === 1 ? 'ledger' : 'ledgers'}
            </Text>
            <Money value={total} size="title" tone={tone} />
          </Card>
        </View>
      }
      data={isLoading ? [] : rows}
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
      extraData={`${type}-${tone}`}
      empty={
        error ? (
          <ErrorState message="Could not load chart of accounts." onRetry={() => void refetch()} />
        ) : isLoading ? (
          <SkeletonList rows={6} />
        ) : (
          <EmptyState
            icon="git-branch-outline"
            title={query ? 'Nothing matches' : `No ${LABELS[type].toLowerCase()} yet`}
            body={query ? 'Try a shorter search.' : 'Add an account and it shows up in this ledger tree.'}
            actionLabel={query ? undefined : 'Add account'}
            onAction={query ? undefined : () => router.push('/add-account')}
          />
        )
      }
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
        return (
          <GroupedItem position={row.position} gapAfter={space.sm}>
            <SwipeableRow
              rowKey={account.id}
              groupPosition={row.position}
              actions={[
                {
                  label: 'Delete',
                  icon: 'trash-outline',
                  tone: colors.expense,
                  onPress: () => confirmDelete(account),
                },
              ]}
            >
              <View style={{ backgroundColor: colors.card }}>
                <ListItem
                  title={account.name}
                  subtitle={kindLabel(account.subType) || LABELS[type].slice(0, -1)}
                  icon={type === 'ASSET' ? 'wallet-outline' : type === 'LIABILITY' ? 'card-outline' : 'list-outline'}
                  iconTone={tone === 'expense' ? colors.expense : colors.income}
                  trailing={<Money value={minor(account.balance)} size="body" tone={tone} />}
                  chevron
                  onPress={() => router.push({ pathname: '/ledger/[id]', params: { id: account.id } })}
                />
              </View>
            </SwipeableRow>
          </GroupedItem>
        );
      }}
    />
  );
}
