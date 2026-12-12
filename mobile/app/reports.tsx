import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  Button,
  Card,
  ChartPillHistogram,
  Chip,
  ErrorState,
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  SkeletonList,
  Text,
  useTheme,
} from '../src/design-system';
import { alpha, space } from '../src/design-system/tokens';
import {
  CashFlowSection,
  PnlLine,
  useBalanceSheet,
  useCashFlow,
  useProfitAndLoss,
  useTrialBalance,
} from '../src/hooks/useFinance';
import { decimalToMinor, formatPercent, Paise } from '../src/lib/money';

type Kind = 'PNL' | 'BALANCE' | 'CASH' | 'TRIAL';
type Period = 'MONTH' | 'QUARTER' | 'YEAR';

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

export default function ReportsScreen() {
  const router = useRouter();
  const { colors, locale } = useTheme();
  const [kind, setKind] = useState<Kind>('PNL');
  const [period, setPeriod] = useState<Period>('MONTH');
  const range = useMemo(() => periodRange(period), [period]);

  const pnl = useProfitAndLoss(range.from, range.to, true);
  const balance = useBalanceSheet(range.to);
  const cash = useCashFlow(range.from, range.to);
  const trial = useTrialBalance(range.to);

  const active =
    kind === 'PNL' ? pnl : kind === 'BALANCE' ? balance : kind === 'CASH' ? cash : trial;
  const error = active.error;

  return (
    <Screen
      title="Reports"
      eyebrow="Statements from the ledger"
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
        <View style={styles.chips}>
          {(
            [
              { value: 'MONTH', label: 'This month' },
              { value: 'QUARTER', label: 'This quarter' },
              { value: 'YEAR', label: 'This year' },
            ] as { value: Period; label: string }[]
          ).map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              selected={period === option.value}
              onPress={() => setPeriod(option.value)}
            />
          ))}
        </View>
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
              borderColor: alpha(
                decimalToMinor(pnl.data.netProfit) >= 0n ? colors.income : colors.expense,
                0.22,
              ),
            }}
          >
            <LinearGradient
              colors={[
                alpha(decimalToMinor(pnl.data.netProfit) >= 0n ? colors.income : colors.expense, 0.13),
                alpha(colors.primary, 0.05),
                'transparent',
              ]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
            />
            <Text variant="eyebrow" tone="muted">
              NET PROFIT
            </Text>
            <Money
              value={decimalToMinor(pnl.data.netProfit)}
              size="display"
              color={decimalToMinor(pnl.data.netProfit) >= 0n ? colors.income : colors.expense}
            />
            <Text variant="caption" tone="muted">
              {new Date(pnl.data.from).toLocaleDateString(locale, { day: 'numeric', month: 'short' })} –{' '}
              {new Date(pnl.data.to).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}
              {pnl.data.marginPercent !== null ? ` · ${formatPercent(pnl.data.marginPercent)} margin` : ''}
            </Text>
            <View style={styles.summaryRow}>
              <View style={{ flex: 1 }}>
                <Text variant="caption" tone="muted">
                  Income
                </Text>
                <Money value={decimalToMinor(pnl.data.totalIncome)} size="title" color={colors.income} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="caption" tone="muted">
                  Expenses
                </Text>
                <Money value={decimalToMinor(pnl.data.totalExpenses)} size="title" color={colors.expense} />
              </View>
              {pnl.data.prior ? (
                <View style={{ flex: 1 }}>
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
            />
          </Card>

          <LineBlock title="Income" rows={pnl.data.income} total={pnl.data.totalIncome} />
          <LineBlock title="Expenses" rows={pnl.data.expenses} total={pnl.data.totalExpenses} />
        </View>
      ) : kind === 'BALANCE' && balance.data ? (
        <View style={{ gap: space.md }}>
          <Card
            entering
            padding={space.xl}
            style={{
              gap: space.sm,
              overflow: 'hidden',
              borderColor: alpha(colors.assets, 0.22),
            }}
          >
            <LinearGradient
              colors={[alpha(colors.assets, 0.13), alpha(colors.primary, 0.05), 'transparent']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
            />
            <Text variant="eyebrow" tone="muted">
              NET WORTH AS OF{' '}
              {new Date(balance.data.asOf).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}
            </Text>
            <Money
              value={decimalToMinor(balance.data.totalAssets) - decimalToMinor(balance.data.totalLiabilities)}
              size="display"
            />
            <View style={styles.summaryRow}>
              <View style={{ flex: 1 }}>
                <Text variant="caption" tone="muted">
                  Assets
                </Text>
                <Money value={decimalToMinor(balance.data.totalAssets)} size="title" color={colors.assets} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="caption" tone="muted">
                  Liabilities
                </Text>
                <Money
                  value={decimalToMinor(balance.data.totalLiabilities)}
                  size="title"
                  color={colors.liabilities}
                />
              </View>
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
            />
          </Card>
          <LineBlock title="Assets" rows={balance.data.assets} total={balance.data.totalAssets} />
          <LineBlock title="Liabilities" rows={balance.data.liabilities} total={balance.data.totalLiabilities} />
          <LineBlock title="Equity" rows={balance.data.equity} />
        </View>
      ) : kind === 'CASH' && cash.data ? (
        <View style={{ gap: space.md }}>
          <Card
            entering
            padding={space.xl}
            style={{
              gap: space.sm,
              overflow: 'hidden',
              borderColor: alpha(
                decimalToMinor(cash.data.net) >= 0n ? colors.income : colors.expense,
                0.22,
              ),
            }}
          >
            <LinearGradient
              colors={[
                alpha(decimalToMinor(cash.data.net) >= 0n ? colors.income : colors.expense, 0.13),
                alpha(colors.primary, 0.05),
                'transparent',
              ]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
            />
            <Text variant="eyebrow" tone="muted">
              NET CASH MOVEMENT
            </Text>
            <Money
              value={decimalToMinor(cash.data.net)}
              size="display"
              color={decimalToMinor(cash.data.net) >= 0n ? colors.income : colors.expense}
            />
            <View style={styles.summaryRow}>
              <View style={{ flex: 1 }}>
                <Text variant="caption" tone="muted">
                  Opened
                </Text>
                <Money value={decimalToMinor(cash.data.opening)} size="title" />
              </View>
              <View style={{ flex: 1 }}>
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
          <CashBlock title="Operating" section={cash.data.operating} />
          <CashBlock title="Investing" section={cash.data.investing} />
          <CashBlock title="Financing" section={cash.data.financing} />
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
          </Card>
          <Card padding={0}>
            <View style={[styles.trialHead, { borderBottomColor: colors.border }]}>
              <Text variant="caption" tone="muted" style={{ flex: 1.4 }}>
                ACCOUNT
              </Text>
              <Text variant="caption" tone="muted" style={{ flex: 1, textAlign: 'right' }}>
                DEBIT
              </Text>
              <Text variant="caption" tone="muted" style={{ flex: 1, textAlign: 'right' }}>
                CREDIT
              </Text>
            </View>
            {trial.data.rows.map((row, index) => (
              <View
                key={row.accountId}
                style={[
                  styles.trialRow,
                  index < trial.data!.rows.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.border,
                  },
                ]}
              >
                <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
                  {row.name}
                </Text>
                <Money value={decimalToMinor(row.debit)} size="body" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }} />
                <Money value={decimalToMinor(row.credit)} size="body" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }} />
              </View>
            ))}
            <View style={[styles.trialRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderStrong }]}>
              <Text variant="label" style={{ flex: 1.4 }}>
                Total
              </Text>
              <Money value={decimalToMinor(trial.data.totalDebit)} size="body" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }} />
              <Money value={decimalToMinor(trial.data.totalCredit)} size="body" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }} />
            </View>
          </Card>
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
    </Screen>
  );
}

