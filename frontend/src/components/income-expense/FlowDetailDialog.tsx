import { useMemo, useState } from 'react';
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Search, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { barProps, barGradientDefs, barAxisTick, barCursor, useBarScope } from '@/components/charts/bars';
import { ChartTooltip } from '@/components/charts/ChartTooltip';
import { useGetTransactionsInfinite, type AnalyticsFlowStats } from '@/hooks/useQueries';
import { flowEntries, formatINR, flowMonthSeries, flowStats, flowWindow, type CashflowPoint, type FlowEntry, type FlowKind, type FlowStats } from '@/lib/finance';
import { formatPctCapped } from '@/lib/money';

const topCountLabel = (categoryCount: number): string => {
  const n = Math.min(3, categoryCount);
  return n <= 1 ? 'The top category is' : n === 2 ? 'The top two categories are' : 'The top three categories are';
};
import { cn } from '@/lib/utils';
import { calendarDay } from '@/lib/utils';

const RANGE_OPTIONS = [
  { months: 1, label: '1M' },
  { months: 3, label: '3M' },
  { months: 6, label: '6M' },
  { months: 12, label: '1Y' },
  { months: 0, label: 'All' },
];

const SLICE_COLORS = Array.from({ length: 8 }, (_, index) => `hsl(var(--chart-${index + 1}))`);

const accentFor = (kind: FlowKind) => (kind === 'income' ? 'hsl(var(--income))' : 'hsl(var(--expense))');

