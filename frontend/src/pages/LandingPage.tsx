import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { REPO_URL } from '@/lib/page-meta';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, BookOpen, Braces, Check, Github, Phone, Shield, Smartphone, Terminal } from 'lucide-react';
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
    line: 'Net worth, momentum and the four pulse figures, all rebuilt from the ledger on every load.',
    reads: 'assets · liabilities · postings',
    figure: 'net worth over the period',
    specimen: <NetWorthSpecimen />,
    frame: { title: 'Overview · net worth', meta: '12 months' },
    caption: 'The chart is a month-end rebuild from postings, not a stored snapshot - a corrected entry moves history with it.',
  },
  {
    id: 'budgets',
    n: '02',
    name: 'Budgets',
    line: 'Plan income into lines, cap each line, and see pace against the month rather than a bare percentage.',
    reads: 'budget plans · expense postings',
    figure: 'spent vs limit, with today’s pace',
    specimen: <BudgetSpecimen />,
    frame: { title: 'Budgets · this month', meta: '3 lines' },
    caption: 'A budget line groups accounts, so a plan with sub-lines is still one record - the grouped spend is never counted twice.',
  },
  {
    id: 'goals',
    n: '03',
    name: 'Goals',
    line: 'A target, a linked account and a contribution history; the projected date comes from your actual pace.',
    reads: 'goal · linked asset account',
    figure: 'progress and the date you will finish',
    specimen: <GoalsSpecimen />,
    frame: { title: 'Goals · in progress', meta: '3 goals' },
    caption: 'Contributions are dated ledger movements against the goal’s account, so progress and bank balance can never disagree.',
  },
  {
    id: 'investments',
    n: '04',
    name: 'Investments',
    line: 'Holdings valued at the latest price, allocation by asset class, and return measured as XIRR, not a guess.',
    reads: 'investment accounts · market prices',
    figure: 'value, allocation and return',
    specimen: <InvestmentsSpecimen />,
    frame: { title: 'Investments · portfolio', meta: '4 holdings' },
    caption: 'Prices are cached and refreshed on request; the holding itself is an account, so units and cost basis are ledger facts.',
  },
  {
    id: 'shared',
    n: '05',
    name: 'Shared',
    line: 'Split a bill across people and settle up - each settlement posts two ledger lines instead of editing the original.',
    reads: 'groups · receivable accounts',
    figure: 'who owes whom, and what is settled',
    specimen: <SplitsSpecimen />,
    frame: { title: 'Shared · Goa trip', meta: '4 people' },
    caption: 'A settlement moves value between you and a person, so the group balance and your bank balance move together.',
  },
  {
    id: 'reports',
    n: '06',
    name: 'Reports',
    line: 'Cash flow, profit and loss, balance sheet and category breakdown for any range - printable and exportable.',
    reads: 'every posting in the range',
    figure: 'P&L, balance sheet, cash flow',
    specimen: <ReportsSpecimen />,
    frame: { title: 'Reports · FY 2026–27', meta: 'CSV · PDF' },
    caption: 'Every report is the same query with a different grouping; the tax view reuses the income lines rather than re-deriving them.',
  },
];

