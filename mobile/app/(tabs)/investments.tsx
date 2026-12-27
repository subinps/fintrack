import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Button,
  Card,
  ChartDonut,
  ChartLegend,
  Chip,
  EmptyState,
  ErrorState,
  Fab,
  GroupedItem,
  IconButton,
  ListItem,
  Money,
  ProgressBar,
  Screen,
  ScreenList,
  SectionHeader,
  SegmentedControl,
  SkeletonList,
  SubTabScene,
  Text,
  groupPosition,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { useTabNavigation } from '../../src/lib/tabNavigation';
import { useGetInvestments, type Account } from '../../src/hooks/useQueries';
import { usePortfolioAnalytics } from '../../src/hooks/useFinance';
import { useRefreshAllPrices, useCachedMarketData } from '../../src/hooks/useMarketData';
import { decimalToMinor, formatPercent, minor, percentChange, sumPaise, type Paise } from '../../src/lib/money';
import { impactHaptic } from '../../src/lib/haptics';

type Row = Account & { symbol?: string; units?: number; lastMarketPrice?: string | number };

const TYPE_LABELS: Record<string, string> = {
  'mutual-fund': 'Mutual funds',
  stock: 'Stocks',
  equity: 'Equity',
  'fixed-deposit': 'Fixed deposits',
  fd: 'Fixed deposits',
  'recurring-deposit': 'Recurring deposits',
  crypto: 'Crypto',
  gold: 'Gold',
  nps: 'NPS',
  pf: 'Provident funds',
  epf: 'EPF',
  ppf: 'PPF',
  bond: 'Bonds',
  'real-estate': 'Real estate',
  'other-investment': 'Other',
};

