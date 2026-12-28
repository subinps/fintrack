import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PLAY_STORE_URL, RELEASES_URL, REPO_URL } from '@/lib/page-meta';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Bot,
  Braces,
  Camera,
  Check,
  Download,
  FileSpreadsheet,
  Github,
  Phone,
  Share2,
  Shield,
  Smartphone,
  Sparkles,
  Terminal,
} from 'lucide-react';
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
  specimen: ReactNode;
  frame: { title: string; meta: string };
  caption: string;
}[] = [
  {
    id: 'overview',
    n: '01',
    name: 'Overview',
    line: 'See your net worth, monthly spending, and safe-to-spend cash in one calm glance.',
    reads: 'banks · cards · investments',
    figure: 'your real net worth over time',
    specimen: <NetWorthSpecimen />,
    frame: { title: 'Overview · net worth', meta: '12 months' },
    caption: 'Your history stays accurate automatically: edit any entry and every chart updates with it.',
  },
  {
    id: 'budgets',
    n: '02',
    name: 'Budgets & envelopes',
    line: 'Split 100% of income into nested plans with sub-lines, or set rollover Category Envelopes.',
    reads: 'income plans · rollover envelopes',
    figure: 'spent vs limit, with today’s pace',
    specimen: <BudgetSpecimen />,
    frame: { title: 'Budgets · this month', meta: '3 lines' },
    caption: 'Track categories dynamically or multiple ledgers together without double counting.',
  },
  {
    id: 'goals',
    n: '03',
    name: 'Goals',
    line: 'Save for a trip, emergency fund, or big purchase and see the real date you will reach it.',
    reads: 'target · linked savings account',
    figure: 'progress and projected finish date',
    specimen: <GoalsSpecimen />,
    frame: { title: 'Goals · in progress', meta: '3 goals' },
    caption: 'Link any goal to a real savings account so progress and bank balance always match.',
  },
  {
    id: 'investments',
    n: '04',
    name: 'Investments',
    line: 'Track stocks, mutual funds, gold, and crypto with daily quotes, allocation, and FIFO gains.',
    reads: 'holdings · average buy price',
    figure: 'current value, mix and return',
    specimen: <InvestmentsSpecimen />,
    frame: { title: 'Investments · portfolio', meta: '4 holdings' },
    caption: 'Buying shares transfers cash into an asset instead of inflating monthly spending.',
  },
  {
    id: 'shared',
    n: '05',
    name: 'Shared bills',
    line: 'Split trips, rent, joint assets, or loans with friends and simplify chains via Cross-Net.',
    reads: 'groups · friends · receipts',
    figure: 'who owes whom, and what is settled',
    specimen: <SplitsSpecimen />,
    frame: { title: 'Shared · Goa trip', meta: '4 people' },
    caption: 'Post only your own share to your ledger, attach receipts, and settle up in minimum transfers.',
  },
  {
    id: 'reports',
    n: '06',
    name: 'Reports & tax',
    line: 'Inspect P&L, Balance Sheet, Cash Flow, and Trial Balance with Excel or CSV exports.',
    reads: 'selected date range',
    figure: 'income, expenses, and savings',
    specimen: <ReportsSpecimen />,
    frame: { title: 'Reports · FY 2026–27', meta: 'CSV · Excel' },
    caption: 'Compare Old vs New Indian tax regimes and export clean CSV or Excel (.xlsx) workbooks in one click.',
  },
];

