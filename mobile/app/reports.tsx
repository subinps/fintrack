import React, { useMemo, useState } from 'react';
import { LayoutAnimation, Platform, Pressable, StyleSheet, UIManager, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  ChartPillHistogram,
  ErrorState,
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  SkeletonList,
  Text,
  effectiveFontScale,
  useTheme,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import {
  CashFlowSection,
  PnlLine,
  useBalanceSheet,
  useCashFlow,
  useProfitAndLoss,
  useTrialBalance,
} from '../src/hooks/useFinance';
import { useGetAccounts, useTransactionFeed } from '../src/hooks/useQueries';
import { DrilldownSheet, type DrilldownData } from '../src/components/DrilldownSheet';
import { decimalToMinor, formatPercent, Paise } from '../src/lib/money';
import { selectionHaptic } from '../src/lib/haptics';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Kind = 'PNL' | 'BALANCE' | 'CASH' | 'TRIAL';
type Period = 'MONTH' | 'QUARTER' | 'YEAR';

const GROUP_LABELS: Record<string, string> = {
  savings: 'Savings accounts',
  current: 'Current accounts',
  bank: 'Bank accounts',
  'bank-account': 'Bank accounts',
  cash: 'Cash in hand',
  wallet: 'Wallets',
  'credit-card': 'Credit cards',
  loan: 'Loans',
  mortgage: 'Mortgages',
  payable: 'Payables',
  receivable: 'Receivables',
  overdraft: 'Overdrafts',
  stock: 'Stocks',
  'mutual-fund': 'Mutual funds',
  etf: 'ETFs',
  bond: 'Bonds',
  crypto: 'Crypto',
  gold: 'Gold',
  investment: 'Investments',
  'other-investment': 'Other investments',
  property: 'Property',
  vehicle: 'Vehicles',
  'opening-balance': 'Opening balance',
  capital: 'Capital',
  'retained-earnings': 'Retained earnings',
  equity: 'Equity',
  category: 'Uncategorised',
  asset: 'Assets',
  liability: 'Liabilities',
  income: 'Income',
  expense: 'Expenses',
};

function labelForSubType(subType?: string | null, fallbackType?: string): string {
  const key = (subType ?? '').trim().toLowerCase();
  if (key && GROUP_LABELS[key]) return GROUP_LABELS[key];
  if (key && key !== 'other') {
    return key.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
  }
  if (fallbackType && GROUP_LABELS[fallbackType.toLowerCase()]) {
    return GROUP_LABELS[fallbackType.toLowerCase()];
  }
  return 'Other';
}

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function periodRange(period: Period) {
  const now = new Date();
  const to = isoDate(now);
  if (period === 'MONTH') {
    const from = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: isoDate(from), to };
  }
  if (period === 'QUARTER') {
    const quarterStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const from = new Date(now.getFullYear(), quarterStartMonth, 1);
    return { from: isoDate(from), to };
  }
  const fiscalStartMonth = now.getMonth() >= 3 ? 3 : -9;
  const from = new Date(now.getFullYear(), fiscalStartMonth, 1);
  return { from: isoDate(from), to };
}

function rowsTotal(rows: { amount: string }[], currency: string): Paise {
  return rows.reduce((sum, row) => sum + decimalToMinor(row.amount, currency), 0n);
}

function animateToggle() {
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}

type GroupedLineBucket = {
  key: string;
  label: string;
  total: Paise;
  rows: PnlLine[];
};

function groupReportLines(
  rows: PnlLine[],
  subTypeLookup: Map<number, string | null>,
  currency: string,
): GroupedLineBucket[] {
  const buckets = new Map<string, PnlLine[]>();
  for (const row of rows) {
    const rawSub = row.subType ?? subTypeLookup.get(row.accountId) ?? null;
    const key = (rawSub ?? '').trim().toLowerCase() || 'other';
    const existing = buckets.get(key);
    if (existing) existing.push(row);
    else buckets.set(key, [row]);
  }
  return [...buckets.entries()]
    .map(([key, items]) => ({
      key,
      label: labelForSubType(key, items[0]?.type),
      total: items.reduce((sum, line) => sum + decimalToMinor(line.amount, currency), 0n),
      rows: [...items].sort((a, b) =>
        Math.abs(Number(decimalToMinor(b.amount, currency))) -
        Math.abs(Number(decimalToMinor(a.amount, currency))),
      ),
    }))
    .sort((a, b) => {
      const diff = Number(b.total < 0n ? -b.total : b.total) - Number(a.total < 0n ? -a.total : a.total);
      return diff !== 0 ? diff : a.label.localeCompare(b.label);
    });
}

