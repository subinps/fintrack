import type { ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, Landmark, PiggyBank, Plus, TrendingDown, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatINR } from '@/lib/finance';
import { formatPctCapped } from '@/lib/money';
import type { CashflowPoint, HealthScore } from '@/lib/finance';
import { CompassGauge, DeltaChip, MeterRow, SectionHeading, Sparkline } from './primitives';
import { Money } from '@/components/system/Money';
import { DatePicker } from '@/components/system/DatePicker';
import { InfoButton } from '@/components/system/PageGuide';
import { FIELD_HELP, PAGE_HELP } from '@/lib/page-help';
import { MagneticWrapper } from '@/components/system/SurfacePrimitives';

export function PageHeader({
  rangeControl,
  onNewTransaction,
  greeting,
  customiseControl,
}: {
  rangeControl: ReactNode;
  onNewTransaction: () => void;
  greeting?: string;
  customiseControl?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-5 pb-1 lg:flex-row lg:items-end lg:justify-between">
      <div className="max-w-2xl">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-card/85 px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-foreground shadow-xs">
            <span className="ft-live-dot" aria-hidden="true" />
            {greeting || 'Live ledger'}
          </span>
          <span className="eyebrow">Net worth · this month</span>
          <InfoButton
            label="Overview"
            summary="Your net worth, this month's cash flow, and key alerts — calculated automatically from your recorded transactions."
            steps={PAGE_HELP.overview.steps}
            tip={PAGE_HELP.overview.tip}
            shortcut="?"
            guideHref={PAGE_HELP.overview.guideHref}
          />
        </div>
        <h1 className="mt-3 text-headline text-balance text-foreground">
          Your money, in one calm, honest view.
        </h1>
        <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-muted-foreground">
          All your accounts, debts, and this month&apos;s spending in one clear number — so every decision starts from real numbers.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {rangeControl}
        {customiseControl}
        <MagneticWrapper>
          <Button
            size="sm"
            variant="cta"
            onClick={onNewTransaction}
            className="h-11 min-w-11 justify-center px-0 sm:h-9 sm:min-w-0 sm:px-4"
            aria-label="New transaction"
          >
            <Plus className="h-4 w-4 sm:hidden" aria-hidden="true" />
            <span className="hidden sm:inline">New transaction</span>
            <ArrowUpRight className="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
          </Button>
        </MagneticWrapper>
      </div>
    </header>
  );
}

