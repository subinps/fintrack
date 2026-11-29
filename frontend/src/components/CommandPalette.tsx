import { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from 'next-themes';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  CornerDownLeft,
  Keyboard,
  Moon,
  Plus,
  Search,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useGetAccounts, useGetTransactionPage } from '@/hooks/useQueries';
import { filterItems, stepIndex } from '@/lib/palette-search';
import { cn } from '@/lib/utils';

export type PaletteSection = {
  id: string;
  label: string;
  hint?: string;
  /** Jump key shown as `g <key>` in the row and bound globally. */
  key?: string;
};

const GROUP_ORDER = ['Actions', 'Go to', 'Reports', 'Accounts', 'Transactions'] as const;
type GroupName = (typeof GROUP_ORDER)[number];

type PaletteItem = {
  id: string;
  group: GroupName;
  label: string;
  hint?: string;
  kbd?: string;
  icon: LucideIcon;
  keywords?: string;
  run: () => void;
};

const reports = [
  { id: 'pnl', label: 'Profit and loss', hint: 'Income against expenses for the period' },
  { id: 'balance', label: 'Balance sheet', hint: 'What you own and what you owe' },
  { id: 'cash', label: 'Cash flow', hint: 'How cash moved in and out' },
  { id: 'trial', label: 'Trial balance', hint: 'Every account, debits against credits' },
];

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const money = (value: string | number | null | undefined) => {
  const numeric = Number(value ?? 0);
  return Number.isFinite(numeric) ? inr.format(numeric) : '—';
};