const REMAINING: { name: string; group: string; line: string }[] = [
  {
    name: 'Income & Expenses',
    group: 'Overview',
    line: 'Compare inflows against outflows month by month and tap any category to inspect its entries.',
  },
  {
    name: 'Bank & Cash',
    group: 'Overview',
    line: 'Keep all your savings accounts, wallets, and cash balances in one place with easy transfers.',
  },
  {
    name: 'Insights',
    group: 'Overview',
    line: 'Spot savings rate, liquid cash runway, category movers, and a live monthly digest.',
  },
  {
    name: 'Transactions',
    group: 'Daily',
    line: 'Search, filter, tag, attach receipts, split across categories, and review change history.',
  },
  {
    name: 'Reconcile',
    group: 'Daily',
    line: 'Match bank statement lines against your books so missing charges or duplicates never slip past.',
  },
  {
    name: 'Recurring bills',
    group: 'Daily',
    line: 'Schedule rent, EMIs, subscriptions, and salary with due-date reminders and 30-day forecasts.',
  },
  {
    name: 'finScript automations',
    group: 'Smart',
    line: 'Run sandboxed cron, event, or webhook scripts with Rehearse dry-run before touching your ledger.',
  },
  {
    name: 'Categories',
    group: 'Daily',
    line: 'Group ledgers into Asset, Liability, Income, Expense, and Equity headings your reports read.',
  },
  {
    name: 'Trash & restore',
    group: 'Daily',
    line: 'Voided entries stay recoverable in Trash with 1-tap restore so mistakes are never permanent.',
  },
  {
    name: 'Debts & loans',
    group: 'Commitments',
    line: 'Track credit cards and amortising loans with principal vs interest splits and prepayment estimates.',
  },
  {
    name: 'Tax helper',
    group: 'Reports',
    line: 'Compare Old vs New regimes, track 80C/80D/HRA tags, and review FIFO capital gains.',
  },
  {
    name: 'Statement import',
    group: 'Daily',
    line: 'Bring in CSV, XLSX, or OFX bank exports with duplicate detection, preview, and learned rules.',
  },
  {
    name: 'Receipt storage',
    group: 'Account',
    line: 'Keep bills in built-in storage, connect your own Google Drive folder, or archive to private Telegram.',
  },
  {
    name: 'AI Assistant',
    group: 'Smart',
    line: 'Type "Coffee ₹240" or share a bill screenshot; review the draft and approve in one tap.',
  },
];

const CURL = `curl https://your-host/api/health
# { "status": "ok", "service": "fynd-api" }

# sign in once; the response carries short-lived access + refresh tokens
TOKEN=$(curl -s -X POST https://your-host/api/auth/login \\
  -H "Content-Type: application/json" \\
  -d @credentials.json | jq -r .accessToken)

# every call after that
curl https://your-host/api/accounts -H "Authorization: Bearer $TOKEN"`;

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