function typeLabel(subType?: string) {
  if (!subType) return TYPE_LABELS['other-investment'];
  return TYPE_LABELS[subType] ?? subType.replace(/[-_]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
}

function InvestmentsScreenContent() {
  const router = useRouter();
  const { colors, dark, locale, screenWidth, enabledModules } = useTheme();
  const { goToTab, swipeNextTab, swipePrevTab } = useTabNavigation('investments');
  const compact = screenWidth < 360;
  const wealthOptions = [
    { value: 'ACCOUNTS', label: 'Accounts' },
    ...(enabledModules.investments ? [{ value: 'INVESTMENTS', label: 'Investments' }] : []),
    ...(enabledModules.debts ? [{ value: 'DEBTS', label: 'Debts' }] : []),
  ];
  const { data: investments, isLoading, isRefetching, error, refetch } = useGetInvestments();
  const portfolioAnalytics = usePortfolioAnalytics();
  const refreshAllPrices = useRefreshAllPrices();
  const { getPrice } = useCachedMarketData();
  const [busy, setBusy] = useState(false);
  const [selectedType, setSelectedType] = useState<string | null>(null);

  const valueOf = useCallback(
    (investment: Row): Paise => {
      const livePrice = investment.symbol ? getPrice(investment.symbol) : null;
      if (livePrice && investment.units) return decimalToMinor((livePrice * investment.units).toFixed(2));
      if (investment.lastMarketPrice && investment.units) {
        return decimalToMinor((Number(investment.lastMarketPrice) * investment.units).toFixed(2));
      }
      return minor(investment.balance);
    },
    [getPrice],
  );

  const onRefresh = useCallback(async () => {
    void impactHaptic();
    setBusy(true);
    try {
      await refetch();
      const symbols = (investments ?? [])
        .filter((row) => row.symbol)
        .map((row) => ({ symbol: row.symbol as string, accountId: row.id }));
      if (symbols.length > 0) await refreshAllPrices.mutateAsync(symbols);
    } finally {
      setBusy(false);
    }
  }, [investments, refetch, refreshAllPrices]);

  const groups = useMemo(() => {
    const buckets = new Map<string, Row[]>();
    (investments as Row[] | undefined)?.forEach((row) => {
      const key = row.subType || 'other-investment';
      buckets.set(key, [...(buckets.get(key) ?? []), row]);
    });
    return [...buckets.entries()]
      .map(([key, rows]) => ({
        key,
        rows,
        value: sumPaise(rows.map(valueOf)),
        invested: sumPaise(rows.map((row) => minor(row.balance))),
      }))
      .sort((a, b) => (b.value > a.value ? 1 : -1));
  }, [investments, valueOf]);

  const totalValue = useMemo(() => sumPaise(groups.map((group) => group.value)), [groups]);
  const totalInvested = useMemo(() => sumPaise(groups.map((group) => group.invested)), [groups]);
  const gain = totalValue - totalInvested;
  const gainPercent = percentChange(totalInvested, totalValue);

  const rows = selectedType ? groups.find((group) => group.key === selectedType)?.rows ?? [] : [];

  const renderRow = (row: Row, index: number, count: number) => {
    const value = valueOf(row);
    const invested = minor(row.balance);
    const change = percentChange(invested, value);
    return (
      <GroupedItem position={groupPosition(index, count)} gapAfter={space.sm}>
        <ListItem
          title={row.name}
          subtitle={row.symbol ? `${row.symbol}${row.units ? ` · ${row.units} units` : ''}` : typeLabel(row.subType)}
          icon="trending-up-outline"
          iconTone={colors.info}
          trailing={
            <View style={{ alignItems: 'flex-end', gap: 2 }}>
              <Money value={value} size="body" />
              {change !== null ? (
                <Text variant="caption" tabular tone={change >= 0 ? 'income' : 'expense'}>
                  {formatPercent(change, locale, 1)}
                </Text>
              ) : null}
            </View>
          }
          chevron
          onPress={() => router.push({ pathname: '/edit-investment/[id]', params: { id: row.id } })}
        />
      </GroupedItem>
    );
  };

  if (selectedType) {
    const group = groups.find((entry) => entry.key === selectedType);
    return (
      <SubTabScene tabKey={`holdings-${selectedType}`} direction="next" style={{ flex: 1 }}>
        <ScreenList
          title={typeLabel(selectedType)}
          eyebrow="Holdings"
          info="investments"
          onBack={() => setSelectedType(null)}
          backLabel="Back to portfolio"
          right={
            <IconButton
              icon="add"
              label="Add investment"
              variant="solid"
              onPress={() => router.push('/add-investment')}
            />
          }
          refreshing={busy || isRefetching}
          onRefresh={onRefresh}
          headerExtra={
            group ? (
              <Card padding={space.xl} style={{ gap: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  CURRENT VALUE
                </Text>
                <Money value={group.value} size="title" animate />
                <Text variant="caption" tone="muted">
                  Invested <Money value={group.invested} size="caption" tone="muted" /> · {group.rows.length}{' '}
                  {group.rows.length === 1 ? 'holding' : 'holdings'}
                </Text>
              </Card>
            ) : undefined
          }
          data={rows}
          estimatedItemSize={68}
          keyExtractor={(row) => String(row.id)}
          overrideItemLayout={(layout) => {
            layout.size = 68;
          }}
          empty={<SkeletonList rows={4} />}
          renderItem={(row, index) => renderRow(row, index, rows.length)}
        />
      </SubTabScene>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <Screen
        title="Portfolio"
      eyebrow="Investments"
      info="investments"
      refreshing={busy || isRefetching}
      onRefresh={onRefresh}
      onSwipeLeft={swipeNextTab}
      onSwipeRight={swipePrevTab}
      right={<Button label="Prices" variant="ghost" size="sm" icon="refresh" onPress={onRefresh} loading={busy} />}
      headerExtra={
        <View style={{ gap: space.md }}>
          {wealthOptions.length > 1 ? (
            <SegmentedControl
              variant="tabs"
              value="INVESTMENTS"
              onChange={(next) => {
                if (next === 'ACCOUNTS') goToTab('accounts');
                else if (next === 'DEBTS') goToTab('debts');
              }}
              accessibilityLabel="Wealth sections"
              options={wealthOptions}
            />
          ) : null}
          <Card padding={space.xl} style={{ gap: space.xs }}>
            <LinearGradient
              colors={[alpha(colors.investments, dark ? 0.16 : 0.08), 'transparent']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <Text variant="eyebrow" tone="muted">
              PORTFOLIO VALUE
            </Text>
            <Money value={totalValue} size="display" animate />
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' }}>
              {gainPercent !== null ? (
                <Chip
                  label={`${gain >= 0n ? '+' : ''}${formatPercent(gainPercent, locale, 1)}`}
                  tone={gain >= 0n ? colors.income : colors.expense}
                  icon={gain >= 0n ? 'arrow-up' : 'arrow-down'}
                />
              ) : null}
              <Text variant="caption" tone="muted">
                <Money value={gain >= 0n ? gain : -gain} size="caption" tone={gain >= 0n ? 'income' : 'expense'} />{' '}
                {gain >= 0n ? 'gain' : 'loss'} vs{' '}
                <Money value={totalInvested} size="caption" tone="muted" /> invested
              </Text>
              {portfolioAnalytics.data?.risk ? (
                <Chip
                  label={
                    portfolioAnalytics.data.risk.level === 'high'
                      ? 'Concentrated'
                      : portfolioAnalytics.data.risk.level === 'moderate'
                        ? 'Moderate mix'
                        : 'Diversified'
                  }
                  compact
                  tone={
                    portfolioAnalytics.data.risk.level === 'high'
                      ? colors.warning
                      : portfolioAnalytics.data.risk.level === 'moderate'
                        ? colors.info
                        : colors.income
                  }
                  toneText={
                    portfolioAnalytics.data.risk.level === 'high'
                      ? colors.onWarning
                      : colors.onPrimary
                  }
                />
              ) : null}
            </View>
            {portfolioAnalytics.data?.risk?.flags?.length ? (
              <Text variant="caption" tone="muted">
                Top holding {portfolioAnalytics.data.risk.topHolding?.name} is {portfolioAnalytics.data.risk.topHolding?.weightPercent.toFixed(1)}% of portfolio.
              </Text>
            ) : null}
          </Card>
        </View>
      }
    >
      {error ? (
        <ErrorState message="We could not load your portfolio." onRetry={onRefresh} />
      ) : isLoading ? (
        <SkeletonList rows={4} />
      ) : groups.length === 0 ? (
        <EmptyState
          icon="trending-up-outline"
          title="No holdings yet"
          body="Add your mutual funds, stocks or deposits to track them against live prices."
          actionLabel="Add investment"
          onAction={() => router.push('/add-investment')}
        />
      ) : (
        <View style={{ gap: space.md }}>
          <Card padding={space.xl} style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? space.md : space.lg }}>
            <ChartDonut
              size={compact ? 104 : 124}
              thickness={compact ? 12 : 14}
              segments={groups.slice(0, 5).map((group, index) => ({
                label: typeLabel(group.key),
                value: Number(group.value),
                color: colors.categories[index % colors.categories.length],
              }))}
              centerLabel="Mix"
              centerValue={`${groups.length}`}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <ChartLegend
                items={groups.slice(0, 5).map((group, index) => ({
                  label: typeLabel(group.key),
                  color: colors.categories[index % colors.categories.length],
                  value: formatPercent(
                    totalValue > 0n ? Number((group.value * 10000n) / totalValue) / 100 : 0,
                  ),
                }))}
              />
            </View>
          </Card>

          {portfolioAnalytics.data && !portfolioAnalytics.data.empty ? (() => {
            const analytics = portfolioAnalytics.data;
            const realHoldings = (analytics.holdings ?? []).filter((h) => h.unrealisedPercent !== null);
            const sortedByPct = [...realHoldings].sort((a, b) => (b.unrealisedPercent ?? 0) - (a.unrealisedPercent ?? 0));
            const topGainer = sortedByPct[0] && (sortedByPct[0].unrealisedPercent ?? 0) > 0 ? sortedByPct[0] : null;
            const last = sortedByPct[sortedByPct.length - 1];
            const topLoser = last && (last.unrealisedPercent ?? 0) < 0 ? last : null;
            const realisedMinor = decimalToMinor(analytics.totals.realised);
            const unrealisedMinor = decimalToMinor(analytics.totals.unrealised);
            const xirr = analytics.totals.xirrPercent;
            const topThree = analytics.risk?.topThreePercent;
            return (
              <Card padding={space.lg} style={{ gap: space.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text variant="eyebrow" tone="muted">
                    PORTFOLIO INSIGHTS
                  </Text>
                  {xirr !== null && Number.isFinite(xirr) ? (
                    <Chip
                      label={`XIRR ${xirr >= 0 ? '+' : ''}${formatPercent(xirr, locale, 1)}`}
                      compact
                      tone={xirr >= 0 ? colors.income : colors.expense}
                      toneText={xirr >= 0 ? colors.onIncome : colors.onExpense}
                    />
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', gap: space.sm }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="caption" tone="muted">Unrealised P&L</Text>
                    <Money value={unrealisedMinor} size="title" tone={unrealisedMinor >= 0n ? 'income' : 'expense'} signed />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="caption" tone="muted">Realised P&L</Text>
                    <Money value={realisedMinor} size="title" tone={realisedMinor >= 0n ? 'income' : 'expense'} signed />
                  </View>
                </View>

                {topThree !== undefined && Number.isFinite(topThree) ? (
                  <View style={{ gap: 4 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text variant="caption" tone="muted">Top 3 holdings weight</Text>
                      <Text variant="caption" weight="700" tabular>{topThree.toFixed(1)}%</Text>
                    </View>
                    <ProgressBar
                      value={Math.min(1, Math.max(0, topThree / 100))}
                      tone={topThree >= 70 ? colors.warning : colors.primary}
                      height={6}
                    />
                  </View>
                ) : null}

                {topGainer || topLoser ? (
                  <View style={{ flexDirection: 'row', gap: space.sm }}>
                    {topGainer ? (
                      <View style={{ flex: 1, gap: 2, padding: space.sm, borderRadius: radius.sm, backgroundColor: colors.surface }}>
                        <Text variant="caption" tone="muted">Top gainer</Text>
                        <Text variant="label" numberOfLines={1}>{topGainer.name}</Text>
                        <Text variant="caption" weight="700" tabular color={colors.income}>
                          +{formatPercent(topGainer.unrealisedPercent ?? 0, locale, 1)}
                        </Text>
                      </View>
                    ) : null}
                    {topLoser ? (
                      <View style={{ flex: 1, gap: 2, padding: space.sm, borderRadius: radius.sm, backgroundColor: colors.surface }}>
                        <Text variant="caption" tone="muted">Biggest drag</Text>
                        <Text variant="label" numberOfLines={1}>{topLoser.name}</Text>
                        <Text variant="caption" weight="700" tabular color={colors.expense}>
                          {formatPercent(topLoser.unrealisedPercent ?? 0, locale, 1)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </Card>
            );
          })() : null}

          <SectionHeader title="By category" hint="Tap a category to see every holding" />
          {groups.map((group, index) => {
            const share = totalValue > 0n ? Number((group.value * 10000n) / totalValue) / 100 : 0;
            const catColor = colors.categories[index % colors.categories.length];
            return (
              <Card
                key={group.key}
                padding={space.lg}
                onPress={() => setSelectedType(group.key)}
                style={{ gap: space.sm }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: space.xs }}>
                  <Text variant="title" style={{ flexShrink: 1 }}>{typeLabel(group.key)}</Text>
                  <Money value={group.value} size="title" />
                </View>
                <ProgressBar value={Math.max(0.02, Math.min(1, share / 100))} tone={catColor} height={7} />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text variant="caption" tone="muted">
                    {group.rows.length} {group.rows.length === 1 ? 'holding' : 'holdings'}
                  </Text>
                  <Text variant="caption" tabular tone="muted">
                    {share.toFixed(1)}% of portfolio
                  </Text>
                </View>
              </Card>
            );
          })}
        </View>
      )}
      </Screen>
      <Fab
        label="Add investment"
        icon="add"
        onPress={() => router.push('/add-investment')}
        style={{ position: 'absolute', right: space.lg, bottom: space.lg }}
      />
    </View>
  );
}

export default function InvestmentsScreen() {
  return (
    <TabScene routeName="investments">
      <InvestmentsScreenContent />
    </TabScene>
  );
}
