import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Check, Landmark, Sparkles, Target, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';

function inr(paise: number, withSign = false) {
  const rupees = paise / 100;
  const sign = withSign ? (paise > 0 ? '+' : paise < 0 ? '−' : '') : rupees < 0 ? '−' : '';
  const body = Math.abs(rupees).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${sign}₹${body}`;
}

function inrShort(rupees: number) {
  if (Math.abs(rupees) >= 10000000) return `₹${(rupees / 10000000).toFixed(2)} Cr`;
  if (Math.abs(rupees) >= 100000) return `₹${(rupees / 100000).toFixed(2)} L`;
  if (Math.abs(rupees) >= 1000) return `₹${(rupees / 1000).toFixed(1)}k`;
  return `₹${Math.round(rupees)}`;
}

/* ── Frame: a hairline plate that holds a piece of the interface ───────────── */

export function Frame({
  title,
  meta,
  children,
  caption,
  className,
  tone = 'paper',
}: {
  title: string;
  meta?: string;
  children: ReactNode;
  caption?: ReactNode;
  className?: string;
  tone?: 'paper' | 'ink';
}) {
  return (
    <figure className={cn('m-0', className)}>
      <div
        className={cn(
          'overflow-hidden rounded-[4px] border',
          tone === 'paper'
            ? 'border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))]'
            : 'border-[hsl(var(--ed-code-bg))] bg-[hsl(var(--ed-code-bg))]'
        )}
      >
        <div
          className={cn(
            'flex items-center justify-between gap-3 border-b px-3 py-2',
            tone === 'paper' ? 'border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper))]' : 'border-white/10'
          )}
        >
          <span
            className={cn(
              'truncate font-mono text-[10.5px] uppercase tracking-[0.14em]',
              tone === 'paper' ? 'text-muted-foreground' : 'text-white/60'
            )}
          >
            {title}
          </span>
          {meta ? (
            <span
              className={cn(
                'shrink-0 font-mono text-[10.5px] tracking-[0.06em]',
                tone === 'paper' ? 'text-muted-foreground' : 'text-white/55'
              )}
            >
              {meta}
            </span>
          ) : null}
        </div>
        {children}
      </div>
      {caption ? (
        <figcaption className="mt-2.5 flex gap-2 text-[12px] leading-relaxed text-muted-foreground">
          <span aria-hidden="true" className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[2px] bg-[hsl(var(--ed-accent))]" />
          <span>{caption}</span>
        </figcaption>
      ) : null}
    </figure>
  );
}

/* ── 1. The hero journal: a split that lands in the ledger ─────────────────── */

export function JournalSpecimen() {
  const lines = [
    { account: 'Dining out', side: 'Dr', amount: 248000, sub: 'Expense' },
    { account: 'HDFC Card', side: 'Cr', amount: -186000, sub: 'Liability' },
    { account: 'Receivable · Aarav', side: 'Cr', amount: -62000, sub: 'Asset' },
  ];
  return (
    <div className="px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="ed-label text-[10px]">Journal · 05 Dec 2026</p>
          <p className="ed-serif mt-1 text-[19px] leading-tight text-foreground">Dinner at Toit, split four ways</p>
        </div>
        <span className="ed-chip text-[10px]">
          <Check className="h-3 w-3" aria-hidden="true" /> posted
        </span>
      </div>

      <table className="mt-4 w-full border-collapse text-left">
        <caption className="sr-only">Journal entry lines</caption>
        <thead>
          <tr className="border-y border-[hsl(var(--ed-rule))]">
            <th scope="col" className="py-1.5 pr-2 font-mono text-[9.5px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Account</th>
            <th scope="col" className="py-1.5 pr-2 font-mono text-[9.5px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Dr / Cr</th>
            <th scope="col" className="py-1.5 text-right font-mono text-[9.5px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.account} className="border-b border-[hsl(var(--ed-rule)/0.55)]">
              <td className="py-2 pr-2">
                <span className="block text-[13px] leading-tight text-foreground">{line.account}</span>
                <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">{line.sub}</span>
              </td>
              <td className="py-2 pr-2 font-mono text-[11px] text-muted-foreground">{line.side}</td>
              <td
                className={cn(
                  'ed-num whitespace-nowrap py-2 text-right text-[13px]',
                  line.amount > 0 ? 'text-[hsl(var(--expense))]' : 'text-foreground'
                )}
              >
                {inr(Math.abs(line.amount))}
              </td>
            </tr>
          ))}
          <tr>
            <td className="pt-2 text-[11px] text-muted-foreground" colSpan={2}>
              Balanced · 3 lines
            </td>
            <td className="ed-num pt-2 text-right text-[12px] text-[hsl(var(--income))]">0.00</td>
          </tr>
        </tbody>
      </table>

      <p className="mt-3 border-t border-dashed border-[hsl(var(--ed-rule))] pt-2.5 font-mono text-[10.5px] leading-relaxed text-muted-foreground">
        One expense, three sides: your card, your friend’s share, and the category. The same row appears in six tabs.
      </p>
    </div>
  );
}

/* ── 2. Net worth: a real chart, drawn as SVG ──────────────────────────────── */

const NET_WORTH = [8.9, 9.4, 9.1, 10.2, 10.8, 10.4, 11.3, 11.9, 12.4, 12.1, 12.8, 13.6];

export function NetWorthSpecimen() {
  const width = 520;
  const height = 148;
  const pad = { top: 12, right: 8, bottom: 18, left: 8 };
  const min = 8;
  const max = 14.4;
  const step = (width - pad.left - pad.right) / (NET_WORTH.length - 1);
  const y = (value: number) => pad.top + ((max - value) / (max - min)) * (height - pad.top - pad.bottom);
  const points = NET_WORTH.map((value, index) => `${pad.left + index * step},${y(value)}`).join(' ');
  const area = `${pad.left},${height - pad.bottom} ${points} ${width - pad.right},${height - pad.bottom}`;
  const months = ['Jan', 'Mar', 'May', 'Jul', 'Sep', 'Nov', 'Dec'];

  return (
    <div className="px-4 pb-3 pt-4">
      <div className="flex items-baseline justify-between">
        <div>
          <p className="ed-label text-[10px]">Net worth</p>
          <p className="ed-num mt-1 text-[26px] leading-none text-foreground">₹13.60 L</p>
        </div>
        <p className="ed-num flex items-center gap-1 text-[12px] text-[hsl(var(--income))]">
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /> +₹1.20 L · 12 mo
        </p>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 h-[148px] w-full" role="img" aria-label="Net worth rising from 8.9 lakh to 13.6 lakh over twelve months">
        {[0, 1, 2].map((line) => (
          <line
            key={line}
            x1={pad.left}
            x2={width - pad.right}
            y1={pad.top + line * ((height - pad.top - pad.bottom) / 2)}
            y2={pad.top + line * ((height - pad.top - pad.bottom) / 2)}
            stroke="hsl(var(--ed-rule))"
            strokeWidth="1"
          />
        ))}
        <polygon points={area} fill="hsl(var(--ed-accent)/0.09)" />
        <polyline points={points} fill="none" stroke="hsl(var(--ed-accent))" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={pad.left + 11 * step} cy={y(NET_WORTH[11])} r="3" fill="hsl(var(--ed-accent))" stroke="hsl(var(--ed-paper-raised))" strokeWidth="1.5" />
        {months.map((month, index) => (
          <text
            key={month}
            x={pad.left + (index * (NET_WORTH.length - 1) * step) / (months.length - 1)}
            y={height - 4}
            textAnchor={index === 0 ? 'start' : index === months.length - 1 ? 'end' : 'middle'}
            className="font-mono"
            fontSize="8.5"
            fill="hsl(var(--ed-ink-soft))"
            letterSpacing="0.06em"
          >
            {month.toUpperCase()}
          </text>
        ))}
      </svg>

      <div className="mt-1 grid grid-cols-2 gap-3 border-t border-[hsl(var(--ed-rule))] pt-2.5">
        <div>
          <p className="ed-label text-[9.5px]">Assets</p>
          <p className="ed-num mt-0.5 text-[13px] text-foreground">₹18.42 L</p>
        </div>
        <div>
          <p className="ed-label text-[9.5px]">Liabilities</p>
          <p className="ed-num mt-0.5 text-[13px] text-foreground">₹4.82 L</p>
        </div>
      </div>
    </div>
  );
}

/* ── 3. Budgets with a pace marker ─────────────────────────────────────────── */

const BUDGETS = [
  { name: 'Monthly essentials', spent: 41240, limit: 55000, pace: 'WATCH', tone: 'watch' },
  { name: 'Dining out', spent: 9800, limit: 8000, pace: 'OVER', tone: 'over' },
  { name: 'Transport', spent: 3100, limit: 6000, pace: 'ON TRACK', tone: 'ok' },
];

export function BudgetSpecimen() {
  return (
    <div className="space-y-3.5 px-4 py-4">
      {BUDGETS.map((budget) => {
        const pct = Math.round((budget.spent / budget.limit) * 100);
        const tone =
          budget.tone === 'over'
            ? 'hsl(var(--expense))'
            : budget.tone === 'watch'
              ? 'hsl(var(--warning, 32 80% 42%))'
              : 'hsl(var(--income))';
        return (
          <div key={budget.name}>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-[13px] text-foreground">{budget.name}</p>
              <p className="ed-num text-[11.5px] text-muted-foreground">
                {inrShort(budget.spent / 100)} <span className="text-[hsl(var(--ed-rule-strong))]">/</span> {inrShort(budget.limit / 100)}
              </p>
            </div>
            <div className="relative mt-1.5 h-[9px] overflow-hidden rounded-[2px] bg-[hsl(var(--ed-ink)/0.07)]">
              <div className="h-full rounded-[2px]" style={{ width: `${Math.min(100, pct)}%`, background: tone }} />
              <span className="absolute inset-y-0 left-[62%] w-px bg-[hsl(var(--ed-ink)/0.35)]" aria-hidden="true" />
            </div>
            <div className="mt-1 flex items-center justify-between">
              <span className="font-mono text-[9.5px] uppercase tracking-[0.12em]" style={{ color: tone }}>
                {budget.pace} · {pct}%
              </span>
              <span className="font-mono text-[9.5px] text-muted-foreground">{budget.limit - budget.spent >= 0 ? `${inrShort((budget.limit - budget.spent) / 100)} left` : `${inrShort((budget.spent - budget.limit) / 100)} over`}</span>
            </div>
          </div>
        );
      })}
      <p className="border-t border-dashed border-[hsl(var(--ed-rule))] pt-2.5 font-mono text-[10px] leading-relaxed text-muted-foreground">
        The hairline is today’s pace: right of it means you are spending faster than the month.
      </p>
    </div>
  );
}

/* ── 4. Goals with a projection ────────────────────────────────────────────── */

const GOALS = [
  { name: 'Emergency fund', saved: 386000, target: 600000, months: 7, tone: 'hsl(var(--savings))' },
  { name: 'Japan, April', saved: 142000, target: 250000, months: 4, tone: 'hsl(var(--ed-accent))' },
  { name: 'New laptop', saved: 96000, target: 180000, months: 6, tone: 'hsl(var(--assets))' },
];

export function GoalsSpecimen() {
  return (
    <div className="divide-y divide-[hsl(var(--ed-rule)/0.6)]">
      {GOALS.map((goal) => {
        const pct = Math.round((goal.saved / goal.target) * 100);
        const circumference = 2 * Math.PI * 15;
        return (
          <div key={goal.name} className="flex items-center gap-3 px-4 py-3">
            <svg viewBox="0 0 36 36" className="h-9 w-9 shrink-0" aria-hidden="true">
              <circle cx="18" cy="18" r="15" fill="none" stroke="hsl(var(--ed-ink)/0.08)" strokeWidth="2.5" />
              <circle
                cx="18"
                cy="18"
                r="15"
                fill="none"
                stroke={goal.tone}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={`${(circumference * pct) / 100} ${circumference}`}
                transform="rotate(-90 18 18)"
              />
            </svg>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate text-[13px] text-foreground">{goal.name}</p>
                <p className="ed-num shrink-0 text-[12px] text-foreground">{pct}%</p>
              </div>
              <p className="ed-num mt-0.5 text-[11px] text-muted-foreground">
                {inrShort(goal.saved / 100)} of {inrShort(goal.target / 100)} · on pace for {goal.months} months
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ── 5. Investments: allocation and holdings ───────────────────────────────── */

const ALLOCATION = [
  { label: 'Mutual funds', pct: 46, tone: 'hsl(var(--investments))' },
  { label: 'Equities', pct: 31, tone: 'hsl(var(--ed-accent))' },
  { label: 'Gold', pct: 14, tone: 'hsl(var(--warning, 32 80% 42%))' },
  { label: 'Fixed deposits', pct: 9, tone: 'hsl(var(--assets))' },
];

export function InvestmentsSpecimen() {
  return (
    <div className="px-4 py-4">
      <div className="flex items-baseline justify-between">
        <p className="ed-label text-[10px]">Portfolio value</p>
        <p className="ed-num text-[11px] text-[hsl(var(--income))]">+18.4% XIRR</p>
      </div>
      <p className="ed-num mt-1 text-[24px] leading-none text-foreground">₹7,42,180</p>

      <div className="mt-4 flex h-2.5 overflow-hidden rounded-[2px]" role="img" aria-label="Allocation: 46 percent mutual funds, 31 percent equities, 14 percent gold, 9 percent fixed deposits">
        {ALLOCATION.map((slice) => (
          <span key={slice.label} style={{ width: `${slice.pct}%`, background: slice.tone }} />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5">
        {ALLOCATION.map((slice) => (
          <li key={slice.label} className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: slice.tone }} aria-hidden="true" />
            <span className="truncate text-[11.5px] text-foreground">{slice.label}</span>
            <span className="ed-num ml-auto text-[11px] text-muted-foreground">{slice.pct}%</span>
          </li>
        ))}
      </ul>

      <table className="mt-4 w-full border-collapse">
        <caption className="sr-only">Holdings</caption>
        <thead>
          <tr className="border-y border-[hsl(var(--ed-rule))] text-left">
            <th scope="col" className="py-1.5 font-mono text-[9px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Holding</th>
            <th scope="col" className="py-1.5 text-right font-mono text-[9px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Value</th>
            <th scope="col" className="py-1.5 text-right font-mono text-[9px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Gain</th>
          </tr>
        </thead>
        <tbody>
          {[
            { name: 'Nifty 50 index fund', value: '₹2,48,900', gain: '+22.1%', up: true },
            { name: 'HDFC Bank', value: '₹1,12,400', gain: '+9.8%', up: true },
            { name: 'Sovereign gold bond', value: '₹1,04,600', gain: '+14.3%', up: true },
            { name: 'Liquid fund', value: '₹66,800', gain: '−0.4%', up: false },
          ].map((row) => (
            <tr key={row.name} className="border-b border-[hsl(var(--ed-rule)/0.55)]">
              <td className="py-2 pr-2 text-[12px] text-foreground">{row.name}</td>
              <td className="ed-num py-2 text-right text-[12px] text-foreground">{row.value}</td>
              <td className={cn('ed-num py-2 text-right text-[11.5px]', row.up ? 'text-[hsl(var(--income))]' : 'text-[hsl(var(--expense))]')}>{row.gain}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ── 6. Shared splits, settled ─────────────────────────────────────────────── */

export function SplitsSpecimen() {
  return (
    <div className="px-4 py-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="ed-label text-[10px]">Goa trip · 4 people</p>
          <p className="ed-serif mt-1 text-[18px] leading-tight text-foreground">Who owes whom</p>
        </div>
        <span className="ed-chip text-[10px] text-[hsl(var(--income))]">
          <Check className="h-3 w-3" aria-hidden="true" /> settled
        </span>
      </div>

      <ul className="mt-4 space-y-2.5">
        {[
          { from: 'Aarav', to: 'You', amount: 6200 },
          { from: 'Meera', to: 'You', amount: 4150 },
          { from: 'You', to: 'Kabir', amount: 1820 },
        ].map((row) => (
          <li key={row.from + row.to} className="flex items-center gap-2 border-b border-[hsl(var(--ed-rule)/0.55)] pb-2 text-[12.5px] last:border-0">
            <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[10px]', 'bg-[hsl(var(--ed-ink)/0.06)] text-foreground')}>
              {row.from === 'You' ? 'Y' : row.from[0]}
            </span>
            <span className="text-foreground">
              {row.from} → {row.to}
            </span>
            <span className="ed-num ml-auto text-foreground">{inr(row.amount * 100, false)}</span>
            <ArrowDownRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          </li>
        ))}
      </ul>

      <div className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-rule))]">
        <div className="bg-[hsl(var(--ed-paper-raised))] px-3 py-2">
          <p className="ed-label text-[9px]">Received</p>
          <p className="ed-num mt-0.5 text-[13px] text-[hsl(var(--income))]">₹10,350.00</p>
        </div>
        <div className="bg-[hsl(var(--ed-paper-raised))] px-3 py-2">
          <p className="ed-label text-[9px]">Still open</p>
          <p className="ed-num mt-0.5 text-[13px] text-foreground">₹0.00</p>
        </div>
      </div>
      <p className="mt-2.5 font-mono text-[10px] leading-relaxed text-muted-foreground">
        A settlement is two ledger lines, so the group balance and the bank balance never drift apart.
      </p>
    </div>
  );
}

/* ── 7. The phone, in a paper frame ────────────────────────────────────────── */

export function PhoneSpecimen() {
  return (
    <div className="mx-auto w-full max-w-[240px]">
      <div className="rounded-[22px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] p-2 shadow-[var(--ed-shadow)]">
        <div className="overflow-hidden rounded-[16px] border border-[hsl(var(--ed-rule))]">
          <div className="flex items-center justify-between border-b border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper))] px-3 py-2">
            <span className="font-mono text-[8.5px] tracking-[0.12em] text-muted-foreground">9:41</span>
            <span className="font-mono text-[8.5px] tracking-[0.12em] text-muted-foreground">▮▮▮</span>
          </div>
          <div className="px-3 py-3">
            <p className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-[hsl(var(--ed-accent))]">This month</p>
            <p className="ed-num mt-1 text-[19px] leading-none text-foreground">−₹24,180</p>
            <p className="mt-0.5 font-mono text-[9px] text-muted-foreground">spent across 4 accounts</p>

            <div className="mt-3 space-y-2">
              {[
                { name: 'Coffee, Blue Tokai', amount: '₹280', when: 'Today' },
                { name: 'Metro card top-up', amount: '₹500', when: 'Yesterday' },
                { name: 'Rent', amount: '₹18,000', when: '02 Dec' },
                { name: 'Salary', amount: '+₹95,000', when: '01 Dec' },
              ].map((row) => (
                <div key={row.name} className="flex items-baseline justify-between gap-2 border-b border-[hsl(var(--ed-rule)/0.6)] pb-1.5 last:border-0">
                  <div className="min-w-0">
                    <p className="truncate text-[10.5px] leading-tight text-foreground">{row.name}</p>
                    <p className="font-mono text-[8px] uppercase tracking-[0.1em] text-muted-foreground">{row.when}</p>
                  </div>
                  <span className={cn('ed-num shrink-0 text-[10.5px]', row.amount.startsWith('+') ? 'text-[hsl(var(--income))]' : 'text-foreground')}>
                    {row.amount}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-center gap-1.5 rounded-[4px] bg-[hsl(var(--ed-ink))] py-1.5">
              <Wallet className="h-3 w-3 text-[hsl(var(--ed-paper))]" aria-hidden="true" />
              <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-[hsl(var(--ed-paper))]">Add entry</span>
            </div>
          </div>
        </div>
      </div>
      <p className="mt-2 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Expo · iOS & Android</p>
    </div>
  );
}

/* ── 8. Reports and the tax view ───────────────────────────────────────────── */

export function ReportsSpecimen() {
  return (
    <div className="px-4 py-4">
      <div className="flex items-baseline justify-between">
        <p className="ed-label text-[10px]">Cash flow · FY 2026–27</p>
        <span className="ed-chip text-[9.5px]">CSV · Excel</span>
      </div>
      <table className="mt-3 w-full border-collapse">
        <caption className="sr-only">Monthly cash flow</caption>
        <thead>
          <tr className="border-y border-[hsl(var(--ed-rule))] text-left">
            <th scope="col" className="py-1.5 font-mono text-[9px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Month</th>
            <th scope="col" className="py-1.5 text-right font-mono text-[9px] font-normal uppercase tracking-[0.14em] text-muted-foreground">In</th>
            <th scope="col" className="py-1.5 text-right font-mono text-[9px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Out</th>
            <th scope="col" className="py-1.5 text-right font-mono text-[9px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Net</th>
          </tr>
        </thead>
        <tbody>
          {[
            { month: 'Sep', inflow: 96000, outflow: 71240 },
            { month: 'Oct', inflow: 96000, outflow: 88610 },
            { month: 'Nov', inflow: 112000, outflow: 79320 },
            { month: 'Dec', inflow: 96000, outflow: 24180 },
          ].map((row) => (
            <tr key={row.month} className="border-b border-[hsl(var(--ed-rule)/0.55)]">
              <td className="py-1.5 font-mono text-[11px] text-muted-foreground">{row.month}</td>
              <td className="ed-num py-1.5 text-right text-[11.5px] text-[hsl(var(--income))]">{inrShort(row.inflow)}</td>
              <td className="ed-num py-1.5 text-right text-[11.5px] text-[hsl(var(--expense))]">{inrShort(row.outflow)}</td>
              <td className="ed-num py-1.5 text-right text-[11.5px] text-foreground">{inrShort(row.inflow - row.outflow)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 rounded-[8px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper))] px-3 py-2.5">
        <p className="ed-label text-[9.5px]">Old vs new regime</p>
        <div className="mt-1.5 flex items-end justify-between gap-2">
          <p className="ed-num text-[15px] text-foreground">₹1,24,800 <span className="text-[10px] font-normal text-muted-foreground">taxable, new regime</span></p>
          <p className="ed-num text-[12px] text-[hsl(var(--income))]">saves ₹18,200</p>
        </div>
      </div>
    </div>
  );
}

/* ── 9. An assistant calling the MCP server ────────────────────────────────── */

export function McpSpecimen() {
  return (
    <div className="space-y-3 px-4 py-4 font-mono text-[11.5px] leading-relaxed">
      <p className="text-white/55"># a question, answered from your own ledger</p>
      <p className="text-white/85">&gt; how much did I spend on food in November?</p>
      <div className="rounded-[8px] border border-white/10 bg-white/[0.03] px-2.5 py-2">
        <p className="text-[10px] uppercase tracking-[0.14em] text-[hsl(24_70%_62%)]">tool · spending_summary</p>
        <p className="mt-1 text-white/60">{'{ "from": "2026-11-01", "to": "2026-11-30", "category": "food" }'}</p>
        <p className="mt-1.5 text-white/55">← ₹14,820.00 across 31 entries</p>
      </div>
      <p className="text-white/85">You spent ₹14,820 on food in November - 18% of the month.</p>
      <p className="text-white/55"># propose, then confirm in the app</p>
      <div className="rounded-[8px] border border-white/10 bg-white/[0.03] px-2.5 py-2">
        <p className="text-[10px] uppercase tracking-[0.14em] text-[hsl(24_70%_62%)]">tool · create_transaction</p>
        <p className="mt-1 text-white/60">{'{ "description": "Groceries", "splits": [ … ] }'}</p>
        <p className="mt-1.5 text-white/55">← queued · needs your approval in fynd.money</p>
      </div>
    </div>
  );
}

/* ── 10. Ledger integrity chips, used in the trust band ────────────────────── */

export function IntegrityRow() {
  const items = [
    { icon: Landmark, label: 'Double-entry, always balanced', note: 'Posts reject at the database when lines do not sum to zero.' },
    { icon: Target, label: '165 MCP tools, one scope', note: '77 read and 88 write tools share the same services as the UI.' },
    { icon: Sparkles, label: 'finScript runs sandboxed', note: 'No eval, no network, no host objects - a parser and an interpreter.' },
  ];
  return (
    <ul className="grid gap-px overflow-hidden rounded-[4px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-rule))] sm:grid-cols-3">
      {items.map((item) => (
        <li key={item.label} className="bg-[hsl(var(--ed-paper-raised))] p-5">
          <item.icon className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
          <p className="mt-3 text-[13.5px] font-medium leading-snug text-foreground">{item.label}</p>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">{item.note}</p>
        </li>
      ))}
    </ul>
  );
}
