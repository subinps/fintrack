import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCommandState } from 'cmdk';
import { Check, ChevronDown, CreditCard, Landmark, LineChart, Plus, Scale, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { cn } from '@/lib/utils';
import { formatINR } from '@/lib/finance';
import { ACCOUNT_TYPE_LABEL as TYPE_LABEL, ACCOUNT_TYPE_ORDER as TYPE_ORDER, groupAccountsByType, scoreMatch } from '@/lib/account-match';
import type { Account } from '@/hooks/useQueries';

const TYPE_ICON: Record<string, typeof Wallet> = {
  ASSET: Wallet,
  LIABILITY: CreditCard,
  INCOME: Landmark,
  EXPENSE: Scale,
  EQUITY: LineChart,
};

type AccountType = (typeof TYPE_ORDER)[number];

type TypeFilter = 'all' | AccountType;

const FILTERS: { id: TypeFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  ...TYPE_ORDER.map((type) => ({ id: type, label: TYPE_LABEL[type] })),
];

export const accountIcon = (account: Pick<Account, 'type' | 'subType'> | undefined) => {
  if (!account) return Wallet;
  if (account.subType?.toLowerCase().includes('invest')) return LineChart;
  return TYPE_ICON[account.type] ?? Wallet;
};

const filterAccount = (value: string, search: string, keywords?: string[]) => {
  const [name = value, typeLabel = '', type = '', subType = ''] = keywords ?? [];
  return scoreMatch(search, name, typeLabel, type, subType);
};

/**
 * Mirrors cmdk's highlighted row into a ref. Subscribing reads the store without
 * writing component state, so moving the highlight cannot re-enter the render.
 */
function ActiveValue({ onChange }: { onChange: (value: string) => void }) {
  const value = useCommandState((state) => state.value);
  useEffect(() => {
    onChange(value);
  }, [value, onChange]);
  return null;
}

const readRecents = (key: string): number[] => {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is number => typeof id === 'number') : [];
  } catch {
    return [];
  }
};

export const rememberAccount = (key: string, id: number) => {
  try {
    const next = [id, ...readRecents(key).filter((entry) => entry !== id)].slice(0, 4);
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* storage unavailable (private mode): recents are a nicety, not a requirement */
  }
};

type AccountPickerProps = {
  id?: string;
  value: string;
  onChange: (accountId: string) => void;
  accounts: Account[];
  placeholder?: string;
  label: string;
  recentKey?: string;
  invalid?: boolean;
  excludeIds?: string[];
  onCreateAccount?: (seedName: string) => void;
};

