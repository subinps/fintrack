import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Landmark,
  ReceiptText,
  Sparkles,
  TrendingUp,
  Utensils,
  Wallet,
} from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Looping interactive product preview for the landing hero.
 * Styled with the same card surfaces, orbs, pill switchers, and tokens as
 * the signed-in fynd.money web app so visitors see the real feel immediately.
 */

const STEP_MS = 4500;
const TAP_HOLD_MS = 12000;

const STEPS = [
  {
    id: 'quick-add',
    label: 'Quick add',
    icon: ReceiptText,
    caption: 'Log an expense in seconds: amount, category, and account.',
  },
  {
    id: 'synced',
    label: 'Synced',
    icon: Sparkles,
    caption: 'Both sides update together so your balances never drift.',
  },
  {
    id: 'overview',
    label: 'Overview',
    icon: Wallet,
    caption: 'Your budget, spending, and net worth refresh right away.',
  },
] as const;

function QuickAddView() {
  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="ft-orb flex h-8 w-8 items-center justify-center text-white" aria-hidden="true">
            <ReceiptText className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold leading-tight text-foreground">New expense</p>
            <p className="text-[11px] text-muted-foreground">Dinner with friends</p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-border/80 bg-surface px-2.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
          Today
        </span>
      </div>

      <div className="rounded-2xl border border-primary/25 bg-surface/90 px-4 py-3.5">
        <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">Amount</p>
        <div className="mt-1 flex items-baseline justify-between gap-2">
          <p className="font-semibold tracking-tight text-foreground tabular-nums text-[2rem] leading-none sm:text-[2.25rem]">
            ₹450<span className="text-[1.1rem] font-normal text-muted-foreground">.00</span>
          </p>
          <span className="inline-flex items-center gap-1 rounded-full bg-expense/12 px-2 py-0.5 text-[10.5px] font-medium text-expense">
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            Expense
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="min-w-0 rounded-xl border border-border/80 bg-surface/70 px-3 py-2.5">
          <span className="block text-[10px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
            Category
          </span>
          <span className="mt-1 flex items-center gap-1.5 truncate text-[12.5px] font-medium text-foreground">
            <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
            <span className="truncate">Food &amp; Dining</span>
          </span>
        </div>
        <div className="min-w-0 rounded-xl border border-border/80 bg-surface/70 px-3 py-2.5">
          <span className="block text-[10px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
            Paid from
          </span>
          <span className="mt-1 flex items-center gap-1.5 truncate text-[12.5px] font-medium text-foreground">
            <Landmark className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">Savings</span>
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-income/25 bg-income/10 px-3.5 py-2.5">
        <span className="flex items-center gap-2 text-[12px] font-medium text-foreground">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-income text-income-foreground">
            <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden="true" />
          </span>
          Saved automatically
        </span>
        <span className="font-mono text-[10.5px] text-income">Food budget 72%</span>
      </div>
    </div>
  );
}

function SyncedView() {
  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="ft-orb ft-orb-income flex h-8 w-8 items-center justify-center text-white" aria-hidden="true">
            <Check className="h-4 w-4" strokeWidth={2.5} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold leading-tight text-foreground">Kept in sync</p>
            <p className="text-[11px] text-muted-foreground">Both sides updated once</p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-income/30 bg-income/10 px-2.5 py-0.5 font-mono text-[10px] font-medium text-income">
          ₹0.00 drift
        </span>
      </div>

      <div className="space-y-2 rounded-2xl border border-border/80 bg-surface/80 p-3">
        <div className="flex items-center justify-between gap-3 rounded-xl bg-card px-3 py-2.5 shadow-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-expense/12 text-expense">
              <Utensils className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[12.5px] font-semibold text-foreground">Food &amp; Dining</p>
              <p className="text-[10.5px] text-muted-foreground">Monthly spending</p>
            </div>
          </div>
          <span className="shrink-0 font-mono text-[12.5px] font-semibold tabular-nums text-expense">
            +₹450.00
          </span>
        </div>

        <div className="flex items-center justify-center gap-1.5 text-[10.5px] font-medium text-muted-foreground">
          <ArrowRight className="h-3 w-3 text-primary" aria-hidden="true" />
          <span>Automatically matched from</span>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl bg-card px-3 py-2.5 shadow-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
              <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[12.5px] font-semibold text-foreground">Savings account</p>
              <p className="text-[10.5px] text-muted-foreground">Bank balance</p>
            </div>
          </div>
          <span className="shrink-0 font-mono text-[12.5px] font-semibold tabular-nums text-foreground">
            −₹450.00
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface/60 px-3.5 py-2.5 text-[11.5px]">
        <span className="text-muted-foreground">New savings balance</span>
        <span className="font-mono font-semibold tabular-nums text-foreground">₹42,350.00</span>
      </div>
    </div>
  );
}

