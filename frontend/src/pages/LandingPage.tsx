import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PLAY_STORE_URL, RELEASES_URL, REPO_URL } from '@/lib/page-meta';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, BookOpen, Braces, Check, Download, Github, Phone, Shield, Smartphone, Terminal } from 'lucide-react';
import { EditorialShell } from '@/components/editorial/EditorialShell';
import { IosInstallGuideDialog, usePwaInstall } from '@/components/system/InstallAppPrompt';
import { CodeBlock } from '@/components/editorial/CodeBlock';
import { FloatingOrb } from '@/components/auth/LiquidAuthStage';
import { ProductDemo } from '@/components/editorial/ProductDemo';
import {
  BudgetSpecimen,
  Frame,
  GoalsSpecimen,
  IntegrityRow,
  InvestmentsSpecimen,
  McpSpecimen,
  NetWorthSpecimen,
  PhoneSpecimen,
  ReportsSpecimen,
  SplitsSpecimen,
} from '@/components/editorial/Specimens';
import { cn } from '@/lib/utils';

/* ── Content ──────────────────────────────────────────────────────────────── */

type ShowcaseId = 'overview' | 'budgets' | 'goals' | 'investments' | 'shared' | 'reports';

const SHOWCASE: {
  id: ShowcaseId;
  n: string;
  name: string;
  line: string;
  reads: string;
  figure: string;
  specimen: React.ReactNode;
  frame: { title: string; meta: string };
  caption: string;
}[] = [
  {
    id: 'overview',
    n: '01',
    name: 'Overview',
    line: 'See your net worth, monthly spending, and cash left in one calm glance.',
    reads: 'banks · cards · investments',
    figure: 'your real net worth over time',
    specimen: <NetWorthSpecimen />,
    frame: { title: 'Overview · net worth', meta: '12 months' },
    caption: 'Your history stays accurate automatically — fix an old entry and every chart updates with it.',
  },
  {
    id: 'budgets',
    n: '02',
    name: 'Budgets',
    line: 'Create multiple budget plans with groups, sub-lines, monthly limits, and safe-to-spend tracking.',
    reads: 'your plans · everyday spend',
    figure: 'spent vs limit, with today’s pace',
    specimen: <BudgetSpecimen />,
    frame: { title: 'Budgets · this month', meta: '3 lines' },
    caption: 'Organize top-level groups into sub-lines without double counting, switch between multiple plans, and spot unbudgeted accounts.',
  },
  {
    id: 'goals',
    n: '03',
    name: 'Goals',
    line: 'Save for a trip, emergency fund, or big purchase and see the real date you will reach it.',
    reads: 'target · savings account',
    figure: 'progress and projected finish date',
    specimen: <GoalsSpecimen />,
    frame: { title: 'Goals · in progress', meta: '3 goals' },
    caption: 'Every contribution connects straight to your real savings, so your goal and bank balance always match.',
  },
  {
    id: 'investments',
    n: '04',
    name: 'Investments',
    line: 'Track stocks, mutual funds, gold, and crypto with live prices, allocation, and true returns.',
    reads: 'holdings · live prices',
    figure: 'current value, mix and return',
    specimen: <InvestmentsSpecimen />,
    frame: { title: 'Investments · portfolio', meta: '4 holdings' },
    caption: 'Refresh market prices anytime and see both what you invested and how much you have actually gained.',
  },
  {
    id: 'shared',
    n: '05',
    name: 'Shared bills',
    line: 'Split trips, rent, and dinners with friends and settle up without spreadsheets or awkward math.',
    reads: 'groups · friends',
    figure: 'who owes whom, and what is settled',
    specimen: <SplitsSpecimen />,
    frame: { title: 'Shared · Goa trip', meta: '4 people' },
    caption: 'Record a trip once and settle up cleanly later — your personal balances stay in sync automatically.',
  },
  {
    id: 'reports',
    n: '06',
    name: 'Reports & tax',
    line: 'Understand where your money went each month with clean charts, summaries, and easy CSV or PDF exports.',
    reads: 'selected date range',
    figure: 'income, expenses, and savings',
    specimen: <ReportsSpecimen />,
    frame: { title: 'Reports · FY 2026–27', meta: 'CSV · PDF' },
    caption: 'Export clean summaries for tax season, your accountant, or your own records in one click.',
  },
];

