import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, ReceiptText, Scale, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Looping product demo for the landing hero: quick add, balanced journal,
 * updated balance. Three states at four seconds each, so the full loop runs
 * in twelve seconds. It pauses on hover or focus, and with reduced motion it
 * stays on the first state with manual step buttons instead of autoplaying.
 */

const STEP_MS = 4000;

const STEPS = [
  {
    id: 'quick-add',
    icon: ReceiptText,
    caption: 'Log an expense in seconds. Amount, category, account, done.',
  },
  {
    id: 'journal',
    icon: Scale,
    caption: 'Every entry posts both sides. Debits equal credits, always.',
  },
  {
    id: 'balance',
    icon: Wallet,
    caption: 'Balances and net worth update from the ledger, never typed twice.',
  },
] as const;

function QuickAddState() {
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <span className="ed-label text-[10px]">Quick add</span>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Expense</span>
      </div>
      <p className="text-3xl font-semibold tracking-tight text-foreground">
        ₹450<span className="text-base font-normal text-muted-foreground">.00</span>
      </p>
      <div className="grid grid-cols-2 gap-2 text-[12px]">
        <div className="rounded-[8px] border border-[hsl(var(--ed-rule))] px-3 py-2">
          <span className="block text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Category</span>
          Food &amp; Dining
        </div>
        <div className="rounded-[8px] border border-[hsl(var(--ed-rule))] px-3 py-2">
          <span className="block text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Paid from</span>
          Slice Savings
        </div>
      </div>
      <div className="flex items-center gap-2 rounded-[8px] bg-[hsl(var(--ed-accent-wash))] px-3 py-2 text-[12px] font-medium text-foreground">
        <Check className="h-3.5 w-3.5 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
        Dinner with friends, saved to your ledger
      </div>
    </div>
  );
}

function JournalState() {
  const lines = [
    { account: 'Food & Dining', side: 'Dr', amount: '₹450.00' },
    { account: 'Slice Savings', side: 'Cr', amount: '₹450.00' },
  ];
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <span className="ed-label text-[10px]">Journal</span>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Entry posted</span>
      </div>
      <div className="divide-y divide-[hsl(var(--ed-rule))] rounded-[8px] border border-[hsl(var(--ed-rule))]">
        {lines.map((line) => (
          <div key={line.account} className="flex items-center justify-between px-3 py-2.5 text-[13px]">
            <span className="text-foreground">{line.account}</span>
            <span className="flex items-center gap-3 font-mono text-[12px]">
              <span className="text-[hsl(var(--ed-accent))]">{line.side}</span>
              <span className="text-foreground">{line.amount}</span>
            </span>
          </div>
        ))}
        <div className="flex items-center justify-between bg-foreground/[0.03] px-3 py-2.5 text-[12px]">
          <span className="text-muted-foreground">Difference</span>
          <span className="font-mono font-medium text-foreground">₹0.00</span>
        </div>
      </div>
      <p className="text-[12px] leading-relaxed text-muted-foreground">
        One dinner, two sides, an entry that balances to zero.
      </p>
    </div>
  );
}

function BalanceState() {
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <span className="ed-label text-[10px]">Overview</span>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Updated</span>
      </div>
      <div>
        <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Slice Savings</p>
        <p className="mt-1 text-3xl font-semibold tracking-tight text-foreground">₹1,45,038.34</p>
        <p className="mt-1 text-[12px] text-muted-foreground">Down ₹450.00 today, from the entry you just posted.</p>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: 'Spent', value: '₹450' },
          { label: 'Budget left', value: '₹8,550' },
          { label: 'Net worth', value: 'Live' },
        ].map((item) => (
          <div key={item.label} className="rounded-[8px] border border-[hsl(var(--ed-rule))] px-2 py-2">
            <span className="block text-[10px] uppercase tracking-[0.12em] text-muted-foreground">{item.label}</span>
            <span className="mt-0.5 block text-[13px] font-medium text-foreground">{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const STATE_VIEWS = [QuickAddState, JournalState, BalanceState];

export function ProductDemo() {
  const reduceMotion = useReducedMotion();
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (reduceMotion || paused) return;
    const timer = window.setInterval(() => {
      setStep((current) => (current + 1) % STEPS.length);
    }, STEP_MS);
    return () => window.clearInterval(timer);
  }, [reduceMotion, paused]);

  const ActiveView = STATE_VIEWS[step];
  const active = STEPS[step];

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="relative min-h-[228px]" aria-live="off">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={active.id}
            initial={reduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <ActiveView />
          </motion.div>
        </AnimatePresence>
      </div>

      <p className="mt-4 flex items-start gap-2 text-[13px] leading-relaxed text-foreground">
        <active.icon className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
        {active.caption}
      </p>

      <div className="mt-4 flex items-center gap-2" role="tablist" aria-label="Product demo steps">
        {STEPS.map((item, index) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={index === step}
            aria-label={`Step ${index + 1}: ${item.caption}`}
            onClick={() => setStep(index)}
            className={cn(
              'h-1.5 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]',
              index === step ? 'w-8 bg-[hsl(var(--ed-accent))]' : 'w-3 bg-foreground/20 hover:bg-foreground/40',
            )}
          />
        ))}
        <span className="ml-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
          {step + 1} of {STEPS.length}
        </span>
      </div>
    </div>
  );
}
