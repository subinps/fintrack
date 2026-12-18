import { ChartA11y } from '@/components/system/ChartA11y';
import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { barProps, barGradientDefs, barAxisTick, barColor, barCursor, barGrid, useBarScope } from '@/components/charts/bars';
import { ChartTooltip } from '@/components/charts/ChartTooltip';
import { cn } from '@/lib/utils';
import {
  changePct,
  formatINR,
  formatPct,
  type CashflowPoint,
  type CategorySlice,
} from '@/lib/finance';
import { useGetNetWorthTimeline, type NetWorthTimelinePoint } from '@/hooks/useQueries';
import { CHART_COLORS, DeltaChip, ErrorState, SectionHeading, SkeletonBlock } from './primitives';

export function CashflowChartCard({
  series,
  onOpenIncomeExpense,
}: {
  series: CashflowPoint[];
  onOpenIncomeExpense: () => void;
}) {
  const [view, setView] = useState<'both' | 'net'>('both');
  const barScope = useBarScope('cashflow');
  const best = useMemo(() => {
    // Empty months (no income, no spend) are not "best" anything.
    const active = series.filter((point) => point.income !== 0 || point.expense !== 0);
    if (!active.length) return null;
    return active.reduce((max, point) => (point.net > max.net ? point : max), active[0]);
  }, [series]);
  const current = series[series.length - 1];
  const previous = series[series.length - 2];
  const totalIn = series.reduce((sum, point) => sum + point.income, 0);
  const totalOut = series.reduce((sum, point) => sum + point.expense, 0);

  return (
    <section className="panel flex flex-col p-5" aria-labelledby="cashflow-heading">
      <SectionHeading
        eyebrow="Cash flow"
        title="Money in against money out"
        description="Income and spend per calendar month, with the net line that decides the month."
        action={
          <div className="flex items-center gap-1 rounded-full border border-border bg-surface p-0.5" role="group" aria-label="Cash flow view">
            {(['both', 'net'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setView(option)}
                aria-pressed={view === option}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors',
                  view === option
                    ? 'bg-card text-foreground shadow-[0_1px_2px_hsl(150_20%_10%/0.08)]'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {option === 'both' ? 'Flows' : 'Net only'}
              </button>
            ))}
          </div>
        }
      />

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        <LegendDot color={barColor.income} label="Income" value={formatINR(totalIn, { compact: true })} />
        <LegendDot color={barColor.expense} label="Spend" value={formatINR(totalOut, { compact: true })} />
        <LegendDot color={barColor.net} label="Net" value={formatINR(totalIn - totalOut, { compact: true, signed: true })} />
        {best ? (
          <span className="mono ml-auto hidden items-center gap-1.5 text-[10px] uppercase tracking-[0.1em] text-muted-foreground sm:inline-flex">
            <Info className="h-3 w-3" aria-hidden="true" />
            {best.net > 0 ? 'Best month' : 'Closest to break-even'}: {best.label} {formatINR(best.net, { compact: true, signed: true })}
          </span>
        ) : null}
      </div>

      <ChartA11y
        className="mt-4"
        summary={`Bar chart of monthly income and spend across ${series.length} months. Total income ${formatINR(totalIn)}, total spend ${formatINR(totalOut)}, net ${formatINR(totalIn - totalOut, { signed: true })}.${best ? ` ${best.net > 0 ? 'Best month' : 'Closest to break-even'}: ${best.label} at ${formatINR(best.net, { signed: true })}.` : ''}`}
        caption="Monthly income, spend and net"
        columns={['Month', 'Income', 'Spend', 'Net']}
        rows={series.map((point) => [point.label, formatINR(point.income), formatINR(point.expense), formatINR(point.net, { signed: true })])}
      >
      <div className="h-[248px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={series} margin={{ top: 8, right: 16, left: 0, bottom: 0 }} barGap={2} barCategoryGap="26%">
            <defs>
              <linearGradient id="netFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(var(--chart-1))" stopOpacity={0.18} />
                <stop offset="100%" stopColor="hsl(var(--chart-1))" stopOpacity={0} />
              </linearGradient>
            </defs>
            {barGradientDefs({ scope: barScope, series: [
              { key: 'income', color: barColor.income },
              { key: 'expense', color: barColor.expense },
            ] })}
            <CartesianGrid {...barGrid} />
            <XAxis
              dataKey="label"
              tick={barAxisTick}
              axisLine={false}
              tickLine={false}
              dy={6}
              interval="preserveStartEnd"
              // The end tick is centred on the last band; without padding its label
              // runs past the svg edge and is clipped on a phone.
              padding={{ left: 8, right: 16 }}
            />
            <YAxis
              tick={barAxisTick}
              axisLine={false}
              tickLine={false}
              width={56}
              tickMargin={6}
              tickFormatter={(value: number) => formatINR(value, { compact: true })}
            />
            <Tooltip
              cursor={barCursor}
              content={
                <ChartTooltip
                  formatter={(value: number) => formatINR(value)}
                  colors={{ income: barColor.income, expense: barColor.expense, net: barColor.net }}
                />
              }
            />
            {view === 'both' ? (
              <>
                <Bar {...barProps({ scope: barScope, dataKey: 'income', name: 'Income', color: barColor.income })} />
                <Bar {...barProps({ scope: barScope, dataKey: 'expense', name: 'Spend', color: barColor.expense })} />
              </>
            ) : null}
            <Area
              type="monotone"
              dataKey="net"
              name="Net"
              stroke="hsl(var(--chart-1))"
              strokeWidth={2}
              fill={view === 'net' ? 'url(#netFill)' : 'transparent'}
              dot={false}
              activeDot={{ r: 3.5 }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      </ChartA11y>

      <div className="mt-3 flex flex-col gap-3 border-t border-border/70 pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <p className="min-w-0 text-[11px] leading-snug text-muted-foreground">
          {current && previous ? (
            <>
              This month nets <span className="tabular font-medium text-foreground">{formatINR(current.net, { signed: true })}</span>{' '}
              after {formatINR(current.expense, { compact: true })} of spend.
              {previous.expense ? ` Spending is ${formatPct(changePct(current.expense, previous.expense), 0)} vs last month.` : ''}
            </>
          ) : (
            'Post a transaction to start the monthly series.'
          )}
        </p>
        <Button variant="ghost" size="sm" onClick={onOpenIncomeExpense} className="w-full justify-center gap-1 text-[12px] sm:w-auto">
          Full breakdown
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Button>
      </div>
    </section>
  );
}