const REMAINING: { name: string; group: string; line: string }[] = [
  {
    name: 'Income & Expenses',
    group: 'Position',
    line: 'Inflows by source against outflows by category, with drill-ins that list the postings behind each figure.',
  },
  {
    name: 'Bank & Cash',
    group: 'Position',
    line: 'Liquid balances, per-account history, and transfers between your own accounts in one step.',
  },
  {
    name: 'Insights',
    group: 'Position',
    line: 'Savings rate, runway, anomalies and a monthly digest - each signal links to the entries it came from.',
  },
  {
    name: 'Transactions',
    group: 'Ledger',
    line: 'Every posted entry: filters, splits, tags, attachments, bulk edits and a drawer showing the journal lines.',
  },
  {
    name: 'Reconcile',
    group: 'Ledger',
    line: 'Match a bank statement against postings, and keep only the difference as an adjustment.',
  },
  {
    name: 'Recurring',
    group: 'Ledger',
    line: 'Rules for scheduled money, a forecast of what is coming, and a reminder on the due day.',
  },
  {
    name: 'Automations',
    group: 'Ledger',
    line: 'finScript on a schedule or a trigger, running against the same modules the manual documents.',
  },
  {
    name: 'Chart of Accounts',
    group: 'Ledger',
    line: 'The account tree, with the categories features depend on locked to the feature that owns them.',
  },
  {
    name: 'Trash',
    group: 'Ledger',
    line: 'Voided entries stay visible and restorable - voiding reverses, it never erases history.',
  },
  {
    name: 'Debts',
    group: 'Commitments',
    line: 'Loans and cards with EMI, amortisation, the interest split and due dates that feed the forecast.',
  },
  {
    name: 'Tax',
    group: 'Books',
    line: 'Old against new regime, deductions and advance tax, for the financial year you pick.',
  },
  {
    name: 'Import',
    group: 'Ledger',
    line: 'CSV and bank exports mapped onto accounts and categories, with a dry run before anything posts.',
  },
  {
    name: 'Notifications',
    group: 'Account',
    line: 'Budget alerts, due dates and reconciliation nudges - clear them one by one or all at once.',
  },
  {
    name: 'Connect AI',
    group: 'Account',
    line: 'MCP keys with scopes, draft-only writes, an account allow-list and an activity log you can revoke.',
  },
];

const LEDGER_MAP = [
  { screen: 'Budgets', writes: 'expense lines grouped by plan', shows: 'spent, limit and pace' },
  { screen: 'Goals', writes: 'dated contribution to an asset', shows: 'progress and projected date' },
  { screen: 'Investments', writes: 'holding units and cost basis', shows: 'market value and XIRR' },
  { screen: 'Shared', writes: 'receivable from a person', shows: 'who owes whom' },
  { screen: 'Debts', writes: 'liability, interest, principal', shows: 'EMI and payoff date' },
  { screen: 'Tax', writes: 'income and deduction accounts', shows: 'taxable income estimate' },
];

const SPLIT_ENTRY = `POST /api/transactions
{
  "date": "2026-12-05",
  "description": "Dinner at Toit, split four ways",
  "splits": [
    { "accountId": 8,  "amount": "248000" },
    { "accountId": 12, "amount": "-186000" },
    { "accountId": 21, "amount": "-62000" }
  ]
}

201 Created
{ "id": 9182, "status": "POSTED", "splits": [ … ] }`;

const AUTOMATION_SCRIPT = `#finScript
// Every Monday: which budgets need attention?
for b in budgets
  if b.percentUsed >= 80
    log("Watch: " + b.name + " is at " + text(round(b.percentUsed)) + "%")
  end
end

// And a reminder that reads the same goal record the Goals tab draws
let japan = goal("Japan, April")
if japan.monthsLeft <= 4 and japan.requiredMonthlyPaise > 1200000
  log(japan.name + " needs " + formatINR(japan.requiredMonthlyPaise) + " a month")
end`;

const MCP_CONFIG = `{
  "mcpServers": {
    "fynd": {
      "type": "http",
      "url": "https://your-host/mcp",
      "headers": { "Authorization": "Bearer ftk_live_…" }
    }
  }
}`;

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
        <LedgerMap />
        <Automations />
        <Assistant />
        <Pocket />
        <Developers />
        <Trust />
        <Closing />
      </>
    </EditorialShell>
  );
}

/* ── 1. Hero ──────────────────────────────────────────────────────────────── */

