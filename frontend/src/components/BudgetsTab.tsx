import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Layers,
  PiggyBank,
  Plus,
  Search,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageHelpButton } from '@/components/system/PageGuide';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ResizableDialog } from '@/components/system/ResizableDialog';
import { useGetAccounts, type Account } from '../hooks/useQueries';
import {
  useAcknowledgeWarning,
  useBudgetPlans,
  useCreatePlan,
  useDeletePlan,
  usePlanCategories,
  usePlanWeeks,
  useSavePlanLines,
  useSaveWeeks,
  type PlanLinePayload,
  type PlanLineStatus,
  type PlanStatus,
  type PlanWarning,
  type WarningLevel,
} from '../hooks/useBudgetPlans';
import { planLineIssues, rootPercentTotal, toPlanLinesPayload } from '../lib/budget-lines';
import { categoryKey, categoryLabel, defaultCategoryNames, slugify } from '../lib/categories';
import { parseRupeesToPaiseDetailed, parseRupeesToPaiseString, PARSE_RUPEES_MESSAGES } from '@/lib/money';
import { extractServerError } from '@/lib/server-error';
import { formatINR } from '../lib/finance';
import { cn } from '@/lib/utils';
import { DatePicker } from '@/components/system/DatePicker';
import { ErrorState, SectionHeading, SkeletonBlock } from './overview/primitives';

const rupees = (paise: string | number | null | undefined) => formatINR(Number(paise ?? 0));
const toPaise = (value: string) => parseRupeesToPaiseString(value) ?? '0';
const percentInput = (value: number | null) => (value == null ? '' : String(Math.round(value * 100) / 100));

const warningCopy: Record<WarningLevel, { label: string; cls: string }> = {
  NONE: { label: '', cls: '' },
  SOFT: { label: 'Half spent', cls: 'bg-amber-500/12 text-amber-300 border-amber-500/30' },
  WATCH: { label: '80% used', cls: 'bg-orange-500/12 text-orange-300 border-orange-500/30' },
  HARD: { label: 'Over', cls: 'bg-rose-500/12 text-rose-300 border-rose-500/30' },
};

