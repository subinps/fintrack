import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, CreditCard, Landmark, LineChart, Plus, Scale, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatINR } from '@/lib/finance';
import { ACCOUNT_TYPE_LABEL as TYPE_LABEL, ACCOUNT_TYPE_ORDER as TYPE_ORDER, groupAccountsByType } from '@/lib/account-match';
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
  describedBy?: string;
  excludeIds?: string[];
  onCreateAccount?: (seedName: string) => void;
};

/**
 * A combobox, not a button: the field itself takes the letters you type and the list
 * narrows in place. Alt+↓ (or a click) opens the whole list, ↑↓ walk it, ↵ picks.
 */
export function AccountPicker({
  id,
  value,
  onChange,
  accounts,
  placeholder = 'Choose an account',
  label,
  recentKey,
  invalid,
  describedBy,
  excludeIds = [],
  onCreateAccount,
}: AccountPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<TypeFilter>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<{ side: 'up' | 'down'; maxHeight: number }>({ side: 'down', maxHeight: 320 });

  const selected = accounts.find((account) => String(account.id) === value);
  const [recentIds, setRecentIds] = useState<number[]>(() => (recentKey ? readRecents(recentKey) : []));
  useEffect(() => {
    if (open) setRecentIds(recentKey ? readRecents(recentKey) : []);
  }, [recentKey, open]);

  const visible = useMemo(
    () =>
      accounts.filter(
        (account) => !excludeIds.includes(String(account.id)) && (filter === 'all' || account.type === filter),
      ),
    [accounts, excludeIds, filter],
  );
  const recents = useMemo(
    () =>
      recentIds
        .map((recentId) => visible.find((account) => account.id === recentId))
        .filter((account): account is Account => Boolean(account)),
    [recentIds, visible],
  );
  const searching = query.trim().length > 0;
  const groups = useMemo(() => {
    const pool = searching ? visible : visible.filter((account) => !recentIds.includes(account.id));
    return groupAccountsByType(pool, query);
  }, [visible, recentIds, searching, query]);

  /** Rows in the order the keyboard walks them: recents first while browsing. */
  const flat = useMemo(
    () => [...(searching ? [] : recents), ...groups.flatMap((group) => group.accounts)],
    [groups, recents, searching],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query, filter, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && wrapRef.current?.contains(target)) return;
      closeList();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const row = listRef.current.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  // Keep the list inside the sheet: flip it upward and clamp its height rather than
  // pushing the sheet body into a scrollbar.
  useEffect(() => {
    if (!open) return;
    const scroller = wrapRef.current?.closest<HTMLElement>('[data-sheet-body]') ?? null;
    const measure = () => {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect) return;
      const bounds = scroller?.getBoundingClientRect();
      const ceiling = bounds ? bounds.top : 8;
      const floor = bounds ? bounds.bottom : window.innerHeight - 8;
      const below = floor - rect.bottom - 12;
      const above = rect.top - ceiling - 12;
      const side: 'up' | 'down' = below < 240 && above > below ? 'up' : 'down';
      setPanel({ side, maxHeight: Math.max(180, Math.min(side === 'up' ? above : below, 360)) });
    };
    measure();
    window.addEventListener('resize', measure);
    scroller?.addEventListener('scroll', measure, { passive: true });
    return () => {
      window.removeEventListener('resize', measure);
      scroller?.removeEventListener('scroll', measure);
    };
  }, [open]);

  const closeList = () => {
    setOpen(false);
    setQuery('');
  };

  const choose = (account: Account) => {
    onChange(String(account.id));
    if (recentKey) rememberAccount(recentKey, account.id);
    closeList();
    fieldRef.current?.focus();
  };

  const createFromQuery = () => {
    const seed = query.trim();
    if (!seed || !onCreateAccount) return;
    closeList();
    onCreateAccount(seed);
  };

  const move = (delta: number) => {
    if (!flat.length) return;
    setActiveIndex((current) => (current + delta + flat.length) % flat.length);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const alt = event.altKey;
    if ((alt && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) || (event.key === 'ArrowDown' && !open)) {
      event.preventDefault();
      setOpen(true);
      setQuery('');
      return;
    }
    if (!open) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        move(-1);
        break;
      case 'Home':
        event.preventDefault();
        setActiveIndex(0);
        break;
      case 'End':
        event.preventDefault();
        setActiveIndex(Math.max(0, flat.length - 1));
        break;
      case 'PageDown':
        event.preventDefault();
        setActiveIndex((current) => Math.min(flat.length - 1, current + 5));
        break;
      case 'PageUp':
        event.preventDefault();
        setActiveIndex((current) => Math.max(0, current - 5));
        break;
      case 'Enter': {
        const target = flat[activeIndex];
        if (target) {
          event.preventDefault();
          choose(target);
        } else if (searching && onCreateAccount) {
          event.preventDefault();
          createFromQuery();
        }
        break;
      }
      case 'Escape':
        // Only the list closes; without this the dialog behind it would close too.
        event.preventDefault();
        event.stopPropagation();
        closeList();
        break;
      case 'Tab':
        closeList();
        break;
      default:
        break;
    }
  };

  const TriggerIcon = accountIcon(selected);
  const listId = `${id ?? 'account'}-listbox`;
  const activeAccount = flat[activeIndex];

  return (
    <div ref={wrapRef} className="relative">
      <div
        className={cn(
          'flex h-10 items-center gap-2 rounded-control border border-input bg-card px-2 text-sm transition-[border-color,box-shadow] duration-150',
          'hover:border-border-strong focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25',
          invalid && 'border-destructive focus-within:ring-destructive',
        )}
      >
        <span className="icon-square size-7 shrink-0 rounded-lg">
          <TriggerIcon className="size-3.5" strokeWidth={2} aria-hidden />
        </span>
        <input
          ref={fieldRef}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open && activeAccount ? `${listId}-${activeAccount.id}` : undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          placeholder={selected?.name ?? placeholder}
          value={open ? query : selected?.name ?? ''}
          onChange={(event) => {
            setOpen(true);
            setQuery(event.target.value);
          }}
          onKeyDown={onKeyDown}
          onMouseDown={() => {
            if (!open) setOpen(true);
          }}
          onFocus={(event) => {
            // Tabbing in keeps the name selected rather than opening the list.
            event.currentTarget.select();
          }}
          className={cn(
            'h-9 min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none',
            !open && !selected && 'text-muted-foreground',
          )}
        />
        {selected && !open && (
          <span className="hidden shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground sm:inline">
            {formatINR(selected.balance ?? 0)}
          </span>
        )}
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" strokeWidth={2} aria-hidden />
      </div>
      {open && (
        <div
          data-account-picker=""
          style={{ maxHeight: panel.maxHeight }}
          className={cn(
            'absolute left-0 z-40 flex w-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-popover shadow-lifted sm:w-[min(22rem,calc(100vw-3rem))]',
            panel.side === 'up' ? 'bottom-[calc(100%+0.25rem)]' : 'top-[calc(100%+0.25rem)]',
          )}
        >
          <div className="scrollbar-hide flex flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-border p-2" role="group" aria-label="Filter by account group">
            {FILTERS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                tabIndex={-1}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setFilter(entry.id)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    event.preventDefault();
                    fieldRef.current?.focus();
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
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={label}
            className="min-h-0 max-h-64 flex-1 overflow-y-auto py-1"
          >
            {!flat.length && (
              <div className="px-3 py-4 text-sm text-muted-foreground">
                <p>No account matches “{query.trim()}”.</p>
                {onCreateAccount && searching && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-2 w-full justify-center"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={createFromQuery}
                  >
                    <Plus className="size-4" aria-hidden /> Create “{query.trim()}”
                  </Button>
                )}
              </div>
            )}
            {!searching && recents.length > 0 && (
              <Group
                heading="Recent"
                accounts={recents}
                offset={0}
                activeIndex={activeIndex}
                value={value}
                listId={listId}
                onHover={setActiveIndex}
                onSelect={choose}
              />
            )}
            {groups.map((group, groupIndex) => {
              const offset =
                (searching ? 0 : recents.length) +
                groups.slice(0, groupIndex).reduce((total, entry) => total + entry.accounts.length, 0);
              return (
                <Group
                  key={group.type}
                  heading={`${group.label} · ${group.accounts.length}`}
                  accounts={group.accounts}
                  offset={offset}
                  activeIndex={activeIndex}
                  value={value}
                  listId={listId}
                  onHover={setActiveIndex}
                  onSelect={choose}
                />
              );
            })}
          </div>
          <div className="hidden items-center gap-2 border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground sm:flex">
            <Hint keys="type" label="to filter" />
            <Hint keys="alt ↓" label="open" />
            <Hint keys="↑↓" label="move" />
            <Hint keys="↵" label="choose" />
            <Hint keys="esc" label="close" />
          </div>
        </div>
      )}
    </div>
  );
}