const REMAINING: { name: string; group: string; line: string }[] = [
  {
    name: 'Income & Expenses',
    group: 'Overview',
    line: 'Compare what comes in against what goes out, and tap any category to see the exact entries.',
  },
  {
    name: 'Bank & Cash',
    group: 'Overview',
    line: 'Keep all your savings accounts, wallets, and cash balances in one place with easy transfers.',
  },
  {
    name: 'Insights',
    group: 'Overview',
    line: 'Spot savings rate, spending trends, unusual charges, and a quick monthly recap.',
  },
  {
    name: 'Transactions',
    group: 'Daily',
    line: 'Search, filter, tag, attach receipts, and edit entries quickly — individually or in bulk.',
  },
  {
    name: 'Reconcile',
    group: 'Daily',
    line: 'Compare your bank statement against your app entries so nothing goes missing.',
  },
  {
    name: 'Recurring bills',
    group: 'Daily',
    line: 'Track rent, EMIs, and subscriptions with due-date reminders and upcoming cash forecasts.',
  },
  {
    name: 'Automations',
    group: 'Smart',
    line: 'Set custom checks and smart reminders for budgets, goals, and routine entries.',
  },
  {
    name: 'Categories',
    group: 'Daily',
    line: 'Organize your accounts and spending categories the way you actually think about money.',
  },
  {
    name: 'Trash',
    group: 'Daily',
    line: 'Deleted entries stay safe here so you can restore mistakes anytime.',
  },
  {
    name: 'Debts & loans',
    group: 'Commitments',
    line: 'Track EMIs, credit cards, interest, and due dates so you always know what is left to pay.',
  },
  {
    name: 'Tax helper',
    group: 'Reports',
    line: 'Compare tax regimes, track deductions, and estimate what you owe for the year.',
  },
  {
    name: 'Import statements',
    group: 'Daily',
    line: 'Bring in CSV bank exports and preview everything before saving.',
  },
  {
    name: 'Alerts',
    group: 'Account',
    line: 'Get timely nudges when a budget gets close, a bill is due, or a friend adds a split.',
  },
  {
    name: 'AI Assistant',
    group: 'Smart',
    line: 'Type "Coffee ₹240" or snap a receipt photo — review the draft and approve in one tap.',
  },
];

const CURL = `curl https://your-host/api/health
# { "status": "ok", "service": "fynd-api" }

# sign in once; the response carries a short-lived access token
TOKEN=$(curl -s -X POST https://your-host/api/auth/login \\
  -H "Content-Type: application/json" \\
  -d @credentials.json | jq -r .token)

# every call after that
curl https://your-host/api/accounts -H "Authorization: Bearer $TOKEN"`;

/* the credential field is described under Authentication; no secret is pasted here
  -d '{ "email": "you@example.com", "password": "…" }'
# { "user": { … }, "token": "<access>", "refreshToken": "<refresh>" }`;

*/

/* ── Page ─────────────────────────────────────────────────────────────────── */

export function LandingPage() {
  return (
    <EditorialShell wide>
      <Hero />
      <>
        <Figures />
        <Doctrine />
        <Showcase />
        <Assistant />
        <Pocket />
        <Trust />
        <Developers />
        <Closing />
      </>
    </EditorialShell>
  );
}

function GooglePlayMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none">
      <path d="M3.6 2.3C3.2 2.7 3 3.3 3 4.1v15.8c0 .8.2 1.4.6 1.8l.1.1 8.8-8.8v-.2L3.7 2.2l-.1.1Z" fill="currentColor" opacity="0.92" />
      <path d="M15.4 15.8 12.5 12.9v-.2l2.9-2.9.1.1 3.5 2c1 .6 1 1.5 0 2.1l-3.5 2-.1-.2Z" fill="hsl(var(--ed-accent))" />
      <path d="M15.5 15.7 12.5 12.7 3.6 21.6c.3.4.9.4 1.6 0l10.3-5.9Z" fill="currentColor" opacity="0.7" />
      <path d="M15.5 8.3 5.2 2.4c-.7-.4-1.3-.3-1.6 0l8.9 8.9 3-3Z" fill="currentColor" opacity="0.82" />
    </svg>
  );
}

/* ── 1. Hero ──────────────────────────────────────────────────────────────── */