export function CommandPalette({
  open,
  onOpenChange,
  sections,
  onNavigate,
  onNewTransaction,
  onOpenReport,
  onOpenAccount,
  onOpenTransaction,
  onOpenShortcuts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sections: PaletteSection[];
  onNavigate: (tab: string) => void;
  onNewTransaction: () => void;
  onOpenReport: (report: string) => void;
  onOpenAccount: (subType: string) => void;
  onOpenTransaction: (id: number) => void;
  onOpenShortcuts: () => void;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const accountsQuery = useGetAccounts({ enabled: open });
  const transactionsQuery = useGetTransactionPage({ limit: 60 }, { enabled: open });

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const needle = query.trim().toLowerCase();

  const actions = useMemo<PaletteItem[]>(
    () => [
      {
        id: 'new-transaction',
        group: 'Actions',
        label: 'New transaction',
        hint: 'Record income, an expense or a transfer',
        kbd: 'n',
        icon: Plus,
        keywords: 'add record expense income transfer entry journal',
        run: onNewTransaction,
      },
      {
        id: 'shortcuts',
        group: 'Actions',
        label: 'Keyboard shortcuts',
        hint: 'Every key you can press anywhere',
        kbd: '?',
        icon: Keyboard,
        keywords: 'keys help cheatsheet bindings',
        run: onOpenShortcuts,
      },
      {
        id: 'theme',
        group: 'Actions',
        label: `Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`,
        hint: 'Appearance',
        icon: resolvedTheme === 'dark' ? Sun : Moon,
        keywords: 'toggle theme dark light appearance colour',
        run: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
      },
    ],
    [resolvedTheme, setTheme, onNewTransaction, onOpenShortcuts]
  );

  const goTo = useMemo<PaletteItem[]>(
    () =>
      sections.map((section) => ({
        id: `page-${section.id}`,
        group: 'Go to',
        label: section.label,
        hint: section.hint,
        kbd: section.key ? `g ${section.key}` : undefined,
        icon: ArrowDown,
        keywords: `${section.id} page tab section`,
        run: () => onNavigate(section.id),
      })),
    [sections, onNavigate]
  );

  const reportItems = useMemo<PaletteItem[]>(
    () =>
      reports.map((report) => ({
        id: `report-${report.id}`,
        group: 'Reports',
        label: report.label,
        hint: report.hint,
        icon: BarChart3,
        keywords: 'report statement p&l profit loss balance sheet cash flow trial',
        run: () => onOpenReport(report.id),
      })),
    [onOpenReport]
  );

  const accountItems = useMemo<PaletteItem[]>(() => {
    if (!needle) return [];
    return (accountsQuery.data ?? []).map((account) => ({
      id: `account-${account.id}`,
      group: 'Accounts',
      label: account.name,
      hint: `${account.subType || account.type.toLowerCase()} · ${money(account.balance)}`,
      icon: BarChart3,
      keywords: `${account.type} ${account.subType ?? ''} account balance`,
      run: () => onOpenAccount(account.subType || 'other'),
    }));
  }, [needle, accountsQuery.data, onOpenAccount]);

  const transactionItems = useMemo<PaletteItem[]>(() => {
    if (!needle) return [];
    return (transactionsQuery.data?.data ?? []).map((transaction) => {
      const amount = (transaction.splits ?? []).reduce((total, split) => total + Number(split.amount ?? 0), 0);
      const date = transaction.date ? transaction.date.slice(0, 10) : '';
      return {
        id: `tx-${transaction.id}`,
        group: 'Transactions' as GroupName,
        label: transaction.description || 'Untitled entry',
        hint: `${date} · ${money(amount)}`,
        icon: BarChart3,
        keywords: `${(transaction.tags ?? []).join(' ')} ${date}`,
        run: () => onOpenTransaction(transaction.id),
      };
    });
  }, [needle, transactionsQuery.data, onOpenTransaction]);

  const groups = useMemo(
    () =>
      GROUP_ORDER.map((group) => {
        const source =
          group === 'Actions'
            ? actions
            : group === 'Go to'
              ? goTo
              : group === 'Reports'
                ? reportItems
                : group === 'Accounts'
                  ? accountItems
                  : transactionItems;
        return { group, items: filterItems(source, needle, { includeHint: group !== 'Go to' }) };
      }).filter((entry) => entry.items.length > 0),
    [needle, actions, goTo, reportItems, accountItems, transactionItems]
  );

  const flat = useMemo(() => groups.flatMap((entry) => entry.items), [groups]);
  const activeIndex = flat.length ? Math.min(active, flat.length - 1) : -1;
  const activeItem = activeIndex >= 0 ? flat[activeIndex] : undefined;

  useEffect(() => {
    setActive(0);
  }, [needle, open]);

  useEffect(() => {
    if (activeIndex < 0) return;
    rowRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const runItem = (item: PaletteItem | undefined) => {
    if (!item) return;
    onOpenChange(false);
    item.run();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(stepIndex(active, flat.length, event.key === 'ArrowDown' ? 1 : -1));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      runItem(activeItem);
    }
  };

  let index = -1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="top-[10%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
        onKeyDown={onKeyDown}
      >
        <DialogTitle className="sr-only">Search workspace</DialogTitle>
        <DialogDescription className="sr-only">
          Jump to a page, open a report, find an account or transaction, or run a workspace action. Move with the arrow keys and press Enter.
        </DialogDescription>
        <div className="flex items-center gap-2 border-b border-border px-4">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search pages, reports, accounts, transactions…"
            aria-label="Search workspace"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeItem ? `palette-item-${activeItem.id}` : undefined}
            className="h-12 w-full bg-transparent text-[14px] text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <kbd className="mono shrink-0 rounded-sm border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted-foreground">
            esc
          </kbd>
        </div>

        <div id="palette-listbox" role="listbox" aria-label="Search results" className="max-h-[22rem] overflow-y-auto p-2">
          {!flat.length ? (
            <p className="px-3 py-8 text-center text-[13px] text-muted-foreground">
              Nothing matches “{query}”. Try an account name, a report or a page.
            </p>
          ) : null}

          {groups.map(({ group, items }) => (
            <div key={group} role="group" aria-label={group} className="mt-1 first:mt-0">
              <p className="eyebrow px-3 pb-1.5 pt-2">{group}</p>
              {items.map((item) => {
                index += 1;
                const itemIndex = index;
                const isActive = itemIndex === activeIndex;
                return (
                  <button
                    key={item.id}
                    id={`palette-item-${item.id}`}
                    ref={(node) => {
                      rowRefs.current[itemIndex] = node;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    aria-label={item.label}
                    tabIndex={-1}
                    onMouseMove={() => {
                      if (itemIndex !== activeIndex) setActive(itemIndex);
                    }}
                    onClick={() => runItem(item)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-control px-3 py-2 text-left text-[13px] transition-colors duration-100',
                      isActive ? 'bg-accent text-foreground' : 'text-foreground'
                    )}
                  >
                    <item.icon
                      className={cn('h-4 w-4 shrink-0', isActive ? 'text-primary-strong' : 'text-muted-foreground')}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{item.label}</span>
                      {item.hint ? <span className="block truncate text-[11px] text-muted-foreground">{item.hint}</span> : null}
                    </span>
                    {item.kbd ? (
                      <kbd
                        className={cn(
                          'mono shrink-0 rounded-sm border px-1.5 py-0.5 text-[10px]',
                          isActive ? 'border-border-strong bg-surface text-foreground' : 'border-border bg-surface text-muted-foreground'
                        )}
                      >
                        {item.kbd}
                      </kbd>
                    ) : null}
                    {isActive ? (
                      <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border px-3 py-2">
          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
            <ArrowUp className="h-3 w-3" aria-hidden="true" />
            <ArrowDown className="h-3 w-3" aria-hidden="true" />
            move
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
            <kbd className="mono rounded-sm border border-border bg-surface px-1 py-0.5 text-[10px]">↵</kbd>
            open
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
            <kbd className="mono rounded-sm border border-border bg-surface px-1 py-0.5 text-[10px]">n</kbd>
            new entry
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
            <kbd className="mono rounded-sm border border-border bg-surface px-1 py-0.5 text-[10px]">g</kbd>
            then a letter
          </span>
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onOpenShortcuts();
            }}
            className="ml-auto inline-flex items-center gap-1 rounded-sm text-[10px] text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            All shortcuts
            <kbd className="mono rounded-sm border border-border bg-surface px-1 py-0.5 text-[10px]">?</kbd>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