export function AccountPicker({
  id,
  value,
  onChange,
  accounts,
  placeholder = 'Choose an account',
  label,
  recentKey,
  invalid,
  excludeIds = [],
  onCreateAccount,
}: AccountPickerProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState<TypeFilter>('all');
  const [query, setQuery] = useState('');
  // cmdk owns the highlighted row; mirror it in a ref so Enter can use it without
  // writing state from onValueChange (that render loop froze the sheet).
  const activeRef = useRef('');
  const rememberActive = useCallback((next: string) => {
    activeRef.current = next;
  }, []);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = accounts.find((account) => String(account.id) === value);
  const [recentIds, setRecentIds] = useState<number[]>(() => (recentKey ? readRecents(recentKey) : []));
  useEffect(() => {
    setRecentIds(recentKey ? readRecents(recentKey) : []);
  }, [recentKey, open]);

  const visible = useMemo(
    () =>
      accounts.filter(
        (account) => !excludeIds.includes(String(account.id)) && (filter === 'all' || account.type === filter),
      ),
    [accounts, excludeIds, filter],
  );
  const recents = recentIds
    .map((recentId) => visible.find((account) => account.id === recentId))
    .filter((account): account is Account => Boolean(account));
  const searching = query.trim().length > 0;
  const groups = useMemo(() => {
    const pool = searching ? visible : visible.filter((account) => !recentIds.includes(account.id));
    return groupAccountsByType(pool, query);
  }, [visible, recentIds, searching, query]);

  const choose = (account: Account) => {
    onChange(String(account.id));
    if (recentKey) rememberAccount(recentKey, account.id);
    setOpen(false);
  };

  const closeAndReset = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery('');
      activeRef.current = '';
    }
  };

  const triggerRef = useRef<HTMLButtonElement>(null);

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key.length === 1 && /[\p{L}\p{N}]/u.test(event.key)) {
      event.preventDefault();
      setQuery(event.key);
      openPicker();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setQuery('');
      openPicker();
    }
  };

  // The list opens as a panel inside the sheet rather than a portaled popover: a
  // portal to <body> sits outside the modal dialog's focus scope, and the two
  // fighting over focus froze the page.
  const openPicker = () => {
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    wrapRef.current?.scrollIntoView({ block: 'nearest' });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && wrapRef.current?.contains(target)) return;
      closeAndReset(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  const TriggerIcon = accountIcon(selected);

  return (
    <div ref={wrapRef} className="relative">
        <button
          type="button"
          ref={triggerRef}
          id={id}
          aria-label={label}
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          onKeyDown={onTriggerKeyDown}
          onClick={() => (open ? closeAndReset(false) : openPicker())}
          title={`${label} — press a letter to jump to that account`}
          className={cn(
            'field-trigger justify-between',
            invalid && 'border-destructive focus-visible:ring-destructive',
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="icon-square size-7 shrink-0 rounded-lg">
              <TriggerIcon className="size-3.5" strokeWidth={2} aria-hidden />
            </span>
            <span className={cn('truncate', selected ? 'text-foreground' : 'text-muted-foreground')}>
              {selected?.name ?? placeholder}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {selected && (
              <span className="hidden font-mono text-[11px] tabular-nums text-muted-foreground sm:inline">
                {formatINR(Math.abs(Number(selected.balance ?? 0)))}
              </span>
            )}
            <ChevronDown className="size-4 text-muted-foreground" strokeWidth={2} aria-hidden />
          </span>
        </button>
      {open && (
        <div
          data-account-picker=""
          className="absolute left-0 top-[calc(100%+0.25rem)] z-40 w-[min(22rem,calc(100vw-3rem))] overflow-hidden rounded-xl border border-border bg-popover shadow-lifted"
          onKeyDownCapture={(event) => {
            if (event.key !== 'Escape') return;
            // Escape closes the picker only; without this the dialog behind it closes too.
            event.preventDefault();
            event.stopPropagation();
            closeAndReset(false);
            triggerRef.current?.focus();
          }}
        >
        <Command filter={filterAccount} loop>
          <ActiveValue onChange={rememberActive} />
          <CommandInput
            ref={inputRef}
            value={query}
            onValueChange={setQuery}
            placeholder="Type a letter or a name — B for Bank"
            className="h-10 py-2"
            aria-label={`Search ${label.toLowerCase()}`}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              // Nothing matched: Enter offers to create the typed account.
              if (onCreateAccount && query.trim() && !groups.length) {
                event.preventDefault();
                event.stopPropagation();
                const seed = query.trim();
                closeAndReset(false);
                onCreateAccount(seed);
                return;
              }
              const pool = searching ? groups.flatMap((group) => group.accounts) : [...recents, ...groups.flatMap((group) => group.accounts)];
              const target = pool.find((account) => String(account.id) === activeRef.current) ?? pool[0];
              if (!target) return;
              event.preventDefault();
              event.stopPropagation();
              choose(target);
            }}
          />
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border p-2" role="group" aria-label="Filter by account group">
            {FILTERS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setFilter(entry.id)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    event.preventDefault();
                    inputRef.current?.focus();
                  }
                }}
                aria-pressed={filter === entry.id}
                className={cn(
                  'shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                  filter === entry.id
                    ? 'border-primary/40 bg-primary-solid text-primary-foreground'
                    : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                )}
              >
                {entry.label}
              </button>
            ))}
          </div>
          <CommandList className="max-h-64">
            <CommandEmpty className="px-3 py-4 text-sm text-muted-foreground">
              <p>No account matches “{query.trim()}”.</p>
              {onCreateAccount && query.trim() && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2 w-full justify-center"
                  onClick={() => {
                    const seed = query.trim();
                    closeAndReset(false);
                    onCreateAccount(seed);
                  }}
                >
                  <Plus className="size-4" aria-hidden /> Create “{query.trim()}”
                </Button>
              )}
            </CommandEmpty>
            {recents.length > 0 && !searching && (
              <CommandGroup heading="Recent">
                {recents.map((account) => (
                  <Row
                    key={`recent-${account.id}`}
                    itemValue={`recent-${account.id}`}
                    account={account}
                    selected={String(account.id) === value}
                    onSelect={() => choose(account)}
                  />
                ))}
              </CommandGroup>
            )}
            {groups.map((group) => (
              <CommandGroup key={group.type} heading={`${group.label} · ${group.accounts.length}`}>
                {group.accounts.map((account) => (
                  <Row
                    key={account.id}
                    itemValue={String(account.id)}
                    account={account}
                    selected={String(account.id) === value}
                    onSelect={() => choose(account)}
                  />
                ))}
              </CommandGroup>
            ))}
          </CommandList>
          <div className="flex items-center gap-2 border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">
            <Hint keys="↑↓" label="move" />
            <Hint keys="↵" label="choose" />
            <Hint keys="esc" label="close" />
          </div>
        </Command>
        </div>
      )}
    </div>
  );
}

function Hint({ keys, label }: { keys: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <kbd className="rounded border border-border bg-surface px-1 font-mono text-[10px] leading-4 text-foreground">{keys}</kbd>
      {label}
    </span>
  );
}

function Row({
  itemValue,
  account,
  selected,
  onSelect,
}: {
  itemValue: string;
  account: Account;
  selected: boolean;
  onSelect: () => void;
}) {
  const Icon = accountIcon(account);
  return (
    <CommandItem
      value={itemValue}
      keywords={[account.name, TYPE_LABEL[account.type] ?? '', account.type, account.subType ?? '']}
      aria-label={account.name}
      onSelect={onSelect}
      className="gap-2 data-[selected=true]:bg-primary/15 data-[selected=true]:text-foreground data-[selected=true]:ring-1 data-[selected=true]:ring-inset data-[selected=true]:ring-primary/40"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={2} aria-hidden />
      <span className="min-w-0 flex-1 truncate">{account.name}</span>
      {account.subType && (
        <span className="hidden shrink-0 truncate text-[11px] text-muted-foreground sm:inline">{account.subType}</span>
      )}
      <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
        {formatINR(Math.abs(Number(account.balance ?? 0)))}
      </span>
      {selected && <Check className="size-4 shrink-0 text-primary" strokeWidth={2} aria-hidden />}
    </CommandItem>
  );
}
