import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Compass, Landmark, LayoutGrid, ReceiptText, Target, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FeatureCard } from '@/components/system/FeatureCard';
import { useGetAccounts, useGetNetWorthBreakdown, useGetNetWorthHistory, useGetTransactionPage, type Account, type NetWorthSnapshot } from '../hooks/useQueries';
import { useCachedMarketData } from '../hooks/useMarketData';
import { useAuth } from '../context/AuthContext';
import {
  balanceSheetAccounts,
  buildCashflow,
  buildSignals,
  categoryBreakdown,
  changePct,
  detectRecurring,
  formatINR,
  healthScore,
  RANGE_LABEL,
  RANGE_MONTHS,
  recentActivity,
  summarizeAccounts,
  type Range,
} from '../lib/finance';
import { cn } from '@/lib/utils';
import { ErrorState, SectionHeading, SkeletonBlock } from './overview/primitives';
import { BudgetPulseCard } from './overview/BudgetPulseCard';
import { HealthCompass, NetWorthHero, PageHeader, PulseGrid, type PulseTone } from './overview/HeroAndPulse';
import { CashflowChartCard, NetWorthTrendCard, SpendingDonutCard } from './overview/Charts';
import { AccountsCard, ActivityCard, RecurringCard, SignalsCard } from './overview/Panels';
import { InsightSheet, type InsightBar, type InsightRow } from './overview/InsightSheet';
import { calendarDay } from '@/lib/utils';
import { useOverviewLayout } from '@/hooks/useOverviewLayout';
import { snapSpan, type OverviewCardId } from '@/lib/overview-layout';
import { readStoredRange, writeStoredRange } from '@/lib/ui-prefs';
import { CustomiseBar, LayoutCard } from './overview/LayoutChrome';

interface OverviewTabProps {
  onNavigate?: (tab: string) => void;
  onNewTransaction?: () => void;
}

const ranges: Range[] = ['1M', '3M', '6M', '1Y'];
const rangeShort: Record<Range, string> = { '1M': '1M', '3M': '3M', '6M': '6M', '1Y': '1Y' };

function RangeControl({ value, onChange }: { value: Range; onChange: (range: Range) => void }) {
  return (
    <div
      className="flex items-center gap-0.5 rounded-full border border-border bg-card p-0.5"
      role="group"
      aria-label="Reporting range"
    >
      {ranges.map((range) => (
        <button
          key={range}
          type="button"
          onClick={() => onChange(range)}
          aria-pressed={value === range}
          className={cn(
            'mono rounded-full px-2.5 py-1.5 text-[10px] font-medium uppercase tracking-[0.1em] transition-colors',
            value === range
              ? 'bg-primary-solid text-primary-foreground'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground'
          )}
          title={RANGE_LABEL[range]}
        >
          {rangeShort[range]}
        </button>
      ))}
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading overview">
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="panel h-[19rem] p-6 lg:col-span-8">
          <SkeletonBlock className="h-3 w-28" />
          <SkeletonBlock className="mt-6 h-12 w-64" />
          <SkeletonBlock className="mt-8 h-12 w-full" />
        </div>
        <div className="panel h-[19rem] p-6 lg:col-span-4">
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="mx-auto mt-4 h-36 w-36 rounded-full" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="panel h-32 p-4">
            <SkeletonBlock className="h-3 w-20" />
            <SkeletonBlock className="mt-5 h-7 w-28" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="panel h-80 p-5 lg:col-span-7">
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="mt-5 h-56 w-full" />
        </div>
        <div className="panel h-80 p-5 lg:col-span-5">
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="mt-5 h-56 w-full" />
        </div>
      </div>
    </div>
  );
}

