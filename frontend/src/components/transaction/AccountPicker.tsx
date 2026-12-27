import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, CreditCard, Landmark, LineChart, Plus, Scale, Search, Wallet, X } from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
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

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && !window.matchMedia('(min-width: 640px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const sync = () => setIsMobile(!mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return isMobile;
}

const LIQUID_ASSET_KEYS = new Set(['savings', 'current', 'bank', 'bank-account', 'savings-account', 'current-account', 'checking', 'wallet', 'cash']);
const EXPENSE_PAYMENT_LIABILITY_KEYS = new Set(['credit-card', 'creditcard', 'credit', 'cc', 'card', 'overdraft']);

export function isExpensePaymentAccount(account: Account): boolean {
  const sub = (account.subType ?? '').trim().toLowerCase();
  if (account.type === 'ASSET') return LIQUID_ASSET_KEYS.has(sub);
  if (account.type === 'LIABILITY') return EXPENSE_PAYMENT_LIABILITY_KEYS.has(sub);
  return false;
}

export function isIncomeDepositAccount(account: Account): boolean {
  const sub = (account.subType ?? '').trim().toLowerCase();
  return account.type === 'ASSET' && LIQUID_ASSET_KEYS.has(sub);
}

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
  preferredFilter?: (account: Account) => boolean;
  preferredLabel?: string;
  onCreateAccount?: (seedName: string) => void;
};