function LineBlock({ title, rows, total }: { title: string; rows: PnlLine[]; total?: string }) {
  const { colors, currency, locale } = useTheme();
  const sum = rowsTotal(rows, currency);
  const largest = Math.max(1, ...rows.map((row) => Math.abs(Number(decimalToMinor(row.amount, currency)))));

  return (
    <Card padding={space.lg} style={{ gap: space.sm }}>
      <View style={styles.blockHead}>
        <Text variant="title">{title}</Text>
        <Text variant="caption" tone="muted" tabular>
          {rows.length} {rows.length === 1 ? 'account' : 'accounts'}
        </Text>
      </View>
      {rows.length === 0 ? (
        <Text variant="caption" tone="muted">
          Nothing recorded here for this period.
        </Text>
      ) : (
        rows.map((row) => {
          const value = decimalToMinor(row.amount, currency);
          return (
            <View key={row.accountId} style={styles.lineRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="body" numberOfLines={1}>
                  {row.name}
                </Text>
                <View style={[styles.barTrack, { backgroundColor: colors.surfaceStrong }]}>
                  <View
                    style={[
                      styles.barFill,
                      {
                        width: `${Math.min(100, (Math.abs(Number(value)) / largest) * 100)}%`,
                        backgroundColor: colors.primary,
                      },
                    ]}
                  />
                </View>
              </View>
              <Money value={value} size="title" style={{ minWidth: 96, textAlign: 'right' }} />
            </View>
          );
        })
      )}
      <View style={[styles.totalRow, { borderTopColor: colors.border }]}>
        <Text variant="label" tone="muted">
          Total
        </Text>
        <Money value={total ? decimalToMinor(total) : sum} size="title" />
      </View>
      <Text variant="caption" tone="muted">
        As of {new Date().toLocaleDateString(locale, { day: 'numeric', month: 'short' })}
      </Text>
    </Card>
  );
}

function CashBlock({ title, section }: { title: string; section: CashFlowSection }) {
  const { colors } = useTheme();
  return (
    <Card padding={space.lg} style={{ gap: space.sm }}>
      <View style={styles.blockHead}>
        <Text variant="title">{title}</Text>
        <Money
          value={decimalToMinor(section.net)}
          size="title"
          color={decimalToMinor(section.net) >= 0n ? colors.income : colors.expense}
        />
      </View>
      {section.items.length === 0 ? (
        <Text variant="caption" tone="muted">
          No movement in this section.
        </Text>
      ) : (
        section.items.map((item) => (
          <View key={item.name} style={styles.lineRow}>
            <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
              {item.name}
            </Text>
            <Money value={decimalToMinor(item.amount)} size="body" />
          </View>
        ))
      )}
      <View style={styles.summaryRow}>
        <Text variant="caption" tone="muted">
          In {decimalToMinor(section.inflow) >= 0n ? '' : ''}
        </Text>
        <Money value={decimalToMinor(section.inflow)} size="caption" color={colors.income} />
        <Money value={decimalToMinor(section.outflow)} size="caption" color={colors.expense} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  summaryRow: { flexDirection: 'row', gap: space.lg, alignItems: 'baseline' },
  blockHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  barTrack: { height: 4, borderRadius: 2, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2 },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
  },
  trialHead: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  trialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  footerRow: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
});