function LegendDot({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
      <span
        className="h-2.5 w-2.5 rounded-[3px] ring-1 ring-inset ring-white/10"
        style={{ background: `linear-gradient(to top, color-mix(in srgb, ${color} 32%, transparent), ${color})` }}
        aria-hidden="true"
      />
      {label}
      <span className="tabular font-medium text-foreground">{value}</span>
    </span>
  );
}

type TrendKey = 'netWorth' | 'assets' | 'liabilities';

const trendMeta: Record<TrendKey, { label: string; color: string }> = {
  netWorth: { label: 'Net worth', color: 'hsl(var(--chart-1))' },
  assets: { label: 'Assets', color: 'hsl(var(--chart-2))' },
  liabilities: { label: 'Liabilities', color: 'hsl(var(--chart-3))' },
};

export function NetWorthTrendCard({ months }: { months: number }) {
  const { data, isLoading, isError, refetch } = useGetNetWorthTimeline(months);
  const [hidden, setHidden] = useState<TrendKey[]>([]);
  const points = data?.points ?? [];
  const first = points[0];
  const last = points[points.length - 1];
  const change = first && last ? changePct(last.netWorth, first.netWorth) : 0;
  const crossesZero = points.some((point) => point.netWorth < 0) && points.some((point) => point.netWorth > 0);
  const visible = (key: TrendKey) => !hidden.includes(key);
  const toggle = (key: TrendKey) =>
    setHidden((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));

  return (
    <section className="panel flex flex-col p-5" aria-labelledby="trend-heading">
      <SectionHeading
        eyebrow="Trajectory"
        title="Net worth trend"
        description="Month-end balances rebuilt from your ledger, with today's position valued live."
        action={<DeltaChip value={change} suffix={`${months} mo`} />}
      />

      {isLoading ? (
        <SkeletonBlock className="mt-4 h-[248px] w-full" />
      ) : isError ? (
        <div className="mt-4">
          <ErrorState title="Could not load your net worth history" onRetry={() => void refetch()} />
        </div>
      ) : points.length === 0 ? (
        <div className="mt-4 flex h-[248px] flex-col items-center justify-center gap-2 rounded-panel border border-dashed border-border/80 text-center">
          <p className="text-[13px] font-medium text-foreground">No history yet</p>
          <p className="max-w-[280px] text-[11.5px] leading-relaxed text-muted-foreground">
            The line starts with your first transaction - as soon as money moves, every month end shows here.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p className="stat-value text-[24px] text-foreground">{formatINR(last.netWorth)}</p>
            {first !== last ? (
              <span className="mono text-[11px] text-muted-foreground">
                {formatINR(last.netWorth - first.netWorth, { signed: true, compact: true })}{' '}
                {last.netWorth >= first.netWorth ? 'added since' : 'shed since'} {first.label}
              </span>
            ) : null}
            <div className="ml-auto flex flex-wrap items-center gap-1" role="group" aria-label="Trend series">
              {(Object.keys(trendMeta) as TrendKey[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => toggle(option)}
                  aria-pressed={visible(option)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                    visible(option)
                      ? 'border-transparent bg-surface text-foreground'
                      : 'border-border/70 text-muted-foreground hover:text-foreground'
                  )}
                >
                  <span
                    className="h-2 w-2 rounded-[2px]"
                    style={{ background: visible(option) ? trendMeta[option].color : 'hsl(var(--border))' }}
                    aria-hidden="true"
                  />
                  {trendMeta[option].label}
                </button>
              ))}
            </div>
          </div>

          <ChartA11y
            className="mt-3"
            summary={`Line chart of net worth from ${first.label} to ${last.label}. Net worth moved from ${formatINR(first.netWorth)} to ${formatINR(last.netWorth)} (${formatINR(last.netWorth - first.netWorth, { signed: true })}). Latest assets ${formatINR(last.assets)}, liabilities ${formatINR(last.liabilities)}.`}
            caption="Month-end net worth, assets and liabilities"
            columns={['Month', 'Net worth', 'Assets', 'Liabilities']}
            rows={points.map((point) => [point.label, formatINR(point.netWorth), formatINR(point.assets), formatINR(point.liabilities)])}
          >
          <div className="h-[248px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={points} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="trend-net" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={trendMeta.netWorth.color} stopOpacity={0.26} />
                    <stop offset="100%" stopColor={trendMeta.netWorth.color} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid {...barGrid} />
                <XAxis
                  dataKey="label"
                  tick={barAxisTick}
                  axisLine={false}
                  tickLine={false}
                  dy={6}
                  interval="preserveStartEnd"
                  minTickGap={14}
                  padding={{ left: 8, right: 16 }}
                />
                <YAxis
                  tick={barAxisTick}
                  axisLine={false}
                  tickLine={false}
                  width={52}
                  tickMargin={6}
                  domain={['auto', 'auto']}
                  tickFormatter={(value: number) => formatINR(value, { compact: true })}
                />
                {crossesZero ? <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" strokeDasharray="3 4" /> : null}
                <Tooltip
                  labelFormatter={(_label, payload) => {
                    const month = (payload?.[0]?.payload as NetWorthTimelinePoint | undefined)?.month;
                    if (!month) return '';
                    const [year, monthNumber] = month.split('-').map(Number);
                    return new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleDateString('en-IN', {
                      month: 'long',
                      year: 'numeric',
                      timeZone: 'UTC',
                    });
                  }}
                  content={<ChartTooltip formatter={(value: number) => formatINR(value)} />}
                />
                {visible('assets') ? (
                  <Line
                    type="monotone"
                    dataKey="assets"
                    name="Assets"
                    stroke={trendMeta.assets.color}
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    dot={false}
                    activeDot={{ r: 3 }}
                  />
                ) : null}
                {visible('liabilities') ? (
                  <Line
                    type="monotone"
                    dataKey="liabilities"
                    name="Liabilities"
                    stroke={trendMeta.liabilities.color}
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    dot={false}
                    activeDot={{ r: 3 }}
                  />
                ) : null}
                {visible('netWorth') ? (
                  <Area
                    type="monotone"
                    dataKey="netWorth"
                    name="Net worth"
                    stroke={trendMeta.netWorth.color}
                    strokeWidth={2.25}
                    fill="url(#trend-net)"
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: 'hsl(var(--card))' }}
                  />
                ) : null}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          </ChartA11y>

          <p className="mt-3 border-t border-border/70 pt-3 text-[11px] leading-snug text-muted-foreground">
            {points.length === 1
              ? `Only ${first.label} so far - pick a longer window once your ledger has more months.`
              : `Every month end from ${first.label} to now. Balances include liabilities, so a loan payment that moves money does not look like growth.`}
            {data?.liveValuation ? ' Past months value investments at cost; today uses the last market price.' : ''}
          </p>
        </>
      )}
    </section>
  );
}

