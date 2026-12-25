import { AlertTriangle, ArrowRight, Target } from 'lucide-react';
import { useBillingOverview, type Pace, type WarningLevel } from '../../hooks/useBudgetPlans';
import { formatINR } from '../../lib/finance';
import { cn } from '@/lib/utils';
import { SkeletonBlock } from './primitives';
import { InfoButton } from '@/components/system/PageGuide';
import { FIELD_HELP } from '@/lib/page-help';

const rupees = (paise: string | undefined) => formatINR(Number(paise ?? 0));

const paceBar: Record<Pace, string> = {
  ON_TRACK: 'bg-primary/70',
  WATCH: 'bg-warning',
  OVER: 'bg-destructive',
};

const levelChip: Record<WarningLevel, string> = {
  NONE: '',
  SOFT: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  WATCH: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  HARD: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
};

export function BudgetPulseCard({ onOpen }: { onOpen: () => void }) {
  const billingQuery = useBillingOverview();
  const plan = billingQuery.data ?? null;

  if (billingQuery.isLoading) {
    return <SkeletonBlock className="h-[148px] w-full" />;
  }

  if (!plan) {
    return (
      <section className="panel flex flex-col gap-3 p-5" aria-label="Budgets">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-panel border border-primary/25 bg-primary-soft">
            <Target className="h-4 w-4 text-primary" aria-hidden="true" />
          </span>
          <div>
            <div className="flex items-center gap-1.5">
              <p className="eyebrow">Budgets</p>
              <InfoButton
                label={FIELD_HELP.budgetPlansVsEnvelopes.label}
                summary={FIELD_HELP.budgetPlansVsEnvelopes.summary}
                guideHref={FIELD_HELP.budgetPlansVsEnvelopes.guideHref}
              />
            </div>
            <p className="mt-0.5 text-[13px] font-semibold text-foreground">No plan running this month</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">
              Split this month&apos;s income across categories; one line can group several ledgers.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpen}
          className="flex w-fit items-center gap-1 rounded-sm text-[12px] font-medium text-primary-strong transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Build a plan
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </section>
    );
  }

  const spent = Number(plan.totalSpentPaise);
  const target = Number(plan.totalTargetPaise);
  const percent = target > 0 ? (spent / target) * 100 : 0;
  const unallocated = Number(plan.unallocatedPaise);
  const topLines = plan.lines.filter((line) => !line.parentId).slice(0, 4);
  const openWarnings = plan.warnings.filter((warning) => !warning.acknowledgedAt).slice(0, 3);

  return (
    <section className="panel p-5" aria-label="Budget summary">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="eyebrow truncate">
              {plan.name} · {plan.monthKey}
            </p>
            <InfoButton
              label={FIELD_HELP.budgetPlansVsEnvelopes.label}
              summary={FIELD_HELP.budgetPlansVsEnvelopes.summary}
              guideHref={FIELD_HELP.budgetPlansVsEnvelopes.guideHref}
            />
          </div>
          <p className="mono mt-1.5 text-[22px] font-medium tabular-nums tracking-[-0.02em] text-foreground">
            {rupees(plan.totalSpentPaise)}{' '}
            <span className="text-[12px] font-normal text-muted-foreground">of {rupees(plan.totalTargetPaise)}</span>
          </p>
        </div>
        <div className="text-right">
          <p className="eyebrow">{plan.daysLeft} days left</p>
          <p
            className={cn(
              'mono mt-1.5 text-[18px] tabular-nums',
              Number(plan.totalRemainingPaise) < 0 ? 'text-destructive' : 'text-success'
            )}
          >
            {rupees(plan.totalRemainingPaise)}
          </p>
        </div>
      </div>

      <div className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div
          className={cn('h-full rounded-full transition-[width] duration-500 ease-out', percent > 100 ? 'bg-destructive' : 'bg-primary')}
          style={{ width: `${Math.min(100, Math.max(percent, 2))}%` }}
        />
      </div>

      {topLines.length > 0 && (
        <div className="mt-4 flex flex-col gap-2.5">
          {topLines.map((line) => {
            const label = line.label ?? (line.accountNames.join(', ') || 'Line');
            return (
              <div key={line.id} className="min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[12px] text-foreground">
                  {label}
                  {line.label && line.accountNames.length > 1 ? (
                    <span className="ml-1.5 rounded-full border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                      {line.accountNames.length} accounts
                    </span>
                  ) : null}
                </span>
                  <span className="mono shrink-0 text-[10.5px] tabular-nums text-muted-foreground">
                    {rupees(line.spentPaise)} / {rupees(line.effectiveTargetPaise)}
                  </span>
                </div>
                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn('h-full rounded-full', paceBar[line.pace])}
                    style={{ width: `${Math.min(100, Math.max(line.percentUsed, 2))}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(openWarnings.length > 0 || unallocated !== 0) && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {openWarnings.map((warning) => {
            const level = (warning.level as WarningLevel) ?? 'SOFT';
            const name = warning.lineLabel ?? 'Whole plan';
            const state = level === 'HARD' ? 'over budget' : level === 'WATCH' ? 'near limit' : 'half spent';
            return (
              <span
                key={warning.id}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium',
                  levelChip[level]
                )}
                title={`${name}: ${state}`}
              >
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {name} {state}
              </span>
            );
          })}
          {unallocated > 0 && (
            <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10.5px] text-muted-foreground">
              {rupees(String(unallocated))} unallocated
            </span>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={onOpen}
        className="mt-3 flex items-center gap-1 rounded-sm text-[11.5px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Open plan
        <ArrowRight className="h-3 w-3" aria-hidden="true" />
      </button>
    </section>
  );
}