function Hero() {
  return (
    <section className="ed-arena relative overflow-hidden border-b border-[hsl(var(--ed-rule))]">
      <div className="ed-shell grid items-start gap-10 py-10 sm:py-14 md:py-20 lg:grid-cols-[1.02fr_0.98fr] lg:gap-16">
        <div className="ed-rise min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="ed-chip">
              <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--ed-signal))]" aria-hidden="true" />
              Free on web &amp; Android
            </span>
          </div>
          <h1 className="ed-display mt-4 text-foreground">
            Finally know <em>where your money goes.</em>
          </h1>
          <p className="ed-lede mt-5">
            Track every bank account, card, UPI spend, investment, and shared bill in one calm app. Snap a receipt,
            share from Google Pay, or type &ldquo;Coffee ₹240&rdquo; to record effortlessly.
          </p>

          <div className="mt-7 flex flex-wrap items-stretch gap-2.5 sm:items-center">
            <Link
              to="/login?mode=register"
              className="group inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-[10px] bg-primary-solid px-5 text-[14px] font-medium text-white shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] transition-colors hover:bg-primary-solid/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))] focus-visible:ring-offset-2 focus-visible:ring-offset-[hsl(var(--ed-paper))] sm:flex-initial sm:px-6 sm:text-[14.5px]"
            >
              Start for free
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
            <a
              href={PLAY_STORE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[10px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] px-4 text-[13.5px] font-medium text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.6)] hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
            >
              <GooglePlayMark className="h-4 w-4 shrink-0" />
              <span>Download app</span>
              <ArrowUpRight className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
            </a>
            <Link
              to="/guide"
              className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-[10px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] px-4 text-[13.5px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-foreground/[0.06]"
            >
              Read the guide &amp; FAQ
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <dl className="mt-8 grid max-w-md grid-cols-3 gap-3 border-t border-[hsl(var(--ed-rule))] pt-4 sm:gap-4">
            {[
              { term: 'Private', detail: 'No ads ever' },
              { term: 'Offline', detail: 'Works on phone' },
              { term: 'Smart AI', detail: 'Receipt scan' },
            ].map((item) => (
              <div key={item.term} className="min-w-0">
                <dt className="ed-label text-[10px]">{item.term}</dt>
                <dd className="mt-1 text-[12px] text-foreground sm:text-[12.5px]">{item.detail}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="relative min-w-0">
          <FloatingOrb
            size={150}
            variant="subtle"
            duration={7.8}
            className="pointer-events-none -right-12 -top-10 opacity-45"
          />
          <FloatingOrb
            size={62}
            variant="subtle"
            delay={0.7}
            duration={6.2}
            className="pointer-events-none -left-6 bottom-6 opacity-40"
          />
          <ProductDemo className="ed-rise relative z-10" />
        </div>
      </div>
    </section>
  );
}

/* ── 2. Figures strip ─────────────────────────────────────────────────────── */

function Figures() {
  const figures = [
    { value: '18', label: 'tools', note: 'budgets, goals, splits & more' },
    { value: '0', label: 'ads', note: 'private by design' },
    { value: '100%', label: 'offline', note: 'works without internet' },
    { value: '1', label: 'tap', note: 'to approve AI drafts' },
  ];
  return (
    <section className="border-y border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
      <div className="ed-shell grid grid-cols-2 divide-[hsl(var(--ed-rule))] sm:grid-cols-4 sm:divide-x">
        {figures.map((figure) => (
          <div key={figure.label} className="border-b border-[hsl(var(--ed-rule))] px-1 py-6 last:border-0 sm:border-0 sm:px-6">
            <p className="ed-serif text-[clamp(2rem,1.6rem+1vw,2.75rem)] leading-none text-foreground">
              {figure.value}
              <span className="ml-2 text-[13px] font-normal tracking-normal text-[hsl(var(--ed-accent))]">{figure.label}</span>
            </p>
            <p className="mt-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">{figure.note}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ── 3. Doctrine ──────────────────────────────────────────────────────────── */

function Doctrine() {
  const principles = [
    { n: '01', title: 'Nothing gets lost', body: 'Changed your mind or deleted an entry by mistake? You can always check history or restore it from Trash.' },
    { n: '02', title: 'Every rupee adds up', body: 'Transfers, card payments, and split bills update both sides automatically so your balances never drift.' },
    { n: '03', title: 'Private by default', body: 'No ads, no spam, and no selling your spending history to anyone.' },
  ];
  return (
    <section className="ed-shell grid gap-10 py-14 md:py-20 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-16">
      <figure className="m-0">
        <div className="relative overflow-hidden rounded-[14px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))]">
          <img
            src="/stock/ledger-pages.jpg"
            alt="The open pages of a neat notebook tracking daily expenses"
            width={1280}
            height={851}
            loading="lazy"
            decoding="async"
            className="aspect-[4/3] w-full object-cover [filter:grayscale(1)_contrast(1.1)_brightness(0.78)]"
          />
          <div className="pointer-events-none absolute inset-0 bg-primary opacity-35 mix-blend-color" />
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,hsl(var(--background)/0.15),transparent_35%,hsl(var(--background)/0.85))]" />
        </div>
        <figcaption className="mt-2.5 max-w-[46ch] text-[12px] leading-relaxed text-muted-foreground">
          Simple habits beat complicated spreadsheets.
        </figcaption>
      </figure>

      <div>
        <p className="ed-eyebrow">Why fynd.money</p>
        <h2 className="ed-h2 mt-3 text-foreground">Your numbers always match reality.</h2>
        <div className="ed-prose mt-5">
          <p>
            Most money apps guess your totals or count transfers twice. fynd.money tracks where every rupee came from
            and where it went, so your budgets, reports, and bank balances always tell the same story.
          </p>
          <p>
            Whether you check your phone every morning or review everything once a month, it just works without
            accounting jargon.
          </p>
        </div>

        <ol className="mt-8 divide-y divide-[hsl(var(--ed-rule))] border-t border-[hsl(var(--ed-rule))]">
          {principles.map((item) => (
            <li key={item.n} className="grid grid-cols-[2.2rem_1fr] gap-3 py-4">
              <span className="ed-num pt-0.5 text-[11px] text-[hsl(var(--ed-accent))]">{item.n}</span>
              <div>
                <h3 className="ed-h4 text-foreground">{item.title}</h3>
                <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{item.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ── 4. The showcase index ────────────────────────────────────────────────── */

function Showcase() {
  const [selected, setSelected] = useState<ShowcaseId>('overview');
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const { hash } = useLocation();
  const reduceMotion = useReducedMotion();
  const current = useMemo(() => SHOWCASE.find((item) => item.id === selected) ?? SHOWCASE[0], [selected]);
  const currentIndex = SHOWCASE.findIndex((item) => item.id === selected);

  useEffect(() => {
    const target = hash.replace('#', '');
    if (!SHOWCASE.some((item) => item.id === target)) return;
    setSelected(target as ShowcaseId);
    // Non-showcase hashes are handled by useHashScroll in EditorialShell;
    // showcase ids select the tab first, then scroll to the module index.
    requestAnimationFrame(() => {
      document.getElementById('modules')?.scrollIntoView({ block: 'start' });
    });
  }, [hash]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const last = SHOWCASE.length - 1;
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : event.key === 'ArrowDown' || event.key === 'ArrowRight'
              ? (currentIndex + 1) % SHOWCASE.length
              : (currentIndex - 1 + SHOWCASE.length) % SHOWCASE.length;
      setSelected(SHOWCASE[next].id);
      tabRefs.current[next]?.focus();
    },
    [currentIndex]
  );

  return (
    <section id="modules" className="scroll-mt-16 border-t border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
      <div className="ed-shell py-16 md:py-20">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="ed-eyebrow">Features · 01–06</p>
            <h2 className="ed-h2 mt-3 max-w-[24ch] text-foreground">Everything you need to stay on top of your money.</h2>
          </div>
          <p className="ed-prose max-w-[34ch] text-[13.5px]">
            Tap any feature to see how it looks inside the app.
          </p>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_1.15fr] lg:gap-14">
          <div role="tablist" aria-orientation="vertical" aria-label="Modules" className="border-t border-[hsl(var(--ed-rule-strong))]" onKeyDown={onKeyDown}>
            {SHOWCASE.map((item, index) => {
              const active = item.id === selected;
              return (
                <button
                  key={item.id}
                  ref={(node) => {
                    tabRefs.current[index] = node;
                  }}
                  role="tab"
                  id={`module-tab-${item.id}`}
                  aria-selected={active}
                  aria-controls={`module-panel-${item.id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setSelected(item.id)}
                  className={cn(
                    'relative block w-full border-b border-[hsl(var(--ed-rule))] px-3 py-4 text-left transition-colors',
                    'before:absolute before:inset-y-0 before:left-0 before:w-[2px] before:rounded-full before:transition-colors',
                    active
                      ? 'bg-foreground/[0.05] before:bg-[hsl(var(--ed-accent))]'
                      : 'before:bg-transparent hover:bg-foreground/[0.025]'
                  )}
                >
                  <span className="flex items-baseline gap-3">
                    <span className={cn('ed-num text-[11px]', active ? 'text-[hsl(var(--ed-accent))]' : 'text-muted-foreground/80')}>{item.n}</span>
                    <span className={cn('ed-serif text-[20px] leading-none', active ? 'text-foreground' : 'text-[hsl(var(--ed-ink-soft))]')}>
                      {item.name}
                    </span>
                    <ArrowRight
                      className={cn('ml-auto h-3.5 w-3.5 self-center transition-opacity', active ? 'opacity-60' : 'opacity-0')}
                      aria-hidden="true"
                    />
                  </span>
                  <span
                    className={cn(
                      'mt-1.5 block pl-[1.55rem] text-[13px] leading-relaxed transition-colors',
                      active ? 'text-[hsl(var(--ed-ink-soft))]' : 'text-muted-foreground'
                    )}
                  >
                    {item.line}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            role="tabpanel"
            id={`module-panel-${current.id}`}
            aria-labelledby={`module-tab-${current.id}`}
            tabIndex={0}
            className="min-w-0 focus-visible:outline-none"
          >
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <p className="ed-label text-[10px]">Reads</p>
              <p className="font-mono text-[11px] text-foreground">{current.reads}</p>
            </div>
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-t border-[hsl(var(--ed-rule))] pt-3">
              <p className="ed-label text-[10px]">Answers</p>
              <p className="font-mono text-[11px] text-foreground">{current.figure}</p>
            </div>
            <AnimatePresence mode="wait">
              <motion.div
                key={current.id}
                initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                <Frame title={current.frame.title} meta={current.frame.meta} caption={current.caption}>
                  {current.specimen}
                </Frame>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        <div className="mt-16">
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-t border-[hsl(var(--ed-rule-strong))] pt-4">
            <h3 className="ed-serif text-[24px] leading-tight text-foreground">And plenty more inside</h3>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">{REMAINING.length} extra tools</p>
          </div>
          <dl className="mt-6 grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {REMAINING.map((item) => (
              <div key={item.name} className="border-t border-[hsl(var(--ed-rule))] pt-3">
                <dt className="flex items-baseline justify-between gap-2 text-[14px] font-medium text-foreground">
                  {item.name}
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-muted-foreground">{item.group}</span>
                </dt>
                <dd className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">{item.line}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

/* ── 5. The assistant ─────────────────────────────────────────────────────── */

function Assistant() {
  return (
    <section id="ai-mcp" className="scroll-mt-16">
      <div className="ed-shell py-16 md:py-20">
        <div className="grid gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16">
          <div>
            <p className="ed-eyebrow">AI Assistant</p>
            <h2 className="ed-h2 mt-3 max-w-[22ch] text-foreground">Snap a receipt. Let AI draft the entry.</h2>
            <div className="ed-prose mt-5">
              <p>
                Hate typing expenses manually? Share a payment screenshot, snap a bill photo, or just chat &mdash;
                &ldquo;Lunch ₹320 on card.&rdquo; fynd.money AI reads the details and creates a ready-to-approve draft.
              </p>
              <p>
                Nothing is saved permanently until you say so. Use Gemini, OpenRouter, Claude, OpenAI, or any custom AI
                provider with your own key.
              </p>
            </div>
            <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
              {[
                { icon: Shield, label: 'Drafts wait for your tap' },
                { icon: BookOpen, label: 'Reads bills & screenshots' },
                { icon: Check, label: 'Bring your own AI key' },
                { icon: Terminal, label: 'Works with Claude & Cursor' },
              ].map((item) => (
                <li key={item.label} className="flex items-center gap-2 border-t border-[hsl(var(--ed-rule))] pt-2 text-[13px] text-foreground">
                  <item.icon className="h-3.5 w-3.5 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                  {item.label}
                </li>
              ))}
            </ul>
            <Link to="/login?mode=register" className="mt-6 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-foreground underline decoration-[hsl(var(--ed-accent))] decoration-1 underline-offset-4 hover:text-[hsl(var(--ed-accent))]">
              Try fynd.money AI free <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="min-w-0">
            <Frame tone="ink" title="fynd.money AI · receipt & chat" meta="draft mode">
              <McpSpecimen />
            </Frame>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── 8. The phone ─────────────────────────────────────────────────────────── */

function Pocket() {
  const pwaInstall = usePwaInstall();
  return (
    <section id="mobile" className="scroll-mt-16 border-y border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
      <div className="ed-shell grid gap-12 py-16 md:py-20 lg:grid-cols-[0.8fr_1.2fr] lg:items-center lg:gap-16">
        <PhoneSpecimen />
        <div>
          <p className="ed-eyebrow">Mobile app · Android &amp; web</p>
          <h2 className="ed-h2 mt-3 max-w-[22ch] text-foreground">Your finances in your pocket, even offline.</h2>
          <div className="ed-prose mt-5">
            <p>
              Log expenses on the train, share a receipt straight from WhatsApp or Gallery, and stay in sync automatically
              whenever you are back online. No internet required.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <a
              href={PLAY_STORE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[48px] items-center gap-3 rounded-[10px] bg-primary-solid px-4 py-2 text-white shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] transition-colors hover:bg-primary-solid/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))] focus-visible:ring-offset-2 focus-visible:ring-offset-[hsl(var(--ed-paper-raised))]"
            >
              <GooglePlayMark className="h-5 w-5 shrink-0 text-white" />
              <span className="flex flex-col text-left leading-tight">
                <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-white/80">Get it on</span>
                <span className="text-[14px] font-semibold">Google Play</span>
              </span>
              <ArrowUpRight className="ml-0.5 h-3.5 w-3.5 opacity-80" aria-hidden="true" />
            </a>

            <a
              href={RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[48px] items-center gap-2.5 rounded-[10px] border border-[hsl(var(--ed-rule-strong))] bg-card px-4 text-[13.5px] font-medium text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
            >
              <Download className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
              <span>Direct Android APK</span>
              <ArrowUpRight className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
            </a>

            {!pwaInstall.standalone ? (
              <button
                type="button"
                onClick={() => void pwaInstall.triggerInstall()}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-[10px] border border-[hsl(var(--ed-rule-strong))] bg-card px-4 text-[13.5px] font-medium text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-surface"
              >
                <Smartphone className="h-4 w-4 text-[hsl(var(--ed-accent))]" />
                {pwaInstall.isIos ? 'Install on iPhone / iPad' : 'Install web app'}
              </button>
            ) : null}
          </div>
          <p className="mt-2.5 text-[12px] text-muted-foreground">
            Google Play carries the Play-verified release (<code className="ed-code-inline text-[11px]">money.fynd.app</code>). GitHub Releases also hosts APKs with optional notification capture.
          </p>
          <IosInstallGuideDialog open={pwaInstall.guideOpen} onOpenChange={pwaInstall.setGuideOpen} platform={pwaInstall.platform} />
          <ul className="mt-7 divide-y divide-[hsl(var(--ed-rule))] border-t border-[hsl(var(--ed-rule))]">
            {[
              { icon: Phone, title: 'Works completely offline', body: 'Use it locally on your phone with no account required, or sign in to sync across devices.' },
              { icon: Shield, title: 'Protected with fingerprint or Face ID', body: 'Lock the app automatically and keep your financial data encrypted on your device.' },
              { icon: BookOpen, title: 'Share receipts straight in', body: 'Share any bill or payment screenshot directly to fynd.money and let AI draft the entry in the background.' },
              { icon: Check, title: 'Choose where receipts are stored', body: 'Use built-in storage, connect your Google Drive, or back up receipts to Telegram.' },
            ].map((item) => (
              <li key={item.title} className="grid grid-cols-[1.6rem_1fr] gap-3 py-3.5">
                <item.icon className="mt-0.5 h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <div>
                  <p className="text-[13.5px] font-medium text-foreground">{item.title}</p>
                  <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{item.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ── 9. Developers ────────────────────────────────────────────────────────── */

function Developers() {
  return (
    <section id="developers" className="ed-shell scroll-mt-16 py-16 md:py-20">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="ed-eyebrow">For developers &amp; self-hosters</p>
          <h2 className="ed-h2 mt-3 max-w-[26ch] text-foreground">Power under the hood when you want it.</h2>
          <p className="ed-prose mt-2 text-[14px]">
            Most users never need this &mdash; but if you love automating, self-hosting, or connecting tools like Claude and Cursor, everything is open and documented.
          </p>
        </div>
      </div>

      <div className="mt-9 grid gap-6 lg:grid-cols-2">
        <div className="ed-plate flex min-w-0 flex-col p-6">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
            <p className="ed-label text-[10px]">Reference · REST</p>
          </div>
          <h3 className="ed-h3 mt-3 text-foreground">API documentation</h3>
          <p className="ed-prose mt-2 text-[13.5px]">
            Every resource the dashboard uses, with real payloads: authentication and refresh, accounts, transactions and
            their journal lines, budgets and plans, goals and contributions, investments, splits, loans, tax, reports,
            imports and the MCP control plane.
          </p>
          <CodeBlock code={CURL} label="quickstart" className="mt-4" dense />
          <Link
            to="/api-docs"
            className="mt-auto inline-flex items-center gap-1.5 pt-5 text-[13.5px] font-medium text-foreground underline decoration-[hsl(var(--ed-accent))] decoration-1 underline-offset-4 hover:text-[hsl(var(--ed-accent))]"
          >
            Open the API reference <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="ed-plate flex min-w-0 flex-col p-6">
          <div className="flex items-center gap-2">
            <Braces className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
            <p className="ed-label text-[10px]">Manual · finScript</p>
          </div>
          <h3 className="ed-h3 mt-3 text-foreground">finScript documentation</h3>
          <p className="ed-prose mt-2 text-[13.5px]">
            The language, end to end: values, statements and loops, the seven data modules with every attribute, the
            functions and actions, worked recipes, the error messages you will meet, and a sandbox that runs against
            your own ledger without writing anything.
          </p>
          <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1.5">
            {['Syntax', 'Data modules', 'Function reference', 'Recipes', 'Error messages', 'Live sandbox'].map((item) => (
              <li key={item} className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                <span className="h-1 w-1 rounded-full bg-[hsl(var(--ed-rule-strong))]" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
          <Link
            to="/finscript"
            className="mt-auto inline-flex items-center gap-1.5 pt-5 text-[13.5px] font-medium text-foreground underline decoration-[hsl(var(--ed-accent))] decoration-1 underline-offset-4 hover:text-[hsl(var(--ed-accent))]"
          >
            Open the manual <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}

/* ── 10. Trust ────────────────────────────────────────────────────────────── */

function Trust() {
  return (
    <section id="trust" className="scroll-mt-16 border-y border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
      <div className="ed-shell py-16 md:py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="ed-eyebrow">Privacy</p>
            <h2 className="ed-h2 mt-3 max-w-[24ch] text-foreground">Your financial data belongs only to you.</h2>
          </div>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] px-4 text-[13px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-foreground/[0.06]"
          >
            <Github className="h-4 w-4" aria-hidden="true" /> View source code
          </a>
        </div>

        <div className="mt-8">
          <IntegrityRow />
        </div>

        <dl className="mt-8 grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { term: 'Zero ads or trackers', detail: 'We never show ads, share data, or track your spending for marketing.' },
            { term: 'Encrypted sign-in', detail: 'Your password and sessions are encrypted and protected at every step.' },
            { term: 'Export anytime', detail: 'Download all your transactions and reports in CSV or JSON whenever you want.' },
            { term: 'You control AI access', detail: 'Draft-first approvals, revocable keys, and full activity history.' },
          ].map((item) => (
            <div key={item.term} className="border-t border-[hsl(var(--ed-rule))] pt-3">
              <dt className="text-[13px] font-medium text-foreground">{item.term}</dt>
              <dd className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{item.detail}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/* ── 11. Closing ──────────────────────────────────────────────────────────── */

function Closing() {
  return (
    <section className="ed-shell py-16 md:py-24">
      <div className="grid gap-8 border-t border-[hsl(var(--ed-rule-strong))] pt-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-end">
        <div>
          <p className="ed-eyebrow">Get started</p>
          <h2 className="ed-display mt-3 max-w-[16ch] text-[clamp(2rem,1.4rem+2.4vw,3.4rem)] text-foreground">
            Start with <em>one entry.</em>
          </h2>
          <p className="ed-lede mt-4 text-[15px]">
            Take control of your money in under a minute. Add your accounts, log your first expense, and watch everything organize itself.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row lg:justify-end">
          <Link
            to="/login?mode=register"
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[10px] bg-primary-solid px-6 text-[14px] font-medium text-white shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] transition-colors hover:bg-primary-solid/90"
          >
            Create free account <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            to="/login"
            className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-[10px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] px-6 text-[14px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-foreground/[0.06]"
          >
            Sign in <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