export default function ReportsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string }>();
  const { colors, locale, currency, textScale, screenWidth } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5 || screenWidth < 340;
  const initialKind: Kind =
    params.kind === 'BALANCE' || params.kind === 'CASH' || params.kind === 'TRIAL' || params.kind === 'PNL'
      ? params.kind
      : 'PNL';
  const [kind, setKind] = useState<Kind>(initialKind);
  const [period, setPeriod] = useState<Period>('MONTH');
  const [drilldown, setDrilldown] = useState<DrilldownData | null>(null);
  const range = useMemo(() => periodRange(period), [period]);

  const pnl = useProfitAndLoss(range.from, range.to, true);
  const balance = useBalanceSheet(range.to);
  const cash = useCashFlow(range.from, range.to);
  const trial = useTrialBalance(range.to);
  const accountsQuery = useGetAccounts();
  const txFeed = useTransactionFeed({ limit: 300 });

  const subTypeById = useMemo(() => {
    const map = new Map<number, string | null>();
    for (const acc of accountsQuery.data ?? []) {
      map.set(acc.id, acc.subType ?? null);
    }
    return map;
  }, [accountsQuery.data]);

  const periodTx = useMemo(() => {
    const fromTime = new Date(`${range.from}T00:00:00`).getTime();
    const toTime = new Date(`${range.to}T23:59:59.999`).getTime();
    return (txFeed.data ?? []).filter((tx) => {
      const t = new Date(tx.date).getTime();
      return t >= fromTime && t <= toTime;
    });
  }, [txFeed.data, range.from, range.to]);

  const active =
    kind === 'PNL' ? pnl : kind === 'BALANCE' ? balance : kind === 'CASH' ? cash : trial;
  const error = active.error;

  const openPeriodTx = (title: string, filterType: 'INCOME' | 'EXPENSE' | 'ALL', total?: Paise) => {
    const matching =
      filterType === 'ALL'
        ? periodTx
        : periodTx.filter((tx) => tx.splits.some((s) => s.account?.type === filterType));
    setDrilldown({
      kind: 'transactions',
      title,
      subtitle: `${range.from} to ${range.to}`,
      total,
      tone: filterType === 'INCOME' ? 'income' : filterType === 'EXPENSE' ? 'expense' : 'primary',
      transactions: matching,
      footerLabel: 'Open Activity',
      footerRoute: '/(tabs)/transactions',
    });
  };

  const openAccountTypeSheet = (title: string, type: 'ASSET' | 'LIABILITY', total: Paise) => {
    const matching = (accountsQuery.data ?? []).filter((acc) => acc.type === type);
    setDrilldown({
      kind: 'accounts',
      title,
      subtitle: `As of ${balance.data?.asOf ?? range.to}`,
      total,
      tone: type === 'ASSET' ? 'assets' : 'liabilities',
      accounts: matching,
      footerLabel: type === 'ASSET' ? 'Open Accounts' : 'Open Debts',
      footerRoute: type === 'ASSET' ? '/(tabs)/accounts' : '/(tabs)/debts',
    });
  };

  const openCashItemTransactions = (itemName: string, amountStr: string) => {
    const needle = itemName.trim().toLowerCase();
    const matching = periodTx.filter((tx) => {
      const desc = (tx.description ?? '').trim().toLowerCase();
      if (desc && (desc === needle || desc.includes(needle) || needle.includes(desc))) return true;
      return tx.splits.some((s) => (s.account?.name ?? '').trim().toLowerCase() === needle);
    });
    const amt = decimalToMinor(amountStr, currency);
    setDrilldown({
      kind: 'transactions',
      title: itemName,
      subtitle: `Cash flow · ${range.from} to ${range.to}`,
      total: amt,
      signedTotal: true,
      tone: amt >= 0n ? 'income' : 'expense',
      transactions: matching,
      emptyBody: 'No individual entries matched this summary line in the loaded period.',
      footerLabel: 'Open Activity',
      footerRoute: '/(tabs)/transactions',
    });
  };

  return (
    <Screen
      title="Reports"
      eyebrow="Statements from the ledger"
      info="reports"
      right={
        <Button label="Tax" variant="ghost" size="sm" onPress={() => router.push('/tax')} />
      }
      refreshing={active.isRefetching}
      onRefresh={() => void active.refetch()}
    >
      <SegmentedControl
        variant="tabs"
        options={[
          { value: 'PNL', label: 'P&L' },
          { value: 'BALANCE', label: 'Balance' },
          { value: 'CASH', label: 'Cash flow' },
          { value: 'TRIAL', label: 'Trial' },
        ]}
        value={kind}
        onChange={(value) => setKind(value)}
        accessibilityLabel="Statement type"
      />

      {kind !== 'BALANCE' && kind !== 'TRIAL' ? (
        <SegmentedControl<Period>
          variant="tabs"
          options={[
            { value: 'MONTH', label: 'This month' },
            { value: 'QUARTER', label: 'This quarter' },
            { value: 'YEAR', label: 'This year' },
          ]}
          value={period}
          onChange={setPeriod}
          dense
          accessibilityLabel="Report period"
        />
      ) : null}

      {error ? (
        <ErrorState
          message="That statement could not be built. Try another period."
          onRetry={() => void active.refetch()}
        />
      ) : active.isLoading ? (
        <SkeletonList rows={5} />
      ) : kind === 'PNL' && pnl.data ? (
        <View style={{ gap: space.md }}>
          <Card
            entering
            padding={space.xl}
            style={{
              gap: space.sm,
              overflow: 'hidden',
            }}
          >
            <Text variant="eyebrow" tone="muted">
              NET PROFIT
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => openPeriodTx('Period transactions', 'ALL', decimalToMinor(pnl.data!.netProfit))}
            >
              <Money
                value={decimalToMinor(pnl.data.netProfit)}
                size="display"
                color={decimalToMinor(pnl.data.netProfit) >= 0n ? colors.income : colors.expense}
              />
            </Pressable>
            <Text variant="caption" tone="muted">
              {new Date(pnl.data.from).toLocaleDateString(locale, { day: 'numeric', month: 'short' })} –{' '}
              {new Date(pnl.data.to).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}
              {pnl.data.marginPercent !== null ? ` · ${formatPercent(pnl.data.marginPercent)} margin` : ''}
            </Text>
            <View style={[styles.summaryRow, largeFont ? { flexDirection: 'column' } : null]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Inspect income transactions"
                onPress={() => openPeriodTx('Income entries', 'INCOME', decimalToMinor(pnl.data!.totalIncome))}
                style={({ pressed }) => [styles.summaryTile, { backgroundColor: alpha(colors.income, 0.08), opacity: pressed ? 0.72 : 1 }]}
              >
                <Text variant="caption" tone="muted">
                  Income
                </Text>
                <Money value={decimalToMinor(pnl.data.totalIncome)} size="title" color={colors.income} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Inspect expense transactions"
                onPress={() => openPeriodTx('Expense entries', 'EXPENSE', decimalToMinor(pnl.data!.totalExpenses))}
                style={({ pressed }) => [styles.summaryTile, { backgroundColor: alpha(colors.expense, 0.08), opacity: pressed ? 0.72 : 1 }]}
              >
                <Text variant="caption" tone="muted">
                  Expenses
                </Text>
                <Money value={decimalToMinor(pnl.data.totalExpenses)} size="title" color={colors.expense} />
              </Pressable>
              {pnl.data.prior ? (
                <View style={[styles.summaryTile, { backgroundColor: colors.surfaceStrong }]}>
                  <Text variant="caption" tone="muted">
                    Prior net
                  </Text>
                  <Money value={decimalToMinor(pnl.data.prior.netProfit)} size="title" />
                </View>
              ) : null}
            </View>
            <ChartPillHistogram
              data={[
                { label: 'Income', value: Number(decimalToMinor(pnl.data.totalIncome)) / 100 },
                { label: 'Expense', value: Number(decimalToMinor(pnl.data.totalExpenses)) / 100 },
                ...(pnl.data.prior
                  ? [{ label: 'Prior net', value: Math.max(0, Number(decimalToMinor(pnl.data.prior.netProfit)) / 100) }]
                  : []),
              ]}
              color={colors.primary}
              height={54}
              showLabels
              onSelect={(_point, idx) => {
                if (idx === 0) openPeriodTx('Income entries', 'INCOME', decimalToMinor(pnl.data!.totalIncome));
                else if (idx === 1) openPeriodTx('Expense entries', 'EXPENSE', decimalToMinor(pnl.data!.totalExpenses));
              }}
            />
          </Card>

          <GroupedAccordionCard
            title="Income"
            rows={pnl.data.income}
            total={pnl.data.totalIncome}
            subTypeLookup={subTypeById}
            accent={colors.income}
            onPressLedger={(accountId) => router.push({ pathname: '/ledger/[id]', params: { id: accountId } })}
          />
          <GroupedAccordionCard
            title="Expenses"
            rows={pnl.data.expenses}
            total={pnl.data.totalExpenses}
            subTypeLookup={subTypeById}
            accent={colors.expense}
            onPressLedger={(accountId) => router.push({ pathname: '/ledger/[id]', params: { id: accountId } })}
          />
        </View>
      ) : kind === 'BALANCE' && balance.data ? (
        <View style={{ gap: space.md }}>
          <Card
            entering
            padding={space.xl}
            style={{
              gap: space.sm,
              overflow: 'hidden',
            }}
          >
            <Text variant="eyebrow" tone="muted">
              NET WORTH AS OF{' '}
              {new Date(balance.data.asOf).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}
            </Text>
            <Money
              value={decimalToMinor(balance.data.totalAssets) - decimalToMinor(balance.data.totalLiabilities)}
              size="display"
            />
            <View style={[styles.summaryRow, largeFont ? { flexDirection: 'column' } : null]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Inspect asset accounts"
                onPress={() => openAccountTypeSheet('Assets', 'ASSET', decimalToMinor(balance.data!.totalAssets))}
                style={({ pressed }) => [styles.summaryTile, { backgroundColor: alpha(colors.assets, 0.08), opacity: pressed ? 0.72 : 1 }]}
              >
                <Text variant="caption" tone="muted">
                  Assets
                </Text>
                <Money value={decimalToMinor(balance.data.totalAssets)} size="title" color={colors.assets} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Inspect liability accounts"
                onPress={() => openAccountTypeSheet('Liabilities', 'LIABILITY', decimalToMinor(balance.data!.totalLiabilities))}
                style={({ pressed }) => [styles.summaryTile, { backgroundColor: alpha(colors.liabilities, 0.08), opacity: pressed ? 0.72 : 1 }]}
              >
                <Text variant="caption" tone="muted">
                  Liabilities
                </Text>
                <Money
                  value={decimalToMinor(balance.data.totalLiabilities)}
                  size="title"
                  color={colors.liabilities}
                />
              </Pressable>
            </View>
            <ChartPillHistogram
              data={[
                { label: 'Assets', value: Number(decimalToMinor(balance.data.totalAssets)) / 100 },
                { label: 'Liabilities', value: Number(decimalToMinor(balance.data.totalLiabilities)) / 100 },
                {
                  label: 'Net worth',
                  value: Math.max(
                    0,
                    Number(decimalToMinor(balance.data.totalAssets) - decimalToMinor(balance.data.totalLiabilities)) / 100,
                  ),
                },
              ]}
              color={colors.assets}
              height={54}
              showLabels
              onSelect={(_point, idx) => {
                if (idx === 0) openAccountTypeSheet('Assets', 'ASSET', decimalToMinor(balance.data!.totalAssets));
                else if (idx === 1) openAccountTypeSheet('Liabilities', 'LIABILITY', decimalToMinor(balance.data!.totalLiabilities));
              }}
            />
          </Card>
          <GroupedAccordionCard
            title="Assets"
            rows={balance.data.assets}
            total={balance.data.totalAssets}
            subTypeLookup={subTypeById}
            accent={colors.assets}
            onPressLedger={(accountId) => router.push({ pathname: '/ledger/[id]', params: { id: accountId } })}
          />
          <GroupedAccordionCard
            title="Liabilities"
            rows={balance.data.liabilities}
            total={balance.data.totalLiabilities}
            subTypeLookup={subTypeById}
            accent={colors.liabilities}
            onPressLedger={(accountId) => router.push({ pathname: '/ledger/[id]', params: { id: accountId } })}
          />
          <GroupedAccordionCard
            title="Equity"
            rows={balance.data.equity}
            subTypeLookup={subTypeById}
            accent={colors.equity}
            onPressLedger={(accountId) => router.push({ pathname: '/ledger/[id]', params: { id: accountId } })}
          />
        </View>
      ) : kind === 'CASH' && cash.data ? (
        <View style={{ gap: space.md }}>
          <Card
            entering
            padding={space.xl}
            style={{
              gap: space.sm,
              overflow: 'hidden',
            }}
          >
            <Text variant="eyebrow" tone="muted">
              NET CASH MOVEMENT
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => openPeriodTx('Cash flow entries', 'ALL', decimalToMinor(cash.data!.net))}
            >
              <Money
                value={decimalToMinor(cash.data.net)}
                size="display"
                color={decimalToMinor(cash.data.net) >= 0n ? colors.income : colors.expense}
              />
            </Pressable>
            <View style={[styles.summaryRow, largeFont ? { flexDirection: 'column' } : null]}>
              <View style={[styles.summaryTile, { backgroundColor: colors.surfaceStrong }]}>
                <Text variant="caption" tone="muted">
                  Opened
                </Text>
                <Money value={decimalToMinor(cash.data.opening)} size="title" />
              </View>
              <View style={[styles.summaryTile, { backgroundColor: colors.surfaceStrong }]}>
                <Text variant="caption" tone="muted">
                  Closed
                </Text>
                <Money value={decimalToMinor(cash.data.closing)} size="title" />
              </View>
            </View>
            <ChartPillHistogram
              data={[
                { label: 'Opened', value: Math.max(0, Number(decimalToMinor(cash.data.opening)) / 100) },
                { label: 'Closed', value: Math.max(0, Number(decimalToMinor(cash.data.closing)) / 100) },
              ]}
              color={colors.info}
              height={52}
              showLabels
            />
          </Card>
          <CashAccordionCard title="Operating" section={cash.data.operating} onPressItem={openCashItemTransactions} />
          <CashAccordionCard title="Investing" section={cash.data.investing} onPressItem={openCashItemTransactions} />
          <CashAccordionCard title="Financing" section={cash.data.financing} onPressItem={openCashItemTransactions} />
        </View>
      ) : trial.data ? (
        <View style={{ gap: space.md }}>
          <Card padding={space.xl} style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              TRIAL BALANCE
            </Text>
            <Text variant="title" color={trial.data.balanced ? colors.income : colors.expense}>
              {trial.data.balanced ? 'Debits equal credits' : 'Books are out of balance'}
            </Text>
            <Text variant="caption" tone="muted">
              {trial.data.rows.length} accounts · as of{' '}
              {new Date(trial.data.asOf).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}
            </Text>
            <View style={[styles.summaryRow, { marginTop: space.xs }]}>
              <View style={[styles.summaryTile, { backgroundColor: colors.surfaceStrong }]}>
                <Text variant="caption" tone="muted">Total Debit</Text>
                <Money value={decimalToMinor(trial.data.totalDebit)} size="title" />
              </View>
              <View style={[styles.summaryTile, { backgroundColor: colors.surfaceStrong }]}>
                <Text variant="caption" tone="muted">Total Credit</Text>
                <Money value={decimalToMinor(trial.data.totalCredit)} size="title" />
              </View>
            </View>
          </Card>
          <TrialBalanceAccordionCard
            rows={trial.data.rows}
            totalDebit={trial.data.totalDebit}
            totalCredit={trial.data.totalCredit}
            subTypeLookup={subTypeById}
            onPressLedger={(accountId) => router.push({ pathname: '/ledger/[id]', params: { id: accountId } })}
          />
        </View>
      ) : null}

      <SectionHeader title="Also useful" hint="Jump straight into the working views" />
      <View style={styles.footerRow}>
        <Button
          label="Chart of accounts"
          variant="tonal"
          size="sm"
          icon="list-outline"
          onPress={() => router.push('/chart-of-accounts')}
        />
        <Button
          label="Reconcile"
          variant="tonal"
          size="sm"
          icon="checkmark-done-outline"
          onPress={() => router.push('/reconcile')}
        />
      </View>

      <DrilldownSheet data={drilldown} onClose={() => setDrilldown(null)} />
    </Screen>
  );
}