function Hero() {
  return (
    <section className="ed-arena relative overflow-hidden border-b border-[hsl(var(--ed-rule))]">
      <div className="ed-shell grid items-start gap-12 py-14 md:py-20 lg:grid-cols-[1.02fr_0.98fr] lg:gap-16">
        <div className="ed-rise">
          <div className="flex flex-wrap items-center gap-2">
            <span className="ed-chip">
              <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--ed-signal))]" aria-hidden="true" />
              Ledger · live
            </span>
            <span className="ed-label text-[10px]">v1.0</span>
          </div>
          <p className="ed-eyebrow mt-4">fynd.money · product guide · API · MCP</p>
          <h1 className="ed-display mt-4 text-foreground">
            fynd.money finds <em>where your money went.</em>
          </h1>
          <p className="ed-lede mt-6">
            One double-entry ledger core for accounts, budgets, goals, loans, cards and shared splits. Walk the
            modules, then call the same data over HTTP or MCP on your own server.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              to="/landing#modules"
              className="group inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[8px] bg-primary-solid px-5 text-[14px] font-medium text-white shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] transition-colors hover:bg-primary-solid/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))] focus-visible:ring-offset-2 focus-visible:ring-offset-[hsl(var(--ed-paper))]"
            >
              Explore the modules
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
            <Link
              to="/api-docs"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] px-5 text-[14px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-foreground/[0.06]"
            >
              API reference
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <dl className="mt-10 grid max-w-md grid-cols-3 gap-4 border-t border-[hsl(var(--ed-rule))] pt-4">
            {[
              { term: 'Web', detail: 'React + Vite' },
              { term: 'Phone', detail: 'Expo · SQLite' },
              { term: 'API', detail: 'REST + MCP' },
            ].map((item) => (
              <div key={item.term}>
                <dt className="ed-label text-[10px]">{item.term}</dt>
                <dd className="mt-1 text-[12.5px] text-foreground">{item.detail}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="relative">
          <FloatingOrb
            size={150}
            variant="subtle"
            duration={7.8}
            className="-right-12 -top-10 opacity-45"
          />
          <FloatingOrb
            size={62}
            variant="subtle"
            delay={0.7}
            duration={6.2}
            className="-left-6 bottom-6 opacity-40"
          />
          <Frame
            title="fynd.money · in twelve seconds"
            meta="live demo"
            caption="An illustrative ledger: log an expense, watch both sides post, see the balance move."
            className="ed-rise relative z-10"
          >
            <ProductDemo />
          </Frame>
          <p className="mt-3 flex items-start gap-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">
            <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-[hsl(var(--ed-accent))]" aria-hidden="true" />
            Hosted at fynd.money or self-hosted · Postgres · PolyForm Noncommercial 1.0.0
          </p>
        </div>
      </div>
    </section>
  );
}

/* ── 2. Figures strip ─────────────────────────────────────────────────────── */

function Figures() {
  const figures = [
    { value: '18', label: 'modules', note: 'from overview to admin' },
    { value: '165', label: 'MCP tools', note: '77 read · 88 write' },
    { value: '3', label: 'modes', note: 'hosted, self-hosted, local' },
    { value: '1', label: 'ledger', note: 'behind all of them' },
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
    { n: '01', title: 'Post, never overwrite', body: 'An edit is a reversal plus a repost. The Trash tab is a ledger view, not an undo stack.' },
    { n: '02', title: 'Every line balances', body: 'A transaction is refused when its lines do not sum to zero - in the service, and again at the database.' },
    { n: '03', title: 'One write path', body: 'Budgets, goals, splits and scripts call the same services as the REST API. MCP included.' },
  ];
  return (
    <section className="ed-shell grid gap-10 py-16 md:py-20 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-16">
      <figure className="m-0">
        <div className="relative overflow-hidden rounded-[14px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))]">
          <img
            src="/stock/ledger-pages.jpg"
            alt="The open pages of a handwritten ledger, rows of figures in blue ink on ruled paper"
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
          Ledgers have kept books since 1494 because the method, not the software, is what survives. <span aria-hidden="true" className="text-[hsl(var(--ed-rule-strong))]">·</span>{' '}
          Photo by cpastrick / Pixabay
        </figcaption>
      </figure>

      <div>
        <p className="ed-eyebrow">Doctrine</p>
        <h2 className="ed-h2 mt-3 text-foreground">A total is a claim. A posting is a fact.</h2>
        <div className="ed-prose mt-5">
          <p>
            Most finance apps store totals and hope they stay true. fynd.money stores postings - a date, an account, a
            side - and derives every figure on screen from them. Change how a month is read and the numbers change;
            nothing is nudged to fit a chart.
          </p>
          <p>
            That single decision is why a budget, a report, a spreadsheet export and an AI assistant can disagree
            about layout but never about money.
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
            <p className="ed-eyebrow">The index · 01–06</p>
            <h2 className="ed-h2 mt-3 max-w-[24ch] text-foreground">Six screens, and what each one owes the ledger.</h2>
          </div>
          <p className="ed-prose max-w-[34ch] text-[13.5px]">
            Pick a module to see the interface it draws and the figure it can defend.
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
            <h3 className="ed-serif text-[24px] leading-tight text-foreground">The rest of the book</h3>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">{REMAINING.length} more modules</p>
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

/* ── 5. One book, many views ──────────────────────────────────────────────── */

function LedgerMap() {
  return (
    <section id="ledger" className="ed-shell scroll-mt-16 py-16 md:py-20">
      <div className="grid gap-10 lg:grid-cols-[0.95fr_1.05fr] lg:gap-16">
        <div>
          <p className="ed-eyebrow">The mechanism</p>
          <h2 className="ed-h2 mt-3 max-w-[22ch] text-foreground">Every screen is a view of the same book.</h2>
          <div className="ed-prose mt-5">
            <p>
              A budget does not hold a total; it holds a plan and reads expense postings. A goal does not hold a
              balance; it points at an account. A split does not adjust an expense; it posts a receivable. Ask any two
              screens the same question and you get the same answer.
            </p>
            <p>
              This is also what the API exposes: the same services the interface calls, over HTTP, with the same
              validation and the same ledger guarantees.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link to="/api-docs#transactions" className="ed-chip no-underline transition-colors hover:border-[hsl(var(--ed-accent))] hover:text-[hsl(var(--ed-accent))]">
              POST /api/transactions
            </Link>
            <Link to="/api-docs#budgets" className="ed-chip no-underline transition-colors hover:border-[hsl(var(--ed-accent))] hover:text-[hsl(var(--ed-accent))]">
              GET /api/budgets
            </Link>
            <Link to="/api-docs#mcp" className="ed-chip no-underline transition-colors hover:border-[hsl(var(--ed-accent))] hover:text-[hsl(var(--ed-accent))]">
              POST /mcp
            </Link>
          </div>

          <ul className="mt-8 grid gap-2.5 border-t border-[hsl(var(--ed-rule))] pt-5">
            {[
              { title: 'Owned accounts only', body: 'Every line is checked against the signed-in user before it posts.' },
              { title: 'Posted through services', body: 'Routes hand off to the ledger service; no handler writes a row.' },
              { title: 'A refusal names the rule', body: 'A 409 carries the constraint that stopped the write.' },
            ].map((item) => (
              <li key={item.title} className="grid grid-cols-[1rem_1fr] gap-2.5">
                <Check className="mt-0.5 h-3.5 w-3.5 text-[hsl(var(--ed-signal))]" aria-hidden="true" />
                <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                  <span className="font-medium text-foreground">{item.title}.</span> {item.body}
                </p>
              </li>
            ))}
          </ul>
        </div>

        <div className="min-w-0 overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-left">
            <caption className="sr-only">Which accounts each screen reads and writes</caption>
            <thead>
              <tr className="border-y border-[hsl(var(--ed-rule-strong))]">
                <th scope="col" className="py-2 pr-3 font-mono text-[9.5px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Screen</th>
                <th scope="col" className="py-2 pr-3 font-mono text-[9.5px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Posts to</th>
                <th scope="col" className="py-2 font-mono text-[9.5px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Shows</th>
              </tr>
            </thead>
            <tbody>
              {LEDGER_MAP.map((row) => (
                <tr key={row.screen} className="border-b border-[hsl(var(--ed-rule))] align-top">
                  <th scope="row" className="ed-serif py-3 pr-3 text-[15px] font-medium text-foreground">{row.screen}</th>
                  <td className="py-3 pr-3 text-[12.5px] leading-relaxed text-muted-foreground">{row.writes}</td>
                  <td className="py-3 text-[12.5px] leading-relaxed text-muted-foreground">{row.shows}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <CodeBlock code={SPLIT_ENTRY} label="one dinner, three lines, zero" className="mt-6" dense />
        </div>
      </div>
    </section>
  );
}

/* ── 6. Automations ───────────────────────────────────────────────────────── */

function Automations() {
  return (
    <section id="automations" className="scroll-mt-16 border-y border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
      <div className="ed-shell grid gap-10 py-16 md:py-20 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:gap-16">
        <div>
          <p className="ed-eyebrow">finScript</p>
          <h2 className="ed-h2 mt-3 max-w-[20ch] text-foreground">A language for your own bookkeeping.</h2>
          <div className="ed-prose mt-5">
            <p>
              Automations are not a rule builder with four dropdowns. They are short scripts in finScript, a small
              language with English keywords, no JavaScript and no network: a parser, an interpreter and a set of data
              modules - <code>accounts</code>, <code>budgets</code>, <code>transactions()</code>, <code>spending()</code>, <code>goals</code>,
              <code>loans</code>.
            </p>
            <p>
              A script reads what the screens read. When it acts - <code>post()</code>, <code>transfer()</code>, <code>goalContribute()</code> - it
              goes through the same services, so every line it writes balances like any other.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              to="/finscript"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[8px] bg-primary-solid px-5 text-[13.5px] font-medium text-white shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] transition-colors hover:bg-primary-solid/90"
            >
              <Braces className="h-4 w-4" aria-hidden="true" /> Read the manual
            </Link>
            <Link
              to="/finscript#sandbox"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] px-5 text-[13.5px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-foreground/[0.06]"
            >
              <Terminal className="h-4 w-4" aria-hidden="true" /> Try the sandbox
            </Link>
          </div>
        </div>

        <div className="min-w-0">
          <CodeBlock code={AUTOMATION_SCRIPT} label="monday-check.fin" />
          <ul className="mt-4 grid gap-2 sm:grid-cols-3">
            {['No eval, no host objects', 'Writes go through services', 'Errors name the line'].map((item) => (
              <li key={item} className="flex items-start gap-1.5 text-[11.5px] leading-snug text-muted-foreground">
                <Check className="mt-0.5 h-3 w-3 shrink-0 text-[hsl(var(--income))]" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ── 7. The assistant ─────────────────────────────────────────────────────── */

function Assistant() {
  return (
    <section id="ai-mcp" className="scroll-mt-16">
      <div className="ed-shell py-16 md:py-20">
        <div className="grid gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16">
          <div>
            <p className="ed-eyebrow">Connect AI</p>
            <h2 className="ed-h2 mt-3 max-w-[24ch] text-foreground">Your ledger, on the other side of the protocol.</h2>
            <div className="ed-prose mt-5">
              <p>
                fynd.money speaks MCP over OAuth 2.1 or Bearer tokens. One key gives Claude, Cursor or any MCP client a scoped view of your money:
                <strong> 165 tools</strong> (77 read, 88 write) covering accounts, transactions, budgets, goals, splits, imports, reconciliation, automations, attachments and tax.
              </p>
              <p>
                Writes land as drafts by default and wait for your approval in the app. A key can be read-only, limited
                to named accounts, expired on a date, and revoked in one tap - and every call is logged in Connect AI.
              </p>
            </div>
            <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
              {[
                { icon: Shield, label: 'Draft-first writes' },
                { icon: BookOpen, label: 'Activity log per call' },
                { icon: Check, label: 'Account allow-list' },
                { icon: Terminal, label: 'One endpoint, /mcp' },
              ].map((item) => (
                <li key={item.label} className="flex items-center gap-2 border-t border-[hsl(var(--ed-rule))] pt-2 text-[13px] text-foreground">
                  <item.icon className="h-3.5 w-3.5 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                  {item.label}
                </li>
              ))}
            </ul>
            <Link to="/api-docs#mcp" className="mt-6 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-foreground underline decoration-[hsl(var(--ed-accent))] decoration-1 underline-offset-4 hover:text-[hsl(var(--ed-accent))]">
              MCP reference and every tool <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="min-w-0">
            <Frame tone="ink" title="assistant · mcp session" meta="streamable http">
              <McpSpecimen />
            </Frame>
            <CodeBlock code={MCP_CONFIG} label="client config · claude desktop, cursor" className="mt-4" dense />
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
          <p className="ed-eyebrow">Expo · iOS &amp; Android</p>
          <h2 className="ed-h2 mt-3 max-w-[22ch] text-foreground">The same book, in a smaller room.</h2>
          <div className="ed-prose mt-5">
            <p>
              The phone app is not a viewer. It keeps a local SQLite ledger so an entry written on a train survives the
              tunnel, then syncs when the connection returns - with the same categories, budgets and splits as the web.
            </p>
          </div>
          {!pwaInstall.standalone ? (
            <div className="mt-5">
              <button
                type="button"
                onClick={() => void pwaInstall.triggerInstall()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] bg-card px-4 text-[13.5px] font-medium text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-surface"
              >
                <Smartphone className="h-4 w-4 text-[hsl(var(--ed-accent))]" />
                {pwaInstall.isIos ? 'Install web app on iPhone / iPad' : 'Install web app on this device'}
              </button>
            </div>
          ) : null}
          <IosInstallGuideDialog open={pwaInstall.guideOpen} onOpenChange={pwaInstall.setGuideOpen} platform={pwaInstall.platform} />
          <ul className="mt-7 divide-y divide-[hsl(var(--ed-rule))] border-t border-[hsl(var(--ed-rule))]">
            {[
              { icon: Phone, title: 'Offline-first & Local Mode', body: 'Run completely offline in an encrypted SQLCipher SQLite database, or sync against fynd.money / your own server with an offline outbox.' },
              { icon: Shield, title: 'Biometric unlock & secure storage', body: 'Platform Keychain/Keystore hold keys; Auto Backup is disabled and unlock uses Face ID or fingerprint.' },
              { icon: BookOpen, title: 'Share receipts & text straight in', body: 'Use Android Share to fynd.money with an optional note to auto-draft entries in the background, with full share history.' },
              { icon: Check, title: 'Pluggable receipt storage', body: 'Keep receipts on server storage (local disk or R2), or opt in to your own Google Drive or Telegram storage.' },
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
          <p className="ed-eyebrow">Developers</p>
          <h2 className="ed-h2 mt-3 max-w-[26ch] text-foreground">Two doors: the REST API, and the language behind the automations.</h2>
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
            <p className="ed-eyebrow">Trust</p>
            <h2 className="ed-h2 mt-3 max-w-[24ch] text-foreground">Your money stays on hardware you chose.</h2>
          </div>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] px-4 text-[13px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-foreground/[0.06]"
          >
            <Github className="h-4 w-4" aria-hidden="true" /> Read the source
          </a>
        </div>

        <div className="mt-8">
          <IntegrityRow />
        </div>

        <dl className="mt-8 grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { term: 'Postgres, self-hosted', detail: 'One database you run, back up and can inspect with psql.' },
            { term: 'bcrypt at cost 12', detail: 'Passwords hashed; unknown emails pay the same work as known ones.' },
            { term: 'Rotating refresh tokens', detail: 'Short-lived access tokens, hashed refresh tokens, one per session.' },
            { term: 'Scoped assistant access', detail: 'Read-only or write, per-account allow-lists, expiry, revocation.' },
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
          <p className="ed-eyebrow">Start</p>
          <h2 className="ed-display mt-3 max-w-[16ch] text-[clamp(2.1rem,1.5rem+2.4vw,3.4rem)] text-foreground">
            Start with <em>one entry.</em>
          </h2>
          <p className="ed-lede mt-4 text-[15px]">
            fynd.money finds where your money went. Sign in, add an account, post one entry - everything else reads from that row.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row lg:justify-end">
          <Link
            to="/login"
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[8px] bg-primary-solid px-6 text-[14px] font-medium text-white shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] transition-colors hover:bg-primary-solid/90"
          >
            Sign in to fynd.money <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            to="/api-docs"
            className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] px-6 text-[14px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent)/0.5)] hover:bg-foreground/[0.06]"
          >
            Read the API <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