function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  if (reduceMotion) return <div className={className}>{children}</div>;
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={{ duration: 0.48, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/* ── Page ─────────────────────────────────────────────────────────────────── */

export function LandingPage() {
  return (
    <EditorialShell wide>
      <Hero />
      <Figures />
      <CaptureHooks />
      <Doctrine />
      <Showcase />
      <Assistant />
      <Pocket />
      <Trust />
      <Developers />
      <Pricing />
      <Closing />
    </EditorialShell>
  );
}

/* ── 1. Hero ──────────────────────────────────────────────────────────────── */

function Hero() {
  const reduceMotion = useReducedMotion();
  const enter = (delay: number) =>
    reduceMotion
      ? {}
      : {
          initial: { opacity: 0, y: 16 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.5, delay, ease: [0.22, 1, 0.36, 1] as const },
        };

  return (
    <section className="ed-arena relative overflow-hidden border-b border-[hsl(var(--ed-rule))]">
      <div className="ed-shell grid items-start gap-10 py-10 sm:py-14 md:py-20 lg:grid-cols-[1.02fr_0.98fr] lg:gap-16">
        <div className="min-w-0">
          <motion.div {...enter(0)} className="flex flex-wrap items-center gap-2">
            <span className="ed-chip">
              <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--ed-signal))]" aria-hidden="true" />
              Local Free · Cloud ₹89/mo after 1-month trial
            </span>
            <span className="ed-chip text-[10.5px]">Double-entry personal ledger</span>
          </motion.div>

          <motion.h1 {...enter(0.06)} className="ed-display mt-4 text-foreground">
            Finally know <em>where your money goes.</em>
          </motion.h1>

          <motion.p {...enter(0.12)} className="ed-lede mt-5">
            Track every bank account, credit card, investment, and shared bill with zero double counting. Share UPI screenshots from your phone, scan receipts with AI, or connect 24x7 agents via MCP.
          </motion.p>

          <motion.div {...enter(0.18)} className="mt-7 flex flex-wrap items-stretch gap-2.5 sm:items-center">
            <Link
              to="/login?mode=register"
              className="group inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-[10px] bg-primary-solid px-5 text-[14px] font-medium text-white shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] transition-all hover:bg-primary-solid/90 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))] focus-visible:ring-offset-2 focus-visible:ring-offset-[hsl(var(--ed-paper))] sm:flex-initial sm:px-6 sm:text-[14.5px]"
            >
              Start 1-month free trial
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
          </motion.div>

          <motion.dl {...enter(0.24)} className="mt-8 grid max-w-lg grid-cols-3 gap-3 border-t border-[hsl(var(--ed-rule))] pt-4 sm:gap-4">
            {[
              { term: 'Private', detail: 'Zero ads or tracking' },
              { term: 'Local Mode', detail: 'Optional phone vault' },
              { term: 'Effortless', detail: 'Share-to, AI & MCP' },
            ].map((item) => (
              <div key={item.term} className="min-w-0">
                <dt className="ed-label text-[10px]">{item.term}</dt>
                <dd className="mt-1 text-[12px] text-foreground sm:text-[12.5px]">{item.detail}</dd>
              </div>
            ))}
          </motion.dl>
        </div>

        <motion.div
          initial={reduceMotion ? false : { opacity: 0, y: 20, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.55, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
          className="relative min-w-0"
        >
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
          <ProductDemo className="relative z-10" />
        </motion.div>
      </div>
    </section>
  );
}

/* ── 2. Figures strip ─────────────────────────────────────────────────────── */

function Figures() {
  const figures = [
    { value: '2×', label: 'double-entry', note: 'investments & card bills stay true' },
    { value: '0', label: 'ads', note: 'private by design, self-hostable' },
    { value: '165', label: 'MCP tools', note: 'Claude, ChatGPT, Muse & Cursor' },
    { value: '1', label: 'tap', note: 'to approve Share-to & AI drafts' },
  ];
  return (
    <section className="border-y border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
      <div className="ed-shell grid grid-cols-2 divide-[hsl(var(--ed-rule))] sm:grid-cols-4 sm:divide-x">
        {figures.map((figure, idx) => (
          <Reveal
            key={figure.label}
            delay={idx * 0.05}
            className="border-b border-[hsl(var(--ed-rule))] px-2 py-6 last:border-0 sm:border-0 sm:px-6"
          >
            <p className="ed-serif text-[clamp(2rem,1.6rem+1vw,2.75rem)] leading-none text-foreground">
              {figure.value}
              <span className="ml-2 text-[13px] font-normal tracking-normal text-[hsl(var(--ed-accent))]">{figure.label}</span>
            </p>
            <p className="mt-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">{figure.note}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ── 3. Effortless Capture Hooks ──────────────────────────────────────────── */

function CaptureHooks() {
  const channels = [
    {
      icon: Share2,
      tag: 'Android share sheet',
      title: 'Share from any payment app',
      body: 'Paid on GPay, PhonePe, or Paytm? Tap Share -> fynd.money and it silently drafts the transaction in the background with live progress status.',
      href: '/guide#mobile',
      linkText: 'How Share-to works',
    },
    {
      icon: Camera,
      tag: 'Built-in BYOK AI',
      title: 'Snap a receipt or chat',
      body: 'Drop a bill photo or type "Lunch ₹320". Bring your own Gemini, OpenRouter, NVIDIA NIM, OpenAI, Claude, or Ollama key synced encrypted across devices.',
      href: '/guide#ai-assistant',
      linkText: 'AI assistant setup',
    },
    {
      icon: Bot,
      tag: 'Muse AI · ChatGPT · Claude',
      title: 'Connect 24x7 agents over MCP',
      body: 'Send your connector config to Muse AI, Claude, or ChatGPT. Let your agent check transaction emails or answer spending questions safely in Draft mode.',
      href: '/guide#mcp',
      linkText: 'MCP connector guide',
    },
    {
      icon: FileSpreadsheet,
      tag: 'Statements & rules',
      title: 'Import statements in bulk',
      body: 'Upload CSV, XLSX, or OFX bank exports with duplicate detection and learned auto-categorisation rules, or schedule recurring EMIs and rent.',
      href: '/guide#imports',
      linkText: 'Statement imports',
    },
  ];

  return (
    <section className="border-b border-[hsl(var(--ed-rule))]">
      <div className="ed-shell py-14 md:py-18">
        <Reveal>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="ed-eyebrow">Built to stick</p>
              <h2 className="ed-h2 mt-2 max-w-[28ch] text-foreground">
                Stop quitting expense trackers after week one.
              </h2>
            </div>
            <p className="ed-prose max-w-[38ch] text-[13.5px]">
              Most apps force you to type every coffee by hand. Record in seconds from whichever app you already have open.
            </p>
          </div>
        </Reveal>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {channels.map((item, idx) => (
            <Reveal key={item.title} delay={idx * 0.06}>
              <div className="group flex h-full flex-col justify-between rounded-[14px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[hsl(var(--ed-accent)/0.5)]">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] bg-[hsl(var(--ed-accent-wash))] text-[hsl(var(--ed-accent))]">
                      <item.icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-muted-foreground">
                      {item.tag}
                    </span>
                  </div>
                  <h3 className="mt-4 text-[15px] font-semibold text-foreground">{item.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{item.body}</p>
                </div>
                <Link
                  to={item.href}
                  className="mt-4 inline-flex items-center gap-1 text-[12.5px] font-medium text-[hsl(var(--ed-accent))] hover:underline"
                >
                  {item.linkText}
                  <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </Link>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ── 4. Doctrine (Double-Entry Hook) ──────────────────────────────────────── */

function Doctrine() {
  const principles = [
    { n: '01', title: 'Investments are not expenses', body: 'Move ₹10,000 from Bank to Mutual Funds and your net worth stays honest instead of showing fake monthly spending.' },
    { n: '02', title: 'Every rupee adds up', body: 'Transfers, credit card bill payments, and split settlements update both sides automatically so balances never drift.' },
    { n: '03', title: 'Mistakes stay recoverable', body: 'Deleted entries go to Trash with 1-tap restore, AI suggestions wait in Drafts, and every edit keeps audit history.' },
  ];
  return (
    <section className="ed-shell grid gap-10 py-14 md:py-20 lg:grid-cols-[0.95fr_1.05fr] lg:items-center lg:gap-16">
      <Reveal>
        <div className="space-y-4">
          <div className="rounded-[14px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] p-5">
            <div className="flex items-center justify-between border-b border-[hsl(var(--ed-rule))] pb-3">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                Real-life test · Mutual fund SIP
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[hsl(var(--income))]">
                <Sparkles className="h-3 w-3" aria-hidden="true" /> Double-entry check
              </span>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-[10px] border border-[hsl(var(--expense)/0.35)] bg-[hsl(var(--expense)/0.05)] p-3.5">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[hsl(var(--expense))]">Regular expense apps</p>
                <p className="mt-1.5 text-[13px] font-semibold text-foreground">Buy ₹10,000 index fund</p>
                <p className="mt-2 font-mono text-[12px] text-[hsl(var(--expense))]">Monthly spend: +₹10,000 (wrong)</p>
              </div>
              <div className="rounded-[10px] border border-[hsl(var(--income)/0.4)] bg-[hsl(var(--income)/0.06)] p-3.5">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[hsl(var(--income))]">fynd.money</p>
                <p className="mt-1.5 text-[13px] font-semibold text-foreground">Bank −₹10k · Fund +₹10k</p>
                <p className="mt-2 font-mono text-[12px] text-[hsl(var(--income))]">Monthly spend: ₹0 (transfer)</p>
              </div>
            </div>
          </div>

          <figure className="m-0">
            <div className="relative overflow-hidden rounded-[14px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))]">
              <img
                src="/stock/ledger-pages.jpg"
                alt="The open pages of a neat notebook tracking daily expenses"
                width={1280}
                height={851}
                loading="lazy"
                decoding="async"
                className="aspect-[16/9] w-full object-cover [filter:grayscale(1)_contrast(1.1)_brightness(0.78)]"
              />
              <div className="pointer-events-none absolute inset-0 bg-primary opacity-35 mix-blend-color" />
              <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,hsl(var(--background)/0.15),transparent_35%,hsl(var(--background)/0.85))]" />
            </div>
            <figcaption className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
              Proper double-entry bookkeeping underneath, simple everyday forms on top.
            </figcaption>
          </figure>
        </div>
      </Reveal>

      <Reveal delay={0.08}>
        <div>
          <p className="ed-eyebrow">Why fynd.money</p>
          <h2 className="ed-h2 mt-3 text-foreground">Your numbers always match reality.</h2>
          <div className="ed-prose mt-5">
            <p>
              Most trackers keep a flat list of expenses, so moving money to savings, buying mutual funds, or paying off a credit card makes your spending look completely wrong.
            </p>
            <p>
              fynd.money records every entry on both sides behind the scenes, without making you learn accounting jargon.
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
      </Reveal>
    </section>
  );
}

/* ── 5. The showcase index ────────────────────────────────────────────────── */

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
    [currentIndex],
  );

  return (
    <section id="modules" className="scroll-mt-16 border-t border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
      <div className="ed-shell py-16 md:py-20">
        <Reveal>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="ed-eyebrow">Features · 01–06</p>
              <h2 className="ed-h2 mt-3 max-w-[24ch] text-foreground">Everything you need to stay on top of your money.</h2>
            </div>
            <p className="ed-prose max-w-[34ch] text-[13.5px]">
              Select any module to preview how it works inside the app.
            </p>
          </div>
        </Reveal>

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
                    active ? 'bg-foreground/[0.05]' : 'hover:bg-foreground/[0.025]',
                  )}
                >
                  {active ? (
                    <motion.span
                      layoutId="showcase-active-bar"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-y-0 left-0 w-[2.5px] rounded-full bg-[hsl(var(--ed-accent))]"
                      aria-hidden="true"
                    />
                  ) : null}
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
                      active ? 'text-[hsl(var(--ed-ink-soft))]' : 'text-muted-foreground',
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

        <Reveal className="mt-16">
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
        </Reveal>
      </div>
    </section>
  );
}

/* ── 6. The assistant & MCP ───────────────────────────────────────────────── */

function Assistant() {
  return (
    <section id="ai-mcp" className="scroll-mt-16">
      <div className="ed-shell py-16 md:py-20">
        <div className="grid gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16">
          <Reveal>
            <div>
              <p className="ed-eyebrow">AI Assistant &amp; MCP</p>
              <h2 className="ed-h2 mt-3 max-w-[22ch] text-foreground">Snap a receipt. Let AI draft the entry.</h2>
              <div className="ed-prose mt-5">
                <p>
                  Share a payment screenshot, upload a bill photo, or chat (&ldquo;Lunch ₹320 on card&rdquo;). fynd.money AI extracts every split and presents a ready-to-approve draft.
                </p>
                <p>
                  Bring your own Gemini, OpenRouter, NVIDIA NIM, OpenAI, Claude, or local Ollama key (synced encrypted across devices), or connect external tools via 165 MCP tools with ~90% token savings in Compact mode.
                </p>
              </div>
              <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
                {[
                  { icon: Shield, label: 'Draft mode waits for your tap' },
                  { icon: BookOpen, label: 'Scans receipts & screenshots' },
                  { icon: Check, label: 'Encrypted cross-device key sync' },
                  { icon: Terminal, label: 'Muse AI, ChatGPT, Claude & Cursor' },
                ].map((item) => (
                  <li key={item.label} className="flex items-center gap-2 border-t border-[hsl(var(--ed-rule))] pt-2 text-[13px] text-foreground">
                    <item.icon className="h-3.5 w-3.5 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                    {item.label}
                  </li>
                ))}
              </ul>
              <div className="mt-6 flex flex-wrap gap-4">
                <Link
                  to="/login?mode=register"
                  className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-foreground underline decoration-[hsl(var(--ed-accent))] decoration-1 underline-offset-4 hover:text-[hsl(var(--ed-accent))]"
                >
                  Try fynd.money AI free <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <Link
                  to="/guide#mcp"
                  className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-muted-foreground hover:text-foreground"
                >
                  MCP connector guide <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </Reveal>

          <Reveal delay={0.08} className="min-w-0">
            <Frame tone="ink" title="fynd.money AI · receipt & MCP" meta="draft mode">
              <McpSpecimen />
            </Frame>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ── 7. The phone ─────────────────────────────────────────────────────────── */

function Pocket() {
  const pwaInstall = usePwaInstall();
  return (
    <section id="mobile" className="scroll-mt-16 border-y border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
      <div className="ed-shell grid gap-12 py-16 md:py-20 lg:grid-cols-[0.8fr_1.2fr] lg:items-center lg:gap-16">
        <Reveal>
          <PhoneSpecimen />
        </Reveal>
        <Reveal delay={0.08}>
          <div>
            <p className="ed-eyebrow">Mobile app · Android &amp; web</p>
            <h2 className="ed-h2 mt-3 max-w-[24ch] text-foreground">Your finances in your pocket, synced or on-device.</h2>
            <div className="ed-prose mt-5">
              <p>
                Share receipts straight from UPI apps or Gallery, unlock with fingerprint or Face ID, or choose optional Local Mode to store everything encrypted on your phone with no server account required.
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
              Google Play distributes the Play-verified release (<code className="ed-code-inline text-[11px]">money.fynd.app</code>). GitHub Releases also publishes APKs with optional notification capture.
            </p>
            <IosInstallGuideDialog open={pwaInstall.guideOpen} onOpenChange={pwaInstall.setGuideOpen} platform={pwaInstall.platform} />
            <ul className="mt-7 divide-y divide-[hsl(var(--ed-rule))] border-t border-[hsl(var(--ed-rule))]">
              {[
                { icon: Phone, title: 'Optional Local Mode on mobile', body: 'Run an encrypted SQLCipher vault on your phone with zero account required, or sign in to sync across web and devices.' },
                { icon: Shield, title: 'Protected with fingerprint or Face ID', body: 'Lock the app automatically with grace period control and keep sensitive keys encrypted.' },
                { icon: Share2, title: 'Share receipts & live silent progress', body: 'Share payment screenshots straight to fynd.money; watch status update silently in your notification shade until drafted.' },
                { icon: Check, title: 'Choose where receipts are stored', body: 'Store on fynd.money Cloud/R2, connect your own Google Drive folder, or archive receipts to private Telegram.' },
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
        </Reveal>
      </div>
    </section>
  );
}

/* ── 8. Trust & Privacy ───────────────────────────────────────────────────── */

function Trust() {
  return (
    <section id="trust" className="scroll-mt-16 border-b border-[hsl(var(--ed-rule))]">
      <div className="ed-shell py-16 md:py-20">
        <Reveal>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="ed-eyebrow">Privacy &amp; self-hosting</p>
              <h2 className="ed-h2 mt-3 max-w-[26ch] text-foreground">Your financial data belongs only to you.</h2>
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
        </Reveal>

        <Reveal delay={0.06} className="mt-8">
          <IntegrityRow />
        </Reveal>

        <dl className="mt-8 grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { term: 'Zero ads or trackers', detail: 'We never show ads, sell data, or embed third-party analytics SDKs.' },
            { term: 'Self-host in one command', detail: 'Run locally with Docker Compose; SMTP email and Google OAuth are completely optional for solo servers.' },
            { term: 'Export anytime', detail: 'Download a full JSON ledger backup or clean Excel (.xlsx) and CSV reports whenever you want.' },
            { term: 'You control AI access', detail: 'Draft-first approvals, scoped MCP tokens, expiry controls, and full audit history.' },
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

/* ── 9. Developers ────────────────────────────────────────────────────────── */

function Developers() {
  return (
    <section id="developers" className="scroll-mt-16 border-b border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
      <div className="ed-shell py-16 md:py-20">
        <Reveal>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="ed-eyebrow">For developers &amp; self-hosters</p>
              <h2 className="ed-h2 mt-3 max-w-[26ch] text-foreground">Power under the hood when you want it.</h2>
              <p className="ed-prose mt-2 text-[14px]">
                Most users never need this, but if you love automating, self-hosting with Docker, or connecting tools like Claude and Cursor, everything is open and documented.
              </p>
            </div>
          </div>
        </Reveal>

        <div className="mt-9 grid gap-6 lg:grid-cols-2">
          <Reveal delay={0.04} className="flex min-w-0">
            <div className="ed-plate flex w-full min-w-0 flex-col p-6">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <p className="ed-label text-[10px]">Reference · REST</p>
              </div>
              <h3 className="ed-h3 mt-3 text-foreground">API documentation</h3>
              <p className="ed-prose mt-2 text-[13.5px]">
                Every resource the dashboard and mobile app use, with real paise payloads: authentication and refresh, accounts, transactions and journal splits, budget plans and envelopes, goals, investments, splits, loans, tax, reports, imports, and the MCP control plane.
              </p>
              <CodeBlock code={CURL} label="quickstart" className="mt-4" dense />
              <Link
                to="/api-docs"
                className="mt-auto inline-flex items-center gap-1.5 pt-5 text-[13.5px] font-medium text-foreground underline decoration-[hsl(var(--ed-accent))] decoration-1 underline-offset-4 hover:text-[hsl(var(--ed-accent))]"
              >
                Open the API reference <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </Reveal>

          <Reveal delay={0.08} className="flex min-w-0">
            <div className="ed-plate flex w-full min-w-0 flex-col p-6">
              <div className="flex items-center gap-2">
                <Braces className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <p className="ed-label text-[10px]">Manual · finScript</p>
              </div>
              <h3 className="ed-h3 mt-3 text-foreground">finScript documentation</h3>
              <p className="ed-prose mt-2 text-[13.5px]">
                The automation language, end to end: values, statements and loops, the data modules with every attribute, safe ledger actions, worked recipes, error messages, and a live sandbox that rehearses against your own ledger without writing anything.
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
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ── 10. Pricing ──────────────────────────────────────────────────────────── */

function Pricing() {
  return (
    <section id="pricing" className="ed-shell py-14 md:py-20">
      <Reveal>
        <div className="border-t border-[hsl(var(--ed-rule-strong))] pt-8">
          <p className="ed-eyebrow">Pricing</p>
          <h2 className="ed-display mt-3 max-w-[18ch] text-[clamp(1.85rem,1.35rem+2vw,3rem)] text-foreground">
            Simple pricing. <em>No surprises.</em>
          </h2>
          <p className="ed-lede mt-3 max-w-[58ch] text-[15px]">
            Use fynd.money offline on Android free forever. Upgrade to Cloud Mode whenever you want sync, web access, and shared tools.
          </p>
        </div>
      </Reveal>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <Reveal>
          <div className="flex h-full flex-col rounded-[16px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] p-6">
            <p className="ed-label text-[10.5px] text-muted-foreground">Android · Offline</p>
            <h3 className="ed-h3 mt-2 text-foreground">Local Mode</h3>
            <p className="mt-3 flex items-baseline gap-1.5 text-foreground">
              <span className="font-serif text-4xl font-semibold tracking-tight">₹0</span>
              <span className="text-[13.5px] text-muted-foreground">always free</span>
            </p>
            <ul className="mt-5 space-y-2 text-[13.5px] text-muted-foreground">
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <span>Full double-entry ledger, budgets, envelopes &amp; goals</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <span>Encrypted vault stored only on your phone</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <span>On-device FinScript automations, CSV import &amp; export</span>
              </li>
            </ul>
            <a
              href={PLAY_STORE_URL}
              target="_blank"
              rel="noreferrer"
              className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] px-5 text-[13.5px] font-medium text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-foreground/[0.06]"
            >
              <GooglePlayMark className="h-4 w-4 shrink-0" />
              Get Android app
            </a>
          </div>
        </Reveal>
        <Reveal>
          <div className="flex h-full flex-col rounded-[16px] border border-[hsl(var(--ed-accent)/0.55)] bg-[hsl(var(--ed-paper-raised))] p-6 shadow-[0_0_0_1px_hsl(var(--ed-accent)/0.14)]">
            <div className="flex items-center justify-between gap-2">
              <p className="ed-label text-[10.5px] text-[hsl(var(--ed-accent))]">Web &amp; Android Sync</p>
              <span className="ed-chip text-[10px]">1-month free trial</span>
            </div>
            <h3 className="ed-h3 mt-2 text-foreground">Cloud Mode</h3>
            <p className="mt-3 flex items-baseline gap-1.5 text-foreground">
              <span className="font-serif text-4xl font-semibold tracking-tight">₹89</span>
              <span className="text-[13.5px] text-muted-foreground">/ month after 1-month free trial</span>
            </p>
            <ul className="mt-5 space-y-2 text-[13.5px] text-muted-foreground">
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <span>Real-time sync across Web &amp; Android devices</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <span>24x7 server automations, bill reminders &amp; email alerts</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <span>Shared goals, split groups, cloud receipts &amp; MCP access</span>
              </li>
            </ul>
            <Link
              to="/login?mode=register"
              className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] bg-primary-solid px-5 text-[13.5px] font-medium text-white shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] transition-colors hover:bg-primary-solid/90"
            >
              Start 1-month free trial <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <p className="mt-2.5 text-center text-[12px] text-muted-foreground">
              No card required for trial. Export or switch to Local Mode anytime.
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ── 11. Closing ──────────────────────────────────────────────────────────── */

function Closing() {
  return (
    <section className="ed-shell py-16 md:py-24">
      <Reveal>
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
          <div className="flex flex-wrap gap-3 lg:justify-end">
            <Link
              to="/login?mode=register"
              className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-[10px] bg-primary-solid px-6 text-[14px] font-medium text-white shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] transition-colors hover:bg-primary-solid/90 sm:flex-initial"
            >
              Start 1-month free trial <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <a
              href={PLAY_STORE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[10px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] px-5 text-[14px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-foreground/[0.06]"
            >
              <GooglePlayMark className="h-4 w-4 shrink-0" />
              Google Play
            </a>
            <Link
              to="/login"
              className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-[10px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] px-5 text-[14px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-foreground/[0.06]"
            >
              Sign in <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
