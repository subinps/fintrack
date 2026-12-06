import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Repeat, Wallet } from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useGetTransactionPage } from '../hooks/useQueries';
import { barProps, barGradientDefs, barAxisTick, barColor, barCursor, barGrid, useBarScope } from './charts/bars';
import { ChartTooltip } from './charts/ChartTooltip';
import { PageHelpButton } from '@/components/system/PageGuide';
import { PAGE_HELP } from '@/lib/page-help';
import { cn } from '@/lib/utils';
import {
  buildCashflow,
  flowEntries,
  flowStats,
  flowWindow,
  formatINR,
  formatPct,
  monthLabel,
  type FlowKind,
} from '@/lib/finance';
import { FlowDetailDialog } from './income-expense/FlowDetailDialog';

const RANGE_OPTIONS = [
  { months: 1, label: '1M' },
  { months: 3, label: '3M' },
  { months: 6, label: '6M' },
  { months: 12, label: '1Y' },
  { months: 0, label: 'All' },
];

export function IncomeExpenseTab() {
  // Whole-ledger totals: `history=all` lifts the API's 500-row cap for this analysis,
  // so no month is silently missing from the numbers below.
  const { data: page, isLoading } = useGetTransactionPage({ limit: -1, history: 'all' });
  const [months, setMonths] = useState(6);
  const [dialog, setDialog] = useState<null | { kind: FlowKind; category: string | null }>(null);
  const barScope = useBarScope('income-expense');
  const transactions = useMemo(() => page?.data ?? [], [page]);

  const income = useMemo(() => flowEntries(transactions, 'income'), [transactions]);
  const expense = useMemo(() => flowEntries(transactions, 'expense'), [transactions]);
  const incomeStats = useMemo(() => flowStats(income, months), [income, months]);
  const expenseStats = useMemo(() => flowStats(expense, months), [expense, months]);
  const cashflow = useMemo(() => buildCashflow(transactions, months <= 0 ? 12 : months), [transactions, months]);
  const kept = incomeStats.total - expenseStats.total;
  const savingsRate = incomeStats.total > 0 ? (kept / incomeStats.total) * 100 : 0;

  const expenseWindow = useMemo(() => flowWindow(expense, months), [expense, months]);
  const movers = useMemo(() => {
    const now = new Date();
    const thisKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevKey = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    const totals = new Map<string, { current: number; previous: number }>();
    for (const entry of expenseWindow) {
      const bucket = totals.get(entry.category) ?? { current: 0, previous: 0 };
      if (entry.month === thisKey) bucket.current += entry.amount;
      if (entry.month === prevKey) bucket.previous += entry.amount;
      totals.set(entry.category, bucket);
    }
    return [...totals.entries()]
      .map(([name, bucket]) => ({ name, ...bucket, delta: bucket.current - bucket.previous }))
      .filter((row) => row.current > 0 || row.previous > 0)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      .slice(0, 5);
  }, [expenseWindow]);

  const topExpenses = useMemo(() => expenseStats.categories.filter((row) => row.amount > 0).slice(0, 6), [expenseStats]);
  const topIncome = useMemo(() => incomeStats.categories.filter((row) => row.amount > 0).slice(0, 4), [incomeStats]);
  const open = dialog !== null;

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-52 animate-pulse rounded-control bg-surface" />
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map((key) => (
            <div key={key} className="panel h-[184px] animate-pulse" />
          ))}
        </div>
        <div className="panel h-[300px] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-muted-foreground">Cash flow</p>
          <h1 className="mt-0.5 flex items-center gap-2 text-[20px] font-semibold tracking-tight text-foreground">
            Income &amp; expenses
            <PageHelpButton pageKey="income-expense" label={PAGE_HELP['income-expense'].title} />
          </h1>
          <p className="mt-1 max-w-[62ch] text-[12.5px] leading-relaxed text-muted-foreground">
            What came in, what went out, and which sources carry each side. Tap either card for the full breakdown.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-full border border-border bg-surface p-0.5" role="group" aria-label="Period">
          {RANGE_OPTIONS.map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => setMonths(option.months)}
              aria-pressed={months === option.months}
              className={cn(
                'rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors',
                months === option.months ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <FlowCard
          kind="income"
          title="Income"
          amount={incomeStats.total}
          count={incomeStats.count}
          average={incomeStats.averagePerMonth}
          changePct={incomeStats.monthOverMonthPct}
          top={topIncome}
          onOpen={() => setDialog({ kind: 'income', category: null })}
        />
        <FlowCard
          kind="expense"
          title="Expenses"
          amount={expenseStats.total}
          count={expenseStats.count}
          average={expenseStats.averagePerMonth}
          changePct={expenseStats.monthOverMonthPct}
          top={topExpenses.slice(0, 4)}
          onOpen={() => setDialog({ kind: 'expense', category: null })}
        />
      </div>

      <section className="panel p-4">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
          <div>
            <p className="eyebrow text-muted-foreground">Kept</p>
            <p className={cn('mono mt-0.5 text-[20px] font-semibold tabular-nums', kept >= 0 ? 'text-income' : 'text-expense')}>
              {formatINR(kept, { signed: true })}
            </p>
          </div>
          <div>
            <p className="eyebrow text-muted-foreground">Savings rate</p>
            <p className="mono mt-0.5 text-[20px] font-semibold tabular-nums text-foreground">{savingsRate.toFixed(0)}%</p>
          </div>
          <div>
            <p className="eyebrow text-muted-foreground">Avg monthly spend</p>
            <p className="mono mt-0.5 text-[20px] font-semibold tabular-nums text-foreground">{formatINR(expenseStats.averagePerMonth, { compact: true })}</p>
          </div>
          <p className="ml-auto max-w-[38ch] text-[11.5px] leading-relaxed text-muted-foreground">
            {incomeStats.total === 0
              ? 'No income recorded in this period yet.'
              : savingsRate >= 20
                ? 'Above the 20% line most households aim for.'
                : 'Below the 20% line — the expense breakdown shows where it goes.'}
          </p>
        </div>
      </section>

      <section className="panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow text-muted-foreground">Month by month</p>
            <h2 className="mt-0.5 text-[15px] font-semibold text-foreground">Income against expenses</h2>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-[linear-gradient(to_top,color-mix(in_srgb,hsl(var(--income))_32%,transparent),hsl(var(--income)))]" aria-hidden="true" />Income</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-[linear-gradient(to_top,color-mix(in_srgb,hsl(var(--expense))_32%,transparent),hsl(var(--expense)))]" aria-hidden="true" />Expenses</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[hsl(var(--chart-1))]" aria-hidden="true" />Net</span>
          </div>
        </div>
        <div className="mt-3 h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={cashflow} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="26%">
              {barGradientDefs({
                scope: barScope,
                series: [
                  { key: 'income', color: barColor.income },
                  { key: 'expense', color: barColor.expense },
                ],
              })}
              <CartesianGrid {...barGrid} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={barAxisTick} interval="preserveStartEnd" padding={{ left: 8, right: 12 }} />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={52}
                tick={barAxisTick}
                tickMargin={6}
                tickFormatter={(value: number) => formatINR(value, { compact: true })}
              />
              <Tooltip
                content={
                  <ChartTooltip
                    formatter={(value: number) => formatINR(value)}
                    colors={{ income: barColor.income, expense: barColor.expense }}
                  />
                }
                cursor={barCursor}
              />
              <Bar {...barProps({ scope: barScope, dataKey: 'income', name: 'Income', color: barColor.income })} />
              <Bar {...barProps({ scope: barScope, dataKey: 'expense', name: 'Expenses', color: barColor.expense })} />
              <Line type="monotone" dataKey="net" name="Net" stroke="hsl(var(--chart-1))" strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="eyebrow text-muted-foreground">Analysis</p>
              <h2 className="mt-0.5 text-[15px] font-semibold text-foreground">Where expenses go</h2>
            </div>
            <button
              type="button"
              onClick={() => setDialog({ kind: 'expense', category: null })}
              className="inline-flex items-center gap-1 text-[11.5px] font-medium text-primary hover:text-primary-strong"
            >
              Open breakdown
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          {topExpenses.length === 0 ? (
            <p className="mt-6 text-[12.5px] text-muted-foreground">No expenses in this period.</p>
          ) : (
            <>
              <ul className="mt-4 space-y-3">
                {topExpenses.map((category, index) => (
                  <li key={category.name}>
                    <button
                      type="button"
                      onClick={() => setDialog({ kind: 'expense', category: category.name })}
                      className="group block w-full rounded-control text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[12.5px] font-medium text-foreground group-hover:text-primary">{category.name}</span>
                        <span className="mono shrink-0 text-[12px] tabular-nums text-foreground">{formatINR(category.amount)}</span>
                      </span>
                      <span className="mt-1 flex items-center gap-2">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface">
                          <span
                            className="block h-full rounded-full"
                            style={{ width: `${Math.max(2, category.share)}%`, background: `hsl(var(--chart-${(index % 8) + 1}))` }}
                          />
                        </span>
                        <span className="mono w-10 shrink-0 text-right text-[10.5px] tabular-nums text-muted-foreground">{Math.round(category.share)}%</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-4 border-t border-border/70 pt-3 text-[11.5px] leading-relaxed text-muted-foreground">
                Top three categories are {Math.round(expenseStats.topThreeShare)}% of spend over{' '}
                {months === 0 ? 'all time' : months === 1 ? 'this month' : `the last ${months} months`}.
                {expenseStats.largest ? ` The biggest single spend was ${expenseStats.largest.description} at ${formatINR(expenseStats.largest.amount)}.` : ''}
              </p>
            </>
          )}
        </section>

        <section className="panel p-5">
          <div>
            <p className="eyebrow text-muted-foreground">Vs last month</p>
            <h2 className="mt-0.5 text-[15px] font-semibold text-foreground">What changed</h2>
          </div>
          {movers.length === 0 ? (
            <p className="mt-6 text-[12.5px] text-muted-foreground">No spend in this month or the previous one.</p>
          ) : (
            <ul className="mt-4 divide-y divide-border/60">
              {movers.map((mover) => {
                const up = mover.delta > 0;
                return (
                  <li key={mover.name} className="flex items-center gap-3 py-2.5">
                    <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full', up ? 'bg-expense/10 text-expense' : 'bg-income/10 text-income')}>
                      {up ? <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium text-foreground">{mover.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatINR(mover.previous, { compact: true })} → {formatINR(mover.current, { compact: true })} this month
                      </p>
                    </div>
                    <span className={cn('mono shrink-0 text-[12px] font-medium tabular-nums', up ? 'text-expense' : 'text-income')}>
                      {formatINR(mover.delta, { signed: true })}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">
            Compared with {monthLabel(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1), true)}. A refund shows as a
            negative line so the total stays honest.
          </p>
        </section>
      </div>

      {open ? (
        <FlowDetailDialog
          key={`${dialog.kind}-${dialog.category ?? 'all'}`}
          kind={dialog.kind}
          open={open}
          onOpenChange={(next) => (next ? undefined : setDialog(null))}
          entries={dialog.kind === 'income' ? income : expense}
          months={months}
          onMonthsChange={setMonths}
          initialCategory={dialog.category}
        />
      ) : null}
    </div>
  );
}

function FlowCard({
  kind,
  title,
  amount,
  count,
  average,
  changePct: change,
  top,
  onOpen,
}: {
  kind: FlowKind;
  title: string;
  amount: number;
  count: number;
  average: number;
  changePct: number;
  top: { name: string; amount: number; share: number }[];
  onOpen: () => void;
}) {
  const isIncome = kind === 'income';
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${title.toLowerCase()} breakdown`}
      className="panel group relative overflow-hidden p-5 text-left transition-colors duration-200 hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-start justify-between gap-3">
        <span>
          <span className="flex items-center gap-2">
            <span className={cn('flex h-7 w-7 items-center justify-center rounded-control', isIncome ? 'bg-income/10 text-income' : 'bg-expense/10 text-expense')}>
              {isIncome ? <Wallet className="h-3.5 w-3.5" aria-hidden="true" /> : <Repeat className="h-3.5 w-3.5" aria-hidden="true" />}
            </span>
            <span className="eyebrow text-muted-foreground">{title}</span>
          </span>
          <span className="mono mt-3 block text-[26px] font-semibold tabular-nums text-foreground">{formatINR(amount)}</span>
          <span className="mt-1 block text-[11.5px] text-muted-foreground">
            {count} posting{count === 1 ? '' : 's'} · {formatINR(average, { compact: true })} a month
          </span>
        </span>
        <span
          className={cn(
            'mono shrink-0 rounded-full px-2 py-0.5 text-[10.5px] tabular-nums',
            change === 0 ? 'bg-surface text-muted-foreground' : (change > 0) === isIncome ? 'bg-income/10 text-income' : 'bg-expense/10 text-expense'
          )}
        >
          {formatPct(change)} MoM
        </span>
      </span>

      <span className="mt-4 block space-y-1.5">
        {top.length === 0 ? (
          <span className="block text-[11.5px] text-muted-foreground">Nothing recorded in this period.</span>
        ) : (
          top.map((row, index) => (
            <span key={row.name} className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: `hsl(var(--chart-${(index % 8) + 1}))` }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted-foreground">{row.name}</span>
              <span className="mono shrink-0 text-[11px] tabular-nums text-foreground">{formatINR(row.amount, { compact: true })}</span>
            </span>
          ))
        )}
      </span>

      <span className="mt-3 inline-flex items-center gap-1 text-[11.5px] font-medium text-primary group-hover:text-primary-strong">
        See every {isIncome ? 'source' : 'category'}
        <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </button>
  );
}
