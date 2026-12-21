import { useState } from 'react';
import { formatRupeeAmount , annualisedReturnPct } from '@/lib/money';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { AlertTriangle, Layers, LineChart, PieChart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePortfolioAnalytics } from '../hooks/useFinance';

const money = (value: string | number | null | undefined) => formatRupeeAmount(value);

const signedMoney = (value: string | number | null | undefined) => formatRupeeAmount(value, { signed: true });

const pct = (value: number | null | undefined) => (value === null || value === undefined ? '-' : `${value > 0 ? '+' : ''}${value.toFixed(1)}%`);

/** Server XIRR when it computes one; else a plain annualised return so '-' means truly uncomputable. */
const xirrDisplay = (
  xirrPercent: number | null | undefined,
  invested: string,
  marketValue: string,
  firstBuy: string | null | undefined,
): { text: string; title?: string } => {
  if (xirrPercent !== null && xirrPercent !== undefined) return { text: pct(xirrPercent) };
  const annualised = annualisedReturnPct(Number(invested), Number(marketValue), firstBuy);
  if (annualised === null) return { text: '-', title: 'Not enough history to compute a return yet' };
  return { text: pct(annualised), title: 'Annualised return from first buy (XIRR needs more cash-flow history)' };
};

const LEVEL_COPY = {
  low: { label: 'Spread out', className: 'border-income/30 bg-income/10 text-income' },
  moderate: { label: 'Moderate', className: 'border-warning/30 bg-warning/10 text-warning' },
  high: { label: 'Concentrated', className: 'border-expense/30 bg-expense/10 text-expense' },
} as const;