function OverviewView() {
  const reduceMotion = useReducedMotion();
  const sparkPath = 'M 0 38 L 28 34 L 56 36 L 84 26 L 112 28 L 140 18 L 168 20 L 196 10 L 224 12 L 252 5';
  const areaPath = `${sparkPath} L 252 46 L 0 46 Z`;

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="ft-orb flex h-8 w-8 items-center justify-center text-white" aria-hidden="true">
            <Landmark className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold leading-tight text-foreground">Net worth</p>
            <p className="text-[11px] text-muted-foreground">All accounts · live</p>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-income/30 bg-income/10 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-income">
          <TrendingUp className="h-3 w-3" aria-hidden="true" />
          +4.2%
        </span>
      </div>

      <div className="rounded-2xl border border-border/80 bg-surface/75 px-4 pb-3 pt-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <p className="font-semibold tracking-tight text-foreground tabular-nums text-[1.75rem] leading-none sm:text-[2rem]">
            ₹4,23,500<span className="text-[1rem] font-normal text-muted-foreground">.00</span>
          </p>
          <span className="font-mono text-[10px] text-muted-foreground">30 days</span>
        </div>

        <svg
          viewBox="0 0 252 46"
          className="mt-3 h-11 w-full overflow-visible"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="demo-nw-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.30" />
              <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={areaPath} fill="url(#demo-nw-fill)" />
          <motion.path
            d={sparkPath}
            fill="none"
            stroke="hsl(var(--primary))"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={reduceMotion ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
          />
          <circle cx="252" cy="5" r="3.5" fill="hsl(var(--primary))" />
          <motion.circle
            cx="252"
            cy="5"
            r="7"
            fill="hsl(var(--primary))"
            fillOpacity="0.24"
            animate={reduceMotion ? undefined : { r: [6, 9, 6], fillOpacity: [0.28, 0.1, 0.28] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          />
        </svg>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {[
          { label: 'Spent', value: '₹450', icon: ArrowUpRight, tone: 'text-expense' },
          { label: 'Left', value: '₹8,550', icon: Wallet, tone: 'text-income' },
          { label: 'Saved', value: '₹12.4k', icon: ArrowDownLeft, tone: 'text-primary' },
        ].map((item) => (
          <div
            key={item.label}
            className="min-w-0 rounded-xl border border-border/80 bg-surface/70 px-2.5 py-2.5 text-left"
          >
            <span className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
              <item.icon className={cn('h-3 w-3 shrink-0', item.tone)} aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </span>
            <span className="mt-1 block truncate font-mono text-[12.5px] font-semibold tabular-nums text-foreground">
              {item.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

const STATE_VIEWS = [QuickAddView, SyncedView, OverviewView] as const;

export function ProductDemo({ className }: { className?: string }) {
  const reduceMotion = useReducedMotion();
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holdUntil, setHoldUntil] = useState(0);

  useEffect(() => {
    if (reduceMotion || paused) return;
    const delay = Math.max(STEP_MS, holdUntil - Date.now());
    const timer = window.setTimeout(() => {
      setStep((current) => (current + 1) % STEPS.length);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [reduceMotion, paused, holdUntil, step]);

  const selectStep = (index: number) => {
    setStep(index);
    setHoldUntil(Date.now() + TAP_HOLD_MS);
  };

  const active = STEPS[step];
  const ActiveView = STATE_VIEWS[step];

  return (
    <figure className={cn('m-0', className)}>
      <div
        className="glow-balance ft-card relative overflow-hidden rounded-[24px] border border-border-strong/70 shadow-lifted"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
      >
        {/* App-style window header */}
        <div className="flex items-center justify-between gap-3 border-b border-border/80 bg-card/70 px-4 py-3 backdrop-blur-sm sm:px-5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="ft-live-dot shrink-0" aria-hidden="true" />
            <span className="truncate font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-foreground">
              fynd.money
            </span>
          </div>
          <span className="shrink-0 rounded-full border border-border/80 bg-surface px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
            Interactive
          </span>
        </div>

        {/* Web-app pill switcher */}
        <div className="px-4 pt-3.5 sm:px-5">
          <div
            role="tablist"
            aria-label="Product demo steps"
            className="grid grid-cols-3 gap-1 rounded-full border border-border/80 bg-surface/90 p-1"
          >
            {STEPS.map((item, index) => {
              const isSelected = index === step;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => selectStep(index)}
                  className={cn(
                    'relative min-h-[32px] whitespace-nowrap rounded-full px-2 py-1 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isSelected ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="hero-demo-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-full bg-card shadow-xs border border-border/70"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Main view */}
        <div className="relative px-4 pb-4 pt-4 sm:px-5 sm:pb-5">
          <div className="min-h-[246px]" aria-live="off">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={active.id}
                initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                <ActiveView />
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* Subtle progress bar */}
        <div className="border-t border-border/70 bg-surface/50 px-4 py-3 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <p className="flex min-w-0 items-start gap-2 text-[11.5px] leading-snug text-muted-foreground">
              <active.icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span>{active.caption}</span>
            </p>
            <span className="shrink-0 pt-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
              {step + 1}/{STEPS.length}
            </span>
          </div>
          {!reduceMotion && (
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-border/80" aria-hidden="true">
              <motion.div
                key={`${step}-${paused ? 'p' : 'r'}-${holdUntil}`}
                className="h-full rounded-full bg-primary"
                initial={{ width: '0%' }}
                animate={{ width: paused ? '35%' : '100%' }}
                transition={{
                  duration: paused ? 0.3 : Math.max(STEP_MS, holdUntil - Date.now()) / 1000,
                  ease: 'linear',
                }}
              />
            </div>
          )}
        </div>
      </div>

      <figcaption className="mt-3 flex items-start gap-2 text-[12px] leading-relaxed text-muted-foreground">
        <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
        <span>Use it free online, completely offline on your phone, or host your own copy.</span>
      </figcaption>
    </figure>
  );
}
