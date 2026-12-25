import type { ReactNode } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  Bell,
  Bot,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  Cloud,
  Database,
  FileSpreadsheet,
  FolderTree,
  GitBranch,
  HardDrive,
  KeyRound,
  Layers,
  Lock,
  PiggyBank,
  Receipt,
  RefreshCw,
  Scale,
  Server,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  TrendingUp,
  Undo2,
  Wallet,
  Zap,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { GuideIllustrationId } from './types';

function IllustrationFrame({
  eyebrow,
  title,
  badge,
  caption,
  children,
}: {
  eyebrow: string;
  title: string;
  badge?: string;
  caption?: string;
  children: ReactNode;
}) {
  return (
    <figure className="mt-6 overflow-hidden rounded-[14px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] px-4 py-2.5">
        <div className="min-w-0">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[hsl(var(--ed-accent))]">{eyebrow}</p>
          <p className="text-[13px] font-semibold text-foreground">{title}</p>
        </div>
        {badge ? (
          <span className="rounded-full border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            {badge}
          </span>
        ) : null}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
      {caption ? (
        <figcaption className="border-t border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] px-4 py-2.5 text-[12px] leading-5 text-muted-foreground">
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}

function Pill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'income' | 'expense' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium',
        tone === 'accent' && 'border-[hsl(var(--ed-accent)/0.45)] bg-[hsl(var(--ed-accent-wash))] text-[hsl(var(--ed-accent))]',
        tone === 'income' && 'border-[hsl(var(--income)/0.4)] bg-[hsl(var(--income)/0.1)] text-[hsl(var(--income))]',
        tone === 'expense' && 'border-[hsl(var(--expense)/0.4)] bg-[hsl(var(--expense)/0.1)] text-[hsl(var(--expense))]',
        tone === 'neutral' && 'border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-recessed))] text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

function BudgetPlansTreeVisual() {
  return (
    <IllustrationFrame
      eyebrow="Visual guide"
      title="Multiple budget plans, parent groups & sub-lines"
      badge="No double counting"
      caption="Leave a parent empty (₹0) as a pure folder to auto-sum sub-lines, or attach parent accounts and sub-lines filter to those accounts by default."
    >
      <div className="space-y-4">
        {/* Plan switcher bar */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-1.5">
          <span className="px-2 font-mono text-[9.5px] uppercase tracking-[0.12em] text-muted-foreground">Plans:</span>
          <span className="rounded-[7px] bg-primary-solid px-2.5 py-1 text-[11.5px] font-medium text-white">Monthly household</span>
          <span className="rounded-[7px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] px-2.5 py-1 text-[11.5px] text-foreground">
            Goa trip
          </span>
          <span className="rounded-[7px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] px-2.5 py-1 text-[11.5px] text-foreground">
            Yearly fixed
          </span>
        </div>

        {/* Hierarchy tree */}
        <div className="grid gap-3 md:grid-cols-[1.2fr_0.8fr]">
          <div className="rounded-[12px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-recessed))] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <span className="text-[13px] font-semibold text-foreground">Food &amp; Dining</span>
              </div>
              <Pill tone="accent">₹15,000 cap (or ₹0 auto-sum)</Pill>
            </div>
            <p className="mt-1 text-[11.5px] text-muted-foreground">Tracks category: Food (includes Zomato, Swiggy, Groceries)</p>

            <div className="ml-3 mt-3 space-y-2 border-l-2 border-[hsl(var(--ed-accent)/0.45)] pl-3.5">
              <div className="flex items-center justify-between gap-2 rounded-[8px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] px-3 py-2">
                <div className="min-w-0">
                  <p className="text-[12.5px] font-medium text-foreground">Groceries</p>
                  <p className="font-mono text-[10px] text-muted-foreground">Sub-line · filtered from Food</p>
                </div>
                <span className="ed-num text-[12px] font-semibold text-foreground">₹9,000</span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-[8px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] px-3 py-2">
                <div className="min-w-0">
                  <p className="text-[12.5px] font-medium text-foreground">Dining Out (Zomato + Swiggy)</p>
                  <p className="font-mono text-[10px] text-muted-foreground">Sub-line · filtered from Food</p>
                </div>
                <span className="ed-num text-[12px] font-semibold text-foreground">₹6,000</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-2.5 rounded-[12px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3.5">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Key rules</p>
              <ul className="mt-2 space-y-2 text-[12px] leading-5 text-foreground">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[hsl(var(--income))]" aria-hidden="true" />
                  <span>Only top-level lines count toward 100% of income.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[hsl(var(--income))]" aria-hidden="true" />
                  <span>Parent totals roll up without double counting sub-lines.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[hsl(var(--income))]" aria-hidden="true" />
                  <span>Sub-line picker scopes to parent accounts (+ Show all toggle).</span>
                </li>
              </ul>
            </div>
            <div className="rounded-[8px] border border-[hsl(var(--ed-accent)/0.35)] bg-[hsl(var(--ed-accent-wash))] px-2.5 py-2">
              <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[hsl(var(--ed-accent))]">Unbudgeted accounts</p>
              <p className="mt-0.5 text-[11.5px] text-foreground">Tap &ldquo;Unbudgeted&rdquo; to see uncovered accounts and add a line in 1 tap.</p>
            </div>
          </div>
        </div>
      </div>
    </IllustrationFrame>
  );
}

function DoubleEntryVisual() {
  return (
    <IllustrationFrame
      eyebrow="Visual comparison"
      title="Buying a ₹10,000 mutual fund: why double-entry never lies"
      badge="Always balanced"
      caption="In typical trackers, buying an investment looks like spending money. In fynd.money, every transaction has two sides so your net worth and budgets stay true."
    >
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-[12px] border border-[hsl(var(--expense)/0.35)] bg-[hsl(var(--expense)/0.05)] p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-foreground">Typical expense app</span>
            <Pill tone="expense">Wrong total</Pill>
          </div>
          <div className="mt-3 space-y-1.5 font-mono text-[11.5px]">
            <div className="flex justify-between text-muted-foreground">
              <span>Action</span>
              <span className="text-foreground">Buy ₹10,000 SIP</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Bank balance</span>
              <span className="text-[hsl(var(--expense))]">−₹10,000</span>
            </div>
            <div className="flex justify-between border-t border-[hsl(var(--expense)/0.25)] pt-1.5 font-semibold text-[hsl(var(--expense))]">
              <span>Monthly spending</span>
              <span>+₹10,000 inflated!</span>
            </div>
          </div>
        </div>

        <div className="rounded-[12px] border border-[hsl(var(--income)/0.4)] bg-[hsl(var(--income)/0.06)] p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-foreground">fynd.money double-entry</span>
            <Pill tone="income">Net ₹0 spend</Pill>
          </div>
          <div className="mt-3 space-y-1.5 font-mono text-[11.5px]">
            <div className="flex justify-between text-muted-foreground">
              <span>Side 1 · HDFC Bank</span>
              <span className="text-foreground">−₹10,000 (Asset)</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Side 2 · Nifty 50 MF</span>
              <span className="text-[hsl(var(--income))]">+₹10,000 (Asset)</span>
            </div>
            <div className="flex justify-between border-t border-[hsl(var(--income)/0.25)] pt-1.5 font-semibold text-[hsl(var(--income))]">
              <span>Monthly spending</span>
              <span>₹0 (just a transfer)</span>
            </div>
          </div>
        </div>
      </div>
    </IllustrationFrame>
  );
}

function AccountsHierarchyVisual() {
  return (
    <IllustrationFrame
      eyebrow="Chart of accounts"
      title="How Type → Category → Ledger fits together"
      badge="Dynamic grouping"
      caption="Ledgers hold real balances. Categories group ledgers for reports and budgets. Locked system categories protect Investments, Loans, and Splits."
    >
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-[12px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[hsl(var(--assets))]">Type: Asset</span>
            <Pill>What you own</Pill>
          </div>
          <div className="mt-2.5 flex items-center gap-2 text-[13px] font-semibold text-foreground">
            <FolderTree className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
            <span>Category: Savings</span>
            <span className="ml-auto inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
              <Lock className="h-3 w-3" aria-hidden="true" /> Feature-locked
            </span>
          </div>
          <div className="ml-3 mt-2 space-y-1.5 border-l-2 border-[hsl(var(--ed-rule-strong))] pl-3 text-[12px]">
            <div className="flex justify-between rounded-[7px] bg-[hsl(var(--ed-paper-raised))] px-2.5 py-1.5">
              <span>HDFC Salary</span>
              <span className="ed-num font-medium">₹84,000</span>
            </div>
            <div className="flex justify-between rounded-[7px] bg-[hsl(var(--ed-paper-raised))] px-2.5 py-1.5">
              <span>SBI Joint</span>
              <span className="ed-num font-medium">₹22,500</span>
            </div>
          </div>
        </div>

        <div className="rounded-[12px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[hsl(var(--expense))]">Type: Expense</span>
            <Pill tone="accent">Editable</Pill>
          </div>
          <div className="mt-2.5 flex items-center gap-2 text-[13px] font-semibold text-foreground">
            <FolderTree className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
            <span>Category: Food</span>
            <span className="ml-auto font-mono text-[10px] text-muted-foreground">Renamable</span>
          </div>
          <div className="ml-3 mt-2 space-y-1.5 border-l-2 border-[hsl(var(--ed-rule-strong))] pl-3 text-[12px]">
            <div className="flex justify-between rounded-[7px] bg-[hsl(var(--ed-paper-raised))] px-2.5 py-1.5">
              <span>Zomato</span>
              <span className="ed-num text-muted-foreground">Sub-ledger</span>
            </div>
            <div className="flex justify-between rounded-[7px] bg-[hsl(var(--ed-paper-raised))] px-2.5 py-1.5">
              <span>Swiggy</span>
              <span className="ed-num text-muted-foreground">Sub-ledger</span>
            </div>
          </div>
        </div>
      </div>
    </IllustrationFrame>
  );
}

function TransactionEntryVisual() {
  return (
    <IllustrationFrame
      eyebrow="Recording flow"
      title="Quick entry, multi-line bill splits & overdraft guard"
      badge="Balance protected"
    >
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-[12px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3.5">
          <div className="grid grid-cols-3 gap-1 rounded-[8px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] p-1 text-center font-mono text-[10.5px]">
            <span className="rounded-[6px] bg-primary-solid py-1 font-medium text-white">Expense</span>
            <span className="py-1 text-muted-foreground">Income</span>
            <span className="py-1 text-muted-foreground">Transfer</span>
          </div>
          <div className="mt-3 space-y-2 text-[12px]">
            <div className="flex items-center justify-between border-b border-[hsl(var(--ed-rule))] pb-1.5">
              <span className="font-medium text-foreground">Supermarket bill (1 entry)</span>
              <span className="ed-num font-semibold text-foreground">₹1,200</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>└ Groceries</span>
              <span className="ed-num text-foreground">+₹900</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>└ Household</span>
              <span className="ed-num text-foreground">+₹300</span>
            </div>
            <div className="flex justify-between border-t border-dashed border-[hsl(var(--ed-rule))] pt-1.5 text-muted-foreground">
              <span>Paid from HDFC Salary</span>
              <span className="ed-num text-[hsl(var(--expense))]">−₹1,200</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[12px] border border-[hsl(var(--ed-accent)/0.45)] bg-[hsl(var(--ed-accent-wash))] p-3.5">
          <div>
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-foreground">
              <AlertCircle className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
              <span>Negative balance guard</span>
            </div>
            <p className="mt-2 text-[12px] leading-5 text-muted-foreground">
              If an entry takes Cash or a Bank ledger below ₹0, fynd.money pauses and asks before posting across Quick Entry, Goals, and AI Chat.
            </p>
          </div>
          <div className="mt-3 flex items-center justify-end gap-2">
            <span className="rounded-[7px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] px-2.5 py-1 text-[11px] font-medium">
              Go back
            </span>
            <span className="rounded-[7px] bg-primary-solid px-2.5 py-1 text-[11px] font-medium text-white">
              Proceed anyway
            </span>
          </div>
        </div>
      </div>
    </IllustrationFrame>
  );
}

function DraftsTrashVisual() {
  const stages = [
    { icon: Bot, title: 'Draft', tag: '₹0 impact', desc: 'Created by AI, Share-to, or incomplete form. Balances untouched.' },
    { icon: CheckCircle2, title: 'Posted', tag: 'Live books', desc: 'Approved entries update Net Worth, Budgets, and Reports.' },
    { icon: Trash2, title: 'Trash', tag: 'Recoverable', desc: 'Deleted entries keep attachments and return cleanly on Restore.' },
    { icon: Undo2, title: 'Restore', tag: '1-tap Undo', desc: 'Immediate Undo snackbar on mobile or restore anytime from Trash.' },
  ];
  return (
    <IllustrationFrame eyebrow="Safety lifecycle" title="Nothing hits your balances until posted, and nothing disappears on delete">
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {stages.map((s) => (
          <div key={s.title} className="rounded-[11px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3">
            <div className="flex items-center justify-between gap-2">
              <s.icon className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
              <Pill>{s.tag}</Pill>
            </div>
            <p className="mt-2.5 text-[13px] font-semibold text-foreground">{s.title}</p>
            <p className="mt-1 text-[11.5px] leading-5 text-muted-foreground">{s.desc}</p>
          </div>
        ))}
      </div>
    </IllustrationFrame>
  );
}

function ReceiptStorageVisual() {
  const targets = [
    { icon: Server, name: 'Built-in storage', note: 'Server Disk or Cloudflare R2 (up to 50 MB). Zero setup.' },
    { icon: HardDrive, name: 'Your Google Drive', note: 'Connect Google Drive once; receipts store neatly inside your Drive folder.' },
    { icon: SendIconFallback, name: 'Private Telegram chat', note: 'Bot token + chat ID delivers receipt copies straight to your private chat.' },
  ];
  return (
    <IllustrationFrame
      eyebrow="Receipt router"
      title="Attach during entry or upload standalone, stored wherever you choose"
      badge="Upload-safe submit"
      caption="Transaction entry waits for receipt uploads to finish cleanly on first tap. Browse every unlinked or linked file in the Receipts screen."
    >
      <div className="grid gap-3 md:grid-cols-[0.9fr_1.1fr] md:items-center">
        <div className="rounded-[11px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3.5 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[hsl(var(--ed-accent-wash))] text-[hsl(var(--ed-accent))]">
            <Camera className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-2 text-[13px] font-semibold text-foreground">Photo, PDF, or Share-to</p>
          <p className="mt-1 text-[11.5px] text-muted-foreground">Shows live upload spinner &amp; disables double-tap until stored.</p>
        </div>
        <div className="space-y-2">
          {targets.map((t) => (
            <div key={t.name} className="flex items-start gap-3 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] px-3 py-2.5">
              <t.icon className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[12.5px] font-semibold text-foreground">{t.name}</p>
                <p className="text-[11.5px] leading-5 text-muted-foreground">{t.note}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </IllustrationFrame>
  );
}

function SendIconFallback({ className }: { className?: string }) {
  return <Share2 className={className} aria-hidden="true" />;
}

function BudgetsPaceVisual() {
  return (
    <IllustrationFrame
      eyebrow="Envelope Budgets vs Income Plans"
      title="Category Envelopes carry unspent cash forward; Income Plans divide your paycheck"
      badge="50% · 80% · 100% alerts"
    >
      <div className="space-y-4">
        {/* Side-by-side comparison */}
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-[11px] border border-[hsl(var(--ed-accent)/0.4)] bg-[hsl(var(--ed-accent-wash))] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-foreground">Category Envelope</span>
              <Pill tone="accent">Rollover cash pot</Pill>
            </div>
            <ul className="mt-2 space-y-1 text-[12px] leading-5 text-foreground/90">
              <li>• Standalone cap (e.g. Dining ₹8,000/mo or Goa Trip ₹25,000).</li>
              <li>• Leftover balance rolls into next month (optional cap).</li>
              <li>• Tracks multiple categories (dynamic), accounts, or #tags.</li>
              <li>• Ideal when you want a self-contained spending bucket.</li>
            </ul>
          </div>
          <div className="rounded-[11px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-recessed))] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-foreground">Income Budget Plan</span>
              <Pill>Splits 100% of income</Pill>
            </div>
            <ul className="mt-2 space-y-1 text-[12px] leading-5 text-muted-foreground">
              <li>• Divides total income across top-level groups (% or fixed ₹).</li>
              <li>• Supports nested sub-lines with zero double-counting.</li>
              <li>• Tracks unallocated salary &amp; weekly paycheck spine.</li>
              <li>• Ideal for planning your entire month from income.</li>
            </ul>
          </div>
        </div>

        {/* Pace & Rollover bar */}
        <div className="rounded-[11px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-semibold text-foreground">Dining Envelope · ₹8,000/mo + ₹1,200 carried over</span>
            <span className="ed-num text-[12px] text-foreground">₹5,800 / ₹9,200 (63%)</span>
          </div>
          <div className="relative mt-2.5 h-3 overflow-hidden rounded-full bg-[hsl(var(--ed-rule))]">
            <div className="h-full rounded-full bg-[hsl(var(--ed-accent))]" style={{ width: '63%' }} />
            <span className="absolute inset-y-0 left-[58%] w-0.5 bg-foreground" title="Today pace" aria-hidden="true" />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-muted-foreground">
            <span>Month passed: 58% (hairline marker)</span>
            <span className="text-[hsl(var(--ed-accent))]">₹3,400 left this period (unused carries over)</span>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-4">
          {[
            { label: 'Liquid cash', value: '₹42,000', tone: 'text-foreground' },
            { label: '− Unspent budgets', value: '−₹18,000', tone: 'text-muted-foreground' },
            { label: '− Bills due (30d)', value: '−₹9,500', tone: 'text-muted-foreground' },
            { label: '= Safe to spend', value: '₹14,500', tone: 'text-[hsl(var(--income))] font-semibold' },
          ].map((item) => (
            <div key={item.label} className="rounded-[9px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-2.5">
              <p className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">{item.label}</p>
              <p className={cn('ed-num mt-1 text-[14px]', item.tone)}>{item.value}</p>
            </div>
          ))}
        </div>
      </div>
    </IllustrationFrame>
  );
}

function SplitsCrossNetVisual() {
  return (
    <IllustrationFrame
      eyebrow="Cross-net settlement"
      title="Collapse circular IOUs & post any accounting type"
      badge="Expense · Asset · Liability · Income"
      caption="Groups are not limited to expenses. Track shared assets or joint debts, attach receipts, and let Cross-Net settle multi-person chains in minimum transfers."
    >
      <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr] md:items-center">
        <div className="rounded-[11px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3.5">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Before simplification</p>
          <ul className="mt-2 space-y-1.5 text-[12.5px]">
            <li className="flex justify-between">
              <span>Aarav owes Diya</span>
              <span className="ed-num">₹100</span>
            </li>
            <li className="flex justify-between">
              <span>Diya owes Kabir</span>
              <span className="ed-num">₹200</span>
            </li>
          </ul>
        </div>
        <div className="flex items-center justify-center text-[hsl(var(--ed-accent))]">
          <ArrowRight className="hidden h-5 w-5 md:block" aria-hidden="true" />
          <ArrowDown className="h-5 w-5 md:hidden" aria-hidden="true" />
        </div>
        <div className="rounded-[11px] border border-[hsl(var(--income)/0.45)] bg-[hsl(var(--income)/0.06)] p-3.5">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[hsl(var(--income))]">After Cross-Net</p>
          <ul className="mt-2 space-y-1.5 text-[12.5px]">
            <li className="flex justify-between">
              <span>Aarav pays Kabir</span>
              <span className="ed-num font-semibold">₹100</span>
            </li>
            <li className="flex justify-between">
              <span>Diya pays Kabir</span>
              <span className="ed-num font-semibold">₹100</span>
            </li>
          </ul>
        </div>
      </div>
    </IllustrationFrame>
  );
}

function McpCompactVisual() {
  return (
    <IllustrationFrame
      eyebrow="Token efficiency & safety"
      title="Compact mode (~90% fewer tokens) + 14 feature packs"
      badge="OAuth 2.1 or PAT"
      caption="Compact mode exposes 16 core tools plus find_tools and call_tool so Claude, ChatGPT, Cursor, and Muse 24×7 access all 165 capabilities without blowing up context."
    >
      <div className="space-y-4">
        <div className="space-y-2.5">
          <div>
            <div className="flex justify-between text-[12px]">
              <span className="font-semibold text-foreground">Compact mode (default)</span>
              <span className="ed-num text-[hsl(var(--income))]">~2.5K tokens (saves ~90%)</span>
            </div>
            <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[hsl(var(--ed-rule))]">
              <div className="h-full rounded-full bg-[hsl(var(--income))]" style={{ width: '12%' }} />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-[12px]">
              <span className="text-muted-foreground">Full schema list (all 165 tools up front)</span>
              <span className="ed-num text-muted-foreground">~23.6K tokens</span>
            </div>
            <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[hsl(var(--ed-rule))]">
              <div className="h-full rounded-full bg-muted-foreground/45" style={{ width: '100%' }} />
            </div>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          {[
            { icon: Bot, title: 'Muse AI (24×7)', body: 'Send JSON config in chat. Great for checking payment emails & creating Drafts.' },
            { icon: Zap, title: 'ChatGPT & Claude', body: 'OAuth 2.1 sign-in or Bearer ft_pat_ key scoped per device or expiry.' },
            { icon: ShieldCheck, title: 'Draft-first shield', body: '24×7 agents stay in Draft mode so real balances wait for your tap.' },
          ].map((c) => (
            <div key={c.title} className="rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3">
              <c.icon className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
              <p className="mt-2 text-[12.5px] font-semibold text-foreground">{c.title}</p>
              <p className="mt-1 text-[11.5px] leading-5 text-muted-foreground">{c.body}</p>
            </div>
          ))}
        </div>
      </div>
    </IllustrationFrame>
  );
}

function AiProvidersVisual() {
  const providers = [
    { rank: '1st', name: 'Google Gemini (Recommended)', model: 'gemini-3.8-flash / 3.5-flash-lite', badge: 'Free tier + receipt vision' },
    { rank: '2nd', name: 'OpenRouter', model: 'openrouter/free', badge: 'One key, 100+ models' },
    { rank: '3rd+', name: 'NVIDIA NIM · OpenAI · Claude · Custom', model: 'Ollama / Groq / DeepSeek / LM Studio', badge: 'Multiple endpoints' },
  ];
  return (
    <IllustrationFrame
      eyebrow="BYOK AI & sync"
      title="Synced encrypted keys, receipt reading & full error diagnostics"
      badge="AES-256-GCM synced"
      caption="Keys configured on web or mobile sync encrypted across your devices. Failed image/chat turns include expandable diagnostics and one-tap Copy error."
    >
      <div className="grid gap-3 md:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-2">
          {providers.map((p) => (
            <div key={p.name} className="flex items-center justify-between gap-2 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[12.5px] font-semibold text-foreground">
                  <span className="mr-1.5 font-mono text-[10px] text-[hsl(var(--ed-accent))]">{p.rank}</span>
                  {p.name}
                </p>
                <p className="truncate font-mono text-[10.5px] text-muted-foreground">{p.model}</p>
              </div>
              <Pill>{p.badge}</Pill>
            </div>
          ))}
        </div>
        <div className="rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3.5 text-[12px]">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[hsl(var(--ed-accent))]">In chat &amp; history</p>
          <ul className="mt-2 space-y-1.5 text-muted-foreground">
            <li>• Fresh chat opens automatically after a posted/drafted entry.</li>
            <li>• History badges reflect final status (Drafted / Posted).</li>
            <li>• Overdrafts ask for confirmation right inside the approval card.</li>
          </ul>
        </div>
      </div>
    </IllustrationFrame>
  );
}

function MobileHubVisual() {
  return (
    <IllustrationFrame
      eyebrow="Mobile experience"
      title="Floating Hub card, SVG avatars, collapsible rail & Share-to"
      badge="Cloud sync or SQLCipher offline"
    >
      <div className="grid gap-3 md:grid-cols-2">
        {/* Stylized Hub mockup */}
        <div className="rounded-[14px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-recessed))] p-3">
          <div className="flex items-center justify-between rounded-[12px] border border-[hsl(var(--ed-accent)/0.3)] bg-[hsl(var(--ed-accent-wash))] px-3 py-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-solid text-[11px] font-bold text-white">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-[12.5px] font-semibold text-foreground">8 Custom SVG Avatars</p>
                <p className="font-mono text-[10px] text-muted-foreground">Orbit · Peaks · Wave · Rocket…</p>
              </div>
            </div>
            <Pill tone="income">SYNCED</Pill>
          </div>
          <div className="mt-2.5 grid grid-cols-[92px_1fr] gap-2">
            <div className="space-y-1 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] p-1.5 font-mono text-[10px] text-muted-foreground">
              <div className="rounded-[6px] bg-[hsl(var(--ed-accent-wash))] px-2 py-1 font-semibold text-[hsl(var(--ed-accent))]">Daily</div>
              <div className="px-2 py-1">Wealth</div>
              <div className="px-2 py-1">Reports</div>
              <div className="px-2 py-1">AI</div>
              <div className="px-2 py-1">Settings</div>
            </div>
            <div className="space-y-1.5 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] p-2.5 text-[11.5px]">
              <p className="font-semibold text-foreground">Zero duplicate tools</p>
              <p className="text-muted-foreground">Wealth links appear here only if hidden from the bottom bar. Collapse the rail anytime with &lt;.</p>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-foreground">
              <Share2 className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
              <span>Share to fynd.money + silent live status</span>
            </div>
            <p className="mt-1 text-[11.5px] leading-5 text-muted-foreground">
              Share a receipt screenshot from GPay or Gallery. A silent progress notification updates in place without repeated chimes and disappears once drafted.
            </p>
          </div>
          <div className="rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-foreground">
              <Database className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
              <span>Local-only encrypted vault (SQLCipher)</span>
            </div>
            <p className="mt-1 text-[11.5px] leading-5 text-muted-foreground">
              Works completely offline with zero account. Create your first ledger inline from any empty picker and migrate to cloud anytime.
            </p>
          </div>
        </div>
      </div>
    </IllustrationFrame>
  );
}

function SelfHostStackVisual() {
  return (
    <IllustrationFrame
      eyebrow="Self-hosting architecture"
      title="One-command Docker Compose, with optional SMTP & Google OAuth"
      badge="docker compose up -d"
      caption="Personal instances work out of the box with no email server or Google Cloud project. Auto-verify and password step-up replace email OTP automatically."
    >
      <div className="grid gap-2.5 sm:grid-cols-3">
        <div className="rounded-[11px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3">
          <div className="flex items-center justify-between">
            <Server className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
            <Pill tone="income">Required</Pill>
          </div>
          <p className="mt-2 text-[12.5px] font-semibold text-foreground">App + Worker + Postgres</p>
          <p className="mt-1 text-[11.5px] text-muted-foreground">First user becomes admin; ALLOW_SIGNUP=first-user locks open signups automatically.</p>
        </div>
        <div className="rounded-[11px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3">
          <div className="flex items-center justify-between">
            <KeyRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <Pill>Optional</Pill>
          </div>
          <p className="mt-2 text-[12.5px] font-semibold text-foreground">SMTP mail server</p>
          <p className="mt-1 text-[11.5px] text-muted-foreground">Omit SMTP for solo self-hosting: step-up confirms with your password &amp; CLI resets forgotten passwords.</p>
        </div>
        <div className="rounded-[11px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3">
          <div className="flex items-center justify-between">
            <Cloud className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <Pill>Optional</Pill>
          </div>
          <p className="mt-2 text-[12.5px] font-semibold text-foreground">Google OAuth &amp; Drive</p>
          <p className="mt-1 text-[11.5px] text-muted-foreground">Add GOOGLE_CLIENT_ID only if you want Google Sign-In or Google Drive receipt storage.</p>
        </div>
      </div>
    </IllustrationFrame>
  );
}

function GenericFlowVisual({
  id,
}: {
  id: Exclude<
    GuideIllustrationId,
    | 'budget-plans-tree'
    | 'double-entry'
    | 'accounts-hierarchy'
    | 'transaction-entry'
    | 'drafts-trash'
    | 'receipt-storage'
    | 'budgets-pace'
    | 'splits-crossnet'
    | 'mcp-compact'
    | 'ai-providers'
    | 'mobile-hub'
    | 'selfhost-stack'
  >;
}) {
  const specs: Record<
    typeof id,
    { eyebrow: string; title: string; badge: string; cards: { icon: typeof Wallet; heading: string; text: string }[] }
  > = {
    'getting-started': {
      eyebrow: 'First 10 minutes',
      title: 'Five steps from empty book to live clarity',
      badge: '10 min setup',
      cards: [
        { icon: Wallet, heading: '1. Add a bank ledger', text: 'Enter today’s balance once as Opening Balance.' },
        { icon: Receipt, heading: '2. Log 1 real spend', text: 'Pick where it left from and what category it was for.' },
        { icon: PiggyBank, heading: '3. Set 1 budget & goal', text: 'Limit Food and track an Emergency fund.' },
      ],
    },
    'goals-linked': {
      eyebrow: 'Goal tracking',
      title: 'Real savings account sync + negative-balance confirmation',
      badge: 'Always honest',
      cards: [
        { icon: PiggyBank, heading: 'Linked savings ledger', text: 'Progress mirrors the real bank/RD balance; contributions record a real Transfer.' },
        { icon: CalendarClock, heading: 'Pace & same-month copy', text: 'Projects monthly savings required cleanly for this month or years ahead.' },
        { icon: AlertCircle, heading: 'Overdraft confirmation', text: 'Warns if contributing pushes your wallet below ₹0, with Proceed anyway.' },
      ],
    },
    'recurring-forecast': {
      eyebrow: 'Scheduled entries',
      title: 'Auto-post or Draft confirmation + 30-day cash forecast',
      badge: 'Catches missed days',
      cards: [
        { icon: CalendarClock, heading: 'Fixed or variable bills', text: 'Auto-post fixed EMIs/rent, or queue variable power bills as Drafts.' },
        { icon: RefreshCw, heading: 'Skip, pause, run now', text: 'Pause a subscription or skip one month without deleting history.' },
        { icon: Bell, heading: 'Feeds Safe to Spend', text: 'Upcoming bills subtract from liquid cash so you never overspend before payday.' },
      ],
    },
    'investments-fifo': {
      eyebrow: 'Portfolio math',
      title: 'Transfers, computed average buy price & FIFO capital gains',
      badge: 'Units × price',
      cards: [
        { icon: TrendingUp, heading: 'Buy = Asset transfer', text: 'Cash moves from Bank to Holding; average price computes automatically (amount ÷ qty).' },
        { icon: RefreshCw, heading: 'Daily quote refresh', text: 'Updates known tickers daily or accepts manual prices anytime.' },
        { icon: Scale, heading: 'Sell -> FIFO tax gains', text: 'Realised gains flow straight into your Tax Helper STCG/LTCG view.' },
      ],
    },
    'debts-emi': {
      eyebrow: 'Loans & cards',
      title: 'Card bill payments are transfers; EMIs split principal & interest',
      badge: 'No double count',
      cards: [
        { icon: Wallet, heading: 'Card purchase -> Expense', text: 'Counts as spending when you swipe and adds to Card Liability.' },
        { icon: ArrowRight, heading: 'Paying the bill -> Transfer', text: 'Moves money Bank -> Card to clear debt without counting as spending twice.' },
        { icon: Scale, heading: 'Loan EMI breakdown', text: 'Each EMI lowers principal liability and records interest expense accurately.' },
      ],
    },
    'networth-drilldown': {
      eyebrow: 'Tappable overview',
      title: 'Assets − Liabilities = Net Worth (tap any card to drill down)',
      badge: 'Daily snapshots',
      cards: [
        { icon: TrendingUp, heading: 'Net worth breakdown', text: 'Tap Assets or Liabilities on web/mobile to inspect every contributing ledger.' },
        { icon: Layers, heading: 'Cash Flow drill-down', text: 'Tap any monthly bar or category row to jump straight to underlying entries.' },
        { icon: Smartphone, heading: 'Custom card layout', text: 'Reorder or hide cards on web overview and mobile Home anytime.' },
      ],
    },
    'import-reconcile': {
      eyebrow: 'Bank statement matching',
      title: 'Upload CSV/XLSX/OFX -> deduplicate -> reconcile to zero gap',
      badge: '0 duplicate rows',
      cards: [
        { icon: FileSpreadsheet, heading: 'Preview & learn rules', text: 'Map bank columns once and auto-tag Swiggy, Salary, or Rent on future uploads.' },
        { icon: ShieldCheck, heading: 'Duplicate shield', text: 'Matching rows skip automatically so importing twice never doubles spending.' },
        { icon: CheckCircle2, heading: 'Zero-gap check', text: 'Match statement closing balance to spot forgotten bank fees or cash entries.' },
      ],
    },
    'reports-tax': {
      eyebrow: 'Statements & tax',
      title: 'Expandable Category -> Ledger reports & Old vs New Tax comparison',
      badge: 'Trial balance = 0',
      cards: [
        { icon: GitBranch, heading: 'Accordion reports', text: 'Inspect category subtotals first, then expand to see every ledger inside (mobile & web).' },
        { icon: FileSpreadsheet, heading: 'CSV, XLSX & Balance Sheet', text: 'Download clean workbooks or check Trial Balance debits = credits.' },
        { icon: Scale, heading: 'Old vs New tax estimate', text: 'Uses 80C/80D/HRA tags and FIFO investment gains to compare Indian tax regimes.' },
      ],
    },
    'finscript-flow': {
      eyebrow: 'FinScript pipeline',
      title: 'Trigger -> Sandboxed evaluation -> Atomic ledger write',
      badge: '100K step cap',
      cards: [
        { icon: CalendarClock, heading: 'Cron, event, or webhook', text: 'Run on schedule, after a transaction posts, or from an authenticated webhook.' },
        { icon: Zap, heading: 'Rehearse first', text: 'Dry-run prints logs and preview entries with zero database writes.' },
        { icon: ShieldCheck, heading: 'Standing confirmation', text: 'Confirmed automations log overdraft warnings in run history rather than halting.' },
      ],
    },
  };

  const spec = specs[id];
  return (
    <IllustrationFrame eyebrow={spec.eyebrow} title={spec.title} badge={spec.badge}>
      <div className="grid gap-2.5 sm:grid-cols-3">
        {spec.cards.map((card) => (
          <div key={card.heading} className="rounded-[11px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-3.5">
            <card.icon className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
            <p className="mt-2 text-[12.5px] font-semibold text-foreground">{card.heading}</p>
            <p className="mt-1 text-[11.5px] leading-5 text-muted-foreground">{card.text}</p>
          </div>
        ))}
      </div>
    </IllustrationFrame>
  );
}

export function GuideIllustration({ id }: { id: GuideIllustrationId }) {
  switch (id) {
    case 'budget-plans-tree':
      return <BudgetPlansTreeVisual />;
    case 'double-entry':
      return <DoubleEntryVisual />;
    case 'accounts-hierarchy':
      return <AccountsHierarchyVisual />;
    case 'transaction-entry':
      return <TransactionEntryVisual />;
    case 'drafts-trash':
      return <DraftsTrashVisual />;
    case 'receipt-storage':
      return <ReceiptStorageVisual />;
    case 'budgets-pace':
      return <BudgetsPaceVisual />;
    case 'splits-crossnet':
      return <SplitsCrossNetVisual />;
    case 'mcp-compact':
      return <McpCompactVisual />;
    case 'ai-providers':
      return <AiProvidersVisual />;
    case 'mobile-hub':
      return <MobileHubVisual />;
    case 'selfhost-stack':
      return <SelfHostStackVisual />;
    default:
      return <GenericFlowVisual id={id} />;
  }
}