export function PortfolioPanel() {
  const { data, isLoading, isError, refetch } = usePortfolioAnalytics();
  const [allocationView, setAllocationView] = useState<'class' | 'holding'>('class');

  if (isLoading) {
    return (
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-24 rounded-panel" />
          ))}
        </div>
        <Skeleton className="h-56 w-full rounded-panel" />
      </div>
    );
  }

  if (isError) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-2 py-8">
          <AlertTriangle className="h-5 w-5 text-warning" />
          <p className="text-sm font-medium">Portfolio analytics could not be loaded.</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
        </CardContent>
      </Card>
    );
  }

  if (!data || data.empty) return null;

  const unrealised = Number(data.totals.unrealised);
  const risk = data.risk;
  const level = LEVEL_COPY[risk.level];
  const slices = allocationView === 'class'
    ? data.classes.map((slice) => ({ name: slice.label, weight: slice.weightPercent, detail: `${slice.holdings} holding${slice.holdings === 1 ? '' : 's'}` }))
    : data.allocation.map((slice) => ({ name: slice.name, weight: slice.weightPercent, detail: money(slice.value) }));

  const earliestFirstBuy = data.holdings.map((h) => h.firstBuy).filter(Boolean).sort()[0] ?? null;

  return (
    <section aria-labelledby="portfolio-heading" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="eyebrow">Portfolio analytics</p>
          <h2 id="portfolio-heading" className="text-lg font-semibold tracking-tight text-foreground">
            How the holdings are actually doing
          </h2>
        </div>
        <Badge variant="outline" className="text-[10px] uppercase tracking-[0.12em]">
          <LineChart className="mr-1 h-3 w-3" aria-hidden="true" /> every holding type
        </Badge>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Invested" value={money(data.totals.invested)} hint={`${data.totals.count} holdings`} />
        <Metric label="Market value" value={money(data.totals.marketValue)} hint="last price, or ledger balance" />
        <Metric
          label="Unrealised"
          value={signedMoney(data.totals.unrealised)}
          hint={Number(data.totals.invested) > 0 ? `${((unrealised / Number(data.totals.invested)) * 100).toFixed(1)}% on cost` : 'no cost yet'}
          tone={unrealised >= 0 ? 'positive' : 'warning'}
        />
        <Metric
          label="XIRR"
          value={xirrDisplay(data.totals.xirrPercent, data.totals.invested, data.totals.marketValue, earliestFirstBuy).text}
          hint="money-weighted return"
          tone={(data.totals.xirrPercent ?? 0) >= 0 ? 'positive' : 'warning'}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3 space-y-0 pb-2">
            <div>
              <CardTitle className="text-base">Allocation</CardTitle>
              <CardDescription>
                {allocationView === 'class' ? 'Share of value by asset class - funds, crypto, bonds and fixed deposits included.' : 'Share of value held in each position.'}
              </CardDescription>
            </div>
            <div className="flex shrink-0 items-center gap-1 rounded-full border border-border bg-surface p-0.5" role="group" aria-label="Allocation view">
              {(['class', 'holding'] as const).map((view) => (
                <button
                  key={view}
                  type="button"
                  onClick={() => setAllocationView(view)}
                  aria-pressed={allocationView === view}
                  className={cn(
                    'rounded-full px-2.5 py-1 text-[10.5px] font-medium transition-colors',
                    allocationView === view ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {view === 'class' ? 'By class' : 'By holding'}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface" role="img" aria-label={`Allocation by ${allocationView}`}>
              {slices.map((slice, index) => (
                <span
                  key={slice.name}
                  title={`${slice.name} ${slice.weight.toFixed(1)}%`}
                  className="h-full"
                  style={{
                    width: `${Math.max(slice.weight, 1.5)}%`,
                    backgroundColor: `hsl(var(--chart-${(index % 8) + 1}))`,
                  }}
                />
              ))}
            </div>
            <ul className="space-y-1.5">
              {slices.slice(0, 7).map((slice, index) => (
                <li key={slice.name} className="flex items-center gap-2 text-[12px]">
                  <span
                    className="h-2 w-2 shrink-0 rounded-sm"
                    style={{ backgroundColor: `hsl(var(--chart-${(index % 8) + 1}))` }}
                    aria-hidden="true"
                  />
                  <span className="truncate text-foreground">{slice.name}</span>
                  <span className="ml-auto shrink-0 font-mono text-[10.5px] text-muted-foreground">{slice.detail}</span>
                  <span className="w-12 shrink-0 text-right font-mono tabular-nums text-muted-foreground">{slice.weight.toFixed(1)}%</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card className={cn(risk.level === 'high' ? 'border-expense/30' : risk.level === 'moderate' ? 'border-warning/30' : 'border-border')}>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <PieChart className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              Concentration
              <span className={cn('ml-auto rounded-full border px-2 py-0.5 text-[10px] font-medium', level.className)}>{level.label}</span>
            </CardTitle>
            <CardDescription>Across every holding, priced or not.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <div className="flex items-baseline justify-between text-[12px]">
              <span className="text-muted-foreground">Top three holdings</span>
              <span className="font-mono tabular-nums text-foreground">{risk.topThreePercent.toFixed(1)}%</span>
            </div>
            <div className="flex items-baseline justify-between text-[12px]">
              <span className="text-muted-foreground">Herfindahl index</span>
              <span className="font-mono tabular-nums text-foreground">{risk.hhi.toLocaleString('en-IN')}</span>
            </div>
            {risk.topHolding ? (
              <div className="flex items-baseline justify-between gap-2 text-[12px]">
                <span className="truncate text-muted-foreground">Largest · {risk.topHolding.name}</span>
                <span className="shrink-0 font-mono tabular-nums text-foreground">{risk.topHolding.weightPercent.toFixed(1)}%</span>
              </div>
            ) : null}
            {risk.flags.length > 0 ? (
              <ul className="space-y-1.5 pt-1">
                {risk.flags.map((item) => (
                  <li key={item.name} className="flex items-center justify-between gap-2 rounded-control border border-warning/25 bg-warning/5 px-3 py-2 text-[12px]">
                    <span className="truncate text-foreground">{item.name}</span>
                    <span className="shrink-0 font-mono tabular-nums text-warning">{item.weightPercent.toFixed(1)}%</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-control border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                Nicely spread - no holding is above 25%.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Layers className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Holdings
          </CardTitle>
          <CardDescription>Stocks, funds, crypto, bonds and whole-value holdings such as deposits.</CardDescription>
        </CardHeader>
        <CardContent>
          {/* Mobile stacked holdings list */}
          <ul className="space-y-2.5 sm:hidden">
            {data.holdings.map((holding) => {
              const typeLabel = data.classes.find((group) => group.key === holding.subType)?.label ?? holding.subType;
              const xirr = xirrDisplay(holding.xirrPercent, holding.invested, holding.marketValue, holding.firstBuy);
              return (
                <li
                  key={holding.accountId}
                  className="rounded-xl border border-border bg-surface/50 p-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">{holding.name}</p>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                        {typeLabel} · {holding.symbol ?? 'no ticker'}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {money(holding.marketValue)}
                      </p>
                      <p
                        className={cn(
                          'font-mono text-[11px] tabular-nums',
                          Number(holding.unrealised) >= 0 ? 'text-success' : 'text-warning',
                        )}
                      >
                        {signedMoney(holding.unrealised)}
                        {holding.unrealisedPercent !== null && Number(holding.unrealised) !== 0
                          ? ` (${pct(holding.unrealisedPercent)})`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 pt-2 font-mono text-[11px] text-muted-foreground">
                    <span>
                      {holding.kind === 'units' ? `${holding.units} units` : 'Balance'}
                    </span>
                    {holding.kind === 'units' && <span>Avg {money(holding.averageCost)}</span>}
                    <span>{holding.weightPercent.toFixed(1)}% weight</span>
                    <span className={cn('ml-auto', (holding.xirrPercent ?? 0) >= 0 ? 'text-success' : 'text-warning')}>
                      XIRR {xirr.text}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="hidden overflow-x-auto rounded-control border border-border sm:block">
            <table className="w-full min-w-[52rem] text-left text-sm">
              <thead className="bg-surface text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Holding</th>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 text-right font-medium">Units</th>
                  <th className="px-3 py-2 text-right font-medium">Avg cost</th>
                  <th className="px-3 py-2 text-right font-medium">Value</th>
                  <th className="px-3 py-2 text-right font-medium">Unrealised</th>
                  <th className="px-3 py-2 text-right font-medium">Weight</th>
                  <th className="px-3 py-2 text-right font-medium">XIRR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.holdings.map((holding) => (
                  <tr key={holding.accountId}>
                    <td className="px-3 py-2">
                      <p className="truncate font-medium text-foreground">{holding.name}</p>
                      <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                        {holding.symbol ?? 'no ticker'} · since {holding.firstBuy ?? '-'}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-[11.5px] text-muted-foreground">
                      {data.classes.find((group) => group.key === holding.subType)?.label ?? holding.subType}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                      {holding.kind === 'units' ? holding.units : <span className="text-[10px] uppercase tracking-[0.1em]">balance</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                      {holding.kind === 'units' ? money(holding.averageCost) : '-'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">{money(holding.marketValue)}</td>
                    <td className={cn('px-3 py-2 text-right font-mono tabular-nums', Number(holding.unrealised) >= 0 ? 'text-success' : 'text-warning')}>
                      {signedMoney(holding.unrealised)}
                      {holding.unrealisedPercent !== null && Number(holding.unrealised) !== 0 && (
                        <span className="ml-1.5 text-[10px] text-muted-foreground">{pct(holding.unrealisedPercent)}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">{holding.weightPercent.toFixed(1)}%</td>
                    <td
                      className={cn('px-3 py-2 text-right font-mono tabular-nums', (holding.xirrPercent ?? 0) >= 0 ? 'text-success' : 'text-warning')}
                      title={xirrDisplay(holding.xirrPercent, holding.invested, holding.marketValue, holding.firstBuy).title}
                    >
                      {xirrDisplay(holding.xirrPercent, holding.invested, holding.marketValue, holding.firstBuy).text}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

function Metric({ label, value, hint, tone = 'neutral' }: { label: string; value: string; hint: string; tone?: 'neutral' | 'positive' | 'warning' }) {
  return (
    <div className="rounded-panel border border-border bg-card p-4">
      <p className="eyebrow">{label}</p>
      <p className={cn('mt-1 truncate font-mono text-xl font-semibold tabular-nums', tone === 'positive' ? 'text-success' : tone === 'warning' ? 'text-warning' : 'text-foreground')}>
        {value}
      </p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}