/**
 * Dual-mode account picker:
 * - Desktop: portaled Radix Popover combobox (never clipped by dialog overflow, smooth flip & keyboard nav).
 * - Mobile: clean tap trigger opening a calm bottom-sheet picker without auto-popping the keyboard.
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
  preferredFilter,
  preferredLabel = 'Common accounts',
  onCreateAccount,
}: AccountPickerProps) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<TypeFilter>('all');
  const [showAllAccounts, setShowAllAccounts] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const fieldRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selected = accounts.find((account) => String(account.id) === value);
  const [recentIds, setRecentIds] = useState<number[]>(() => (recentKey ? readRecents(recentKey) : []));
  useEffect(() => {
    if (open) {
      setRecentIds(recentKey ? readRecents(recentKey) : []);
      setShowAllAccounts(false);
    }
  }, [recentKey, open]);

  const searching = query.trim().length > 0;
  const preferredActive = Boolean(preferredFilter) && !showAllAccounts && !searching && filter === 'all';
  const hiddenOtherCount = useMemo(() => {
    if (!preferredFilter) return 0;
    return accounts.filter(
      (account) => !excludeIds.includes(String(account.id)) && !preferredFilter(account),
    ).length;
  }, [accounts, excludeIds, preferredFilter]);

  const visible = useMemo(() => {
    const base = accounts.filter(
      (account) => !excludeIds.includes(String(account.id)) && (filter === 'all' || account.type === filter),
    );
    if (!preferredActive || !preferredFilter) return base;
    const filtered = base.filter((account) => preferredFilter(account) || String(account.id) === value);
    return filtered.length > 0 ? filtered : base;
  }, [accounts, excludeIds, filter, preferredActive, preferredFilter, value]);
  const recents = useMemo(
    () =>
      recentIds
        .map((recentId) => visible.find((account) => account.id === recentId))
        .filter((account): account is Account => Boolean(account)),
    [recentIds, visible],
  );
  const groups = useMemo(() => {
    const pool = searching ? visible : visible.filter((account) => !recentIds.includes(account.id));
    return groupAccountsByType(pool, query);
  }, [visible, recentIds, searching, query]);

  const flat = useMemo(
    () => [...(searching ? [] : recents), ...groups.flatMap((group) => group.accounts)],
    [groups, recents, searching],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query, filter, open]);

  useEffect(() => {
    if (!open || isMobile || !listRef.current) return;
    const row = listRef.current.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, isMobile]);

  const closeList = () => {
    setOpen(false);
    setQuery('');
  };

  const choose = (account: Account) => {
    onChange(String(account.id));
    if (recentKey) rememberAccount(recentKey, account.id);
    closeList();
    if (!isMobile) fieldRef.current?.focus();
  };

  const createAccount = () => {
    const seed = query.trim();
    if (!onCreateAccount) return;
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
          createAccount();
        }
        break;
      }
      case 'Escape':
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

  const renderFilterBar = () => (
    <div
      className="scrollbar-hide flex flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-border/80 px-3 py-2"
      role="group"
      aria-label="Filter by account group"
    >
      {preferredFilter && hiddenOtherCount > 0 && filter === 'all' && !searching ? (
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setShowAllAccounts((prev) => !prev)}
          className={cn(
            'shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
            showAllAccounts
              ? 'border-border/80 bg-surface text-foreground'
              : 'border-primary/40 bg-primary/10 text-primary-strong',
          )}
        >
          {showAllAccounts ? `${preferredLabel} only` : `Show all (+${hiddenOtherCount})`}
        </button>
      ) : null}
      {FILTERS.map((entry) => (
        <button
          key={entry.id}
          type="button"
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setFilter(entry.id)}
          aria-pressed={filter === entry.id}
          className={cn(
            'shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
            filter === entry.id
              ? 'border-primary/40 bg-primary-solid text-primary-foreground'
              : 'border-border/80 bg-surface text-muted-foreground hover:text-foreground',
          )}
        >
          {entry.label}
        </button>
      ))}
    </div>
  );

  const renderGroups = (mobileRows: boolean) => (
    <>
      {!flat.length && (
        <div className="px-4 py-6 text-center text-sm text-muted-foreground">
          <p>{searching ? `No account matches “${query.trim()}”.` : 'No accounts in this group.'}</p>
          {onCreateAccount && searching && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3 justify-center rounded-full"
              onMouseDown={(event) => event.preventDefault()}
              onClick={createAccount}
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
          activeIndex={mobileRows ? -1 : activeIndex}
          value={value}
          listId={listId}
          mobileRows={mobileRows}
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
            heading={group.label}
            accounts={group.accounts}
            offset={offset}
            activeIndex={mobileRows ? -1 : activeIndex}
            value={value}
            listId={listId}
            mobileRows={mobileRows}
            onHover={setActiveIndex}
            onSelect={choose}
          />
        );
      })}
    </>
  );

  // Mobile: clean button trigger + calm bottom-sheet Dialog (no keyboard jump)
  if (isMobile) {
    return (
      <>
        <button
          id={id}
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`${label}: ${selected?.name ?? placeholder}`}
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cn(
            'flex h-11 w-full items-center gap-2.5 rounded-control border border-input bg-card px-2.5 text-left transition-colors active:bg-surface',
            invalid && 'border-destructive',
          )}
        >
          <span className="icon-square size-7 shrink-0 rounded-lg">
            <TriggerIcon className="size-3.5" strokeWidth={2} aria-hidden />
          </span>
          <span className={cn('min-w-0 flex-1 truncate text-[15px]', selected ? 'font-medium text-foreground' : 'text-muted-foreground')}>
            {selected?.name ?? placeholder}
          </span>
          {selected && (
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatINR(selected.balance ?? 0, { compact: true })}
            </span>
          )}
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" strokeWidth={2} aria-hidden />
        </button>

        <DialogPrimitive.Root
          open={open}
          onOpenChange={(next) => {
            if (!next) closeList();
            else setOpen(true);
          }}
        >
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay
              data-account-picker=""
              className="fixed inset-0 z-[75] bg-slate-950/50 backdrop-blur-sm dark:bg-black/75 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
            />
            <DialogPrimitive.Content
              data-account-picker=""
              onOpenAutoFocus={(event) => event.preventDefault()}
              aria-describedby={undefined}
              className="fixed inset-x-0 bottom-0 z-[80] flex max-h-[82%] flex-col overflow-hidden rounded-t-[24px] border-t border-border bg-card shadow-lifted outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:slide-out-to-bottom-8 data-[state=open]:slide-in-from-bottom-8 duration-200"
            >
              <div aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" />
              <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-2.5">
                <DialogPrimitive.Title className="text-[16px] font-semibold tracking-[-0.015em] text-foreground">
                  {label}
                </DialogPrimitive.Title>
                <button
                  type="button"
                  onClick={closeList}
                  aria-label="Close"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>
              <div className="px-4 pb-2.5">
                <div className="flex h-10 items-center gap-2 rounded-full border border-input bg-surface px-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
                  <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <input
                    type="text"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search accounts…"
                    autoComplete="off"
                    spellCheck={false}
                    className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Clear search"
                      className="rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  )}
                </div>
              </div>
              {renderFilterBar()}
              <div
                id={listId}
                role="listbox"
                aria-label={label}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1.5"
              >
                {renderGroups(true)}
              </div>
              {onCreateAccount && (
                <div className="border-t border-border/80 bg-card px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full justify-center gap-1.5 rounded-full text-sm font-medium"
                    onClick={createAccount}
                  >
                    <Plus className="size-4" aria-hidden />
                    {searching ? `Create “${query.trim()}”` : 'New account'}
                  </Button>
                </div>
              )}
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      </>
    );
  }

  // Desktop: portaled Radix Popover combobox (never clipped by dialog overflow)
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) closeList();
        else setOpen(true);
      }}
    >
      <PopoverAnchor asChild>
        <div
          className={cn(
            'flex h-11 items-center gap-2 rounded-control border border-input bg-card px-2.5 text-sm transition-[border-color,box-shadow] duration-150',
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
              event.currentTarget.select();
            }}
            className={cn(
              'h-9 min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none',
              !open && !selected && 'text-muted-foreground',
            )}
          />
          {selected && !open && (
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatINR(selected.balance ?? 0, { compact: true })}
            </span>
          )}
          <ChevronDown
            className={cn(
              'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
              open && 'rotate-180',
            )}
            strokeWidth={2}
            aria-hidden
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        data-account-picker=""
        align="start"
        sideOffset={6}
        collisionPadding={12}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          const target = event.target as HTMLElement | null;
          if (target && fieldRef.current?.parentElement?.contains(target)) {
            event.preventDefault();
          }
        }}
        className="w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-border/85 bg-popover p-0 shadow-lifted"
      >
        {renderFilterBar()}
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={label}
          className="max-h-[260px] overflow-y-auto overscroll-contain p-1.5"
        >
          {renderGroups(false)}
        </div>
        {onCreateAccount && (
          <div className="border-t border-border/80 bg-surface/50 p-1.5">
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={createAccount}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-primary-strong transition-colors hover:bg-accent"
            >
              <Plus className="size-3.5 shrink-0" aria-hidden />
              <span>{searching ? `Create “${query.trim()}”` : 'New account'}</span>
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function Group({
  heading,
  accounts,
  offset,
  activeIndex,
  value,
  listId,
  mobileRows,
  onHover,
  onSelect,
}: {
  heading: string;
  accounts: Account[];
  offset: number;
  activeIndex: number;
  value: string;
  listId: string;
  mobileRows: boolean;
  onHover: (index: number) => void;
  onSelect: (account: Account) => void;
}) {
  return (
    <div role="group" aria-label={heading}>
      <p className="px-3 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {heading}
      </p>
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
              'flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors',
              mobileRows ? 'mx-1.5 min-h-[48px] py-2 active:bg-accent' : 'py-2',
              active && 'bg-accent text-accent-foreground',
              !active && selected && 'bg-primary/10 text-foreground',
              !active && !selected && 'text-foreground hover:bg-accent/70',
            )}
          >
            <Icon className={cn('size-4 shrink-0', selected ? 'text-primary' : 'text-muted-foreground')} strokeWidth={2} aria-hidden />
            <span className="min-w-0 flex-1 truncate font-medium">{account.name}</span>
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatINR(account.balance ?? 0, { compact: true })}
            </span>
            {selected && <Check className="size-4 shrink-0 text-primary" strokeWidth={2.2} aria-hidden />}
          </div>
        );
      })}
    </div>
  );
}