export function NetWorthHero({
  netWorth,
  changePct,
  changeValue,
  changeLabel = 'vs last month',
  windowLabel = 'in 30 days',
  assets,
  liabilities,
  series,
  onOpenAccounts,
  onOpenAssets,
  onOpenLiabilities,
  asOf,
  maxAsOf,
  onAsOfChange,
}: {
  netWorth: number;
  changePct: number;
  changeValue: number;
  changeLabel?: string;
  windowLabel?: string | null;
  assets: number;
  liabilities: number;
  series: number[];
  onOpenAccounts: () => void;
  onOpenAssets: () => void;
  onOpenLiabilities: () => void;
  asOf: string;
  maxAsOf: string;
  onAsOfChange: (value: string) => void;
}) {
  const positiveAssets = Math.max(0, assets);
  const debtShare = positiveAssets + liabilities > 0 ? (liabilities / (positiveAssets + liabilities)) * 100 : 0;
  return (
    <section className="glow-balance ft-kpi relative flex h-full min-h-[21rem] flex-col overflow-hidden p-5 sm:p-7" aria-labelledby="net-worth-heading">
      <div className="grid-backdrop pointer-events-none absolute inset-0 opacity-50" aria-hidden="true" />
      <div className="relative flex flex-1 flex-col justify-between gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="ft-orb flex h-8 w-8 items-center justify-center text-white">
              <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <h2 id="net-worth-heading" className="eyebrow text-primary-strong">
              Net worth · every account
            </h2>
            <InfoButton
              label={FIELD_HELP.netWorthCalc.label}
              summary={FIELD_HELP.netWorthCalc.summary}
              guideHref={FIELD_HELP.netWorthCalc.guideHref}
            />
          </div>
          <DatePicker
            variant="pill"
            prefix="as of"
            label="Net worth as of date"
            value={asOf}
            max={maxAsOf}
            onChange={onAsOfChange}
          />
        </div>

        <div className="mt-5 flex flex-wrap items-end gap-x-6 gap-y-3">
          <p className="stat-hero text-[clamp(2.6rem,2rem+3vw,3.9rem)] text-foreground">
            <Money paise={netWorth} animate />
          </p>
          <div className="flex flex-col gap-1.5 pb-1">
            {windowLabel ? (
              <>
                <DeltaChip value={changePct} suffix={changeLabel} />
                <span className="mono text-[11px] text-muted-foreground">
                  {formatINR(changeValue, { signed: true })} {windowLabel}
                </span>
              </>
            ) : (
              <span className="mono text-[11px] text-muted-foreground">No earlier history in this range</span>
            )}
          </div>
        </div>

        <div className="mt-6 grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] sm:items-end">
          <div className="grid grid-cols-2 gap-4">
            <button
              type="button"
              onClick={onOpenAssets}
              className="group rounded-control text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              aria-label={`Assets, ${formatINR(assets)}. Open the breakdown`}
            >
              <p className="eyebrow flex items-center gap-1">
                Assets
                <ArrowRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
              </p>
              <p className="stat-value mt-1.5 text-[19px] text-foreground">{formatINR(assets, { compact: true })}</p>
              <p className="mono mt-0.5 text-[10px] text-muted-foreground">
                {formatINR(assets)}
              </p>
            </button>
            <button
              type="button"
              onClick={onOpenLiabilities}
              className="group rounded-control text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              aria-label={`Liabilities, ${formatINR(liabilities)}. Open the breakdown`}
            >
              <p className="eyebrow flex items-center gap-1">
                Liabilities
                <ArrowRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
              </p>
              <p className="stat-value mt-1.5 text-[19px] text-foreground">{formatINR(liabilities, { compact: true })}</p>
              <p className="mono mt-0.5 text-[10px] text-muted-foreground">{formatINR(liabilities)}</p>
            </button>
          </div>
          <div>
            <Sparkline
              values={series.slice(-12)}
              tone="positive"
              width={200}
              height={48}
              className="h-12 w-full"
              ariaLabel="Net worth over the last twelve months"
            />
            <p className="sr-only">Assets against debt</p>
            <div className="mt-3 flex items-center justify-end text-[10px] text-muted-foreground">
              <span className="mono whitespace-nowrap">{debtShare.toFixed(0)}% debt</span>
            </div>
            <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <span className="h-full bg-chart-1" style={{ width: `${100 - debtShare}%` }} />
              <span className="h-full bg-chart-3/70" style={{ width: `${debtShare}%` }} />
            </div>
          </div>
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
          <Button variant="outline" size="sm" onClick={onOpenAccounts} className="gap-1.5">
            Open accounts
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <span className="mono ml-auto hidden text-[10px] uppercase tracking-[0.12em] text-muted-foreground sm:block">
            INR · live ledger
          </span>
        </div>
      </div>
    </section>
  );
}

export function HealthCompass({
  health,
  onSelect,
}: {
  health: HealthScore;
  onSelect?: (part: 'savings' | 'debt' | 'cash') => void;
}) {
  return (
    <section className="ft-card mt-4 flex flex-col p-5 sm:p-6 lg:mt-0" aria-labelledby="health-heading">
      <SectionHeading
        eyebrow="Compass"
        title="Financial health"
        description="A weighted read on savings, debt and cash buffer."
        action={<InfoButton id="compass" label="Financial health" summary="Score = 40% savings rate + 30% debt-to-asset + 30% months of cash, on a 0–100 band. It moves with your ledger, not a credit bureau." steps={['Savings rate: (income − spend) ÷ income over the last six months.', 'Debt load: liabilities ÷ (assets + liabilities), lower is better.', 'Cash buffer: months of spending covered by liquid accounts.']} shortcut="?" guideHref="/guide#insights-search" />}
      />
      <div className="mt-2 flex flex-1 flex-col items-center justify-center gap-4 py-2 sm:flex-row lg:flex-col">
        <CompassGauge score={health.score} band={health.band} />
        <div className="w-full flex-1 space-y-2">
          {([
            { key: 'savings' as const, label: 'Savings rate', part: health.parts[0], max: 40, color: 'hsl(var(--chart-1))' },
            { key: 'debt' as const, label: 'Debt load', part: health.parts[1], max: 30, color: 'hsl(var(--chart-3))' },
            { key: 'cash' as const, label: 'Cash buffer', part: health.parts[2], max: 30, color: 'hsl(var(--chart-2))' },
          ]).map((row) => (
            <button
              key={row.key}
              type="button"
              onClick={() => onSelect?.(row.key)}
              className="group w-full rounded-control p-1.5 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              aria-label={`${row.label}: ${Math.round(row.part.value)} of ${row.max} points. Open the breakdown`}
            >
              <MeterRow
                label={row.label}
                value={row.part.value}
                max={row.max}
                detail={row.part.detail}
                color={row.color}
              />
            </button>
          ))}
        </div>
      </div>
      <p className="mt-3 border-t border-border/70 pt-3 text-[11px] leading-relaxed text-muted-foreground">
        Score = 40% savings rate + 30% debt-to-asset + 30% months of cash. It moves with your ledger,
        not a credit bureau.
      </p>
    </section>
  );
}

