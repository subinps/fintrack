import { useMemo } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarClock, Landmark, Target, TrendingUp } from 'lucide-react';
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ChartTooltip } from '@/components/charts/ChartTooltip';
import { formatINR } from '@/lib/finance';
import { cn } from '@/lib/utils';
import { useGoalDetail, type Goal } from '@/hooks/useBudgets';

const rupees = (paise: string | number | null | undefined) => formatINR(Number(paise ?? 0));

const STATUS_COPY: Record<Goal['status'], { label: string; className: string }> = {
  ON_TRACK: { label: 'On track', className: 'bg-income/10 text-income' },
  BEHIND: { label: 'Behind pace', className: 'bg-expense/10 text-expense' },
  DONE: { label: 'Funded', className: 'bg-primary/10 text-primary-strong' },
};

/**
 * Everything about one goal: where it stands, the pace it needs, and the dated history
 * behind it. Linked goals read the ledger transfer, so history is real money movement.
 */
export function GoalDetailDialog({ goal, onContribute, onClose }: { goal: Goal; onContribute: () => void; onClose: () => void }) {
  const detailQuery = useGoalDetail(goal.id);
  const detail = detailQuery.data;
  const current = detail ?? { ...goal, history: [], series: [], untrackedPaise: '0' };
  const percent = Math.max(0, Math.min(100, current.percentComplete));
  const status = STATUS_COPY[current.status];

  // Pace line: the straight line from createdAt to targetDate that ends at the target.
  const chart = useMemo(() => {
    const series = current.series.map((point) => ({
      key: point.month,
      label: point.label,
      saved: Number(point.cumulativePaise),
    }));
    if (!current.targetDate || series.length === 0) return series;
    const start = new Date(current.createdAt);
    const end = new Date(current.targetDate);
    const target = Number(current.targetAmount);
    const spanMonths = Math.max(1, (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()));
    return series.map((point) => {
      const [year, month] = point.key.split('-').map(Number);
      const elapsed = Math.max(0, (year - start.getFullYear()) * 12 + (month - 1 - start.getMonth()));
      return { ...point, pace: Math.round((target * Math.min(elapsed, spanMonths)) / spanMonths) };
    });
  }, [current.series, current.createdAt, current.targetDate, current.targetAmount]);

  const paceCopy = current.status === 'DONE'
    ? 'Target reached.'
    : current.requiredMonthlyPaise && current.monthsLeft !== null
      ? `${rupees(current.requiredMonthlyPaise)} a month for ${current.monthsLeft} month${current.monthsLeft === 1 ? '' : 's'} closes the gap.`
      : 'No target date set, so there is no monthly requirement yet.';

  return (
    <DialogContent className="w-[min(760px,96vw)] max-h-[90dvh] overflow-y-auto" resizeKey="goal-detail">
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-2">
          <Target className="h-4 w-4 text-primary" aria-hidden="true" />
          {current.name}
          <span className={cn('mono rounded-full px-2 py-0.5 text-[9.5px] uppercase tracking-[0.1em]', status.className)}>{status.label}</span>
        </DialogTitle>
        <DialogDescription>
          {current.linkedAccountName
            ? `Progress follows the real balance of ${current.linkedAccountName}; every transfer is history below.`
            : 'This goal keeps a running total only. Link a savings account to read dated history from the ledger.'}
        </DialogDescription>
      </DialogHeader>

      {detailQuery.isLoading ? (
        <div className="h-[320px] animate-pulse rounded-panel bg-surface" />
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div>
              <p className="eyebrow text-muted-foreground">Saved</p>
              <p className="mono mt-0.5 text-[24px] font-semibold tabular-nums text-foreground">{rupees(current.progressPaise)}</p>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                of {rupees(current.targetAmount)} · {rupees(current.remainingPaise)} to go
              </p>
            </div>
            <div>
              <p className="eyebrow text-muted-foreground">Progress</p>
              <p className="mono mt-0.5 text-[24px] font-semibold tabular-nums text-foreground">{Math.round(percent)}%</p>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                {current.targetDate
                  ? `due ${new Date(current.targetDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
                  : 'no deadline'}
              </p>
            </div>
            <div>
              <p className="eyebrow text-muted-foreground">Needed</p>
              <p className="mono mt-0.5 text-[24px] font-semibold tabular-nums text-foreground">
                {current.requiredMonthlyPaise ? `${rupees(current.requiredMonthlyPaise)}` : '—'}
              </p>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">per month</p>
            </div>
            <Button size="sm" className="ml-auto pill-glow" onClick={onContribute}>
              Add money
            </Button>
          </div>

          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface" role="img" aria-label={`${Math.round(percent)} percent funded`}>
            <div
              className={cn('h-full rounded-full', current.status === 'DONE' ? 'bg-[hsl(var(--success))]' : current.status === 'BEHIND' ? 'bg-expense' : 'bg-primary')}
              style={{ width: `${Math.max(1, percent)}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11.5px] text-muted-foreground">{paceCopy}</p>

          <section className="mt-4 rounded-panel border border-border/70 p-3">
            <h3 className="eyebrow text-muted-foreground">Cumulative saved</h3>
            {chart.length === 0 ? (
              <p className="mt-4 text-[12px] text-muted-foreground">
                No dated history yet. {current.linkedAccountName ? 'Contributions appear here as soon as one posts.' : 'Link an account to start tracking by date.'}
              </p>
            ) : (
              <div className="mt-2 h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chart} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="2 6" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} interval="preserveStartEnd" />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      width={52}
                      tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                      tickFormatter={(value: number) => formatINR(value, { compact: true })}
                      domain={[0, 'auto']}
                    />
                    <Tooltip content={<ChartTooltip formatter={(value: number) => formatINR(value)} />} />
                    <Line type="monotone" dataKey="saved" name="Saved" stroke="hsl(var(--chart-1))" strokeWidth={2.25} dot={false} activeDot={{ r: 3.5 }} />
                    <Line type="monotone" dataKey="pace" name="Needed pace" stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" strokeWidth={1.5} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="mt-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="eyebrow text-muted-foreground">Contribution history</h3>
              <span className="mono text-[11px] tabular-nums text-muted-foreground">{current.history.length} entries</span>
            </div>
            {current.history.length === 0 ? (
              <p className="mt-2 text-[12px] text-muted-foreground">
                Nothing dated yet{Number(current.untrackedPaise) > 0 ? ` — ${rupees(current.untrackedPaise)} was recorded as a running total before history existed` : ''}.
              </p>
            ) : (
              <ul className="mt-1 divide-y divide-border/60">
                {[...current.history].reverse().map((entry, index) => (
                  <li key={`${entry.date}-${index}`} className="flex items-center gap-3 py-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground">
                      {entry.source === 'ledger' ? <Landmark className="h-3 w-3" aria-hidden="true" /> : <TrendingUp className="h-3 w-3" aria-hidden="true" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium text-foreground">{entry.label}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(`${entry.date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}
                        {entry.source === 'ledger' ? ' · ledger transfer' : entry.source === 'opening' ? ' · opening balance' : ''}
                      </p>
                    </div>
                    <span className={cn('mono text-[12.5px] font-medium tabular-nums', Number(entry.amountPaise) >= 0 ? 'text-income' : 'text-expense')}>
                      {formatINR(Number(entry.amountPaise), { signed: true })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {Number(current.untrackedPaise) > 0 && current.history.length > 0 ? (
              <p className="mt-2 text-[11px] text-muted-foreground">
                Plus {rupees(current.untrackedPaise)} recorded before dated history, counted in the total above.
              </p>
            ) : null}
          </section>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <CalendarClock className="h-3 w-3" aria-hidden="true" />
              Created {new Date(current.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              {current.recurringRuleId ? ' · auto contribution on' : ''}
            </p>
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </>
      )}
    </DialogContent>
  );
}