export function OverviewTab({ onNavigate, onNewTransaction }: OverviewTabProps) {
  const startNewTransaction = onNewTransaction ?? (() => onNavigate?.('transactions'));
  const accountsQuery = useGetAccounts();
  // Every chart, health score and signal below is computed from these rows, so
  // ask for the full history the API can return: a page limit of 1000 is
  // clamped to 200 and silently skews all of them.
  const transactionsPage = useGetTransactionPage({ limit: -1 });
  const historyQuery = useGetNetWorthHistory();
  const [asOf, setAsOf] = useState('');
  const breakdownQuery = useGetNetWorthBreakdown(asOf);
  const { getPrice } = useCachedMarketData();
  const { user } = useAuth();
  const [range, setRange] = useState<Range>(() => readStoredRange('6M') as Range);
  const overview = useOverviewLayout();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ id: OverviewCardId } | null>(null);
  const resizeRef = useRef<{ id: OverviewCardId; startX: number; startSpan: number; columnWidth: number } | null>(null);
  const [movingId, setMovingId] = useState<OverviewCardId | null>(null);

  const changeRange = useCallback((next: Range) => {
    setRange(next);
    writeStoredRange(next);
  }, []);

  const beginDrag = useCallback((id: OverviewCardId, event: ReactPointerEvent) => {
    event.preventDefault();
    dragRef.current = { id };
    setMovingId(id);
  }, []);

  const beginResize = useCallback((id: OverviewCardId, event: ReactPointerEvent) => {
    event.preventDefault();
    const gridWidth = gridRef.current?.getBoundingClientRect().width ?? 0;
    resizeRef.current = { id, startX: event.clientX, startSpan: overview.layout.spans[id], columnWidth: gridWidth / 12 };
    setMovingId(id);
  }, [overview.layout.spans]);

  useEffect(() => {
    if (!movingId) return;
    const handleMove = (event: PointerEvent) => {
      const resize = resizeRef.current;
      if (resize) {
        if (!resize.columnWidth) return;
        const columns = Math.round((event.clientX - resize.startX) / resize.columnWidth);
        overview.resize(resize.id, snapSpan(resize.startSpan + columns));
        return;
      }
      const drag = dragRef.current;
      if (!drag) return;
      const element = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
      const slot = element?.closest('[data-card-slot]') as HTMLElement | null;
      const target = slot?.dataset.cardSlot as OverviewCardId | undefined;
      if (!target || target === drag.id) return;
      const index = overview.layout.order.indexOf(target);
      if (index >= 0) overview.move(drag.id, index);
    };
    const handleUp = () => {
      dragRef.current = null;
      resizeRef.current = null;
      setMovingId(null);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [movingId, overview]);

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const transactions = useMemo(() => transactionsPage.data?.data ?? [], [transactionsPage.data]);
  const historyTruncated = transactionsPage.data?.pagination?.truncated === true;
  const snapshots = useMemo(() => historyQuery.data ?? [], [historyQuery.data]);

  const marketAccounts = useMemo(
    () =>
      accounts.map((account) => {
        const subType = (account.subType ?? '').toLowerCase();
        const isInvestment = ['stock', 'mutual-fund', 'crypto', 'bond', 'etf'].includes(subType) && account.units;
        if (!isInvestment) return account;
        const price = account.symbol ? getPrice(account.symbol) : null;
        const unitPrice = price || Number(account.lastMarketPrice ?? 0);
        if (!unitPrice) return account;
        return { ...account, balance: String(unitPrice * Number(account.units) * 100) };
      }),
    [accounts, getPrice]
  );

  const fullCashflow = useMemo(() => buildCashflow(transactions, 12), [transactions]);
  const summary = useMemo(() => summarizeAccounts(marketAccounts, fullCashflow), [marketAccounts, fullCashflow]);
  const health = useMemo(() => healthScore(summary, fullCashflow), [summary, fullCashflow]);
  const { slices, total } = useMemo(() => categoryBreakdown(transactions), [transactions]);
  const recurring = useMemo(() => detectRecurring(transactions), [transactions]);
  const activity = useMemo(() => recentActivity(transactions, 6), [transactions]);

  const signals = useMemo(
    () =>
      buildSignals({
        accounts: marketAccounts,
        transactions,
        cashflow: fullCashflow,
        recurring,
        categories: slices,
        summary,
        health,
      }),
    [marketAccounts, transactions, fullCashflow, recurring, slices, summary, health]
  );

  // Dates are calendar days (YYYY-MM-DD); compare them as such so a device
  // timezone cannot make today's snapshot count as history.
  const todayKey = useMemo(() => new Date().toLocaleDateString('en-CA'), []);
  const priorSnapshots = useMemo(
    () => snapshots.filter((snapshot) => snapshot.date.slice(0, 10) < todayKey),
    [snapshots, todayKey]
  );
  const trendSnapshots = useMemo(() => {
    const byMonth = new Map<string, NetWorthSnapshot>();
    for (const snapshot of priorSnapshots) {
      const month = snapshot.date.slice(0, 7);
      const kept = byMonth.get(month);
      if (!kept || snapshot.date > kept.date) byMonth.set(month, snapshot);
    }
    const live = {
      date: todayKey,
      netWorth: summary.netWorth,
      assets: summary.assets,
      liabilities: summary.liabilities,
    };
    byMonth.set(live.date.slice(0, 7), live);
    return [...byMonth.values()].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [priorSnapshots, summary, todayKey]);

  const months = RANGE_MONTHS[range];
  const windowCopy: Record<Range, { chip: string; span: string }> = {
    '1M': { chip: 'vs last month', span: 'in the last month' },
    '3M': { chip: 'vs 3 months ago', span: 'in the last 3 months' },
    '6M': { chip: 'vs 6 months ago', span: 'in the last 6 months' },
    '1Y': { chip: 'vs a year ago', span: 'in the last year' },
  };
  const baselineSnapshot = useMemo(() => {
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - months);
    return [...priorSnapshots].filter((snapshot) => calendarDay(snapshot.date) <= cutoff).pop() ?? null;
  }, [priorSnapshots, months]);
  const visibleCashflow = useMemo(() => fullCashflow.slice(-Math.max(3, months)), [fullCashflow, months]);
  const visibleSnapshots = useMemo(() => trendSnapshots.slice(-Math.max(3, months)), [trendSnapshots, months]);
  const historySeries = useMemo(() => {
    const values = priorSnapshots.map((snapshot) => snapshot.netWorth).slice(-Math.max(3, months));
    return [...values, summary.netWorth];
  }, [priorSnapshots, summary.netWorth, months]);

  const netWorthChange = baselineSnapshot ? summary.netWorth - baselineSnapshot.netWorth : 0;
  const netWorthChangePct = baselineSnapshot ? changePct(summary.netWorth, baselineSnapshot.netWorth) : 0;

  const current = fullCashflow[fullCashflow.length - 1];
  const previous = fullCashflow[fullCashflow.length - 2];
  const savingsRate = current?.income ? ((current.income - current.expense) / current.income) * 100 : 0;
  const previousRate = previous?.income ? ((previous.income - previous.expense) / previous.income) * 100 : null;
  const savingsChange = previousRate === null ? null : changePct(savingsRate, previousRate);

  const monthName = new Date().toLocaleDateString('en-IN', { month: 'long' });

  const [netInsight, setNetInsight] = useState<'assets' | 'liabilities' | null>(null);
  const [pulseInsight, setPulseInsight] = useState<PulseTone | null>(null);
  const [healthInsight, setHealthInsight] = useState<'savings' | 'debt' | 'cash' | null>(null);
  const todayIso = todayKey;
  const currentMonth = todayIso.slice(0, 7);

  const asOfSnapshot = useMemo(() => {
    if (!asOf) return null;
    return [...priorSnapshots].filter((snapshot) => snapshot.date.slice(0, 10) <= asOf).pop() ?? null;
  }, [asOf, priorSnapshots]);
  const asOfPrior = useMemo(() => {
    if (!asOfSnapshot) return null;
    const older = priorSnapshots.filter((snapshot) => new Date(snapshot.date) < new Date(asOfSnapshot.date));
    return older[older.length - 1] ?? null;
  }, [asOfSnapshot, priorSnapshots]);

  const breakdown = asOf ? breakdownQuery.data : null;
  const heroNetWorth = breakdown?.netWorth ?? (asOfSnapshot ? asOfSnapshot.netWorth : summary.netWorth);
  const heroAssets = breakdown?.assets ?? (asOfSnapshot ? asOfSnapshot.assets : summary.assets);
  const heroLiabilities = breakdown?.liabilities ?? (asOfSnapshot ? asOfSnapshot.liabilities : summary.liabilities);
  const heroChange = asOfSnapshot ? (asOfPrior ? heroNetWorth - asOfPrior.netWorth : 0) : netWorthChange;
  const heroChangePct = asOfSnapshot ? (asOfPrior ? changePct(heroNetWorth, asOfPrior.netWorth) : 0) : netWorthChangePct;
  const heroBaseline = asOfSnapshot ? asOfPrior : baselineSnapshot;
  const heroChangeLabel = heroBaseline
    ? asOfSnapshot ? 'vs previous snapshot' : windowCopy[range].chip
    : 'no earlier history';
  const heroWindowLabel = heroBaseline ? (asOfSnapshot ? 'since then' : windowCopy[range].span) : null;
  const heroSeries = useMemo(() => {
    if (!asOfSnapshot) return historySeries;
    const values = priorSnapshots
      .filter((snapshot) => snapshot.date.slice(0, 10) <= asOf)
      .map((snapshot) => snapshot.netWorth)
      .slice(-Math.max(3, months));
    return [...values, asOfSnapshot.netWorth];
  }, [asOfSnapshot, asOf, priorSnapshots, historySeries, months]);

  const accountBars = useMemo(() => {
    const asOfAccounts: Account[] | null = breakdown
      ? breakdown.accounts.map((row) => ({
          ...row,
          subType: row.subType ?? undefined,
          balance: String(row.balance / 100),
        }))
      : null;
    const { assets, liabilities } = balanceSheetAccounts(asOfAccounts ?? marketAccounts);
    const rows = (accounts: typeof assets, kind: 'asset' | 'liability') =>
      accounts
        .map<InsightBar>((account) => ({
          label: account.name,
          value: Math.abs(Number(account.balance ?? 0)),
          display: formatINR(Math.abs(Number(account.balance ?? 0))),
          note: [account.subType ?? account.type, account.symbol].filter(Boolean).join(' · ') || undefined,
          tone: kind === 'asset' ? 'neutral' : 'warning',
        }))
        .sort((a, b) => b.value - a.value);
    return { assets: rows(assets, 'asset'), liabilities: rows(liabilities, 'liability') };
  }, [marketAccounts, breakdown]);

  const accountRows = useMemo(() => {
    const build = (bars: InsightBar[], kind: 'asset' | 'liability'): InsightRow[] =>
      bars.map((bar) => {
        const account = marketAccounts.find((item) => item.name === bar.label);
        const loanMeta = [
          account?.interestRate ? `${account.interestRate}% interest` : null,
          account?.emiPaise ? `EMI ${formatINR(Number(account.emiPaise))}` : null,
          account?.dueDay ? `due on day ${account.dueDay}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
        return {
          label: bar.label,
          display: bar.display,
          meta: loanMeta || bar.note,
          onOpen: () => onNavigate?.(kind === 'liability' ? 'debts' : 'accounts'),
        };
      });
    return { assets: build(accountBars.assets, 'asset'), liabilities: build(accountBars.liabilities, 'liability') };
  }, [accountBars, marketAccounts, onNavigate]);

  const incomeBars = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of transactions) {
      const date = calendarDay(tx.date);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      if (key !== currentMonth) continue;
      for (const split of tx.splits ?? []) {
        if (split.account?.type !== 'INCOME') continue;
        const amount = Number(split.amount ?? 0);
        if (amount >= 0) continue;
        const name = split.account?.name ?? 'Uncategorised';
        map.set(name, (map.get(name) ?? 0) + -amount);
      }
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .map<InsightBar>(([label, value]) => ({ label, value, display: formatINR(value), tone: 'positive' }));
  }, [transactions, currentMonth]);

  const expenseBars = useMemo(
    () =>
      slices
        .map<InsightBar>((slice) => ({
          label: slice.name,
          value: Math.max(0, slice.total),
          display: formatINR(Math.max(0, slice.total)),
          note: slice.previous ? `last month ${formatINR(slice.previous)}` : undefined,
          tone: 'warning',
        }))
        .sort((a, b) => b.value - a.value),
    [slices]
  );

  const monthPoints = useMemo(
    () => fullCashflow.map((month) => ({ label: month.label, value: month.income, secondary: month.expense })),
    [fullCashflow]
  );
  const netPoints = useMemo(() => fullCashflow.map((month) => ({ label: month.label, value: month.net })), [fullCashflow]);
  const ratePoints = useMemo(
    () => fullCashflow.map((month) => ({ label: month.label, value: month.income ? Math.round(((month.income - month.expense) / month.income) * 100) : 0 })),
    [fullCashflow]
  );
  const cashflowRows = useMemo<InsightRow[]>(
    () =>
      fullCashflow
        .slice(-6)
        .reverse()
        .map((month) => ({
          label: month.label,
          display: formatINR(month.net, { signed: true }),
          meta: `in ${formatINR(month.income, { compact: true })} · out ${formatINR(month.expense, { compact: true })}`,
        })),
    [fullCashflow]
  );

  const savingsMonths = useMemo<InsightRow[]>(
    () =>
      fullCashflow
        .slice(-6)
        .reverse()
        .map((month) => {
          const rate = month.income ? ((month.income - month.expense) / month.income) * 100 : 0;
          return {
            label: month.label,
            display: `${rate.toFixed(0)}%`,
            meta: `saved ${formatINR(month.income - month.expense, { signed: true })} of ${formatINR(month.income, { compact: true })}`,
          };
        }),
    [fullCashflow]
  );

  const liquidBars = useMemo(
    () =>
      marketAccounts
        .filter((account) => {
          const subType = (account.subType ?? '').toLowerCase();
          return account.type === 'ASSET' && ['bank', 'cash', 'wallet', 'savings', 'current'].includes(subType);
        })
        .map<InsightBar>((account) => ({
          label: account.name,
          value: Math.max(0, Number(account.balance ?? 0)),
          display: formatINR(Math.max(0, Number(account.balance ?? 0))),
          tone: 'positive',
        }))
        .sort((a, b) => b.value - a.value),
    [marketAccounts]
  );

  const liquidTotal = liquidBars.reduce((sum, bar) => sum + bar.value, 0);
  const monthsOfCash = current?.expense ? liquidTotal / current.expense : 0;

  const loading = accountsQuery.isLoading || transactionsPage.isLoading;
  const failed = accountsQuery.isError || transactionsPage.isError;
  const retry = () => {
    if (accountsQuery.isError) void accountsQuery.refetch();
    if (transactionsPage.isError) void transactionsPage.refetch();
    if (historyQuery.isError) void historyQuery.refetch();
  };

  const firstName = user?.name?.split(' ')[0];
  const greeting = firstName ? `Welcome back, ${firstName}` : 'Welcome back';

  const header = (
    <PageHeader
      rangeControl={<RangeControl value={range} onChange={changeRange} />}
      onNewTransaction={startNewTransaction}
    />
  );

  if (loading) {
    return (
      <div className="space-y-5">
        {header}
        <OverviewSkeleton />
      </div>
    );
  }

  if (failed) {
    return <ErrorState title="The overview could not load" onRetry={retry} />;
  }

  if (accounts.length === 0) {
    return (
      <div className="space-y-5">
        <PageHeader
          rangeControl={<RangeControl value={range} onChange={changeRange} />}
          onNewTransaction={startNewTransaction}
        />
        <section className="space-y-8 pt-2">
          <div className="max-w-xl">
            <span className="badge-pill badge-pill-on-card">
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              First run
            </span>
            <h2 className="mt-4 text-display-sm">Welcome back{firstName ? `, ${firstName}` : ''}!</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Add one account and this page starts measuring itself: net worth, cash flow and every
              signal are computed from that ledger. Nothing leaves your server.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <FeatureCard
              tone="blue"
              icon={Wallet}
              watermark={Landmark}
              label="Step one"
              title="Add your bank account"
              body="The account you actually spend from. Everything else on the compass is derived from it."
              action={{ label: 'Add an account', onClick: () => onNavigate?.('accounts') }}
            />
            <FeatureCard
              tone="outline"
              icon={ReceiptText}
              watermark={ReceiptText}
              label="Daily habit"
              title="Log your first transaction"
              body="Two lines, a date and a category. The ledger takes care of the double entry."
              action={{ label: 'Open the ledger', onClick: () => onNavigate?.('transactions') }}
            />
            <FeatureCard
              tone="violet"
              icon={Target}
              watermark={Target}
              label="Then guardrails"
              title="Set a monthly budget"
              body="Give each category a limit and let the overview tell you when it is close to the line."
              action={{ label: 'Set a budget', onClick: () => onNavigate?.('budgets') }}
            />
          </div>

          <p className="mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            Signed in as {user?.email ?? 'your account'}
          </p>
        </section>
      </div>
    );
  }

  const cardBodies: Record<OverviewCardId, ReactNode> = {
    networth: (
      <NetWorthHero
        netWorth={heroNetWorth}
        changePct={heroChangePct}
        changeValue={heroChange}
        changeLabel={heroChangeLabel}
        windowLabel={heroWindowLabel}
        assets={heroAssets}
        liabilities={heroLiabilities}
        series={heroSeries}
        onOpenAccounts={() => onNavigate?.('accounts')}
        onOpenAssets={() => setNetInsight('assets')}
        onOpenLiabilities={() => setNetInsight('liabilities')}
        asOf={asOf || todayIso}
        maxAsOf={todayIso}
        onAsOfChange={setAsOf}
      />
    ),
    budget: <BudgetPulseCard onOpen={() => onNavigate?.('budgets')} />,
    pulse: (
      <PulseGrid
        cashflow={fullCashflow}
        savingsRate={savingsRate}
        savingsChange={savingsChange}
        onOpen={setPulseInsight}
      />
    ),
    health: <HealthCompass health={health} onSelect={setHealthInsight} />,
    cashflow: (
      <CashflowChartCard series={visibleCashflow} onOpenIncomeExpense={() => onNavigate?.('income-expense')} />
    ),
    spending: (
      <SpendingDonutCard
        slices={slices}
        total={total}
        monthLabel={monthName}
        onOpenTransactions={() => onNavigate?.('transactions')}
      />
    ),
    trend: <NetWorthTrendCard months={months} />,
    signals: <SignalsCard signals={signals} onNavigate={(tab) => onNavigate?.(tab)} />,
    recurring: <RecurringCard recurring={recurring} onOpenTransactions={() => onNavigate?.('transactions')} />,
    activity: <ActivityCard items={activity} onOpenTransactions={() => onNavigate?.('transactions')} />,
    accounts: <AccountsCard accounts={marketAccounts} summary={summary} onOpenAccounts={() => onNavigate?.('accounts')} />,
  };

  return (
    <div className="space-y-5">
      <PageHeader
        rangeControl={<RangeControl value={range} onChange={changeRange} />}
        onNewTransaction={startNewTransaction}
        greeting={greeting}
        customiseControl={
          <Button
            size="sm"
            variant={overview.editing ? 'outline' : 'ghost'}
            className="gap-1.5"
            onClick={() => overview.setEditing(!overview.editing)}
            aria-pressed={overview.editing}
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            {overview.editing ? 'Done' : 'Customise'}
          </Button>
        }
      />

      {historyTruncated && (
        <p className="text-xs text-muted-foreground">
          Figures cover your latest {transactions.length.toLocaleString('en-IN')} transactions; older
          history is not included in these totals.
        </p>
      )}

      {overview.editing ? (
        <CustomiseBar
          hidden={overview.hidden}
          canReset={!overview.isDefault}
          onAdd={overview.toggle}
          onReset={overview.reset}
          onDone={() => overview.setEditing(false)}
        />
      ) : null}

      <div ref={gridRef} className="grid gap-4 lg:grid-cols-12 lg:items-start">
        {overview.cards.length === 0 ? (
          <div className="panel p-6 text-sm text-muted-foreground lg:col-span-12">
            Every card is hidden. Add one back under Hidden cards, or reset the layout.
          </div>
        ) : null}
        {overview.cards.map((id) => (
          <LayoutCard
            key={id}
            id={id}
            span={overview.layout.spans[id]}
            editing={overview.editing}
            dragging={movingId === id}
            onBeginDrag={beginDrag}
            onBeginResize={beginResize}
            onWiden={overview.widen}
            onNudge={overview.nudge}
            onHide={overview.toggle}
          >
            {cardBodies[id]}
          </LayoutCard>
        ))}
      </div>

      <InsightSheet
        open={netInsight === 'assets'}
        onOpenChange={(open) => setNetInsight(open ? 'assets' : null)}
        resizeKey="insight-assets"
        title="Assets, account by account"
        headlineLabel="Assets"
        subtitle="What you own at the value shown on the card, largest holding first."
        headline={formatINR(heroAssets)}
        headlineNote={asOfSnapshot ? `snapshot ${asOfSnapshot.date.slice(0, 10)}` : `${accountBars.assets.length} account${accountBars.assets.length === 1 ? '' : 's'} · live balances`}
        bars={accountBars.assets}
        barsTitle="By account"
        points={visibleSnapshots.map((snapshot) => ({ label: snapshot.date.slice(0, 7), value: snapshot.assets }))}
        pointsTitle="Assets over time"
        rows={accountRows.assets}
        rowsTitle="Open an account"
        emptyCopy="No asset accounts yet. Add a bank, cash or investment account and it appears here."
        footnote="Market-priced accounts use the last cached quote; everything else uses the ledger balance."
        actionLabel="Open accounts"
        onAction={() => onNavigate?.('accounts')}
      />

      <InsightSheet
        open={netInsight === 'liabilities'}
        onOpenChange={(open) => setNetInsight(open ? 'liabilities' : null)}
        resizeKey="insight-liabilities"
        title="Liabilities and what they cost"
        headlineLabel="Liabilities"
        subtitle="Loans, cards and everything you owe, with the terms recorded on each."
        headline={formatINR(heroLiabilities)}
        headlineNote={`${accountBars.liabilities.length} account${accountBars.liabilities.length === 1 ? '' : 's'} · ${heroAssets > 0 ? ((heroLiabilities / (heroAssets + heroLiabilities)) * 100).toFixed(0) : 0}% of assets + debts`}
        bars={accountBars.liabilities}
        barsTitle="By account"
        points={visibleSnapshots.map((snapshot) => ({ label: snapshot.date.slice(0, 7), value: snapshot.liabilities }))}
        pointsTitle="Liabilities over time"
        rows={accountRows.liabilities}
        rowsTitle="Open a debt"
        emptyCopy="Nothing owed on the books. Cards and loans appear here as soon as they carry a balance."
        actionLabel="Open debts"
        onAction={() => onNavigate?.('debts')}
      />

      <InsightSheet
        open={pulseInsight === 'in'}
        onOpenChange={(open) => setPulseInsight(open ? 'in' : null)}
        resizeKey="insight-cash-in"
        title="Where this month's money came from"
        headlineLabel="Cash in"
        subtitle={`Income posted in ${monthName}, grouped by the account that received it.`}
        headline={formatINR(current?.income ?? 0)}
        headlineNote={`${incomeBars.length} income sources`}
        bars={incomeBars}
        barsTitle="By source"
        points={monthPoints}
        pointsTitle="Income against spend"
        pointsCaption="filled bar = income · pale bar = spend"
        rows={cashflowRows}
        rowsTitle="Last six months"
        emptyCopy="No income posted this month yet."
        actionLabel="Open income & expenses"
        onAction={() => onNavigate?.('income-expense')}
      />

      <InsightSheet
        open={pulseInsight === 'out'}
        onOpenChange={(open) => setPulseInsight(open ? 'out' : null)}
        resizeKey="insight-cash-out"
        title="Where this month's money went"
        headlineLabel="Cash out"
        subtitle={`Spending posted in ${monthName}, largest category first, with last month for comparison.`}
        headline={formatINR(current?.expense ?? 0)}
        headlineNote={`${expenseBars.length} categories · ${formatINR(total)} this month`}
        bars={expenseBars}
        barsTitle="By category"
        points={fullCashflow.map((month) => ({ label: month.label, value: month.expense }))}
        pointsTitle="Spending by month"
        rows={expenseBars.map((bar, index) => ({
          label: bar.label,
          display: bar.display,
          meta: total > 0 ? `${((bar.value / total) * 100).toFixed(0)}% of spend` : undefined,
          onOpen: index < 0 ? undefined : () => onNavigate?.('transactions'),
        }))}
        rowsTitle="Open the ledger"
        emptyCopy="No spending posted this month."
        actionLabel="Open transactions"
        onAction={() => onNavigate?.('transactions')}
      />

      <InsightSheet
        open={pulseInsight === 'net'}
        onOpenChange={(open) => setPulseInsight(open ? 'net' : null)}
        resizeKey="insight-net"
        title="Money in against money out"
        headlineLabel="Net this month"
        subtitle="Every month's surplus or shortfall, and the two lines that produce it."
        headline={formatINR(current?.net ?? 0, { signed: true })}
        headlineNote={`in ${formatINR(current?.income ?? 0, { compact: true })} · out ${formatINR(current?.expense ?? 0, { compact: true })}`}
        points={netPoints}
        pointsTitle="Net by month"
        rows={cashflowRows}
        rowsTitle="Last six months"
        emptyCopy="No cash flow recorded yet."
        actionLabel="Open reports"
        onAction={() => onNavigate?.('reports')}
      />

      <InsightSheet
        open={pulseInsight === 'save'}
        onOpenChange={(open) => setPulseInsight(open ? 'save' : null)}
        resizeKey="insight-savings"
        title="How much of your income you keep"
        headlineLabel="Savings rate"
        subtitle="Share of income left after spending, month by month. Thirty percent is the target used by the compass."
        headline={`${savingsRate.toFixed(0)}%`}
        headlineNote={current ? `saved ${formatINR(current.income - current.expense, { signed: true })} of ${formatINR(current.income)}` : undefined}
        points={ratePoints}
        pointsTitle="Rate by month"
        pointsCaption="percent of income kept"
        rows={savingsMonths}
        rowsTitle="Last six months"
        emptyCopy="Log income and spending to see a rate."
        actionLabel="Open reports"
        onAction={() => onNavigate?.('reports')}
      />

      <InsightSheet
        open={healthInsight === 'savings'}
        onOpenChange={(open) => setHealthInsight(open ? 'savings' : null)}
        resizeKey="insight-health-savings"
        title="Why the savings rate scores what it does"
        headlineLabel="Compass · savings rate"
        subtitle={health.parts[0].detail}
        headline={`${Math.round(health.parts[0].value)} / 40`}
        headlineNote={`current rate ${savingsRate.toFixed(0)}% · target 30%`}
        points={ratePoints}
        pointsTitle="Rate by month"
        rows={savingsMonths}
        rowsTitle="Inputs"
        actionLabel="Open reports"
        onAction={() => onNavigate?.('reports')}
      />

      <InsightSheet
        open={healthInsight === 'debt'}
        onOpenChange={(open) => setHealthInsight(open ? 'debt' : null)}
        resizeKey="insight-health-debt"
        title="Why the debt load scores what it does"
        headlineLabel="Compass · debt load"
        subtitle={health.parts[1].detail}
        headline={`${Math.round(health.parts[1].value)} / 30`}
        headlineNote={`${formatINR(heroLiabilities, { compact: true })} owed`}
        bars={accountBars.liabilities}
        barsTitle="Debts counted"
        points={visibleSnapshots.map((snapshot) => ({ label: snapshot.date.slice(0, 7), value: snapshot.liabilities }))}
        pointsTitle="Debt over time"
        rows={accountRows.liabilities}
        rowsTitle="Open a debt"
        emptyCopy="No liabilities, so this part scores full marks."
        actionLabel="Open debts"
        onAction={() => onNavigate?.('debts')}
      />

      <InsightSheet
        open={healthInsight === 'cash'}
        onOpenChange={(open) => setHealthInsight(open ? 'cash' : null)}
        resizeKey="insight-health-cash"
        title="Why the cash buffer scores what it does"
        headlineLabel="Compass · cash buffer"
        subtitle={health.parts[2].detail}
        headline={`${Math.round(health.parts[2].value)} / 30`}
        headlineNote={`${formatINR(liquidTotal, { compact: true })} liquid · ${monthsOfCash.toFixed(1)} months of spending`}
        bars={liquidBars}
        barsTitle="Counted as cash"
        points={fullCashflow.map((month) => ({ label: month.label, value: month.expense }))}
        pointsTitle="Monthly spending"
        rows={liquidBars.map((bar) => ({
          label: bar.label,
          display: bar.display,
          meta: current?.expense ? `${(bar.value / current.expense).toFixed(1)} months` : undefined,
          onOpen: () => onNavigate?.('accounts'),
        }))}
        rowsTitle="Open an account"
        emptyCopy="Bank and cash accounts count here; investments do not."
        actionLabel="Open accounts"
        onAction={() => onNavigate?.('accounts')}
      />

      <div className="flex flex-col gap-2 border-t border-border/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <SectionHeading
          eyebrow="Method"
          title="Every figure here is computed from your ledger"
          className="flex-1"
        />
        <p className="mono max-w-md text-[10px] leading-relaxed text-muted-foreground sm:text-right">
          Spending mixes current-month debits; cash flow uses posted splits; recurring charges need three
          steady monthly payments. Snapshot may lag by one day during market sessions.
        </p>
      </div>
    </div>
  );
}
