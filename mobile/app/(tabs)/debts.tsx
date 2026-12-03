import React, { useCallback, useMemo, useState } from 'react';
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
  SegmentedControl,
  SectionHeader,
  SkeletonList,
  Text,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useGetDebts, useGetReceivables, type Account } from '../../src/hooks/useQueries';
import { minor, sumPaise } from '../../src/lib/money';

type Mode = 'DEBT' | 'RECEIVABLE';

export default function DebtsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [mode, setMode] = useState<Mode>('DEBT');

  const debts = useGetDebts();
  const receivables = useGetReceivables();
  const active = mode === 'DEBT' ? debts : receivables;
  const rows: Account[] = active.data ?? [];

  const total = useMemo(() => sumPaise(rows.map((row) => minor(row.balance))), [rows]);

  const onRefresh = useCallback(() => {
    void Promise.all([debts.refetch(), receivables.refetch()]);
  }, [debts, receivables]);

  const isDebt = mode === 'DEBT';
  const tone = isDebt ? colors.expense : colors.income;

  return (
    <Screen
      title="Debts & receivables"
      eyebrow="Owed both ways"
      refreshing={debts.isRefetching || receivables.isRefetching}
      onRefresh={onRefresh}
      headerExtra={
        <View style={{ gap: space.md }}>
          <SegmentedControl
            value="DEBTS"
            onChange={(next) => {
              if (next === 'ACCOUNTS') router.navigate('/(tabs)/accounts');
              else if (next === 'INVESTMENTS') router.navigate('/(tabs)/investments');
            }}
            accessibilityLabel="Wealth sections"
            options={[
              { value: 'ACCOUNTS', label: 'Accounts' },
              { value: 'INVESTMENTS', label: 'Investments' },
              { value: 'DEBTS', label: 'Debts' },
            ]}
          />
          <SegmentedControl<Mode>
            value={mode}
            onChange={setMode}
            dense
            accessibilityLabel="Debts or receivables"
            options={[
              { value: 'DEBT', label: 'Debts', count: debts.data?.length },
              { value: 'RECEIVABLE', label: 'Receivables', count: receivables.data?.length },
            ]}
          />
          <Card padding={space.xl} style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              {isDebt ? 'TOTAL OUTSTANDING' : 'TOTAL TO COLLECT'}
            </Text>
            <Money value={total} size="display" tone={isDebt ? 'expense' : 'income'} animate />
            <Text variant="caption" tone="muted">
              {rows.length} {rows.length === 1 ? 'account' : 'accounts'} ·{' '}
              {isDebt ? 'money you still owe' : 'money owed to you'}
            </Text>
          </Card>
        </View>
      }
    >
      {active.error ? (
        <ErrorState message="We could not load these balances." onRetry={onRefresh} />
      ) : active.isLoading ? (
        <SkeletonList rows={4} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={isDebt ? 'trending-down-outline' : 'trending-up-outline'}
          title={isDebt ? 'No debts tracked' : 'Nothing to collect'}
          body={
            isDebt
              ? 'Add a loan or credit card and FinTrack counts down what is left.'
              : 'Add money you are owed so it does not slip through the cracks.'
          }
          actionLabel={isDebt ? 'Add a debt' : 'Add a receivable'}
          onAction={() =>
            router.push({ pathname: '/add-account', params: { type: isDebt ? 'LIABILITY' : 'ASSET' } })
          }
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader title={isDebt ? 'Outstanding' : 'Awaiting payment'} />
          <Card padding={0}>
            {rows.map((row, index) => {
              const balance = minor(row.balance);
              return (
                <ListItem
                  key={row.id}
                  title={row.name}
                  subtitle={
                    row.subType
                      ? row.subType.replace(/[-_]/g, ' ')
                      : isDebt
                        ? 'Liability'
                        : 'Receivable'
                  }
                  icon={isDebt ? 'trending-down-outline' : 'trending-up-outline'}
                  iconTone={tone}
                  trailing={<Money value={isDebt ? -balance : balance} size="body" tone={isDebt ? 'expense' : 'income'} />}
                  chevron
                  divider={index < rows.length - 1}
                  onPress={() => router.push({ pathname: '/ledger/[id]', params: { id: row.id } })}
                />
              );
            })}
          </Card>
        </View>
      )}
      <Fab
        label={isDebt ? 'Add debt' : 'Add receivable'}
        onPress={() =>
          router.push({ pathname: '/add-account', params: { type: isDebt ? 'LIABILITY' : 'ASSET' } })
        }
        style={{ alignSelf: 'flex-start' }}
      />
    </Screen>
  );
}