export function SpendingDonutCard({
  slices,
  total,
  monthLabel,
  onOpenTransactions,
}: {
  slices: CategorySlice[];
  total: number;
  monthLabel: string;
  onOpenTransactions: () => void;
}) {
  const top = slices.slice(0, 5);
  const rest = slices.slice(5);
  const data = rest.length
    ? [...top, { name: `Other (${rest.length})`, total: rest.reduce((sum, slice) => sum + slice.total, 0), previous: rest.reduce((sum, slice) => sum + slice.previous, 0), change: 0, share: 0, colorIndex: 5 }]
    : top;

  if (!data.length) {
    return (
      <section className="panel flex flex-col p-5" aria-labelledby="mix-heading">
        <SectionHeading eyebrow="Allocation" title="Where the money went" />
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-center">
          <p className="text-[13px] font-medium text-foreground">No spending recorded this month</p>
          <p className="max-w-[16rem] text-[12px] text-muted-foreground">Add an expense and the mix will chart itself here.</p>
          <Button variant="outline" size="sm" onClick={onOpenTransactions}>Add a transaction</Button>
        </div>
      </section>
    );
  }

  return (
    <section className="panel flex flex-col p-5" aria-labelledby="mix-heading">
      <SectionHeading
        eyebrow="Allocation"
        title="Where the money went"
        description={`${monthLabel} spending by category.`}
        action={
          <button
            type="button"
            onClick={onOpenTransactions}
            className="text-[11px] font-medium text-primary transition-colors hover:text-primary-strong"
          >
            View all
          </button>
        }
      />
      <p className="sr-only">
        Donut chart of {monthLabel} spending totalling {formatINR(total)}. Largest category: {data[0]?.name} at{' '}
        {data[0] ? formatINR(data[0].total) : ''}. The list beside the chart carries every category amount.
      </p>
      <div className="mt-2 flex flex-col items-center gap-4 sm:flex-row sm:items-center">
        <div className="relative h-[168px] w-[168px] shrink-0">
          <div
            aria-hidden="true"
            className="h-full w-full"
            ref={(node) => {
              node?.setAttribute('inert', '');
            }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <PieChart accessibilityLayer={false}>
                <Pie
                  data={data}
                  dataKey="total"
                  nameKey="name"
                  innerRadius={58}
                  outerRadius={80}
                  paddingAngle={2}
                  strokeWidth={0}
                  startAngle={90}
                  endAngle={-270}
                >
                  {data.map((entry, index) => (
                    <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip content={<ChartTooltip formatter={(value: number) => formatINR(value)} hideLabel />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="eyebrow">Spent</span>
            <span className="stat-value mt-1 text-[20px] text-foreground">{formatINR(total, { compact: true })}</span>
          </div>
        </div>
        <ul className="w-full space-y-2.5">
          {data.map((slice, index) => (
            <li key={slice.name} className="flex items-center gap-2">
              <span
                className="h-2 w-2 shrink-0 rounded-[2px]"
                style={{ background: CHART_COLORS[index % CHART_COLORS.length] }}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate text-[12px] text-foreground">{slice.name}</span>
              <span className="tabular shrink-0 font-mono text-[11px] text-foreground">{formatINR(slice.total, { compact: true })}</span>
              <span
                className={cn(
                  'tabular w-12 shrink-0 text-right font-mono text-[10px]',
                  slice.change > 5 ? 'text-destructive' : slice.change < -5 ? 'text-success' : 'text-muted-foreground'
                )}
              >
                {slice.previous && !slice.name.startsWith('Other') ? formatPct(slice.change, 0) : '-'}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
