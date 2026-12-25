import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, Sparkles } from 'lucide-react';
import type { Account } from '@/hooks/useQueries';
import { categoryKey, categoryLabel, defaultCategoryNames, slugify } from '@/lib/categories';
import { cn } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';

const categoryOf = (account: Account) => {
  const raw = (account.subType ?? '').trim().replace(/[-_]+/g, ' ');
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Uncategorised';
};

const accountLabel = (account: Account | undefined, id: number) => account?.name ?? `Account ${id}`;

const ACCOUNT_META: Record<string, { label: string; hint: string; order: number }> = {
  EXPENSE: { label: 'Expenses', hint: 'Counts what you spend', order: 0 },
  ASSET: { label: 'Assets & investments', hint: 'Counts what you pay in', order: 1 },
  LIABILITY: { label: 'Liabilities', hint: 'Counts repayments', order: 2 },
  INCOME: { label: 'Income', hint: 'Counts income received', order: 3 },
  EQUITY: { label: 'Equity', hint: 'Counts net movement', order: 4 },
};

/**
 * Categorised multi-select for the ledgers a budget line or envelope tracks.
 */
export function AccountGroupPicker({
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
          open && 'border-primary/60',
        )}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        aria-label={chips.length > 0 ? `Accounts grouped: ${chips.join(', ')}` : 'Choose accounts to group'}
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
                            takenBy && !checked && 'opacity-55',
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
 * under a selected category is automatically counted by this line or envelope.
 */
export function CategoryGroupPicker({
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
