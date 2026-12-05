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
  SubTabScene,
  Text,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { space } from '../../src/design-system/tokens';
import { useGetDebts, useGetReceivables, type Account } from '../../src/hooks/useQueries';
import { useSplitPeople } from '../../src/hooks/useSplits';
import { minor, sumPaise } from '../../src/lib/money';

type Mode = 'DEBT' | 'RECEIVABLE' | 'PEOPLE';
const DEBT_MODES: readonly Mode[] = ['DEBT', 'RECEIVABLE', 'PEOPLE'];

function DebtsScreenContent() {
  const router = useRouter();
  const { colors } = useTheme();
  const [mode, setMode] = useState<Mode>('DEBT');
  const [modeDir, setModeDir] = useState<'next' | 'prev' | 'none'>('none');

  const selectMode = (next: Mode) => {
    if (next === mode) return;
    setModeDir(DEBT_MODES.indexOf(next) > DEBT_MODES.indexOf(mode) ? 'next' : 'prev');
    setMode(next);
  };

  const swipeNextMode = () => {
    const idx = DEBT_MODES.indexOf(mode);
    if (idx < DEBT_MODES.length - 1) selectMode(DEBT_MODES[idx + 1]);
    else router.navigate('/(tabs)/settings');
  };

  const swipePrevMode = () => {
    const idx = DEBT_MODES.indexOf(mode);
    if (idx > 0) selectMode(DEBT_MODES[idx - 1]);
    else router.navigate('/(tabs)/investments');
  };

  const debts = useGetDebts();
  const receivables = useGetReceivables();
  const people = useSplitPeople();

  const personAccountIds = useMemo(
    () => new Set((people.data ?? []).map((person) => person.accountId)),
    [people.data],
  );
  const debtRows = useMemo(
    () => (debts.data ?? []).filter((row) => !personAccountIds.has(row.id)),
    [debts.data, personAccountIds],
  );
  const receivableRows = useMemo(
    () => (receivables.data ?? []).filter((row) => !personAccountIds.has(row.id)),
    [receivables.data, personAccountIds],
  );
  const peopleList = people.data ?? [];
  const peopleOweMe = useMemo(
    () => peopleList.filter((person) => person.nature === 'RECEIVABLE'),
    [peopleList],
  );
  const iOwePeople = useMemo(
    () => peopleList.filter((person) => person.nature === 'PAYABLE'),
    [peopleList],
  );

  const active = mode === 'PEOPLE' ? people : mode === 'DEBT' ? debts : receivables;
  const rows: Account[] = mode === 'DEBT' ? debtRows : receivableRows;

  const total = useMemo(() => {
    if (mode === 'DEBT') {
      return (
        sumPaise(debtRows.map((row) => minor(row.balance))) +
        sumPaise(iOwePeople.map((person) => minor(person.balancePaise)))
      );
    }
    if (mode === 'RECEIVABLE') {
      return (
        sumPaise(receivableRows.map((row) => minor(row.balance))) +
        sumPaise(peopleOweMe.map((person) => minor(person.balancePaise)))
      );
    }
    return sumPaise(peopleList.map((person) => minor(person.balancePaise)));
  }, [mode, debtRows, receivableRows, peopleList, peopleOweMe, iOwePeople]);

  const onRefresh = useCallback(() => {
    void Promise.all([debts.refetch(), receivables.refetch(), people.refetch()]);
  }, [debts, receivables, people]);

  const isDebt = mode === 'DEBT';
  const isPeople = mode === 'PEOPLE';
  const tone = isDebt ? colors.expense : colors.income;

  return (
    <Screen
      title="Debts & receivables"
      eyebrow="Owed both ways"
      refreshing={debts.isRefetching || receivables.isRefetching || people.isRefetching}
      onRefresh={onRefresh}
      onSwipeLeft={swipeNextMode}
      onSwipeRight={swipePrevMode}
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
            onChange={selectMode}
            dense
            accessibilityLabel="Debts, receivables, or people"
            options={[
              { value: 'DEBT', label: 'Debts', count: debtRows.length },
              { value: 'RECEIVABLE', label: 'Receivables', count: receivableRows.length },
              { value: 'PEOPLE', label: 'People', count: peopleList.length },
            ]}
          />
          <Card padding={space.xl} style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              {isPeople ? 'NET ACROSS PEOPLE' : isDebt ? 'TOTAL OUTSTANDING' : 'TOTAL TO COLLECT'}
            </Text>
            <Money
              value={total}
              size="display"
              tone={isPeople ? (total > 0n ? 'income' : total < 0n ? 'expense' : 'muted') : isDebt ? 'expense' : 'income'}
              animate
            />
            <Text variant="caption" tone="muted">
              {isPeople
                ? `${peopleList.length} ${peopleList.length === 1 ? 'person' : 'people'} linked from split groups`
                : `${rows.length} ${rows.length === 1 ? 'account' : 'accounts'} · ${
                    isDebt ? 'money you still owe' : 'money owed to you'
                  }`}
            </Text>
          </Card>
        </View>
      }
    >
      {active.error ? (
        <ErrorState message="We could not load these balances." onRetry={onRefresh} />
      ) : active.isLoading ? (
        <SkeletonList rows={4} />
      ) : isPeople ? (
        <SubTabScene tabKey={mode} direction={modeDir}>
          {peopleList.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title="No linked people yet"
            body="Link a split group member to a person account and their running balance shows up here."
            actionLabel="Open split groups"
            onAction={() => router.push('/splits')}
          />
        ) : (
          <View style={{ gap: space.sm }}>
            <SectionHeader title="From split groups" hint="Balances read directly from your ledger" />
            <Card padding={0}>
              {peopleList.map((person, index) => {
                const balance = minor(person.balancePaise);
                const personTone =
                  person.nature === 'RECEIVABLE'
                    ? colors.income
                    : person.nature === 'PAYABLE'
                      ? colors.expense
                      : colors.mutedForeground;
                const statusLabel =
                  person.nature === 'RECEIVABLE'
                    ? 'Owes you'
                    : person.nature === 'PAYABLE'
                      ? 'You owe'
                      : 'Settled';
                return (
                  <ListItem
                    key={`${person.groupId}-${person.memberId}-${person.accountId}`}
                    title={person.name}
                    subtitle={`${person.groupName} · ${person.transactionCount} ${
                      person.transactionCount === 1 ? 'entry' : 'entries'
                    } · ${statusLabel}`}
                    icon="person-outline"
                    iconTone={personTone}
                    trailing={
                      <Money
                        value={balance}
                        size="body"
                        tone={
                          person.nature === 'RECEIVABLE'
                            ? 'income'
                            : person.nature === 'PAYABLE'
                              ? 'expense'
                              : 'muted'
                        }
                      />
                    }
                    chevron
                    divider={index < peopleList.length - 1}
                    onPress={() => router.push({ pathname: '/ledger/[id]', params: { id: person.accountId } })}
                  />
                );
              })}
            </Card>
          </View>
        )}
        </SubTabScene>
      ) : rows.length === 0 ? (
        <SubTabScene tabKey={mode} direction={modeDir}>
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
        </SubTabScene>
      ) : (
        <SubTabScene tabKey={mode} direction={modeDir} style={{ gap: space.sm }}>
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
        </SubTabScene>
      )}
      <Fab
        label={isPeople ? 'Open splits' : isDebt ? 'Add debt' : 'Add receivable'}
        onPress={() =>
          isPeople
            ? router.push('/splits')
            : router.push({ pathname: '/add-account', params: { type: isDebt ? 'LIABILITY' : 'ASSET' } })
        }
        style={{ alignSelf: 'flex-start' }}
      />
    </Screen>
  );
}

export default function DebtsScreen() {
  return (
    <TabScene>
      <DebtsScreenContent />
    </TabScene>
  );
}
