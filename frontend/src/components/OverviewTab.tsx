import { useMemo, useState } from 'react';
import { Compass, Landmark, ReceiptText, Target, Wallet } from 'lucide-react';
import { FeatureCard } from '@/components/system/FeatureCard';
import { useGetAccounts, useGetNetWorthHistory, useGetTransactions, type NetWorthSnapshot } from '../hooks/useQueries';
import { useCachedMarketData } from '../hooks/useMarketData';
import { useAuth } from '../context/AuthContext';
import {
  buildCashflow,
  buildSignals,
  categoryBreakdown,
  changePct,
  detectRecurring,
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
import { HealthCompass, NetWorthHero, PageHeader, PulseGrid } from './overview/HeroAndPulse';
import { PageGuide } from '@/components/system/PageGuide';
import { PAGE_HELP } from '@/lib/page-help';
import { CashflowChartCard, NetWorthTrendCard, SpendingDonutCard } from './overview/Charts';
import { AccountsCard, ActivityCard, RecurringCard, SignalsCard } from './overview/Panels';

interface OverviewTabProps {
  onNavigate?: (tab: string) => void;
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

export function OverviewTab({ onNavigate }: OverviewTabProps) {
  const accountsQuery = useGetAccounts();
  const transactionsQuery = useGetTransactions({ limit: 1000 });
  const historyQuery = useGetNetWorthHistory();
  const { getPrice } = useCachedMarketData();
  const { user } = useAuth();
  const [range, setRange] = useState<Range>('6M');

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const transactions = useMemo(() => transactionsQuery.data ?? [], [transactionsQuery.data]);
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

  const priorSnapshots = useMemo(() => {
    const boundary = new Date();
    boundary.setHours(0, 0, 0, 0);
    return snapshots.filter((snapshot) => new Date(snapshot.date) < boundary);
  }, [snapshots]);
  const trendSnapshots = useMemo(() => {
    const byMonth = new Map<string, NetWorthSnapshot>();
    for (const snapshot of priorSnapshots) {
      const month = new Date(snapshot.date).toISOString().slice(0, 7);
      const kept = byMonth.get(month);
      if (!kept || new Date(snapshot.date) > new Date(kept.date)) byMonth.set(month, snapshot);
    }
    const live = {
      date: new Date().toISOString(),
      netWorth: summary.netWorth,
      assets: summary.assets,
      liabilities: summary.liabilities,
    };
    byMonth.set(live.date.slice(0, 7), live);
    return [...byMonth.values()].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [priorSnapshots, summary]);

  const months = RANGE_MONTHS[range];
  const visibleCashflow = useMemo(() => fullCashflow.slice(-Math.max(3, months)), [fullCashflow, months]);
  const visibleSnapshots = useMemo(() => trendSnapshots.slice(-Math.max(3, months)), [trendSnapshots, months]);
  const historySeries = useMemo(() => {
    const values = priorSnapshots.map((snapshot) => snapshot.netWorth).slice(-11);
    return [...values, summary.netWorth];
  }, [priorSnapshots, summary.netWorth]);

  const lastSnapshot = priorSnapshots[priorSnapshots.length - 1];
  const netWorthChange = lastSnapshot ? summary.netWorth - lastSnapshot.netWorth : 0;
  const netWorthChangePct = lastSnapshot ? changePct(summary.netWorth, lastSnapshot.netWorth) : 0;

  const current = fullCashflow[fullCashflow.length - 1];
  const previous = fullCashflow[fullCashflow.length - 2];
  const savingsRate = current?.income ? ((current.income - current.expense) / current.income) * 100 : 0;
  const previousRate = previous?.income ? ((previous.income - previous.expense) / previous.income) * 100 : null;
  const savingsChange = previousRate === null ? null : changePct(savingsRate, previousRate);

  const monthName = new Date().toLocaleDateString('en-IN', { month: 'long' });

  const loading = accountsQuery.isLoading || transactionsQuery.isLoading;
  const failed = accountsQuery.isError || transactionsQuery.isError;
  const retry = () => {
    if (accountsQuery.isError) void accountsQuery.refetch();
    if (transactionsQuery.isError) void transactionsQuery.refetch();
    if (historyQuery.isError) void historyQuery.refetch();
  };

  const header = (
    <PageHeader
      rangeControl={<RangeControl value={range} onChange={setRange} />}
      onNewTransaction={() => onNavigate?.('transactions')}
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
    const firstName = user?.name?.split(' ')[0];
    return (
      <div className="space-y-5">
        <PageHeader
          rangeControl={<RangeControl value={range} onChange={setRange} />}
          onNewTransaction={() => onNavigate?.('transactions')}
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

  return (
    <div className="space-y-5">
      <PageHeader
        rangeControl={<RangeControl value={range} onChange={setRange} />}
        onNewTransaction={() => onNavigate?.('transactions')}
      />

      <PageGuide {...PAGE_HELP.overview} />

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <NetWorthHero
            netWorth={summary.netWorth}
            changePct={netWorthChangePct}
            changeValue={netWorthChange}
            assets={summary.assets}
            liabilities={summary.liabilities}
            series={historySeries}
            onOpenAccounts={() => onNavigate?.('accounts')}
          />
        </div>
        <div className="lg:col-span-4">
          <HealthCompass health={health} />
        </div>
      </div>

      <PulseGrid cashflow={fullCashflow} savingsRate={savingsRate} savingsChange={savingsChange} />
      <BudgetPulseCard onOpen={() => onNavigate?.('budgets')} />
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <CashflowChartCard series={visibleCashflow} onOpenIncomeExpense={() => onNavigate?.('income-expense')} />
        </div>
        <div className="lg:col-span-5">
          <SpendingDonutCard
            slices={slices}
            total={total}
            monthLabel={monthName}
            onOpenTransactions={() => onNavigate?.('transactions')}
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <NetWorthTrendCard snapshots={visibleSnapshots} rangeMonths={months} />
        </div>
        <div className="lg:col-span-5">
          <SignalsCard signals={signals} onNavigate={(tab) => onNavigate?.(tab)} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <RecurringCard recurring={recurring} onOpenTransactions={() => onNavigate?.('transactions')} />
        </div>
        <div className="lg:col-span-4">
          <ActivityCard items={activity} onOpenTransactions={() => onNavigate?.('transactions')} />
        </div>
        <div className="lg:col-span-3">
          <AccountsCard accounts={marketAccounts} summary={summary} onOpenAccounts={() => onNavigate?.('accounts')} />
        </div>
      </div>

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
