import React, { useCallback, useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Fab,
  ListItem,
  Money,
  Screen,
  SegmentedControl,
  SectionHeader,
  Sheet,
  SkeletonList,
  SubTabScene,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { useTabNavigation } from '../../src/lib/tabNavigation';
import { AccountPickerSheet } from '../../src/components/AccountPickerSheet';
import { useAddAccount, useGetAccounts, useGetDebts, useGetReceivables, type Account } from '../../src/hooks/useQueries';
import { useAddSplitSettlement, useSplitPeople, type SplitPerson } from '../../src/hooks/useSplits';
import { currencySymbol, majorToMinor, minor, minorToDecimal, sumPaise } from '../../src/lib/money';
import { humanizeSubType } from '../../src/lib/format';
import { errorMessage, notify } from '../../src/lib/notify';

type Mode = 'DEBT' | 'RECEIVABLE' | 'PEOPLE';
const DEBT_MODES: readonly Mode[] = ['DEBT', 'RECEIVABLE', 'PEOPLE'];

function DebtsScreenContent() {
  const router = useRouter();
  const { colors, currency, locale, enabledModules } = useTheme();
  const { goToTab, swipeNextTab: goNextBottomTab, swipePrevTab: goPrevBottomTab } = useTabNavigation('debts');
  const wealthOptions = [
    { value: 'ACCOUNTS', label: 'Accounts' },
    ...(enabledModules.investments ? [{ value: 'INVESTMENTS', label: 'Investments' }] : []),
    ...(enabledModules.debts ? [{ value: 'DEBTS', label: 'Debts' }] : []),
  ];
  const symbol = currencySymbol(currency, locale);
  const snackbar = useSnackbar();
  const [mode, setMode] = useState<Mode>('DEBT');
  const [modeDir, setModeDir] = useState<'next' | 'prev' | 'none'>('none');
  const [settleTarget, setSettleTarget] = useState<SplitPerson | null>(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleAccountId, setSettleAccountId] = useState<number | null>(null);
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);

  const selectMode = (next: Mode) => {
    if (next === mode) return;
    setModeDir(DEBT_MODES.indexOf(next) > DEBT_MODES.indexOf(mode) ? 'next' : 'prev');
    setMode(next);
  };

  const swipeNextMode = () => {
    const idx = DEBT_MODES.indexOf(mode);
    if (idx < DEBT_MODES.length - 1) selectMode(DEBT_MODES[idx + 1]);
    else goNextBottomTab?.();
  };

  const swipePrevMode = () => {
    const idx = DEBT_MODES.indexOf(mode);
    if (idx > 0) selectMode(DEBT_MODES[idx - 1]);
    else goPrevBottomTab?.();
  };

  const debts = useGetDebts();
  const receivables = useGetReceivables();
  const people = useSplitPeople();
  const accountsQuery = useGetAccounts();
  const addAccount = useAddAccount();
  const addSettlement = useAddSplitSettlement();

  const paymentAccounts = useMemo(() => {
    const usable = (accountsQuery.data ?? []).filter((acc) => acc.type === 'ASSET' || acc.type === 'LIABILITY');
    return [...usable.filter((acc) => acc.type === 'ASSET'), ...usable.filter((acc) => acc.type === 'LIABILITY')];
  }, [accountsQuery.data]);
  const accountById = useMemo(
    () => new Map((accountsQuery.data ?? []).map((a) => [a.id, a])),
    [accountsQuery.data],
  );

  const openPersonSettle = (person: SplitPerson) => {
    const abs = minor(person.balancePaise);
    const positive = abs < 0n ? -abs : abs;
    setSettleTarget(person);
    setSettleAmount(minorToDecimal(positive, currency));
    setSettleAccountId((cur) => cur ?? paymentAccounts[0]?.id ?? null);
  };

  const personAccountIds = useMemo(
    () => new Set((people.data ?? []).map((person) => person.accountId)),
    [people.data],
  );
  const debtRows = useMemo(
    () => (debts.data ?? []).filter((row) => !personAccountIds.has(row.id) && minor(row.balance) <= 0n),
    [debts.data, personAccountIds],
  );
  const creditBalanceRows = useMemo(
    () => (debts.data ?? []).filter((row) => !personAccountIds.has(row.id) && minor(row.balance) > 0n),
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
        sumPaise(debtRows.map((row) => -minor(row.balance))) +
        sumPaise(iOwePeople.map((person) => -minor(person.balancePaise)))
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

  const openLedger = useCallback(
    (rawId: unknown) => {
      const parsed = Number(rawId);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        notify('This account link is no longer valid.');
        return;
      }
      router.push(`/ledger/${parsed}`);
    },
    [router],
  );

  const isDebt = mode === 'DEBT';
  const isPeople = mode === 'PEOPLE';
  const tone = isDebt ? colors.expense : colors.income;

  return (
    <View style={{ flex: 1 }}>
      <Screen
        title="Debts & receivables"
      eyebrow="Owed both ways"
      info="debts"
      refreshing={debts.isRefetching || receivables.isRefetching || people.isRefetching}
      onRefresh={onRefresh}
      onSwipeLeft={mode !== 'PEOPLE' || goNextBottomTab ? swipeNextMode : undefined}
      onSwipeRight={mode !== 'DEBT' || goPrevBottomTab ? swipePrevMode : undefined}
      headerExtra={
        <View style={{ gap: space.md }}>
          {wealthOptions.length > 1 ? (
            <SegmentedControl
              variant="tabs"
              value="DEBTS"
              onChange={(next) => {
                if (next === 'ACCOUNTS') goToTab('accounts');
                else if (next === 'INVESTMENTS') goToTab('investments');
              }}
              accessibilityLabel="Wealth sections"
              options={wealthOptions}
            />
          ) : null}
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
          <Card
            entering
            padding={space.xl}
            style={{
              gap: space.xs,
              overflow: 'hidden',
            }}
          >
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
                : (() => {
                    const count = rows.length + (isDebt ? iOwePeople.length : peopleOweMe.length);
                    return `${count} ${count === 1 ? 'item' : 'items'} · ${
                      isDebt ? 'money you still owe' : 'money owed to you'
                    }`;
                  })()}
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
                  <View key={`${person.groupId}-${person.memberId}-${person.accountId}`}>
                    <ListItem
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
                      footer={
                        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
                          <Button
                            label="Ledger"
                            size="sm"
                            variant="outline"
                            onPress={() => openLedger(person.accountId)}
                          />
                          {person.nature !== 'SETTLED' && person.myMemberId ? (
                            <Button
                              label="Settle"
                              size="sm"
                              variant={person.nature === 'PAYABLE' ? 'filled' : 'tonal'}
                              onPress={() => openPersonSettle(person)}
                            />
                          ) : null}
                        </View>
                      }
                      divider={index < peopleList.length - 1}
                      onPress={() => openLedger(person.accountId)}
                    />
                  </View>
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
              ? 'Add a loan or credit card and fynd.money counts down what is left.'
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
                  subtitle={humanizeSubType(row.subType, isDebt ? 'Liability' : 'Receivable')}
                  icon={isDebt ? 'trending-down-outline' : 'trending-up-outline'}
                  iconTone={tone}
                  trailing={<Money value={isDebt ? -balance : balance} size="body" tone={isDebt ? 'expense' : 'income'} />}
                  chevron
                  divider={index < rows.length - 1}
                  onPress={() => openLedger(row.id)}
                />
              );
            })}
          </Card>
          {isDebt && creditBalanceRows.length > 0 ? (
            <>
              <SectionHeader title="Credit balances" hint="Overpaid cards (money in your favor, not debt)" />
              <Card padding={0}>
                {creditBalanceRows.map((row, index) => (
                  <ListItem
                    key={row.id}
                    title={row.name}
                    subtitle="Credit balance (overpaid)"
                    icon="checkmark-circle-outline"
                    iconTone={colors.income}
                    trailing={<Money value={minor(row.balance)} size="body" tone="income" />}
                    chevron
                    divider={index < creditBalanceRows.length - 1}
                    onPress={() => openLedger(row.id)}
                  />
                ))}
              </Card>
            </>
          ) : null}
        </SubTabScene>
      )}
      <Sheet
        visible={settleTarget !== null}
        onClose={() => setSettleTarget(null)}
        title={settleTarget?.nature === 'PAYABLE' ? `Pay ${settleTarget?.name}` : `Receive from ${settleTarget?.name}`}
        description={
          settleTarget
            ? settleTarget.nature === 'PAYABLE'
              ? `Choose which bank or cash account you paid ${settleTarget.name} from.`
              : `Choose which bank or cash account received ${settleTarget.name}'s payment.`
            : undefined
        }
        footer={
          settleTarget ? (
            <Button
              label={addSettlement.isPending ? 'Recording…' : 'Record settlement'}
              size="lg"
              fullWidth
              loading={addSettlement.isPending}
              disabled={addSettlement.isPending}
              onPress={async () => {
                if (!settleTarget?.myMemberId) return;
                const amountPaise = majorToMinor(settleAmount || '0', currency);
                if (Number(amountPaise) <= 0) {
                  notify('Enter an amount above zero');
                  return;
                }
                if (!settleAccountId) {
                  notify('Pick the account the payment went through');
                  return;
                }
                const isPayable = settleTarget.nature === 'PAYABLE';
                try {
                  await addSettlement.mutateAsync({
                    groupId: settleTarget.groupId,
                    fromId: isPayable ? settleTarget.myMemberId : settleTarget.memberId,
                    toId: isPayable ? settleTarget.memberId : settleTarget.myMemberId,
                    amountPaise: amountPaise.toString(),
                    note: 'Settle up',
                    post: true,
                    accountId: settleAccountId,
                  });
                  setSettleTarget(null);
                  snackbar.show({ message: 'Settlement recorded in your books', tone: 'income' });
                } catch (cause) {
                  notify(errorMessage(cause, 'Could not record settlement'));
                }
              }}
            />
          ) : undefined
        }
      >
        {settleTarget ? (
          <View style={{ gap: space.lg, paddingBottom: space.xl }}>
            <TextField
              label={settleTarget.nature === 'PAYABLE' ? 'Amount paid' : 'Amount received'}
              prefix={symbol}
              value={settleAmount}
              onChangeText={setSettleAmount}
              keyboardType="decimal-pad"
            />
            <Pressable
              onPress={() => {
                Keyboard.dismiss();
                setAccountPickerOpen(true);
              }}
              style={{
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: radius.md,
                paddingHorizontal: space.md,
                paddingVertical: space.md,
                backgroundColor: colors.surface,
              }}
            >
              <Text variant="caption" tone="muted">
                {settleTarget.nature === 'PAYABLE' ? 'Paid from' : 'Received in'}
              </Text>
              <Text variant="body">
                {accountById.get(settleAccountId ?? -1)?.name ?? 'Choose bank or cash account'}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </Sheet>

      <AccountPickerSheet
        visible={accountPickerOpen}
        accounts={accountsQuery.data ?? []}
        title={settleTarget?.nature === 'PAYABLE' ? 'Paid from account' : 'Received in account'}
        types={['ASSET', 'LIABILITY']}
        selectedId={settleAccountId}
        onClose={() => setAccountPickerOpen(false)}
        onPick={(acc) => {
          setSettleAccountId(acc.id);
          setAccountPickerOpen(false);
        }}
        onCreate={async (input) => {
          try {
            return await addAccount.mutateAsync(input);
          } catch (error) {
            notify(errorMessage(error, 'Could not create account'));
            return null;
          }
        }}
      />
      </Screen>
      <Fab
        label={isPeople ? 'Open splits' : isDebt ? 'Add debt' : 'Add receivable'}
        onPress={() =>
          isPeople
            ? router.push('/splits')
            : router.push({ pathname: '/add-account', params: { type: isDebt ? 'LIABILITY' : 'ASSET' } })
        }
        style={{ position: 'absolute', right: space.lg, bottom: space.lg }}
      />
    </View>
  );
}

export default function DebtsScreen() {
  return (
    <TabScene routeName="debts">
      <DebtsScreenContent />
    </TabScene>
  );
}