function Group({
  heading,
  accounts,
  offset,
  activeIndex,
  value,
  listId,
  onHover,
  onSelect,
}: {
  heading: string;
  accounts: Account[];
  offset: number;
  activeIndex: number;
  value: string;
  listId: string;
  onHover: (index: number) => void;
  onSelect: (account: Account) => void;
}) {
  return (
    <div role="group" aria-label={heading}>
      <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{heading}</p>
      {accounts.map((account, index) => {
        const absolute = offset + index;
        const Icon = accountIcon(account);
        const selected = String(account.id) === value;
        const active = absolute === activeIndex;
        return (
          <div
            key={account.id}
            id={`${listId}-${account.id}`}
            role="option"
            aria-selected={selected}
            data-index={absolute}
            tabIndex={-1}
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => onHover(absolute)}
            onClick={() => onSelect(account)}
            className={cn(
              'flex cursor-pointer items-center gap-2 px-3 py-2 text-sm',
              active ? 'bg-primary/15 text-foreground ring-1 ring-inset ring-primary/40' : 'text-foreground',
            )}
          >
            <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={2} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{account.name}</span>
            {account.subType && (
              <span className="hidden shrink-0 truncate text-[11px] text-muted-foreground sm:inline">{account.subType}</span>
            )}
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatINR(account.balance ?? 0)}
            </span>
            {selected && <Check className="size-4 shrink-0 text-primary" strokeWidth={2} aria-hidden />}
          </div>
        );
      })}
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