export type PulseTone = 'in' | 'out' | 'net' | 'save';

const pulseMeta: Record<PulseTone, { label: string; icon: typeof TrendingUp; invert: boolean }> = {
  in: { label: 'Cash in', icon: TrendingUp, invert: false },
  out: { label: 'Cash out', icon: TrendingDown, invert: true },
  net: { label: 'Net flow', icon: ArrowUpRight, invert: false },
  save: { label: 'Savings rate', icon: PiggyBank, invert: false },
};

export function PulseCard({
  tone,
  value,
  change,
  series,
  hint,
  onOpen,
}: {
  tone: PulseTone;
  value: string;
  change: number | null;
  series: number[];
  hint: string;
  onOpen?: () => void;
}) {
  const meta = pulseMeta[tone];
  const Icon = meta.icon;
  const orbClass =
    tone === 'in'
      ? 'ft-orb ft-orb-income'
      : tone === 'out'
        ? 'ft-orb ft-orb-expense'
        : tone === 'save'
          ? 'ft-orb ft-orb-amber'
          : 'ft-orb';
  return (
    <button
      type="button"
      onClick={onOpen}
      className="ft-kpi card-hover group relative flex flex-col justify-between overflow-hidden p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      aria-label={`${meta.label}: ${value}. Open the breakdown`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.11em] text-muted-foreground">{meta.label}</h3>
          <p className="stat-value mt-2 text-stat text-foreground">{value}</p>
        </div>
        <span className={cn(orbClass, 'flex h-9 w-9 items-center justify-center text-white')}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <DeltaChip value={change} invert={meta.invert} />
          <span className="mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">{hint}</span>
        </div>
        <Sparkline
          values={series}
          tone={tone === 'out' ? 'warning' : tone === 'save' ? 'positive' : 'neutral'}
          width={84}
          height={26}
          className="h-6 w-20 shrink-0"
          ariaLabel={`${meta.label} trend, last six months`}
        />
      </div>
    </button>
  );
}

export function PulseGrid({
  cashflow,
  savingsRate,
  savingsChange,
  onOpen,
}: {
  cashflow: CashflowPoint[];
  savingsRate: number | null;
  savingsChange: number | null;
  onOpen?: (tone: PulseTone) => void;
}) {
  const current = cashflow[cashflow.length - 1];
  const previous = cashflow[cashflow.length - 2];
  const pct = (a: number, b: number) => (b ? ((a - b) / Math.abs(b)) * 100 : null);
  const rates = cashflow.map((month) => (month.income ? ((month.income - month.expense) / month.income) * 100 : 0));
  return (
    <div className="stagger grid grid-cols-2 gap-3 xl:grid-cols-2">
      <PulseCard
        tone="in"
        value={formatINR(current?.income ?? 0, { compact: true })}
        change={current && previous ? pct(current.income, previous.income) : null}
        series={cashflow.map((month) => month.income)}
        hint={current?.label ?? '-'}
        onOpen={() => onOpen?.('in')}
      />
      <PulseCard
        tone="out"
        value={formatINR(current?.expense ?? 0, { compact: true })}
        change={current && previous ? pct(current.expense, previous.expense) : null}
        series={cashflow.map((month) => month.expense)}
        hint={current?.label ?? '-'}
        onOpen={() => onOpen?.('out')}
      />
      <PulseCard
        tone="net"
        value={formatINR(current?.net ?? 0, { compact: true, signed: true })}
        change={current && previous ? pct(current.net, previous.net) : null}
        series={cashflow.map((month) => month.net)}
        hint="Income − spend"
        onOpen={() => onOpen?.('net')}
      />
      <PulseCard
        tone="save"
        value={savingsRate === null ? '—' : formatPctCapped(savingsRate, 0).text}
        change={savingsChange}
        series={rates}
        hint={savingsRate === null ? 'no income yet' : 'target 30%'}
        onOpen={() => onOpen?.('save')}
      />
    </div>
  );
}