function GroupedAccordionCard({
  title,
  rows,
  total,
  subTypeLookup,
  accent,
  onPressLedger,
}: {
  title: string;
  rows: PnlLine[];
  total?: string;
  subTypeLookup: Map<number, string | null>;
  accent: string;
  onPressLedger: (accountId: number) => void;
}) {
  const { colors, currency, textScale, screenWidth } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5 || screenWidth < 340;
  const sum = rowsTotal(rows, currency);
  const groups = useMemo(
    () => groupReportLines(rows, subTypeLookup, currency),
    [rows, subTypeLookup, currency],
  );
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const allExpanded = groups.length > 0 && groups.every((g) => expanded[g.key]);
  const largestGroup = Math.max(
    1,
    ...groups.map((g) => Math.abs(Number(g.total))),
  );

  const toggleGroup = (key: string) => {
    void selectionHaptic();
    animateToggle();
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAll = () => {
    void selectionHaptic();
    animateToggle();
    if (allExpanded) {
      setExpanded({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of groups) next[g.key] = true;
      setExpanded(next);
    }
  };

  return (
    <Card padding={space.lg} style={{ gap: space.sm }}>
      <View style={styles.blockHead}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text variant="title">{title}</Text>
          <Text variant="caption" tone="muted" tabular>
            {groups.length} {groups.length === 1 ? 'group' : 'groups'} · {rows.length}{' '}
            {rows.length === 1 ? 'ledger' : 'ledgers'}
          </Text>
        </View>
        {groups.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={allExpanded ? `Collapse all ${title} groups` : `Expand all ${title} groups`}
            hitSlop={8}
            onPress={toggleAll}
            style={({ pressed }) => [
              styles.expandAllBtn,
              {
                backgroundColor: colors.surfaceStrong,
                borderColor: colors.border,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <Text variant="caption" color={colors.primaryStrong} weight="600">
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {groups.length === 0 ? (
        <Text variant="caption" tone="muted">
          Nothing recorded here for this period.
        </Text>
      ) : (
        <View style={{ gap: space.xs + 2 }}>
          {groups.map((group) => {
            const isOpen = Boolean(expanded[group.key]);
            const pct = Math.min(100, (Math.abs(Number(group.total)) / largestGroup) * 100);
            return (
              <View
                key={group.key}
                style={[
                  styles.groupBox,
                  {
                    backgroundColor: isOpen ? alpha(accent, 0.04) : colors.surface,
                    borderColor: isOpen ? alpha(accent, 0.28) : colors.border,
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                  accessibilityLabel={`${group.label}, ${group.rows.length} ledgers`}
                  onPress={() => toggleGroup(group.key)}
                  style={({ pressed }) => [styles.groupHead, { opacity: pressed ? 0.75 : 1 }]}
                >
                  <Ionicons
                    name={isOpen ? 'chevron-down' : 'chevron-forward'}
                    size={16}
                    color={isOpen ? accent : colors.mutedForeground}
                  />
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <View style={styles.groupTitleRow}>
                      <Text variant="label" weight="600" numberOfLines={1} style={{ flex: 1 }}>
                        {group.label}
                      </Text>
                      <Text variant="caption" tone="muted" tabular>
                        ({group.rows.length})
                      </Text>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: colors.surfaceStrong }]}>
                      <View style={[styles.barFill, { width: `${Math.max(3, pct)}%`, backgroundColor: accent }]} />
                    </View>
                  </View>
                  <Money value={group.total} size="title" style={{ minWidth: 84, textAlign: 'right' }} />
                </Pressable>

                {isOpen ? (
                  <View style={[styles.groupBody, { borderTopColor: alpha(colors.borderStrong, 0.55) }]}>
                    {group.rows.map((row, idx) => {
                      const val = decimalToMinor(row.amount, currency);
                      return (
                        <Pressable
                          key={row.accountId}
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${row.name} ledger`}
                          onPress={() => {
                            void selectionHaptic();
                            onPressLedger(row.accountId);
                          }}
                          style={({ pressed }) => [
                            styles.ledgerRow,
                            idx < group.rows.length - 1 && {
                              borderBottomWidth: StyleSheet.hairlineWidth,
                              borderBottomColor: colors.border,
                            },
                            { opacity: pressed ? 0.65 : 1 },
                          ]}
                        >
                          <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
                            {row.name}
                          </Text>
                          <Money value={val} size="body" tone="muted" />
                          <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      <View style={[styles.totalRow, { borderTopColor: colors.border }]}>
        <Text variant="label" tone="muted">
          Total {title}
        </Text>
        <Money value={total ? decimalToMinor(total) : sum} size="title" color={accent} />
      </View>
    </Card>
  );
}

function CashAccordionCard({
  title,
  section,
  onPressItem,
}: {
  title: string;
  section: CashFlowSection;
  onPressItem: (name: string, amount: string) => void;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const net = decimalToMinor(section.net);
  const accent = net >= 0n ? colors.income : colors.expense;

  const toggle = () => {
    void selectionHaptic();
    animateToggle();
    setOpen((prev) => !prev);
  };

  return (
    <Card padding={0} style={{ overflow: 'hidden' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${title} cash flow, ${section.items.length} items`}
        onPress={toggle}
        style={({ pressed }) => [styles.cashHead, { opacity: pressed ? 0.78 : 1 }]}
      >
        <Ionicons
          name={open ? 'chevron-down' : 'chevron-forward'}
          size={17}
          color={open ? accent : colors.mutedForeground}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text variant="title">{title}</Text>
          <View style={styles.cashSubRow}>
            <Text variant="caption" tone="muted">In </Text>
            <Money value={decimalToMinor(section.inflow)} size="caption" color={colors.income} />
            <Text variant="caption" tone="muted"> · Out </Text>
            <Money value={decimalToMinor(section.outflow)} size="caption" color={colors.expense} />
          </View>
        </View>
        <Money value={net} size="title" color={accent} />
      </Pressable>

      {open ? (
        <View style={[styles.cashBody, { borderTopColor: colors.border }]}>
          {section.items.length === 0 ? (
            <Text variant="caption" tone="muted" style={{ paddingVertical: space.sm }}>
              No movement in this section.
            </Text>
          ) : (
            section.items.map((item, idx) => (
              <Pressable
                key={`${item.name}-${idx}`}
                accessibilityRole="button"
                accessibilityLabel={`Inspect ${item.name} transactions`}
                onPress={() => {
                  void selectionHaptic();
                  onPressItem(item.name, item.amount);
                }}
                style={({ pressed }) => [
                  styles.ledgerRow,
                  idx < section.items.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.border,
                  },
                  { opacity: pressed ? 0.65 : 1 },
                ]}
              >
                <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                  {item.name}
                </Text>
                <Money value={decimalToMinor(item.amount)} size="body" />
                <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
              </Pressable>
            ))
          )}
        </View>
      ) : null}
    </Card>
  );
}

function TrialBalanceAccordionCard({
  rows,
  totalDebit,
  totalCredit,
  subTypeLookup,
  onPressLedger,
}: {
  rows: { accountId: number; name: string; type: string; subType?: string | null; debit: string; credit: string }[];
  totalDebit: string;
  totalCredit: string;
  subTypeLookup: Map<number, string | null>;
  onPressLedger: (accountId: number) => void;
}) {
  const { colors, currency, textScale, screenWidth } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5 || screenWidth < 340;
  const TYPE_ORDER = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
  const groups = useMemo(() => {
    const map = new Map<string, typeof rows>();
    for (const row of rows) {
      const sub = row.subType ?? subTypeLookup.get(row.accountId) ?? null;
      const key = `${row.type}:${(sub ?? '').trim().toLowerCase() || 'other'}`;
      const list = map.get(key) ?? [];
      list.push(row);
      map.set(key, list);
    }
    return [...map.entries()]
      .map(([key, items]) => {
        const [type, subKey] = key.split(':');
        return {
          key,
          type,
          label: labelForSubType(subKey, type),
          debit: items.reduce((s, r) => s + decimalToMinor(r.debit, currency), 0n),
          credit: items.reduce((s, r) => s + decimalToMinor(r.credit, currency), 0n),
          items,
        };
      })
      .sort((a, b) => {
        const orderA = TYPE_ORDER.indexOf(a.type as (typeof TYPE_ORDER)[number]);
        const orderB = TYPE_ORDER.indexOf(b.type as (typeof TYPE_ORDER)[number]);
        if (orderA !== orderB) return orderA - orderB;
        return a.label.localeCompare(b.label);
      });
  }, [rows, subTypeLookup, currency]);

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const allExpanded = groups.length > 0 && groups.every((g) => expanded[g.key]);

  return (
    <Card padding={0} style={{ overflow: 'hidden' }}>
      <View style={[styles.trialHead, { borderBottomColor: colors.border }]}>
        <Text variant="caption" tone="muted" style={{ flex: 1.5 }}>
          GROUP / LEDGER
        </Text>
        <Text variant="caption" tone="muted" style={{ flex: 0.9, textAlign: 'right' }}>
          DEBIT
        </Text>
        <Text variant="caption" tone="muted" style={{ flex: 0.9, textAlign: 'right' }}>
          CREDIT
        </Text>
      </View>

      {groups.length > 0 ? (
        <View style={[styles.trialExpandBar, { borderBottomColor: colors.border }]}>
          <Text variant="caption" tone="muted">
            {groups.length} groups · Tap to expand ledgers
          </Text>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              void selectionHaptic();
              animateToggle();
              if (allExpanded) setExpanded({});
              else {
                const next: Record<string, boolean> = {};
                groups.forEach((g) => {
                  next[g.key] = true;
                });
                setExpanded(next);
              }
            }}
          >
            <Text variant="caption" color={colors.primaryStrong} weight="600">
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {groups.map((group, gIdx) => {
        const isOpen = Boolean(expanded[group.key]);
        return (
          <View key={group.key}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              onPress={() => {
                void selectionHaptic();
                animateToggle();
                setExpanded((prev) => ({ ...prev, [group.key]: !prev[group.key] }));
              }}
              style={({ pressed }) => [
                styles.trialRow,
                largeFont ? { flexDirection: 'column', alignItems: 'stretch', gap: space.xs } : null,
                {
                  backgroundColor: isOpen ? alpha(colors.primary, 0.05) : colors.card,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: colors.border,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <View style={{ flex: largeFont ? undefined : 1.5, flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <Ionicons
                  name={isOpen ? 'chevron-down' : 'chevron-forward'}
                  size={15}
                  color={isOpen ? colors.primary : colors.mutedForeground}
                />
                <Text variant="label" weight="600" numberOfLines={largeFont ? 2 : 1} style={{ flex: 1 }}>
                  {group.label}
                </Text>
              </View>
              {largeFont ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 21, gap: space.md }}>
                  <Text variant="caption" tone="muted">Dr <Money value={group.debit} size="caption" /></Text>
                  <Text variant="caption" tone="muted">Cr <Money value={group.credit} size="caption" /></Text>
                </View>
              ) : (
                <>
                  <Money value={group.debit} size="caption" numberOfLines={1} style={{ flex: 0.9, textAlign: 'right' }} />
                  <Money value={group.credit} size="caption" numberOfLines={1} style={{ flex: 0.9, textAlign: 'right' }} />
                </>
              )}
            </Pressable>

            {isOpen
              ? group.items.map((row) => (
                  <Pressable
                    key={row.accountId}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${row.name} ledger`}
                    onPress={() => {
                      void selectionHaptic();
                      onPressLedger(row.accountId);
                    }}
                    style={({ pressed }) => [
                      styles.trialSubRow,
                      {
                        backgroundColor: colors.surface,
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: colors.border,
                        opacity: pressed ? 0.65 : 1,
                      },
                    ]}
                  >
                    <Text variant="body" numberOfLines={1} style={{ flex: 1.5 }}>
                      {row.name}
                    </Text>
                    <Money value={decimalToMinor(row.debit)} size="caption" tone="muted" numberOfLines={1} style={{ flex: 0.9, textAlign: 'right' }} />
                    <Money value={decimalToMinor(row.credit)} size="caption" tone="muted" numberOfLines={1} style={{ flex: 0.9, textAlign: 'right' }} />
                  </Pressable>
                ))
              : null}
          </View>
        );
      })}

      <View
        style={[
          styles.trialRow,
          largeFont ? { flexDirection: 'column', alignItems: 'stretch', gap: space.xs } : null,
          {
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.borderStrong,
            backgroundColor: colors.surfaceStrong,
          },
        ]}
      >
        <Text variant="label" weight="600" style={largeFont ? undefined : { flex: 1.5 }}>
          Total
        </Text>
        {largeFont ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
            <Text variant="caption" tone="muted">Dr <Money value={decimalToMinor(totalDebit)} size="caption" /></Text>
            <Text variant="caption" tone="muted">Cr <Money value={decimalToMinor(totalCredit)} size="caption" /></Text>
          </View>
        ) : (
          <>
            <Money value={decimalToMinor(totalDebit)} size="caption" style={{ flex: 0.9, textAlign: 'right' }} />
            <Money value={decimalToMinor(totalCredit)} size="caption" style={{ flex: 0.9, textAlign: 'right' }} />
          </>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  summaryRow: { flexDirection: 'row', gap: space.xs + 2, alignItems: 'stretch' },
  summaryTile: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: space.sm + 2,
    paddingVertical: space.sm,
    borderRadius: radius.sm,
    gap: 2,
  },
  blockHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  expandAllBtn: {
    paddingHorizontal: space.sm + 2,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  groupBox: {
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
  },
  groupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 3,
    minHeight: 54,
  },
  groupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  groupBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
  },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.sm + 3,
    paddingLeft: space.lg,
    minHeight: 46,
  },
  cashHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.lg,
    minHeight: 68,
  },
  cashSubRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
  },
  cashBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingBottom: space.xs,
  },
  barTrack: { height: 4, borderRadius: 2, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2 },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm + 2,
    marginTop: 2,
  },
  trialHead: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  trialExpandBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  trialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 3,
    minHeight: 48,
  },
  trialSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingLeft: space.xl + space.sm,
    paddingRight: space.md,
    paddingVertical: space.sm + 2,
    minHeight: 44,
  },
  footerRow: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
});