function MonthDial({ plan }: { plan: PlanStatus }) {
  const spent = Number(plan.totalSpentPaise);
  const target = Number(plan.totalTargetPaise) || 1;
  const share = Math.max(0, Math.min(1, spent / target));
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const unallocated = Number(plan.unallocatedPaise);
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-6">
      <div className="relative h-[136px] w-[136px] shrink-0" role="img" aria-label={`${Math.round(share * 100)} percent of the plan spent`}>
        <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
          <circle cx="64" cy="64" r={radius} fill="none" stroke="hsl(var(--muted))" strokeWidth="10" />
          <circle
            cx="64"
            cy="64"
            r={radius}
            fill="none"
            stroke={share >= 1 ? 'hsl(var(--destructive))' : share > 0.8 ? 'hsl(var(--warning))' : 'hsl(var(--primary))'}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - share)}
            className="motion-safe:transition-[stroke-dashoffset] duration-700 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="mono text-[20px] font-semibold tabular-nums text-foreground">{Math.round(share * 100)}%</span>
          <span className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground">of plan</span>
        </div>
      </div>
      <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-3 text-[12.5px]">
        <div>
          <dt className="text-muted-foreground">Income</dt>
          <dd className="mono text-[15px] font-semibold tabular-nums text-foreground">{rupees(plan.incomePaise)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Planned</dt>
          <dd className="mono text-[15px] font-semibold tabular-nums text-foreground">{rupees(plan.totalTargetPaise)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Spent</dt>
          <dd className="mono text-[15px] font-semibold tabular-nums text-foreground">{rupees(plan.totalSpentPaise)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{plan.daysLeft} days left</dt>
          <dd className="mono text-[15px] font-semibold tabular-nums text-foreground">{rupees(plan.totalRemainingPaise)}</dd>
        </div>
        <div className="col-span-2 border-t border-border pt-2">
          <dt className="text-muted-foreground">
            {plan.totalPercent > 0 ? `${plan.totalPercent}% allocated` : 'Unallocated'}
          </dt>
          <dd className={cn('mono text-[13px] tabular-nums', unallocated < 0 ? 'text-rose-300' : 'text-foreground')}>
            {rupees(unallocated)}
            {unallocated < 0 ? ' over income' : ' unallocated'}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function LineRow({
  line,
  depth,
  mode,
  expanded,
  onToggleExpand,
  onEdit,
}: {
  line: PlanLineStatus;
  depth: number;
  mode: PlanStatus['mode'];
  expanded?: boolean;
  onToggleExpand?: () => void;
  onEdit: (line: PlanLineStatus) => void;
}) {
  const level = warningCopy[line.warningLevel];
  const percentUsed = Math.round(line.percentUsed);
  const categoryNames = line.categoryNames ?? [];
  const hasCategories = (line.categoryKeys?.length ?? 0) > 0;
  const title = line.label ?? (categoryNames.length > 0 ? categoryNames.join(', ') : line.accountNames.join(', ') || 'Line');
  const grouped = line.label ? line.accountNames : [];
  const matchedCount = line.matchedAccountCount ?? line.accountNames.length;
  const childCount = line.children?.length ?? 0;
  const isAutoSummed = childCount > 0 && line.baseTargetPaise === '0';
  return (
    <div
      className={cn(
        'group rounded-sm border border-transparent px-2 py-2 transition-colors hover:border-border hover:bg-recessed',
        depth > 0 && 'relative ml-6 border-l-2 border-l-primary/35 pl-3 sm:ml-8',
      )}
    >
      <div className="flex items-center gap-2.5 sm:gap-3">
        {depth === 0 && childCount > 0 && onToggleExpand ? (
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            aria-label={expanded ? `Collapse ${title} sub-lines` : `Expand ${title} sub-lines`}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {expanded ? (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-[13px] font-medium text-foreground">{title}</p>
            {childCount > 0 ? (
              <span
                className="mono hidden shrink-0 items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] text-primary-strong sm:inline-flex"
                title={`Rolls up ${childCount} sub-line${childCount === 1 ? '' : 's'} plus any direct ledgers or categories assigned to this group`}
              >
                <Layers className="h-2.5 w-2.5" aria-hidden="true" />
                Group · {childCount}
              </span>
            ) : depth > 0 ? (
              <span className="mono hidden shrink-0 rounded-full border border-border bg-surface px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] text-muted-foreground sm:inline-flex">
                Sub-line
              </span>
            ) : hasCategories ? (
              <span
                className="mono hidden shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] text-primary-strong sm:inline-flex"
                title={`Dynamic category tracking: ${categoryNames.join(', ')}${line.accountNames.length > 0 ? ` (${line.accountNames.join(', ')})` : ' (no accounts yet)'}`}
              >
                <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                Dynamic · {matchedCount}
              </span>
            ) : grouped.length > 0 ? (
              <span
                className="mono hidden shrink-0 items-center gap-1 rounded-full border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] text-muted-foreground sm:inline-flex"
                title={grouped.join(', ')}
              >
                <Layers className="h-2.5 w-2.5" aria-hidden="true" />
                {grouped.length === 1 ? grouped[0] : `${grouped.length} accounts`}
              </span>
            ) : null}
            {line.rollover && line.rolloverCarryPaise !== '0' ? (
              <span className="mono rounded-full bg-primary/10 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] text-primary-strong">
                +{rupees(line.rolloverCarryPaise)} carried
              </span>
            ) : null}
            {line.warningLevel !== 'NONE' ? (
              <span className={cn('mono rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em]', level.cls)}>
                {level.label}
              </span>
            ) : null}
          </div>
          <p className="mono mt-0.5 text-[11px] tabular-nums text-muted-foreground">
            {depth === 0 && mode !== 'FIXED' && line.percent != null ? `${line.percent}% · ` : ''}
            {rupees(line.spentPaise)} of {rupees(line.effectiveTargetPaise)} · {rupees(line.remainingPaise)} left
            {isAutoSummed ? ' · auto-summed' : ''}
          </p>
        </div>
        <div className="hidden h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-muted sm:block sm:w-28" aria-hidden="true">
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-300',
              line.percentUsed > 100 ? 'bg-rose-400' : line.percentUsed > 80 ? 'bg-orange-400' : 'bg-primary'
            )}
            style={{ width: `${Math.min(100, percentUsed)}%` }}
          />
        </div>
        <span className="mono shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{percentUsed.toLocaleString('en-IN')}%</span>
        <Button
          variant="ghost"
          size="sm"
          className="h-8 w-8 shrink-0 p-0 opacity-100 transition-opacity focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
          onClick={() => onEdit(line)}
          aria-label={`Edit ${title}`}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function WeeklySpine({ planId, monthKey }: { planId: string; monthKey: string }) {
  const weeks = usePlanWeeks(planId, monthKey);
  const saveWeeks = useSaveWeeks(planId, monthKey);
  const [entries, setEntries] = useState<{ weekIndex: number; weekStart: string; amount: string }[]>([]);
  const [dirty, setDirty] = useState(false);

  const rows = dirty
    ? entries
    : (weeks.data ?? []).map((week) => ({ weekIndex: week.weekIndex, weekStart: week.weekStart.slice(0, 10), amount: String(Number(week.incomePaise) / 100) }));

  const addWeek = () => {
    const nextIndex = rows.length + 1;
    if (nextIndex > 6) return;
    setEntries([...rows, { weekIndex: nextIndex, weekStart: '', amount: '' }]);
    setDirty(true);
  };

  const [weekError, setWeekError] = useState<string | null>(null);

  const save = async () => {
    const bad = rows.find((row) => row.amount && !parseRupeesToPaiseDetailed(row.amount, { allowZero: true }).ok);
    if (bad) {
      const parsed = parseRupeesToPaiseDetailed(bad.amount, { allowZero: true });
      setWeekError(`Week ${bad.weekIndex}: ${parsed.ok ? 'enter a valid amount' : PARSE_RUPEES_MESSAGES[parsed.reason]}`);
      return;
    }
    setWeekError(null);
    try {
      await saveWeeks.mutateAsync(
        rows
          .filter((row) => row.amount)
          .map((row, index) => ({
            weekIndex: index + 1,
            weekStart: row.weekStart || new Date().toISOString().slice(0, 10),
            incomePaise: toPaise(row.amount),
          })),
      );
      toast.success('Weekly income saved');
      setDirty(false);
    } catch (error) {
      setWeekError(extractServerError(error, 'Could not save the weekly income').message);
    }
  };

  const total = rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);

  return (
    <section className="panel px-4 py-4 sm:px-5" aria-label="Weekly income">
      <div className="flex items-center justify-between">
        <p className="eyebrow flex items-center gap-1.5">
          <CalendarDays className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          Weekly income · {monthKey}
        </p>
        {dirty ? (
          <Button size="sm" variant="outline" onClick={save} disabled={saveWeeks.isPending}>
            {saveWeeks.isPending ? 'Saving…' : 'Save weeks'}
          </Button>
        ) : (
          <Button size="sm" variant="ghost" onClick={addWeek} disabled={rows.length >= 6}>
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            Week
          </Button>
        )}
      </div>
      {weekError && <p role="alert" className="mt-2 text-xs text-destructive">{weekError}</p>}
      {rows.length === 0 ? (
        <p className="mt-2 text-[12px] text-muted-foreground">
          Paid weekly? Add each week's take-home here and the plan spreads it across the spine.
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          {rows.map((row, index) => (
            <div key={row.weekIndex} className="flex items-center gap-2">
              <span className="mono w-14 shrink-0 text-[11px] uppercase tracking-[0.08em] text-muted-foreground">W{row.weekIndex}</span>
              <DatePicker
                label={`Week ${row.weekIndex} start date`}
                value={row.weekStart}
                onChange={(next) => {
                  const nextRows = [...rows];
                  nextRows[index] = { ...row, weekStart: next };
                  setEntries(nextRows);
                  setDirty(true);
                }}
                className="h-9 flex-1"
              />
              <Input
                inputMode="decimal"
                placeholder="₹"
                value={row.amount}
                onChange={(event) => {
                  const next = [...rows];
                  next[index] = { ...row, amount: event.target.value };
                  setEntries(next);
                  setDirty(true);
                }}
                className="h-9 w-24 text-right text-[12.5px] tabular-nums"
                aria-label={`Week ${row.weekIndex} income in rupees`}
              />
            </div>
          ))}
          <p className="mono pt-1 text-right text-[12px] tabular-nums text-muted-foreground">{formatINR(total * 100)} across weeks</p>
        </div>
      )}
    </section>
  );
}

/** Account sub-types arrive as slugs ('mutual-fund'); show them as words. */
const categoryOf = (account: Account) => {
  const raw = (account.subType ?? '').trim().replace(/[-_]+/g, ' ');
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Uncategorised';
};

const accountLabel = (account: Account | undefined, id: number) => account?.name ?? `Account ${id}`;

/** Every account type can carry a budget line; the hint says what that budget measures. */
const ACCOUNT_META: Record<string, { label: string; hint: string; order: number }> = {
  EXPENSE: { label: 'Expenses', hint: 'Counts what you spend', order: 0 },
  ASSET: { label: 'Assets & investments', hint: 'Counts what you pay in', order: 1 },
  LIABILITY: { label: 'Liabilities', hint: 'Counts repayments', order: 2 },
  INCOME: { label: 'Income', hint: 'Counts income received', order: 3 },
  EQUITY: { label: 'Equity', hint: 'Counts net movement', order: 4 },
};

/**
 * Categorised multi-select for the ledgers a budget line groups. Accounts are listed
 * under their type (expense, investment, …) and their own category, so a line can span
 * e.g. Groceries + Dining without losing which ledger the money came from. The panel is
 * inline rather than portalled: a popover rendered outside the editor dialog cannot
 * scroll, because the modal locks wheel events outside its own DOM.
 */
function AccountGroupPicker({
  value,
  accounts,
  usedBy,
  scopedAccountIds,
  scopedLabel,
  onChange,
}: {
  value: number[];
  accounts: Account[];
  usedBy: Map<number, string>;
  scopedAccountIds?: Set<number>;
  scopedLabel?: string;
  onChange: (next: number[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showAllAccounts, setShowAllAccounts] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const selected = useMemo(() => new Set(value), [value]);
  const byId = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts]);
  const isScoped = Boolean(scopedAccountIds && scopedAccountIds.size > 0);
  const activeAccounts = useMemo(() => {
    if (!isScoped || showAllAccounts || !scopedAccountIds) return accounts;
    return accounts.filter((account) => scopedAccountIds.has(account.id) || selected.has(account.id));
  }, [accounts, isScoped, scopedAccountIds, selected, showAllAccounts]);

  useEffect(() => {
    if (!open) return;
    // The editor body is a scroll container: bring the whole panel (footer included) into view.
    const frame = requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: 'nearest' }));
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = new Map<string, { type: string; typeLabel: string; typeHint: string; category: string; accounts: Account[] }>();
    for (const account of activeAccounts) {
      const type = (account.type ?? '').toUpperCase();
      const meta = ACCOUNT_META[type] ?? {
        label: type ? `${type[0]}${type.slice(1).toLowerCase()}` : 'Other',
        hint: 'Counts net movement',
        order: 99,
      };
      const category = categoryOf(account);
      if (
        needle &&
        !account.name.toLowerCase().includes(needle) &&
        !category.toLowerCase().includes(needle) &&
        !meta.label.toLowerCase().includes(needle)
      ) {
        continue;
      }
      const key = `${type}:${category}`;
      const row = rows.get(key) ?? { type, typeLabel: meta.label, typeHint: meta.hint, category, accounts: [] };
      row.accounts.push(account);
      rows.set(key, row);
    }
    const rank = (type: string) => ACCOUNT_META[type]?.order ?? 99;
    return [...rows.values()]
      .map((row) => ({ ...row, accounts: row.accounts.sort((a, b) => a.name.localeCompare(b.name)) }))
      .sort(
        (a, b) =>
          rank(a.type) - rank(b.type) ||
          (a.category === 'Uncategorised' ? 1 : b.category === 'Uncategorised' ? -1 : a.category.localeCompare(b.category)),
      );
  }, [activeAccounts, query]);

  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(accounts.filter((account) => next.has(account.id)).map((account) => account.id));
  };

  const toggleCategory = (list: Account[]) => {
    const allPicked = list.every((account) => selected.has(account.id));
    const next = new Set(selected);
    for (const account of list) {
      if (allPicked) next.delete(account.id);
      else next.add(account.id);
    }
    onChange(accounts.filter((account) => next.has(account.id)).map((account) => account.id));
  };

  const chips = value.map((id) => accountLabel(byId.get(id), id));

  return (
    <div ref={rootRef}>
        <button
          type="button"
          className={cn(
            'flex h-9 w-full min-w-0 items-center gap-1.5 rounded-sm border border-input bg-transparent px-2.5 text-left text-[12.5px] transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            open && 'border-primary/60'
          )}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((current) => !current)}
          aria-label={chips.length > 0 ? `Accounts grouped on this line: ${chips.join(', ')}` : 'Choose accounts to group on this line'}
        >
          {chips.length === 0 ? (
            <span className="truncate text-muted-foreground">Group accounts…</span>
          ) : (
            <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
              <span className="truncate text-foreground">{chips[0]}</span>
              {chips.length > 1 ? (
                <span className="mono shrink-0 rounded-full bg-primary/12 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] text-primary-strong">
                  +{chips.length - 1}
                </span>
              ) : null}
            </span>
          )}
          <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
      {open ? (
        <div
          id={panelId}
          ref={panelRef}
          className="mb-2 mt-1.5 overflow-hidden rounded-sm border border-border bg-popover shadow-lifted"
        >
        <div className="space-y-2 border-b border-border p-2.5">
          {isScoped ? (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate text-muted-foreground">
                {showAllAccounts
                  ? 'Showing all accounts'
                  : `Showing accounts in ${scopedLabel ?? 'parent group'}`}
              </span>
              <button
                type="button"
                onClick={() => setShowAllAccounts((cur) => !cur)}
                className="shrink-0 font-medium text-primary-strong hover:underline"
              >
                {showAllAccounts ? 'Parent only' : 'Show all'}
              </button>
            </div>
          ) : null}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search accounts or categories"
              className="h-8 pl-8 text-[12.5px]"
              aria-label="Search accounts"
            />
          </div>
        </div>
        <div className="max-h-[min(18rem,42dvh)] overflow-y-auto overscroll-contain p-1.5">
          {groups.length === 0 ? (
            <p className="px-2 py-6 text-center text-[12px] text-muted-foreground">
              {accounts.length === 0 ? 'No accounts yet.' : <>No account matches “{query}”.</>}
            </p>
          ) : (
            groups.map((group, index) => {
              const allPicked = group.accounts.every((account) => selected.has(account.id));
              const startsType = index === 0 || groups[index - 1].type !== group.type;
              return (
                <div key={`${group.type}:${group.category}`} role="group" aria-label={`${group.typeLabel} · ${group.category}`}>
                  {startsType ? (
                    <div className={cn('flex flex-col gap-0.5 px-1.5 pb-1 pt-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-2', index > 0 && 'mt-1 border-t border-border')}>
                      <p className="mono text-[9.5px] uppercase tracking-[0.1em] text-foreground/70">{group.typeLabel}</p>
                      <span className="mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground/70 sm:text-right">{group.typeHint}</span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between px-1.5 pb-1 pt-1.5">
                    <p className={cn('text-[10.5px] text-muted-foreground', startsType && 'font-medium text-foreground/70')}>{group.category}</p>
                    <button
                      type="button"
                      onClick={() => toggleCategory(group.accounts)}
                      className="mono rounded-full px-1.5 py-0.5 text-[9.5px] uppercase tracking-[0.08em] text-primary-strong transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {allPicked ? 'Clear' : 'All'}
                    </button>
                  </div>
                  {group.accounts.map((account) => {
                    const takenBy = usedBy.get(account.id);
                    const checked = selected.has(account.id);
                    return (
                      <label
                        key={account.id}
                        className={cn(
                          'flex min-h-[36px] cursor-pointer items-center gap-2.5 rounded-sm px-1.5 py-1.5 transition-colors hover:bg-recessed',
                          takenBy && !checked && 'opacity-55'
                        )}
                      >
                        <Checkbox checked={checked} onCheckedChange={() => toggle(account.id)} aria-label={account.name} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[12.5px] text-foreground [overflow-wrap:anywhere]">{account.name}</span>
                          {takenBy && !checked ? (
                            <span className="block text-[10.5px] text-muted-foreground [overflow-wrap:anywhere]">Already in “{takenBy}”</span>
                          ) : null}
                        </span>
                        {checked ? <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" /> : null}
                      </label>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border px-2.5 py-2">
          <span className="mono min-w-0 truncate text-[10.5px] tabular-nums text-muted-foreground">
            {value.length === 0 ? 'No accounts selected' : `${value.length} account${value.length === 1 ? '' : 's'} grouped`}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {value.length > 0 ? (
              <button
                type="button"
                onClick={() => onChange([])}
                className="mono rounded-full px-2 py-1 text-[10px] uppercase leading-4 tracking-[0.08em] text-muted-foreground transition-colors hover:bg-recessed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Clear
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="mono rounded-full bg-primary-solid px-2.5 py-1 text-[10px] uppercase leading-4 tracking-[0.08em] text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Done
            </button>
          </div>
        </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Multi-select for dynamic category keys (`Account.subType`). Any account added later
 * under a selected category is automatically counted by this budget line.
 */
function CategoryGroupPicker({
  value,
  accounts,
  usedBy,
  onChange,
}: {
  value: string[];
  accounts: Account[];
  usedBy: Map<string, string>;
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const selected = useMemo(() => new Set(value), [value]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: 'nearest' }));
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const options = useMemo(() => {
    const map = new Map<string, { key: string; label: string; type: string; typeLabel: string; count: number; accountNames: string[] }>();
    for (const name of defaultCategoryNames('EXPENSE')) {
      const key = slugify(name);
      if (!key) continue;
      map.set(key, {
        key,
        label: categoryLabel(key),
        type: 'EXPENSE',
        typeLabel: ACCOUNT_META.EXPENSE.label,
        count: 0,
        accountNames: [],
      });
    }
    for (const account of accounts) {
      const key = categoryKey(account.subType);
      if (!key || key === 'category') continue;
      const type = (account.type ?? 'EXPENSE').toUpperCase();
      const meta = ACCOUNT_META[type] ?? { label: type, hint: '', order: 99 };
      const existing = map.get(key) ?? {
        key,
        label: categoryLabel(account.subType),
        type,
        typeLabel: meta.label,
        count: 0,
        accountNames: [],
      };
      existing.count += 1;
      existing.accountNames.push(account.name);
      map.set(key, existing);
    }
    const needle = query.trim().toLowerCase();
    const rank = (type: string) => ACCOUNT_META[type]?.order ?? 99;
    return [...map.values()]
      .filter((item) => !needle || item.label.toLowerCase().includes(needle) || item.key.includes(needle) || item.typeLabel.toLowerCase().includes(needle))
      .sort((a, b) => rank(a.type) - rank(b.type) || b.count - a.count || a.label.localeCompare(b.label));
  }, [accounts, query]);

  const grouped = useMemo(() => {
    const groups: { type: string; typeLabel: string; items: typeof options }[] = [];
    for (const item of options) {
      const last = groups[groups.length - 1];
      if (last && last.type === item.type) last.items.push(item);
      else groups.push({ type: item.type, typeLabel: item.typeLabel, items: [item] });
    }
    return groups;
  }, [options]);

  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange([...next]);
  };

  const matchedTotal = useMemo(() => {
    if (selected.size === 0) return 0;
    return accounts.filter((account) => selected.has(categoryKey(account.subType))).length;
  }, [accounts, selected]);

  const chips = value.map((key) => categoryLabel(key));

  return (
    <div ref={rootRef}>
      <button
        type="button"
        className={cn(
          'flex h-9 w-full min-w-0 items-center gap-1.5 rounded-sm border border-input bg-transparent px-2.5 text-left text-[12.5px] transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          open && 'border-primary/60',
        )}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        aria-label={chips.length > 0 ? `Categories tracked dynamically: ${chips.join(', ')}` : 'Choose categories to track dynamically'}
      >
        {chips.length === 0 ? (
          <span className="truncate text-muted-foreground">Select categories…</span>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
            <Sparkles className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate text-foreground">{chips[0]}</span>
            {chips.length > 1 ? (
              <span className="mono shrink-0 rounded-full bg-primary/12 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] text-primary-strong">
                +{chips.length - 1}
              </span>
            ) : null}
          </span>
        )}
        <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open ? (
        <div
          id={panelId}
          ref={panelRef}
          className="mb-2 mt-1.5 overflow-hidden rounded-sm border border-border bg-popover shadow-lifted"
        >
          <div className="space-y-1.5 border-b border-border p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search categories"
                className="h-8 pl-8 text-[12.5px]"
                aria-label="Search categories"
              />
            </div>
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Sparkles className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
              Dynamic: new accounts added under selected categories are tracked automatically.
            </p>
          </div>
          <div className="max-h-[min(18rem,42dvh)] overflow-y-auto overscroll-contain p-1.5">
            {grouped.length === 0 ? (
              <p className="px-2 py-6 text-center text-[12px] text-muted-foreground">No category matches “{query}”.</p>
            ) : (
              grouped.map((group, groupIndex) => (
                <div key={group.type} role="group" aria-label={group.typeLabel}>
                  <div className={cn('px-1.5 pb-1 pt-2', groupIndex > 0 && 'mt-1 border-t border-border')}>
                    <p className="mono text-[9.5px] uppercase tracking-[0.1em] text-foreground/70">{group.typeLabel}</p>
                  </div>
                  {group.items.map((item) => {
                    const takenBy = usedBy.get(item.key);
                    const checked = selected.has(item.key);
                    return (
                      <label
                        key={item.key}
                        className={cn(
                          'flex min-h-[36px] cursor-pointer items-center gap-2.5 rounded-sm px-1.5 py-1.5 transition-colors hover:bg-recessed',
                          takenBy && !checked && 'opacity-55',
                        )}
                      >
                        <Checkbox checked={checked} onCheckedChange={() => toggle(item.key)} aria-label={item.label} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[12.5px] text-foreground [overflow-wrap:anywhere]">{item.label}</span>
                          <span className="block text-[10.5px] text-muted-foreground [overflow-wrap:anywhere]">
                            {item.count === 0
                              ? '0 accounts yet'
                              : `${item.count} account${item.count === 1 ? '' : 's'} · ${item.accountNames.slice(0, 3).join(', ')}${item.accountNames.length > 3 ? '…' : ''}`}
                            {takenBy && !checked ? ` · Already in “${takenBy}”` : ''}
                          </span>
                        </span>
                        {checked ? <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" /> : null}
                      </label>
                    );
                  })}
                </div>
              ))
            )}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-border px-2.5 py-2">
            <span className="mono min-w-0 truncate text-[10.5px] tabular-nums text-muted-foreground">
              {value.length === 0
                ? 'No categories selected'
                : `${value.length} categor${value.length === 1 ? 'y' : 'ies'} · ${matchedTotal} live account${matchedTotal === 1 ? '' : 's'}`}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {value.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="mono rounded-full px-2 py-1 text-[10px] uppercase leading-4 tracking-[0.08em] text-muted-foreground transition-colors hover:bg-recessed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Clear
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="mono rounded-full bg-primary-solid px-2.5 py-1 text-[10px] uppercase leading-4 tracking-[0.08em] text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface LineDraft {
  key: string;
  id?: string;
  trackMode: 'ACCOUNTS' | 'CATEGORIES';
  accountIds: number[];
  categoryKeys: string[];
  label: string;
  percent: string;
  target: string;
  rollover: boolean;
  cap: string;
  parentId: string | null;
}

let draftSeq = 0;
function makeLineUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

const draftFromLine = (line?: PlanLineStatus, parentId: string | null = null): LineDraft => {
  const categoryKeys = line?.categoryKeys ?? [];
  const accountIds = line?.accountIds ?? [];
  return {
    key: `d${draftSeq++}`,
    id: line?.id,
    trackMode: categoryKeys.length > 0 ? 'CATEGORIES' : 'ACCOUNTS',
    accountIds,
    categoryKeys,
    label: line?.label ?? '',
    percent: percentInput(line?.percent ?? null),
    target: line && line.baseTargetPaise !== '0' ? String(Number(line.baseTargetPaise) / 100) : '',
    rollover: line?.rollover ?? false,
    cap: line && (line as unknown as { rolloverCapPaise?: string }).rolloverCapPaise ? String(Number((line as unknown as { rolloverCapPaise: string }).rolloverCapPaise) / 100) : '',
    parentId: line?.parentId ?? parentId,
  };
};

function flattenForEdit(lines: PlanLineStatus[]): PlanLineStatus[] {
  return lines.flatMap((line) => [line, ...flattenForEdit(line.children)]);
}

function AddUnbudgetedDialog({
  plan,
  category,
  onClose,
}: {
  plan: PlanStatus;
  category: { accountId: number; name: string; spentPaise: string };
  onClose: () => void;
}) {
  const { data: accounts = [] } = useGetAccounts();
  const save = useSavePlanLines(plan.id);
  const acc = accounts.find((a) => a.id === category.accountId);
  const catKey = acc ? categoryKey(acc.subType) : '';
  const canTrackCategory = Boolean(catKey && catKey !== 'other');
  const categoryLiveCount = canTrackCategory
    ? accounts.filter((a) => a.type === 'EXPENSE' && categoryKey(a.subType) === catKey).length
    : 0;
  const remainingPercent = Math.max(0, Math.round((100 - (plan.totalPercent ?? 0)) * 100) / 100);
  const spentRupees = Math.ceil(Number(category.spentPaise) / 100 / 100) * 100;

  const [trackMode, setTrackMode] = useState<'ACCOUNT' | 'CATEGORY'>('ACCOUNT');
  const [label, setLabel] = useState(category.name);
  const [parentId, setParentId] = useState<string>('');
  const [percent, setPercent] = useState(() => {
    const income = Number(plan.incomePaise);
    const spent = Number(category.spentPaise);
    if (plan.mode === 'FIXED' || income <= 0 || spent <= 0) return '';
    return String(Math.min(remainingPercent, Math.max(1, Math.round((spent / income) * 100))));
  });
  const [target, setTarget] = useState(plan.mode !== 'PERCENT' && spentRupees > 0 ? String(spentRupees) : '');
  const [rollover, setRollover] = useState(plan.rolloverDefault);
  const [error, setError] = useState<string | null>(null);

  const allLines = flattenForEdit(plan.lines);
  const existingAccountLines = allLines.filter((l) => (l.categoryKeys?.length ?? 0) === 0);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const isDynamic = trackMode === 'CATEGORY' && canTrackCategory;
    const baseDrafts: LineDraft[] = allLines.map((line) => draftFromLine(line));
    const newDraft: LineDraft = {
      key: `new-${Date.now()}`,
      parentId: parentId || null,
      trackMode: isDynamic ? 'CATEGORIES' : 'ACCOUNTS',
      accountIds: isDynamic ? [] : [category.accountId],
      categoryKeys: isDynamic ? [catKey] : [],
      label: label.trim() || (isDynamic ? categoryLabel(catKey) : category.name),
      percent: parentId ? '' : percent,
      target,
      rollover,
      cap: '',
    };
    const nextDrafts = [...baseDrafts, newDraft];
    const nextPct = rootPercentTotal(nextDrafts);
    if (plan.mode !== 'FIXED' && nextPct > 100) {
      setError(`Allocation would be ${Math.round(nextPct * 10) / 10}% (over 100%). Lower the % or place under a group.`);
      return;
    }
    setError(null);
    try {
      await save.mutateAsync({ version: plan.version, lines: toPlanLinesPayload(nextDrafts, plan.mode) });
      toast.success(`Added ${newDraft.label} to ${plan.name}`);
      onClose();
    } catch (err) {
      setError(extractServerError(err, 'Could not add budget line').message);
    }
  };

  const attachToExisting = async (line: PlanLineStatus) => {
    const nextDrafts: LineDraft[] = allLines.map((entry) => {
      const d = draftFromLine(entry);
      if (entry.id !== line.id) return d;
      return { ...d, accountIds: Array.from(new Set([...d.accountIds, category.accountId])) };
    });
    try {
      await save.mutateAsync({ version: plan.version, lines: toPlanLinesPayload(nextDrafts, plan.mode) });
      toast.success(`Added ${category.name} to ${line.label || 'line'}`);
      onClose();
    } catch (err) {
      setError(extractServerError(err, 'Could not attach to that line').message);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(460px,95vw)]">
        <DialogHeader>
          <DialogTitle>Budget {category.name}</DialogTitle>
          <DialogDescription>
            Spent {rupees(category.spentPaise)} this period · create a new line in {plan.name} or attach it to an existing line.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
          {canTrackCategory ? (
            <div className="space-y-1.5">
              <Label>Track by</Label>
              <div className="grid grid-cols-2 gap-1 rounded-sm border border-border bg-recessed p-0.5">
                <button
                  type="button"
                  onClick={() => { setTrackMode('ACCOUNT'); setLabel(category.name); }}
                  className={cn(
                    'rounded-[3px] px-2 py-1.5 text-[12px] font-medium transition-colors',
                    trackMode === 'ACCOUNT' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  This account
                </button>
                <button
                  type="button"
                  onClick={() => { setTrackMode('CATEGORY'); setLabel(categoryLabel(catKey)); }}
                  className={cn(
                    'rounded-[3px] px-2 py-1.5 text-[12px] font-medium transition-colors',
                    trackMode === 'CATEGORY' ? 'bg-background text-primary-strong shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  All {categoryLabel(catKey)} ({categoryLiveCount})
                </button>
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="unb-label">Line name</Label>
            <Input id="unb-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} />
          </div>

          {plan.lines.length > 0 ? (
            <div className="space-y-1.5">
              <Label htmlFor="unb-parent">Place in plan</Label>
              <Select value={parentId || '__root__'} onValueChange={(v) => setParentId(v === '__root__' ? '' : v)}>
                <SelectTrigger id="unb-parent">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__root__">Top-level line</SelectItem>
                  {plan.lines.map((g) => (
                    <SelectItem key={g.id} value={g.id}>
                      Under {g.label || g.accountNames.join(', ') || 'Group'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            {plan.mode !== 'FIXED' && !parentId ? (
              <div className="flex-1 space-y-1">
                <Label htmlFor="unb-pct">% of income ({remainingPercent}% left)</Label>
                <Input id="unb-pct" inputMode="decimal" placeholder="10" value={percent} onChange={(e) => setPercent(e.target.value)} />
              </div>
            ) : null}
            {plan.mode !== 'PERCENT' || parentId ? (
              <div className="flex-1 space-y-1">
                <Label htmlFor="unb-target">{parentId ? 'Sub-limit (₹ optional)' : 'Target (₹)'}</Label>
                <Input id="unb-target" inputMode="decimal" placeholder="0" value={target} onChange={(e) => setTarget(e.target.value)} />
              </div>
            ) : null}
          </div>

          <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <input type="checkbox" checked={rollover} onChange={(e) => setRollover(e.target.checked)} className="accent-[hsl(var(--primary))]" />
            Roll over unspent amount
          </label>

          {existingAccountLines.length > 0 && trackMode === 'ACCOUNT' ? (
            <div className="space-y-1.5 border-t border-border pt-3">
              <p className="mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Or add to an existing line</p>
              <div className="flex flex-wrap gap-1.5">
                {existingAccountLines.map((line) => (
                  <Button
                    key={line.id}
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={save.isPending}
                    onClick={() => void attachToExisting(line)}
                  >
                    <Plus className="mr-1 h-3 w-3" aria-hidden="true" />
                    {line.label || line.accountNames.join(', ') || 'Line'}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Adding…' : 'Add budget line'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Removing a group removes the lines under it, so no child is left pointing at a missing parent. */
function withoutLine(drafts: LineDraft[], key: string): LineDraft[] {
  const removed = new Set<string>();
  const target = drafts.find((draft) => draft.key === key);
  if (target?.id) removed.add(target.id);
  let grew = removed.size > 0;
  while (grew) {
    grew = false;
    for (const draft of drafts) {
      if (draft.id && draft.parentId && removed.has(draft.parentId) && !removed.has(draft.id)) {
        removed.add(draft.id);
        grew = true;
      }
    }
  }
  return drafts.filter((draft) => draft.key !== key && !(draft.id && removed.has(draft.id)));
}

function PlanEditor({ plan, onClose }: { plan: PlanStatus; onClose: () => void }) {
  const { data: accounts = [] } = useGetAccounts();
  const save = useSavePlanLines(plan.id);
  const [drafts, setDrafts] = useState<LineDraft[]>(() =>
    flattenForEdit(plan.lines).map((line) => draftFromLine(line)),
  );
  // Children spend their parent's share of income, so only top-level lines count toward 100%.
  const percentTotal = rootPercentTotal(drafts);
  const overHundred = plan.mode !== 'FIXED' && percentTotal > 100;

  const draftById = useMemo(() => new Map(drafts.filter((draft) => draft.id).map((draft) => [draft.id!, draft])), [drafts]);

  const usedBy = useMemo(() => {
    const owners = new Map<number, string>();
    for (const draft of drafts) {
      const name =
        draft.label.trim() ||
        draft.accountIds.map((id) => accounts.find((a) => a.id === id)?.name).filter(Boolean).join(', ') ||
        draft.categoryKeys.map((key) => categoryLabel(key)).join(', ') ||
        'another line';
      for (const id of draft.accountIds) if (!owners.has(id)) owners.set(id, name);
    }
    return owners;
  }, [drafts, accounts]);

  const usedCategoryBy = useMemo(() => {
    const owners = new Map<string, string>();
    for (const draft of drafts) {
      const name =
        draft.label.trim() ||
        draft.categoryKeys.map((key) => categoryLabel(key)).join(', ') ||
        'another line';
      for (const key of draft.categoryKeys) if (!owners.has(key)) owners.set(key, name);
    }
    return owners;
  }, [drafts]);

  const update = (key: string, patch: Partial<LineDraft>) =>
    setDrafts((current) => current.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));

  const addSubLine = (parentKey: string) => {
    setDrafts((current) => {
      const parentIdx = current.findIndex((d) => d.key === parentKey);
      if (parentIdx === -1) return current;
      const parent = current[parentIdx];
      const ensuredParentId = parent.id ?? makeLineUuid();
      const updated = parent.id
        ? [...current]
        : current.map((d) => (d.key === parentKey ? { ...d, id: ensuredParentId } : d));
      let insertAt = parentIdx + 1;
      while (insertAt < updated.length && updated[insertAt].parentId === ensuredParentId) {
        insertAt += 1;
      }
      const child: LineDraft = { ...draftFromLine(undefined, ensuredParentId), id: makeLineUuid(), rollover: parent.rollover };
      updated.splice(insertAt, 0, child);
      return updated;
    });
  };

  const promoteToRoot = (key: string) => {
    update(key, { parentId: null });
  };

  const [showGroupGuide, setShowGroupGuide] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const issues = planLineIssues(drafts);
  const issueFor = (index: number, field: 'percent' | 'target' | 'cap') =>
    issues.find((issue) => issue.index === index && issue.field === field);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (overHundred) {
      setFormError('Percentages add up to more than 100%.');
      return;
    }
    if (issues.length > 0) {
      const first = issues[0];
      setFormError(`Line ${first.index + 1}: ${first.message}`);
      document.getElementById(`plan-line-${first.index}-${first.field}`)?.focus();
      return;
    }
    setFormError(null);
    const payload: PlanLinePayload[] = toPlanLinesPayload(drafts, plan.mode);
    try {
      await save.mutateAsync({ version: plan.version, lines: payload });
      toast.success('Plan saved');
      onClose();
    } catch (error) {
      const info = extractServerError(error, 'Could not save the plan');
      setFormError(info.code === 'VERSION_CONFLICT' ? 'This plan changed elsewhere. Reopen it and try again.' : info.message);
    }
  };

  return (
    <ResizableDialog
      id="budget-plan-editor"
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Edit ${plan.name}`}
      description="Percent lines follow this month's income; fixed lines stay put."
      defaultWidth={680}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <p className={cn('mono text-[12px] tabular-nums', overHundred ? 'text-rose-300' : 'text-muted-foreground')}>
            {plan.mode !== 'FIXED' ? `${Math.round(percentTotal * 100) / 100}% of 100% allocated` : `${drafts.length} lines`}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="budget-plan-form" disabled={save.isPending || overHundred}>
              {save.isPending ? 'Saving…' : 'Save plan'}
            </Button>
          </div>
        </div>
      }
    >
      <form id="budget-plan-form" onSubmit={(event) => void submit(event)} noValidate className="space-y-2.5">
        <div className="rounded-sm border border-border bg-surface/60">
          <button
            type="button"
            onClick={() => setShowGroupGuide((cur) => !cur)}
            aria-expanded={showGroupGuide}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px] font-medium text-foreground transition-colors hover:bg-recessed"
          >
            <span className="flex items-center gap-2">
              <Layers className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              How groups &amp; sub-lines work
            </span>
            <ChevronDown
              className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform duration-200', showGroupGuide && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
          {showGroupGuide ? (
            <div className="space-y-2 border-t border-border px-3 py-2.5 text-[12px] text-muted-foreground">
              <p>
                Use a <span className="font-medium text-foreground">sub-line</span> to split one big budget into smaller caps without double-counting:
              </p>
              <div className="rounded-sm border border-border bg-background/70 px-3 py-2 font-mono text-[11.5px] leading-relaxed text-foreground">
                <div>Food &amp; Dining <span className="text-muted-foreground">— ₹15,000 (or ₹0 to auto-sum)</span></div>
                <div className="ml-4 border-l-2 border-primary/35 pl-2.5 text-muted-foreground">
                  <div><span className="text-foreground">Groceries</span> — ₹9,000</div>
                  <div><span className="text-foreground">Dining Out</span> — ₹6,000</div>
                </div>
              </div>
              <p className="text-[11px]">
                Spending rolls up automatically into the group total. Only top-level lines count toward 100% of your income.
              </p>
            </div>
          ) : null}
        </div>
        {formError && <p role="alert" className="text-xs text-destructive">{formError}</p>}
        {drafts.map((draft, draftIndex) => {
          const parent = draft.parentId ? draftById.get(draft.parentId) : undefined;
          const childDrafts = draft.id ? drafts.filter((entry) => entry.parentId === draft.id) : [];
          const childCount = childDrafts.length;
          const childTargetSum = childDrafts.reduce((sum, entry) => {
            const parsed = Number.parseFloat(entry.target);
            return sum + (Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
          }, 0);
          const ownTarget = Number.parseFloat(draft.target);
          const hasOwnTarget = Number.isFinite(ownTarget) && ownTarget > 0;
          const subLinesExceed = hasOwnTarget && childTargetSum > ownTarget;
          return (
          <div
            key={draft.key}
            className={cn(
              'space-y-2 rounded-sm border border-border p-2.5 transition-colors',
              parent && 'ml-5 border-l-2 border-l-primary/45 bg-surface/40',
              childCount > 0 && 'border-primary/30 bg-primary/[0.03]',
            )}
          >
            {parent ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="mono text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">
                  Sub-line of <span className="text-foreground">{parent.label.trim() || 'group'}</span> · uses parent&apos;s share
                </p>
                <button
                  type="button"
                  onClick={() => promoteToRoot(draft.key)}
                  className="text-[11px] font-medium text-primary-strong hover:underline"
                >
                  Move to top level
                </button>
              </div>
            ) : childCount > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="mono text-[9.5px] uppercase tracking-[0.1em] text-primary-strong">
                  Group · {childCount} sub-line{childCount === 1 ? '' : 's'}
                </p>
                <span className={cn('mono text-[10.5px] tabular-nums', subLinesExceed ? 'text-amber-400' : 'text-muted-foreground')}>
                  {hasOwnTarget
                    ? `Sub-lines: ₹${childTargetSum.toLocaleString('en-IN')} / ₹${ownTarget.toLocaleString('en-IN')}${subLinesExceed ? ' (exceeds limit)' : ''}`
                    : childTargetSum > 0
                      ? `Auto-sums to ₹${childTargetSum.toLocaleString('en-IN')}`
                      : 'Leave ₹0 to auto-sum sub-lines'}
                </span>
              </div>
            ) : null}
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="mono block text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">
                    {draft.trackMode === 'CATEGORIES' ? 'Categories (dynamic)' : 'Accounts in this line'}
                  </span>
                  <div
                    role="tablist"
                    aria-label="Line tracking mode"
                    className="inline-flex rounded-sm border border-border bg-recessed p-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={draft.trackMode === 'ACCOUNTS'}
                      onClick={() => update(draft.key, { trackMode: 'ACCOUNTS', categoryKeys: [] })}
                      className={cn(
                        'mono rounded-[3px] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] transition-colors',
                        draft.trackMode === 'ACCOUNTS'
                          ? 'bg-background text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Accounts
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={draft.trackMode === 'CATEGORIES'}
                      onClick={() => update(draft.key, { trackMode: 'CATEGORIES', accountIds: [] })}
                      className={cn(
                        'mono rounded-[3px] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] transition-colors',
                        draft.trackMode === 'CATEGORIES'
                          ? 'bg-background text-primary-strong shadow-sm'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Categories
                    </button>
                  </div>
                </div>
                {draft.trackMode === 'CATEGORIES' ? (
                  <CategoryGroupPicker
                    value={draft.categoryKeys}
                    accounts={accounts}
                    usedBy={new Map([...usedCategoryBy].filter(([key]) => !draft.categoryKeys.includes(key)))}
                    onChange={(next) => {
                      const autoLabel = !draft.label.trim() && next.length === 1 ? categoryLabel(next[0]) : draft.label;
                      update(draft.key, { categoryKeys: next, label: autoLabel });
                    }}
                  />
                ) : (
                  <AccountGroupPicker
                    value={draft.accountIds}
                    accounts={accounts}
                    usedBy={new Map([...usedBy].filter(([id]) => !draft.accountIds.includes(id)))}
                    scopedAccountIds={
                      parent
                        ? (() => {
                            const matched = new Set<number>();
                            for (const id of parent.accountIds) matched.add(id);
                            if (parent.categoryKeys.length > 0) {
                              for (const acc of accounts) {
                                if (parent.categoryKeys.includes(categoryKey(acc.subType))) {
                                  matched.add(acc.id);
                                }
                              }
                            }
                            return matched.size > 0 ? matched : undefined;
                          })()
                        : undefined
                    }
                    scopedLabel={parent?.label.trim() || 'parent group'}
                    onChange={(next) => update(draft.key, { accountIds: next })}
                  />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <span className="mono block text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">Line name</span>
                <Input
                  value={draft.label}
                  onChange={(event) => update(draft.key, { label: event.target.value })}
                  placeholder="Food"
                  maxLength={80}
                  className="h-9 text-[12.5px]"
                  aria-label="Line name"
                />
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="mt-4 h-9 w-9 shrink-0 p-0 text-muted-foreground hover:text-rose-300"
                onClick={() => setDrafts((current) => withoutLine(current, draft.key))}
                aria-label={`Remove ${draft.label || 'line'}`}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {plan.mode !== 'FIXED' && !parent ? (
                <Input
                  id={`plan-line-${draftIndex}-percent`}
                  inputMode="decimal"
                  placeholder="%"
                  value={draft.percent}
                  onChange={(event) => update(draft.key, { percent: event.target.value })}
                  className="h-9 w-20 text-right text-[12.5px] tabular-nums"
                  aria-label="Percent of income"
                  aria-invalid={Boolean(issueFor(draftIndex, 'percent')) || undefined}
                  aria-describedby={issueFor(draftIndex, 'percent') ? `plan-line-${draftIndex}-percent-error` : undefined}
                />
              ) : null}
              <Input
                id={`plan-line-${draftIndex}-target`}
                inputMode="decimal"
                placeholder={parent ? '₹ sub-limit' : childCount > 0 ? '₹ group cap' : '₹ fixed'}
                value={draft.target}
                onChange={(event) => update(draft.key, { target: event.target.value })}
                className="h-9 w-28 text-right text-[12.5px] tabular-nums"
                aria-label="Fixed amount in rupees"
                aria-invalid={Boolean(issueFor(draftIndex, 'target')) || undefined}
                aria-describedby={issueFor(draftIndex, 'target') ? `plan-line-${draftIndex}-target-error` : undefined}
              />
              <label className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={draft.rollover}
                  onChange={(event) => update(draft.key, { rollover: event.target.checked })}
                  className="accent-[hsl(var(--primary))]"
                  aria-label="Roll over unspent amount"
                />
                Roll over
              </label>
              {!parent && drafts.length < 100 ? (
                <button
                  type="button"
                  onClick={() => addSubLine(draft.key)}
                  className="ml-auto inline-flex items-center gap-1 rounded-sm px-2 py-1 text-[11px] font-medium text-primary-strong transition-colors hover:bg-primary/10"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  Add sub-line
                </button>
              ) : null}
              {draft.trackMode === 'CATEGORIES' && draft.categoryKeys.length > 0 ? (
                <span className="mono inline-flex items-center gap-1 text-[10.5px] tabular-nums text-primary-strong">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  Dynamic · {accounts.filter((a) => draft.categoryKeys.includes(categoryKey(a.subType))).length} live account{accounts.filter((a) => draft.categoryKeys.includes(categoryKey(a.subType))).length === 1 ? '' : 's'}
                </span>
              ) : draft.accountIds.length > 1 ? (
                <span className="mono text-[10.5px] tabular-nums text-muted-foreground">
                  {draft.accountIds.length} ledgers share one budget
                </span>
              ) : childCount > 0 && draft.accountIds.length === 0 && draft.categoryKeys.length === 0 ? (
                <span className="text-[10.5px] text-muted-foreground">
                  Folder only (tracks its sub-lines)
                </span>
              ) : null}
            </div>
          </div>
          );
        })}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setDrafts((current) => [...current, draftFromLine()])}
          disabled={drafts.length >= 100}
        >
          <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Add line
        </Button>
      </form>
    </ResizableDialog>
  );
}

function NewPlanDialog({
  monthKey,
  onCreated,
  onClose,
}: {
  monthKey: string;
  onCreated?: (planId: string) => void;
  onClose: () => void;
}) {
  const create = useCreatePlan();
  const [name, setName] = useState('Monthly plan');
  const [mode, setMode] = useState<'PERCENT' | 'FIXED' | 'HYBRID'>('PERCENT');
  const [rollover, setRollover] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setFormError('Name the plan.');
      document.getElementById('plan-name')?.focus();
      return;
    }
    setFormError(null);
    try {
      const created = await create.mutateAsync({ name: name.trim(), period: 'MONTHLY', mode, rolloverDefault: rollover, anchorMonth: monthKey });
      if (created?.id) onCreated?.(String(created.id));
      toast.success('Plan created');
      onClose();
    } catch (error) {
      const msg = extractServerError(error, 'Could not create the plan').message;
      setFormError(msg);
      toast.error(msg);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(440px,95vw)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
            New budget plan
          </DialogTitle>
          <DialogDescription>Create as many plans as you need (Monthly, Household, Travel, etc.) and switch between them anytime.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} noValidate>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="plan-name">Name</Label>
            <Input id="plan-name" value={name} onChange={(event) => { setName(event.target.value); setFormError(null); }} required aria-invalid={Boolean(formError) || undefined} aria-describedby={formError ? 'plan-name-error' : undefined} />
            {formError && <p id="plan-name-error" role="alert" className="text-xs text-destructive">{formError}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="plan-mode">Line style</Label>
            <Select value={mode} onValueChange={(value) => setMode(value as typeof mode)}>
              <SelectTrigger id="plan-mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PERCENT">Percent of income</SelectItem>
                <SelectItem value="FIXED">Fixed amounts</SelectItem>
                <SelectItem value="HYBRID">Mixed</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <input
              type="checkbox"
              checked={rollover}
              onChange={(event) => setRollover(event.target.checked)}
              className="accent-[hsl(var(--primary))]"
            />
            Roll unspent amounts into the next month by default
          </label>
        </div>
        <DialogFooter className="mt-4">
          {formError && (
            <p role="alert" className="mr-auto self-center text-xs text-destructive sm:hidden">
              {formError}
            </p>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create plan'}
          </Button>
        </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function WarningBanner({ plan }: { plan: PlanStatus }) {
  const acknowledge = useAcknowledgeWarning(plan.id);
  const open = plan.warnings.filter((warning) => !warning.acknowledgedAt);
  if (open.length === 0) return null;
  const dismiss = async (warning: PlanWarning) => {
    try {
      await acknowledge.mutateAsync(warning.id);
    } catch (error) {
      toast.error(extractServerError(error, 'Could not dismiss the warning').message);
    }
  };
  return (
    <div className="space-y-2" role="status">
      {open.map((warning) => (
        <div
          key={warning.id}
          className="flex items-center gap-3 rounded-sm border border-amber-500/30 bg-amber-500/8 px-3 py-2.5"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-[12.5px] text-foreground">
            <span className="font-medium">{warning.lineLabel ?? plan.name}</span>{' '}
            {warning.level === 'HARD' ? 'is over its budget.' : warning.level === 'WATCH' ? 'is past 80% of its budget.' : 'has used half its budget.'}
          </p>
          <Button variant="ghost" size="sm" onClick={() => dismiss(warning)} aria-label="Dismiss warning">
            Dismiss
          </Button>
        </div>
      ))}
    </div>
  );
}

export function BudgetsTab() {
  const plansQuery = useBudgetPlans();
  const categories = usePlanCategories();
  const deletePlan = useDeletePlan();

  const [editing, setEditing] = useState<PlanStatus | null>(null);
  const [creating, setCreating] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [deletingPlan, setDeletingPlan] = useState<PlanStatus | null>(null);
  const [addingUnbudgeted, setAddingUnbudgeted] = useState<{ accountId: number; name: string; spentPaise: string } | null>(null);
  const [showAllUnbudgeted, setShowAllUnbudgeted] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const toggleGroupCollapsed = (lineId: string) =>
    setCollapsedGroups((cur) => {
      const next = new Set(cur);
      if (next.has(lineId)) next.delete(lineId);
      else next.add(lineId);
      return next;
    });

  const plans = plansQuery.data ?? [];
  const plan = plans.find((entry) => entry.id === selectedPlanId) ?? plans[0];

  const monthLabel = plan
    ? new Date(`${plan.monthKey}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
    : new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  if (plansQuery.isError) {
    return (
      <div className="panel p-6">
        <ErrorState title="Budget plans could not load" onRetry={() => plansQuery.refetch()} />
      </div>
    );
  }

  if (plansQuery.isLoading) {
    return (
      <div className="space-y-6">
        <SectionHeading eyebrow="Plan" title="Budget plans" description="Split your income across categories and watch the month fill in." />
        <div className="panel space-y-4 px-4 py-5">
          <SkeletonBlock className="h-[136px] w-[136px]" />
          <SkeletonBlock className="h-4 w-2/3" />
          <SkeletonBlock className="h-4 w-1/2" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="Plan"
        title="Budget plans"
        description="Create separate plans (Monthly, Household, Trip) and split income by percent or fixed amounts, with rollover, weekly income and warnings at 50, 80 and 100 percent."
        action={
          <div className="flex items-center gap-2">
            <PageHelpButton pageKey="budgets" label="Budget plans" />
            <Button size="sm" onClick={() => setCreating(true)} className="pill-glow">
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              New plan
            </Button>
          </div>
        }
      />

      {plans.length > 1 ? (
        <div
          role="tablist"
          aria-label="Switch budget plan"
          className="flex items-center gap-2 overflow-x-auto pb-1"
        >
          {plans.map((entry) => {
            const active = entry.id === plan?.id;
            return (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedPlanId(entry.id)}
                className={cn(
                  'flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'border-primary/40 bg-primary/12 text-primary-strong'
                    : 'border-border bg-card text-muted-foreground hover:bg-recessed hover:text-foreground',
                )}
              >
                <span>{entry.name}</span>
                <span className="mono text-[10px] uppercase tracking-[0.06em] opacity-75">
                  {entry.mode === 'PERCENT' ? '%' : entry.mode === 'FIXED' ? 'Fixed' : 'Mixed'}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {plan ? (
        <>
          <section className="panel px-4 py-5 sm:px-6" aria-label={`${plan.name} for ${monthLabel}`}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="eyebrow">{monthLabel}</p>
                <h2 className="mt-0.5 text-[15px] font-semibold text-foreground">{plan.name}</h2>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditing(plan)}>
                  <Target className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Edit lines
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground hover:text-rose-300"
                  onClick={() => setDeletingPlan(plan)}
                  aria-label={`Delete ${plan.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
            <MonthDial plan={plan} />
          </section>

          <WarningBanner plan={plan} />

          <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
            <section className="panel px-2 py-3 sm:px-3" aria-label="Plan lines">
              <p className="eyebrow px-2 pb-2">Lines</p>
              <div className="space-y-1">
                {plan.lines.length === 0 ? (
                  <p className="px-2 py-6 text-center text-[12.5px] text-muted-foreground">
                    No lines yet. Add categories in the editor - percentages follow this month's income automatically.
                  </p>
                ) : (
                  plan.lines.map((line) => {
                    const isExpanded = !collapsedGroups.has(line.id);
                    return (
                      <div key={line.id}>
                        <LineRow
                          line={line}
                          depth={0}
                          mode={plan.mode}
                          expanded={isExpanded}
                          onToggleExpand={() => toggleGroupCollapsed(line.id)}
                          onEdit={() => setEditing(plan)}
                        />
                        {isExpanded
                          ? line.children.map((child) => (
                              <LineRow key={child.id} line={child} depth={1} mode={plan.mode} onEdit={() => setEditing(plan)} />
                            ))
                          : null}
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            <div className="space-y-6">
              <WeeklySpine planId={plan.id} monthKey={plan.monthKey} />
              <section className="panel px-4 py-4 sm:px-5" aria-label="Unbudgeted categories">
                {(() => {
                  const unbudgetedRows = (categories.data ?? [])
                    .filter((category) => !category.budgeted && category.spentPaise !== '0')
                    .sort((a, b) => Number(b.spentPaise) - Number(a.spentPaise));
                  const totalUnbudgeted = unbudgetedRows.reduce((sum, row) => sum + Number(row.spentPaise), 0);
                  const visibleRows = showAllUnbudgeted ? unbudgetedRows : unbudgetedRows.slice(0, 6);
                  return (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <p className="eyebrow flex items-center gap-1.5">
                          <PiggyBank className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                          Not budgeted yet
                        </p>
                        {unbudgetedRows.length > 0 ? (
                          <span className="mono text-[11px] tabular-nums text-muted-foreground">
                            {rupees(totalUnbudgeted)}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-2.5 space-y-1">
                        {visibleRows.map((category) => (
                          <button
                            key={category.accountId}
                            type="button"
                            onClick={() => setAddingUnbudgeted(category)}
                            className="group flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-recessed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="truncate text-foreground">{category.name}</span>
                            <span className="flex shrink-0 items-center gap-2">
                              <span className="mono tabular-nums text-muted-foreground">{rupees(category.spentPaise)}</span>
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary-strong opacity-80 group-hover:opacity-100">
                                <Plus className="h-3 w-3" aria-hidden="true" />
                                Budget
                              </span>
                            </span>
                          </button>
                        ))}
                        {unbudgetedRows.length > 6 ? (
                          <button
                            type="button"
                            onClick={() => setShowAllUnbudgeted((v) => !v)}
                            className="mt-1 px-2 text-[11.5px] font-medium text-primary-strong hover:underline"
                          >
                            {showAllUnbudgeted ? 'Show less' : `Show all ${unbudgetedRows.length}`}
                          </button>
                        ) : null}
                        {unbudgetedRows.length === 0 ? (
                          <p className="text-[12px] text-muted-foreground">Every spending category is in the plan.</p>
                        ) : null}
                      </div>
                    </>
                  );
                })()}
              </section>
            </div>
          </div>
        </>
      ) : (
        <section className="panel px-6 py-10 text-center">
          <Layers className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-[15px] font-semibold text-foreground">No plan for this month yet</h2>
          <p className="mx-auto mt-1 max-w-[420px] text-[12.5px] text-muted-foreground">
            A plan splits your income across categories in percent, so it flexes when income changes. Create one and the
            editor fills it with this month's spending as a starting point.
          </p>
          <Button size="sm" className="mt-4 pill-glow" onClick={() => setCreating(true)}>
            <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Create a plan
          </Button>
        </section>
      )}

      {editing ? <PlanEditor plan={editing} onClose={() => setEditing(null)} /> : null}
      {addingUnbudgeted && plan ? (
        <AddUnbudgetedDialog plan={plan} category={addingUnbudgeted} onClose={() => setAddingUnbudgeted(null)} />
      ) : null}
      {creating ? (
        <NewPlanDialog
          monthKey={plan?.monthKey ?? new Date().toISOString().slice(0, 7)}
          onCreated={(id) => setSelectedPlanId(id)}
          onClose={() => setCreating(false)}
        />
      ) : null}
      {deletingPlan ? (
        <Dialog open onOpenChange={(open) => !open && setDeletingPlan(null)}>
          <DialogContent className="w-[min(420px,95vw)]">
            <DialogHeader>
              <DialogTitle>Delete {deletingPlan.name}?</DialogTitle>
              <DialogDescription>The plan and its lines are removed; transactions are untouched.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDeletingPlan(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={deletePlan.isPending}
                onClick={async () => {
                  try {
                    await deletePlan.mutateAsync(deletingPlan.id);
                    toast.success('Plan deleted');
                    setDeletingPlan(null);
                  } catch (error) {
                    toast.error(extractServerError(error, 'Could not delete the plan').message);
                  }
                }}
              >
                {deletePlan.isPending ? 'Deleting…' : 'Delete'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