export function FlowDetailDialog({
  kind,
  open,
  onOpenChange,
  entries,
  stats: serverStats,
  cashflow: serverCashflow,
  months,
  onMonthsChange,
  initialCategory = null,
}: {
  kind: FlowKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries?: FlowEntry[];
  stats?: AnalyticsFlowStats | FlowStats;
  cashflow?: CashflowPoint[];
  months: number;
  onMonthsChange: (months: number) => void;
  initialCategory?: string | null;
}) {
  const [category, setCategory] = useState<string | null>(initialCategory);
  const [month, setMonth] = useState<string>('all');
  const barScope = useBarScope('flow-detail');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'date' | 'amount'>('date');

  const isIncome = kind === 'income';
  const serverCategoryId = useMemo(() => {
    if (!category || !serverStats || !('categories' in serverStats)) return undefined;
    const hit = serverStats.categories.find((c) => c.name === category) as { accountId?: number } | undefined;
    return hit?.accountId;
  }, [category, serverStats]);

  const { startDate, endDate } = useMemo(() => {
    if (month !== 'all' && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split('-').map(Number);
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      return {
        startDate: `${month}-01`,
        endDate: `${month}-${String(last).padStart(2, '0')}`,
      };
    }
    if (months > 0) {
      const now = new Date();
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
      return {
        startDate: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`,
        endDate: undefined,
      };
    }
    return { startDate: undefined, endDate: undefined };
  }, [months, month]);

  const txInfinite = useGetTransactionsInfinite(
    200,
    {
      status: 'COMPLETED',
      type: kind,
      accountId: serverCategoryId,
      startDate,
      endDate,
      q: query.trim() || undefined,
    },
    { enabled: open && !entries }
  );

  const fetchedEntries = useMemo(() => {
    if (entries) return entries;
    const txs = txInfinite.data?.pages.flatMap((p: any) => p.data) ?? [];
    return flowEntries(txs, kind);
  }, [entries, txInfinite.data, kind]);

  const stats = useMemo(
    () => (entries ? flowStats(entries, months) : serverStats ?? flowStats(fetchedEntries, months)),
    [entries, serverStats, fetchedEntries, months]
  );
  const windowed = useMemo(() => flowWindow(fetchedEntries, entries ? months : 0), [fetchedEntries, entries, months]);
  const monthly = useMemo(() => {
    if (!entries && serverCashflow?.length) {
      return serverCashflow.map((p) => ({
        key: p.key,
        label: p.label,
        fullLabel: p.label,
        amount: isIncome ? p.income : p.expense,
      }));
    }
    return flowMonthSeries(fetchedEntries, months <= 0 ? 12 : months);
  }, [entries, serverCashflow, fetchedEntries, months, isIncome]);

  const monthOptions = useMemo(() => {
    const keys = !entries && serverCashflow?.length
      ? serverCashflow.map((p) => p.key).sort().reverse()
      : [...new Set(windowed.map((entry) => entry.month))].sort().reverse();
    return keys.map((key) => ({
      key,
      label: calendarDay(`${key}-01`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
    }));
  }, [entries, serverCashflow, windowed]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = windowed.filter((entry) => {
      if (category && entry.category !== category) return false;
      if (month !== 'all' && entry.month !== month) return false;
      if (!needle) return true;
      return (
        entry.description.toLowerCase().includes(needle) ||
        entry.category.toLowerCase().includes(needle) ||
        entry.counterpart.toLowerCase().includes(needle)
      );
    });
    return rows.sort((a, b) => (sort === 'amount' ? Math.abs(b.amount) - Math.abs(a.amount) : a.day < b.day ? 1 : -1));
  }, [windowed, category, month, query, sort]);

  const donut = useMemo(() => {
    const top = stats.categories.filter((row) => row.amount > 0).slice(0, 6);
    const rest = stats.categories.filter((row) => row.amount > 0).slice(6);
    const data = top.map((row, index) => ({
      name: row.name,
      value: row.amount,
      color: SLICE_COLORS[index % SLICE_COLORS.length],
    }));
    if (rest.length > 0) {
      data.push({
        name: `${rest.length} more`,
        value: rest.reduce((sum, row) => sum + row.amount, 0),
        color: 'hsl(var(--muted-foreground))',
      });
    }
    return data;
  }, [stats.categories]);

  const totalForFilter = visible.reduce((sum, entry) => sum + entry.amount, 0);
  const rangeLabel = RANGE_OPTIONS.find((option) => option.months === months)?.label ?? `${months}M`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setCategory(initialCategory);
          setMonth('all');
          setQuery('');
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="w-[min(900px,96vw)] max-h-[90dvh] overflow-y-auto" resizeKey="flow-detail">
        <DialogHeader>
          <DialogTitle>{isIncome ? 'Where the money comes from' : 'Where the money goes'}</DialogTitle>
          <DialogDescription>
            Every posting against {isIncome ? 'an income' : 'an expense'} category, net of refunds. Click a source to
            filter the list.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-full border border-border bg-surface p-0.5" role="group" aria-label="Period">
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option.label}
                type="button"
                onClick={() => onMonthsChange(option.months)}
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
          {category ? (
            <button
              type="button"
              onClick={() => setCategory(null)}
              className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[11px] text-foreground hover:bg-surface"
            >
              {category}
              <X className="h-3 w-3" aria-hidden="true" />
              <span className="sr-only">Clear category filter</span>
            </button>
          ) : null}
          <span className="ml-auto mono text-[11px] text-muted-foreground">{rangeLabel}</span>
        </div>

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: isIncome ? 'Total in' : 'Total out', value: formatINR(stats.total, { compact: true }) },
            { label: 'Postings', value: String(stats.count) },
            { label: 'Avg / month', value: formatINR(stats.averagePerMonth, { compact: true }) },
            { label: isIncome ? 'Avg receipt' : 'Avg spend', value: formatINR(stats.averageTicket, { compact: true }) },
          ].map((item) => (
            <div key={item.label} className="rounded-control border border-border/70 bg-surface/40 px-3 py-2.5">
              <dt className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">{item.label}</dt>
              <dd className="mono mt-0.5 text-[15px] font-semibold tabular-nums text-foreground">{item.value}</dd>
            </div>
          ))}
        </dl>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-panel border border-border/70 p-3">
            <h3 className="eyebrow text-muted-foreground">Share of total</h3>
            {donut.length === 0 ? (
              <p className="mt-6 text-[12px] text-muted-foreground">Nothing recorded in this period.</p>
            ) : (
              <div className="mt-1 flex items-center gap-3">
                <div className="h-[168px] w-[168px] shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={donut}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={78}
                        paddingAngle={2}
                        stroke="hsl(var(--card))"
                        strokeWidth={2}
                        onClick={(slice: { name?: string }) => {
                          const name = slice?.name;
                          if (!name || name.endsWith('more')) return;
                          setCategory((current) => (current === name ? null : name));
                        }}
                      >
                        {donut.map((slice) => (
                          <Cell key={slice.name} fill={slice.color} cursor="pointer" />
                        ))}
                      </Pie>
                      <Tooltip content={<ChartTooltip formatter={(value: number) => formatINR(value)} />} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="min-w-0 flex-1 space-y-1.5">
                  {donut.map((slice) => (
                    <li key={slice.name}>
                      <button
                        type="button"
                        onClick={() => (slice.name.endsWith('more') ? undefined : setCategory((c) => (c === slice.name ? null : slice.name)))}
                        aria-pressed={category === slice.name}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-control px-1.5 py-1 text-left text-[11.5px] transition-colors',
                          category === slice.name ? 'bg-surface text-foreground' : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: slice.color }} aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{slice.name}</span>
                        <span className="mono tabular-nums">
                          {stats.total > 0 ? Math.round((slice.value / stats.total) * 100) : 0}%
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="rounded-panel border border-border/70 p-3">
            <h3 className="eyebrow text-muted-foreground">Month by month</h3>
            <div className="mt-1 h-[168px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="30%">
                  {barGradientDefs({ scope: barScope, series: [{ key: 'amount', color: accentFor(kind) }] })}
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={barAxisTick} interval="preserveStartEnd" padding={{ left: 6, right: 10 }} />
                  <YAxis hide domain={[0, 'auto']} />
                  <Tooltip
                    content={<ChartTooltip formatter={(value: number) => formatINR(value)} colors={{ amount: accentFor(kind) }} />}
                    cursor={barCursor}
                  />
                  <Bar
                    {...barProps({
                      scope: barScope,
                      dataKey: 'amount',
                      name: isIncome ? 'Income' : 'Expenses',
                      color: accentFor(kind),
                      maxBarSize: 28,
                    })}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>

        <section>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search description, source or account"
                aria-label="Search postings"
                className="h-9 pl-8 text-[12.5px]"
              />
            </div>
            <select
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              aria-label="Filter by month"
              className="h-9 rounded-control border border-border bg-surface px-2 text-[12px] text-foreground"
            >
              <option value="all">All months</option>
              {monthOptions.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as 'date' | 'amount')}
              aria-label="Sort postings"
              className="h-9 rounded-control border border-border bg-surface px-2 text-[12px] text-foreground"
            >
              <option value="date">Newest first</option>
              <option value="amount">Largest first</option>
            </select>
          </div>

          <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              {visible.length} of {windowed.length} postings
            </span>
            <span className="mono tabular-nums">
              {isIncome ? 'In' : 'Out'} {formatINR(isIncome ? totalForFilter : -totalForFilter, { signed: true })}
            </span>
          </div>

          <ul className="mt-1 divide-y divide-border/60">
            {visible.length === 0 ? (
              <li className="py-8 text-center text-[12.5px] text-muted-foreground">No postings match these filters.</li>
            ) : (
              visible.slice(0, 200).map((entry) => (
                <li key={entry.id} className="flex items-center gap-3 py-2">
                  <span
                    className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-control',
                      entry.amount >= 0 ? 'bg-surface text-foreground' : 'bg-surface text-muted-foreground'
                    )}
                    aria-hidden="true"
                  >
                    {entry.amount >= 0 ? <ArrowUpRight className={cn('h-3.5 w-3.5', isIncome ? 'text-income' : 'text-expense')} /> : <ArrowDownRight className="h-3.5 w-3.5 text-muted-foreground" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-medium text-foreground">{entry.description}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {entry.category} · {entry.counterpart} · {calendarDay(entry.day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' })}
                    </p>
                  </div>
                  <span className="mono shrink-0 text-[12.5px] font-medium tabular-nums text-foreground">
                    {formatINR(isIncome ? entry.amount : -entry.amount, { signed: true })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCategory(entry.category)}
                    className="hidden shrink-0 rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground sm:inline-flex"
                  >
                    {entry.category}
                  </button>
                  {entry.amount < 0 ? <span className="sr-only">Refund</span> : null}
                </li>
              ))
            )}
          </ul>
          {!entries && txInfinite.hasNextPage ? (
            <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Loaded {visible.length} matching postings.</span>
              <button
                type="button"
                onClick={() => void txInfinite.fetchNextPage()}
                disabled={txInfinite.isFetchingNextPage}
                className="font-medium text-primary hover:underline"
              >
                {txInfinite.isFetchingNextPage ? 'Loading more…' : 'Load more postings'}
              </button>
            </div>
          ) : visible.length > 200 ? (
            <p className="mt-2 text-[11px] text-muted-foreground">Showing the first 200 postings - narrow the period or search to see the rest.</p>
          ) : null}
        </section>

        {stats.largest ? (
          <p className="border-t border-border/70 pt-3 text-[11.5px] leading-relaxed text-muted-foreground">
            Largest single {isIncome ? 'receipt' : 'spend'} in this period: <span className="text-foreground">{stats.largest.description}</span> at{' '}
            {formatINR(stats.largest.amount)} on {calendarDay(stats.largest.day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.{' '}
            {topCountLabel(stats.categories.length)} {Math.round(stats.topThreeShare)}% of the total
            {stats.topThreeShare >= 70
              ? ' - concentrated, so trimming one big line moves the needle.'
              : ' - spread out, so small cuts add up faster than one big one.'}{' '}
            {stats.monthOverMonthPct === null
              ? 'Last month had none of this, so there is no month-on-month percent to compare.'
              : `This month is ${formatPctCapped(stats.monthOverMonthPct).text} against last month.`}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
