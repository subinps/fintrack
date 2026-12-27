import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowDownLeft, ArrowUpDown, ArrowUpRight, Check, ChevronDown, History, Paperclip, Plus, PlusCircle, Tag, Trash2, X } from 'lucide-react';
import { TransactionHistoryList } from '@/components/TransactionDetailDrawer';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  useAddAccount,
  useAddTransaction,
  useEditTransaction,
  useGetAccounts,
  useTransactionTags,
  useUpdateAttachment,
  useUploadAttachment,
  type Account,
  type Transaction,
  type TransactionAttachment,
} from '@/hooks/useQueries';
import { TagEditor } from '@/components/TagEditor';
import {
  AccountPicker,
  isExpensePaymentAccount,
  isIncomeDepositAccount,
} from '@/components/transaction/AccountPicker';
import { DateField } from '@/components/transaction/DateField';
import {
  filenameToDescription,
  PendingAttachmentsPicker,
  TransactionAttachmentsPanel,
} from '@/components/transaction/TransactionAttachments';
import {
  applyRemainder,
  balanceRemainder,
  describeDraft,
  draftSplitsToSimple,
  parseRupeesToPaise,
  parseRupeesToPaiseDetailed,
  PARSE_RUPEES_MESSAGES,
  simpleToDraftSplits,
  splitTotals,
  toDateInputValue,
  type DraftSplit,
} from '@/lib/transaction-draft';
import { isLargeAmountPaise, maxAbsPaise } from '@/lib/money';
import { extractServerError, isLargeAmountConfirmation, isOverdraftConfirmation, mapServerErrorToField, type TxField } from '@/lib/server-error';
import { formatINR } from '@/lib/finance';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { accountCategoryKind, categoryLabel, defaultCategoryNames } from '@/lib/categories';
import {
  CategoryAccountFields,
  EMPTY_CATEGORY_TERMS,
  termsToAccountPayload,
  type CategoryAccountTerms,
} from '@/components/CategoryAccountFields';

interface TransactionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transaction?: Transaction | null;
  duplicateOf?: Transaction | null;
  initialAttachment?: TransactionAttachment | null;
  onSuccess?: () => void;
  initialDate?: Date;
}

const QUICK_AMOUNTS = [100, 500, 1000, 5000];
const RECENT_FROM = 'fynd.tx.recentFrom';
const RECENT_TO = 'fynd.tx.recentTo';
const MODE_KEY = 'fynd.tx.mode';
const LIQUID_SUBTYPES = ['bank', 'cash', 'wallet', 'savings', 'current'];

const newIdempotencyKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `tx-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

type FieldErrors = Partial<Record<TxField, string>>;
type PendingConfirm = { kind: 'large' | 'overdraft'; amountPaise: number; accountName?: string; balanceAfterPaise?: number };

const readRemembered = (key: string): string => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};

const rememberChoice = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
  } catch {
    /* private mode: remembering is a convenience only */
  }
};

function CreateAccountDialog({
  open,
  onOpenChange,
  initialName = '',
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName?: string;
  onCreated?: (account: Account) => void;
}) {
  const { data: accounts } = useGetAccounts();
  const addAccount = useAddAccount();
  const [name, setName] = useState(initialName);
  const [type, setType] = useState('EXPENSE');
  const [subType, setSubType] = useState('');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [openingBalance, setOpeningBalance] = useState('');
  const [categoryTerms, setCategoryTerms] = useState<CategoryAccountTerms>(EMPTY_CATEGORY_TERMS);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setSubType('');
    setCategoryOpen(false);
    setOpeningBalance('');
    setCategoryTerms(EMPTY_CATEGORY_TERMS);
    setError(null);
  }, [open, initialName]);

  const suggestions = useMemo(() => {
    const existingLabels = (accounts ?? [])
      .filter((account) => account.type === type && account.subType)
      .map((account) => categoryLabel(account.subType));
    return Array.from(new Set([...defaultCategoryNames(type), ...existingLabels]));
  }, [accounts, type]);

  const filteredSuggestions = useMemo(() => {
    const q = subType.trim().toLowerCase();
    if (!q) return suggestions;
    return suggestions.filter((entry) => entry.toLowerCase().includes(q));
  }, [suggestions, subType]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError('Give the account a name.');
      return;
    }
    const kind = accountCategoryKind(type, subType);
    const categoryPayload = termsToAccountPayload(kind, categoryTerms, { openingBalance });
    try {
      const account = await addAccount.mutateAsync({
        name: name.trim(),
        type,
        subType: subType || 'category',
        ...(openingBalance.trim() ? { openingBalance } : {}),
        ...categoryPayload,
      });
      toast.success('Account created');
      setName('');
      setSubType('');
      setOpeningBalance('');
      setCategoryTerms(EMPTY_CATEGORY_TERMS);
      setError(null);
      onCreated?.(account);
      onOpenChange(false);
    } catch (error) {
      setError(extractServerError(error, 'Could not create the account. Try again.').message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent resizeKey="new-account" className="max-h-[85vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New ledger or account</DialogTitle>
          <DialogDescription>It appears in the pickers straight away.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="new-account-name">Name</Label>
            <Input
              id="new-account-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Groceries, Salary"
              autoFocus
            />
          </div>
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="new-account-type">Type</Label>
                <Select
                  value={type}
                  onValueChange={(next) => {
                    setType(next);
                    setSubType('');
                    setCategoryOpen(false);
                    setCategoryTerms(EMPTY_CATEGORY_TERMS);
                  }}
                >
                  <SelectTrigger id="new-account-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="z-[60]">
                    <SelectItem value="EXPENSE">Expense</SelectItem>
                    <SelectItem value="INCOME">Income</SelectItem>
                    <SelectItem value="ASSET">Asset</SelectItem>
                    <SelectItem value="LIABILITY">Liability</SelectItem>
                    <SelectItem value="EQUITY">Equity</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-account-subtype">Ledger group</Label>
                <div className="relative">
                  <Input
                    id="new-account-subtype"
                    value={subType}
                    onClick={() => setCategoryOpen(true)}
                    onFocus={() => setCategoryOpen(true)}
                    onChange={(event) => {
                      setSubType(event.target.value);
                      setCategoryOpen(true);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && categoryOpen) {
                        event.preventDefault();
                        event.stopPropagation();
                        setCategoryOpen(false);
                      } else if (event.key === 'ArrowDown' && !categoryOpen) {
                        event.preventDefault();
                        setCategoryOpen(true);
                      }
                    }}
                    placeholder="Pick or type"
                    autoComplete="off"
                    className="pr-8"
                  />
                  <button
                    type="button"
                    aria-label="Toggle category suggestions"
                    tabIndex={-1}
                    onClick={() => setCategoryOpen((prev) => !prev)}
                    className="absolute inset-y-0 right-0 flex items-center px-2 text-muted-foreground hover:text-foreground"
                  >
                    <ChevronDown className={cn('size-4 transition-transform', categoryOpen && 'rotate-180')} />
                  </button>
                </div>
              </div>
            </div>
            {categoryOpen && (
              <div
                role="listbox"
                aria-label="Category suggestions"
                className="max-h-40 overflow-y-auto rounded-md border border-border bg-surface/70 p-1.5"
              >
                <div className="flex flex-wrap gap-1.5">
                  {filteredSuggestions.map((entry) => {
                    const selected = entry.toLowerCase() === subType.trim().toLowerCase();
                    return (
                      <button
                        key={entry}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          setSubType(entry);
                          setCategoryOpen(false);
                        }}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors',
                          selected
                            ? 'border-primary bg-primary/15 font-medium text-primary'
                            : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-surface'
                        )}
                      >
                        {selected && <Check className="size-3 shrink-0" />}
                        <span>{entry}</span>
                      </button>
                    );
                  })}
                  {subType.trim() &&
                    !suggestions.some((entry) => entry.toLowerCase() === subType.trim().toLowerCase()) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSubType(subType.trim());
                          setCategoryOpen(false);
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary-strong"
                      >
                        <Plus className="size-3 shrink-0" />
                        <span>Use “{subType.trim()}”</span>
                      </button>
                    )}
                </div>
              </div>
            )}
          </div>
          {(accountCategoryKind(type, subType) === 'loan' || accountCategoryKind(type, subType) === 'credit-card') && (
            <div className="space-y-1.5">
              <Label htmlFor="new-account-opening">Opening balance (₹, optional)</Label>
              <Input
                id="new-account-opening"
                type="number"
                step="0.01"
                placeholder="0.00"
                value={openingBalance}
                onChange={(event) => setOpeningBalance(event.target.value)}
              />
            </div>
          )}
          <CategoryAccountFields
            type={type}
            subType={subType}
            terms={categoryTerms}
            onChange={setCategoryTerms}
            openingBalance={openingBalance}
            onOpeningBalanceChange={setOpeningBalance}
            idPrefix="inline-acct"
          />
          {error && (
            <p role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
              <AlertCircle className="size-3.5" aria-hidden /> {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={addAccount.isPending}>
              {addAccount.isPending ? 'Creating…' : 'Create'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TransactionDialog({ open, onOpenChange, transaction, duplicateOf, initialAttachment, onSuccess, initialDate }: TransactionDialogProps) {
  const { data: accounts } = useGetAccounts();
  const { data: knownTags } = useTransactionTags();
  const addTransaction = useAddTransaction();
  const editTransaction = useEditTransaction();
  const addAccount = useAddAccount();
  const uploadAttachment = useUploadAttachment();
  const updateAttachment = useUpdateAttachment();

  const [createTarget, setCreateTarget] = useState<{ kind: 'from' | 'to' | 'split'; index?: number } | null>(null);
  const [createSeed, setCreateSeed] = useState('');
  const [mode, setMode] = useState<'simple' | 'advanced'>('simple');
  const [tagInput, setTagInput] = useState('');
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [linkedReceipts, setLinkedReceipts] = useState<TransactionAttachment[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const submittingRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  const confirmedRef = useRef({ large: false, overdraft: false });
  const repeatRef = useRef(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [showMobileTags, setShowMobileTags] = useState(false);
  const [showMobileReceipts, setShowMobileReceipts] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const debitRef = useRef<HTMLInputElement>(null);
  // Only real typing counts as unsaved work: the remembered accounts prefill
  // would otherwise make every freshly opened sheet look dirty.
  const touchedRef = useRef(false);
  const markTouched = () => {
    touchedRef.current = true;
  };

  const tagList = useMemo(() => tagInput.split(',').map((tag) => tag.trim()).filter(Boolean), [tagInput]);
  const tagSuggestions = useMemo(() => (knownTags ?? []).map((tag) => tag.name), [knownTags]);

  const todayValue = () => toDateInputValue(initialDate ?? new Date());
  const [simpleForm, setSimpleForm] = useState({
    amount: '',
    fromAccountId: '',
    toAccountId: '',
    description: '',
    date: todayValue(),
    units: '',
  });
  const [advancedSplits, setAdvancedSplits] = useState<DraftSplit[]>([
    { accountId: '', debit: '', credit: '', units: '' },
    { accountId: '', debit: '', credit: '', units: '' },
  ]);
  const [advancedForm, setAdvancedForm] = useState({ description: '', date: todayValue() });

  const isInvestmentAccount = (accountId: string) => {
    if (!accountId || !accounts) return false;
    const account = accounts.find((entry) => entry.id.toString() === accountId);
    return (
      account?.type === 'ASSET' &&
      ['mutual-fund', 'stock', 'crypto', 'investment', 'gold', 'bond', 'etf'].includes((account.subType ?? '').toLowerCase())
    );
  };

  // The open effect keys on the entry ids so a refetch of the same entry never
  // wipes a half-typed draft; the newest props are read from this ref.
  const accountsRef = useRef(accounts);
  useEffect(() => {
    accountsRef.current = accounts;
  }, [accounts]);
  const prefill = useRef({ transaction, duplicateOf, initialAttachment, initialDate });
  useEffect(() => {
    prefill.current = { transaction, duplicateOf, initialAttachment, initialDate };
  });

  const resetForms = useCallback((dateValue?: string) => {
    const date = dateValue ?? toDateInputValue(prefill.current.initialDate ?? new Date());
    touchedRef.current = false;
    idempotencyKeyRef.current = null;
    confirmedRef.current = { large: false, overdraft: false };
    setPendingConfirm(null);
    setFieldErrors({});
    setShowMobileTags(false);
    setShowMobileReceipts(false);
    const pool = accountsRef.current ?? [];
    const defaultFrom =
      readRemembered(RECENT_FROM) ||
      String(pool.find((a) => a.type === 'ASSET' && LIQUID_SUBTYPES.includes((a.subType ?? '').toLowerCase()))?.id ?? '');
    const expensePool = pool.filter((a) => a.type === 'EXPENSE');
    const defaultTo =
      readRemembered(RECENT_TO) ||
      String((expensePool.find((a) => /food/i.test(a.name)) ?? expensePool[0])?.id ?? '');
    setSimpleForm({
      amount: '',
      fromAccountId: defaultFrom,
      toAccountId: defaultTo,
      description: '',
      date,
      units: '',
    });
    setAdvancedSplits([
      { accountId: '', debit: '', credit: '', units: '' },
      { accountId: '', debit: '', credit: '', units: '' },
    ]);
    setAdvancedForm({ description: '', date });
    setTagInput('');
    setPendingFiles([]);
    setLinkedReceipts([]);
    setHistoryOpen(false);
    setFormError(null);
    // The dialog remembers Simple/Multi across saves (P3).
    setMode(readRemembered(MODE_KEY) === 'advanced' ? 'advanced' : 'simple');
  }, []);

  useEffect(() => {
    if (!open) return;
    setConfirmDiscard(false);
    setPendingFiles([]);
    setLinkedReceipts([]);
    setFormError(null);
    touchedRef.current = false;
    const { transaction: currentEntry, duplicateOf: duplicateEntry, initialAttachment: seedReceipt, initialDate: dateSeed } = prefill.current;
    const prefillSource = currentEntry ?? duplicateEntry ?? null;
    if (prefillSource) {
      setMode('advanced');
      setAdvancedForm({
        description: prefillSource.description,
        date: toDateInputValue(currentEntry ? new Date(currentEntry.date) : new Date(dateSeed ?? Date.now())),
      });
      const splits: DraftSplit[] = prefillSource.splits.map((split) => {
        const value = Number(split.amount);
        return {
          accountId: split.accountId.toString(),
          debit: value > 0 ? (value / 100).toString() : '',
          credit: value < 0 ? (Math.abs(value) / 100).toString() : '',
          units: split.units ? split.units.toString() : '',
        };
      });
      while (splits.length < 2) splits.push({ accountId: '', debit: '', credit: '', units: '' });
      setAdvancedSplits(splits);
      setTagInput(((prefillSource.tags as string[] | undefined) ?? []).join(', '));
    } else {
      resetForms(toDateInputValue(prefill.current.initialDate ?? new Date()));
      if (seedReceipt) {
        setLinkedReceipts([seedReceipt]);
        const suggested = filenameToDescription(seedReceipt.filename);
        if (suggested) {
          setSimpleForm((prev) => ({ ...prev, description: suggested }));
          setAdvancedForm((prev) => ({ ...prev, description: suggested }));
        }
      }
    }
    // Only auto-focus on desktop; on mobile it pops the soft keyboard mid-transition and causes a jump.
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches) {
      const timer = window.setTimeout(() => {
        (amountRef.current ?? debitRef.current)?.focus();
      }, 80);
      return () => window.clearTimeout(timer);
    }
  }, [open, transaction?.id, duplicateOf?.id, initialAttachment?.id, resetForms]);

  const askClose = () => {
    if (touchedRef.current) {
      setConfirmDiscard(true);
      return;
    }
    onOpenChange(false);
  };

  // The picker's "Create <name>" hands its typed name to the mini account form,
  // and the account it creates is selected in the field that asked for it.
  const requestCreate = (kind: 'from' | 'to' | 'split', seed: string, index?: number) => {
    setCreateSeed(seed);
    setCreateTarget({ kind, index });
  };

  const switchMode = useCallback(
    (next: 'simple' | 'advanced') => {
      if (next === mode) return;
      setFormError(null);
      if (next === 'advanced') {
        const paise = parseRupeesToPaise(simpleForm.amount);
        setAdvancedForm({ description: simpleForm.description, date: simpleForm.date });
        if (paise && simpleForm.fromAccountId && simpleForm.toAccountId) {
          setAdvancedSplits(simpleToDraftSplits(simpleForm.fromAccountId, simpleForm.toAccountId, paise));
        }
      } else {
        const reduced = draftSplitsToSimple(advancedSplits);
        if (reduced) {
          setSimpleForm((current) => ({
            ...current,
            amount: (reduced.amountPaise / 100).toString(),
            fromAccountId: reduced.fromAccountId,
            toAccountId: reduced.toAccountId,
            description: advancedForm.description,
            date: advancedForm.date,
          }));
        }
      }
      setMode(next);
      rememberChoice(MODE_KEY, next);
    },
    [mode, simpleForm, advancedForm, advancedSplits],
  );

  const canUseSimple = advancedSplits.length <= 2;
  const contentRef = useRef<HTMLDivElement>(null);

  // Shift + → / Shift + ← switch editors from anywhere in the sheet. A handler on the
  // form missed the left arrow once a field it focused had unmounted, so this listens on
  // the window and only steps aside when another dialog owns the keyboard.
  useEffect(() => {
    if (!open) return;
    const onShiftArrow = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== document.body && !contentRef.current?.contains(active)) return;
      if (event.key === 'ArrowRight' && mode === 'simple') {
        event.preventDefault();
        switchMode('advanced');
      } else if (event.key === 'ArrowLeft' && mode === 'advanced' && canUseSimple) {
        event.preventDefault();
        switchMode('simple');
      }
    };
    window.addEventListener('keydown', onShiftArrow, true);
    return () => window.removeEventListener('keydown', onShiftArrow, true);
  }, [open, mode, canUseSimple, switchMode]);

  const addSplit = () => setAdvancedSplits((current) => [...current, { accountId: '', debit: '', credit: '', units: '' }]);

  const removeSplit = (index: number) => {
    if (advancedSplits.length > 2) setAdvancedSplits(advancedSplits.filter((_, position) => position !== index));
  };

  const updateSplit = (index: number, field: keyof DraftSplit, value: string) => {
    setAdvancedSplits((current) =>
      current.map((split, position) => {
        if (position !== index) return split;
        const next = { ...split, [field]: value };
        if (field === 'debit' && value) next.credit = '';
        if (field === 'credit' && value) next.debit = '';
        return next;
      }),
    );
  };

  const totals = splitTotals(advancedSplits);
  const remainder = balanceRemainder(advancedSplits);
  const simplePaise = parseRupeesToPaise(simpleForm.amount);
  const fromAccount = accounts?.find((account) => String(account.id) === simpleForm.fromAccountId);
  const toAccount = accounts?.find((account) => String(account.id) === simpleForm.toAccountId);
  const isExpenseEntry = toAccount?.type === 'EXPENSE';
  const isIncomeEntry = fromAccount?.type === 'INCOME';
  const fromPreferredFilter = isExpenseEntry ? isExpensePaymentAccount : undefined;
  const toPreferredFilter = isIncomeEntry ? isIncomeDepositAccount : undefined;
  const quickFromAccounts = useMemo(() => {
    const pool = (accounts ?? []).filter((a) => String(a.id) !== simpleForm.toAccountId);
    const preferred = fromPreferredFilter ? pool.filter(fromPreferredFilter) : pool;
    return (preferred.length > 0 ? preferred : pool).slice(0, 4);
  }, [accounts, simpleForm.toAccountId, fromPreferredFilter]);
  const quickToAccounts = useMemo(() => {
    const pool = (accounts ?? []).filter((a) => String(a.id) !== simpleForm.fromAccountId);
    const preferred = toPreferredFilter
      ? pool.filter(toPreferredFilter)
      : isExpenseEntry
        ? pool.filter((a) => a.type === 'EXPENSE')
        : pool;
    return (preferred.length > 0 ? preferred : pool).slice(0, 4);
  }, [accounts, simpleForm.fromAccountId, toPreferredFilter, isExpenseEntry]);
  const fromLabel =
    isIncomeEntry
      ? 'Income source'
      : isExpenseEntry
        ? 'Paid from'
        : 'From';
  const toLabel =
    isExpenseEntry
      ? 'Spent on'
      : isIncomeEntry
        ? 'Deposited to'
        : 'To';
  const showSimpleUnitsInput = isInvestmentAccount(simpleForm.fromAccountId) || isInvestmentAccount(simpleForm.toAccountId);
  const activeSplitCount = advancedSplits.filter((split) => split.accountId && (split.debit || split.credit)).length;

  const summary = describeDraft({
    amountPaise: mode === 'simple' ? simplePaise : totals.debitPaise || totals.creditPaise || null,
    fromName: mode === 'simple' ? fromAccount?.name : undefined,
    toName: mode === 'simple' ? toAccount?.name : undefined,
    splitCount: mode === 'advanced' ? activeSplitCount : undefined,
    format: formatINR,
  });

  const focusField = (field: TxField | null) => {
    const id =
      field === 'amount' ? 'tx-amount'
      : field === 'accounts' ? 'tx-from'
      : field === 'date' ? 'tx-date'
      : field === 'description' ? 'tx-description'
      : field === 'splits' ? 'split-debit-0'
      : null;
    if (id) window.setTimeout(() => document.getElementById(id)?.focus(), 30);
  };

  const failWith = (message: string, field: TxField | null = null) => {
    setFormError(message);
    setFieldErrors(field ? { [field]: message } : {});
    focusField(field);
  };

  /** Liquid cash/wallet accounts this entry would push below zero (P2-6). */
  const findOverdraft = (splits: { accountId: number; amount: number }[]) => {
    const deltas = new Map<number, number>();
    for (const split of splits) deltas.set(split.accountId, (deltas.get(split.accountId) ?? 0) + split.amount);
    for (const [accountId, delta] of deltas) {
      const account = accounts?.find((entry) => entry.id === accountId);
      if (!account || account.type !== 'ASSET') continue;
      if (!LIQUID_SUBTYPES.includes((account.subType ?? '').toLowerCase())) continue;
      const balanceAfter = Number(account.balance ?? 0) + delta;
      // Edits re-post the same legs; only warn when the account is already
      // negative or this entry takes it under (server stays authoritative).
      if (balanceAfter < 0) return { account, balanceAfter };
    }
    return null;
  };

  const handleSubmit = async (event: { preventDefault: () => void }, repeat = false) => {
    event.preventDefault();
    // Logical in-flight guard: disabled buttons alone cannot stop a
    // double Ctrl+Enter before React re-renders.
    if (submittingRef.current) return;
    submittingRef.current = true;
    repeatRef.current = repeat;
    setFormError(null);
    setFieldErrors({});
    setPendingConfirm(null);
    if (!idempotencyKeyRef.current) idempotencyKeyRef.current = newIdempotencyKey();

    try {
      const splits: { accountId: number; amount: number; units?: number }[] = [];
      let description = '';
      let date: string | Date = new Date();

      if (mode === 'simple') {
        if (!simpleForm.fromAccountId || !simpleForm.toAccountId) {
          failWith('Pick both a "From" and a "To" account.', 'accounts');
          return;
        }
        if (simpleForm.fromAccountId === simpleForm.toAccountId) {
          failWith('The two accounts must be different.', 'accounts');
          return;
        }
        if (!simplePaise) {
          const parsed = parseRupeesToPaiseDetailed(simpleForm.amount);
          failWith(parsed.ok ? 'Enter an amount above zero.' : PARSE_RUPEES_MESSAGES[parsed.reason], 'amount');
          return;
        }
        const amount = simplePaise;
        const fromIsInvestment = isInvestmentAccount(simpleForm.fromAccountId);
        const toIsInvestment = isInvestmentAccount(simpleForm.toAccountId);
        const unitsValue = simpleForm.units ? Math.abs(parseFloat(simpleForm.units)) : undefined;

        if (fromIsInvestment && unitsValue) {
          const avgPrice = fromAccount?.averageBuyPrice;
          if (avgPrice !== undefined && avgPrice !== null) {
            const costBasis = Math.round(unitsValue * avgPrice);
            const realizedGain = amount - costBasis;
            splits.push({
              accountId: parseInt(simpleForm.toAccountId),
              amount,
              units: toIsInvestment && unitsValue ? unitsValue : undefined,
            });
            splits.push({ accountId: parseInt(simpleForm.fromAccountId), amount: -costBasis, units: -unitsValue });
            if (realizedGain !== 0) {
              let rglAccount = accounts?.find((account) => account.name === 'Realized Gain/Loss');
              if (!rglAccount) {
                try {
                  rglAccount = await addAccount.mutateAsync({
                    name: 'Realized Gain/Loss',
                    type: realizedGain > 0 ? 'INCOME' : 'EXPENSE',
                    subType: 'Investment',
                  });
                } catch (error) {
                  failWith(extractServerError(error, 'Failed to create Realized Gain/Loss account').message, 'accounts');
                  return;
                }
              }
              if (rglAccount) splits.push({ accountId: rglAccount.id, amount: -realizedGain });
            }
          } else {
            splits.push({ accountId: parseInt(simpleForm.fromAccountId), amount: -amount, units: -unitsValue });
            splits.push({
              accountId: parseInt(simpleForm.toAccountId),
              amount,
              units: toIsInvestment && unitsValue ? unitsValue : undefined,
            });
          }
        } else {
          splits.push({ accountId: parseInt(simpleForm.fromAccountId), amount: -amount, units: fromIsInvestment && unitsValue ? -unitsValue : undefined });
          splits.push({ accountId: parseInt(simpleForm.toAccountId), amount, units: toIsInvestment && unitsValue ? unitsValue : undefined });
        }

        description = simpleForm.description;
        date = simpleForm.date;
      } else {
        const rows = advancedSplits.filter((split) => split.accountId && (split.debit || split.credit));
        if (rows.length < 2) {
          failWith('Add at least two lines to balance this transaction.', 'splits');
          setMode('advanced');
          return;
        }
        const invalidIndex = rows.findIndex((split) => !parseRupeesToPaise(split.debit) && !parseRupeesToPaise(split.credit));
        if (invalidIndex !== -1) {
          const bad = rows[invalidIndex];
          const parsed = parseRupeesToPaiseDetailed(bad.debit || bad.credit);
          failWith(
            `Line ${invalidIndex + 1}: ${parsed.ok ? 'enter an amount for every line.' : PARSE_RUPEES_MESSAGES[parsed.reason]}`,
            'splits',
          );
          return;
        }
        if (!totals.balanced) {
          failWith(`Money in and money out differ by ${formatINR(Math.abs(totals.differencePaise))}.`, 'splits');
          return;
        }

        for (const split of rows) {
          const debit = parseRupeesToPaise(split.debit) ?? 0;
          const credit = parseRupeesToPaise(split.credit) ?? 0;
          const amount = debit - credit;
          let units = split.units ? parseFloat(split.units) : undefined;
          if (units !== undefined && isInvestmentAccount(split.accountId) && amount !== 0) {
            units = Math.sign(amount) * Math.abs(units);
          }
          splits.push({ accountId: parseInt(split.accountId), amount, units });
        }

        description = advancedForm.description;
        date = advancedForm.date;
      }

      // ₹10 lakh+ confirmation: checked here so the dialog appears even
      // before the server round-trip; the server 409 is handled below too.
      const largest = Number(maxAbsPaise(splits.map((split) => split.amount)));
      if (isLargeAmountPaise(largest) && !confirmedRef.current.large) {
        setPendingConfirm({ kind: 'large', amountPaise: largest });
        return;
      }
      // Overdraft warning for cash/wallet accounts (P2-6).
      if (!confirmedRef.current.overdraft) {
        const overdraft = findOverdraft(splits);
        if (overdraft) {
          setPendingConfirm({
            kind: 'overdraft',
            amountPaise: Math.abs(overdraft.balanceAfter),
            accountName: overdraft.account.name,
            balanceAfterPaise: overdraft.balanceAfter,
          });
          return;
        }
      }

      const payload = {
        description,
        date,
        splits,
        tags: tagList,
        confirmLargeAmount: confirmedRef.current.large || undefined,
        confirmOverdraft: confirmedRef.current.overdraft || undefined,
      };

      if (transaction) {
        await editTransaction.mutateAsync({ id: transaction.id, ...payload });
        toast.success('Transaction updated');
        onOpenChange(false);
        resetForms();
        onSuccess?.();
        return;
      }

      const created = await addTransaction.mutateAsync({ ...payload, idempotencyKey: idempotencyKeyRef.current });
      if ((pendingFiles.length > 0 || linkedReceipts.length > 0) && created?.id) {
        let failedCount = 0;
        for (const item of linkedReceipts) {
          try {
            await updateAttachment.mutateAsync({ id: item.id, transactionId: created.id });
          } catch {
            failedCount += 1;
          }
        }
        for (const file of pendingFiles) {
          try {
            await uploadAttachment.mutateAsync({ file, transactionId: created.id });
          } catch {
            failedCount += 1;
          }
        }
        if (failedCount > 0) {
          toast.warning(`Entry saved, but ${failedCount} receipt${failedCount > 1 ? 's' : ''} failed to attach.`);
        }
      }
      if (mode === 'simple' && simpleForm.fromAccountId) rememberChoice(RECENT_FROM, simpleForm.fromAccountId);
      if (mode === 'simple' && simpleForm.toAccountId) rememberChoice(RECENT_TO, simpleForm.toAccountId);
      rememberChoice(MODE_KEY, mode);
      toast.success('Transaction added');
      onSuccess?.();

      if (repeat) {
        const date = simpleForm.date;
        const from = simpleForm.fromAccountId;
        const to = simpleForm.toAccountId;
        const keptMode = mode;
        resetForms();
        setMode(keptMode);
        setSimpleForm((current) => ({ ...current, date, fromAccountId: from, toAccountId: to }));
        setAdvancedForm((current) => ({ ...current, date }));
        window.setTimeout(() => amountRef.current?.focus(), 60);
        return;
      }

      onOpenChange(false);
      resetForms(toDateInputValue(initialDate ?? new Date()));
    } catch (error) {
      const info = extractServerError(error, transaction ? 'Could not save the changes.' : 'Could not save the transaction.');
      if (isLargeAmountConfirmation(info)) {
        setPendingConfirm({ kind: 'large', amountPaise: Number(info.amountPaise ?? 0) || Number(maxAbsPaise([simplePaise ?? 0])) });
        return;
      }
      if (isOverdraftConfirmation(info)) {
        const warnings = (
          error as {
            response?: {
              data?: {
                warnings?: { accountName?: string; balanceAfterPaise?: string }[];
              };
            };
          }
        )?.response?.data?.warnings;
        const first = warnings?.[0];
        const balanceAfter = first?.balanceAfterPaise !== undefined ? Number(first.balanceAfterPaise) : undefined;
        setPendingConfirm({
          kind: 'overdraft',
          amountPaise: balanceAfter !== undefined && Number.isFinite(balanceAfter) ? Math.abs(balanceAfter) : Number(info.amountPaise ?? 0),
          ...(first?.accountName ? { accountName: first.accountName } : {}),
          ...(balanceAfter !== undefined && Number.isFinite(balanceAfter) ? { balanceAfterPaise: balanceAfter } : {}),
        });
        return;
      }
      failWith(info.message, mapServerErrorToField(info));
    } finally {
      submittingRef.current = false;
    }
  };

  const confirmPending = () => {
    if (!pendingConfirm) return;
    if (pendingConfirm.kind === 'large') confirmedRef.current.large = true;
    else confirmedRef.current.overdraft = true;
    setPendingConfirm(null);
    void handleSubmit({ preventDefault: () => undefined }, repeatRef.current);
  };

  const onFormKeyDown = (event: React.KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleSubmit(event as unknown as React.FormEvent, !transaction);
    }
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (confirmDiscard) {
        setConfirmDiscard(false);
        return;
      }
      askClose();
    }
  };

  const saving = addTransaction.isPending || editTransaction.isPending || uploadAttachment.isPending;
  const balanceLabel = totals.balanced
    ? 'Balanced'
    : `Off by ${formatINR(Math.abs(totals.differencePaise))}`;

  return (
    <>
    <Dialog
      open={open}
      modal={createTarget === null}
      onOpenChange={(next) => {
        if (!next && createTarget === null) askClose();
      }}
    >
      <DialogContent
        ref={contentRef}
        resizeKey="transaction"
        mobileFullScreen
        showClose={false}
        container={typeof document === 'undefined' ? null : document.getElementById('main-content')}
        className={cn(
          'flex flex-col gap-0 overflow-hidden p-0 pb-0 sm:h-auto sm:max-h-[calc(100dvh-2.5rem)] sm:w-full',
          mode === 'advanced' ? 'sm:max-w-[42rem]' : 'sm:max-w-[36rem]',
        )}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          if (createTarget !== null || document.querySelector('[data-account-picker]')) return;
          askClose();
        }}
        onInteractOutside={(event) => {
          event.preventDefault();
          if (createTarget !== null || document.querySelector('[data-account-picker]')) return;
          // The account list and calendar portal to <body>, so Radix reports their
          // clicks as "outside". They belong to the sheet: never dismiss on them.
          if ((event.target as HTMLElement | null)?.closest('[data-radix-popper-content-wrapper], [data-account-picker]')) return;
          askClose();
        }}
      >
        <DialogHeader className="flex-row items-center justify-between gap-3 space-y-0 border-b border-border px-4 py-2.5 text-left sm:px-5 sm:py-3">
          <div className="min-w-0">
            <DialogTitle className="text-[17px] leading-tight tracking-[-0.02em] sm:text-base">
              {historyOpen && transaction ? 'Edit history' : transaction ? 'Edit transaction' : 'New transaction'}
            </DialogTitle>
            <DialogDescription className="text-[11.5px] text-muted-foreground sm:text-[11px]">
              {historyOpen && transaction
                ? 'Audit trail of changes made to this entry.'
                : mode === 'simple'
                  ? 'Tap an amount, pick accounts, and record.'
                  : 'Split across multiple accounts. Both sides must match.'}
            </DialogDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {transaction?.id != null && (
              <Button
                type="button"
                variant={historyOpen ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setHistoryOpen((prev) => !prev)}
                aria-label="Edit history"
                className="h-9 gap-1.5 rounded-full px-3 text-xs sm:h-8 sm:px-2.5"
              >
                <History className="size-3.5" aria-hidden />
                {historyOpen ? 'Back' : 'History'}
              </Button>
            )}
            <Button type="button" variant="ghost" size="icon" onClick={askClose} aria-label="Close" title="Close transaction form" className="h-9 w-9 shrink-0 rounded-full">
              <X className="size-4" aria-hidden />
            </Button>
          </div>
        </DialogHeader>

        {historyOpen && transaction?.id != null ? (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5">
            <TransactionHistoryList transactionId={transaction.id} enabled={historyOpen} />
          </div>
        ) : (
        <form onSubmit={(event) => void handleSubmit(event)} onKeyDown={onFormKeyDown} className="flex min-h-0 flex-1 flex-col">
          <div data-sheet-body="" className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-y-contain scroll-pb-24 px-4 py-3 [scroll-behavior:auto] sm:space-y-3.5 sm:px-5 sm:py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="group" aria-label="Entry mode" className="grid w-full grid-cols-2 rounded-full border border-border bg-surface p-0.5 sm:inline-flex sm:w-auto">
                {(['simple', 'advanced'] as const).map((entry) => {
                  const disabled = entry === 'simple' && !canUseSimple;
                  return (
                    <button
                      key={entry}
                      type="button"
                      onClick={() => switchMode(entry)}
                      tabIndex={-1}
                      aria-pressed={mode === entry}
                      disabled={disabled}
                      title={disabled ? 'This entry has more than two lines, so it needs Multi-split.' : undefined}
                      className={cn(
                        'min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors sm:min-h-0 sm:px-3.5 sm:py-1.5',
                        mode === entry ? 'bg-primary-solid text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                        disabled && 'cursor-not-allowed opacity-50',
                      )}
                    >
                      {entry === 'simple' ? 'Quick entry' : 'Multi-split'}
                    </button>
                  );
                })}
              </div>
              {!canUseSimple && <p className="text-[11px] text-warning">Three or more lines - Multi-split only.</p>}
            </div>

            <div className="space-y-3.5">
              <div className="space-y-2.5">
                {mode === 'simple' && (
                  <div className="space-y-2.5 rounded-[20px] border border-border/80 bg-surface/65 p-3.5 sm:rounded-2xl sm:p-4">
                    <Label htmlFor="tx-amount" className="block text-center text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground sm:text-left">
                      Amount
                    </Label>
                    <div className="flex h-14 items-center justify-center gap-1.5 rounded-2xl border border-input bg-card px-4 transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25 sm:h-12 sm:justify-start sm:rounded-control sm:px-3.5">
                      <span className="font-mono text-2xl font-medium text-muted-foreground sm:text-xl" aria-hidden>₹</span>
                      <input
                        ref={amountRef}
                        id="tx-amount"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0.00"
                        value={simpleForm.amount}
                        onChange={(event) => {
                          markTouched();
                          setSimpleForm((current) => ({ ...current, amount: event.target.value }));
                          setFormError(null);
                          setFieldErrors((current) => ({ ...current, amount: undefined }));
                          confirmedRef.current = { large: false, overdraft: false };
                        }}
                        aria-label="Amount"
                        aria-invalid={Boolean(fieldErrors.amount) || undefined}
                        aria-describedby={fieldErrors.amount ? 'tx-amount-error' : undefined}
                        className="money-field h-12 min-w-0 flex-1 text-center font-mono text-[28px] font-semibold tracking-tight tabular-nums sm:h-11 sm:text-left sm:text-[22px]"
                      />
                    </div>
                    {fieldErrors.amount && (
                      <p id="tx-amount-error" role="alert" className="text-center text-xs text-destructive sm:text-left">{fieldErrors.amount}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                      {QUICK_AMOUNTS.map((value) => (
                        <button
                          key={value}
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            markTouched();
                            setSimpleForm((current) => ({ ...current, amount: String(value) }));
                          }}
                          className="shrink-0 rounded-full border border-border bg-card px-3 py-1.5 font-mono text-[11.5px] font-medium tabular-nums text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground active:scale-[0.97] sm:bg-surface sm:px-2.5 sm:py-1 sm:text-[11px]"
                        >
                          ₹{value.toLocaleString('en-IN')}
                        </button>
                      ))}
                      {simpleForm.amount && (
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            markTouched();
                            setSimpleForm((current) => ({ ...current, amount: '' }));
                          }}
                          className="shrink-0 rounded-full px-2.5 py-1.5 text-[11.5px] font-semibold text-muted-foreground hover:text-foreground sm:py-1 sm:text-[11px]"
                        >
                          Clear
                        </button>
                      )}
                      <p className="ml-auto hidden text-[12px] text-muted-foreground sm:block" aria-live="polite">
                        {summary}
                      </p>
                    </div>
                    <p className="text-center text-[12px] text-muted-foreground sm:hidden" aria-live="polite">
                      {summary}
                    </p>
                  </div>
                )}

              </div>

              <div className="space-y-2.5">
                {mode === 'simple' ? (
                  <>
                  <div className="relative grid gap-2.5 rounded-[20px] border border-border/80 bg-surface/65 p-3.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-end sm:gap-2.5 sm:rounded-2xl sm:p-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="tx-from" className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground sm:text-sm sm:text-foreground">
                        <ArrowUpRight className="size-3.5 text-expense" aria-hidden /> {fromLabel}
                      </Label>
                      <AccountPicker
                        id="tx-from"
                        label={fromLabel}
                        value={simpleForm.fromAccountId}
                        onChange={(accountId) => {
                          markTouched();
                          setSimpleForm((current) => ({ ...current, fromAccountId: accountId }));
                          setFormError(null);
                        }}
                        onCreateAccount={(seed) => requestCreate('from', seed)}
                        accounts={accounts ?? []}
                        recentKey="fynd.tx.recent.from"
                        preferredFilter={fromPreferredFilter}
                        preferredLabel="Bank & cash"
                        invalid={Boolean(fieldErrors.accounts && !simpleForm.fromAccountId)}
                        describedBy={fieldErrors.accounts ? 'tx-accounts-error' : undefined}
                      />
                      {quickFromAccounts.length > 0 && (isExpenseEntry || isIncomeEntry) ? (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {quickFromAccounts.map((acc) => {
                            const active = String(acc.id) === simpleForm.fromAccountId;
                            return (
                              <button
                                key={acc.id}
                                type="button"
                                onClick={() => {
                                  markTouched();
                                  setSimpleForm((current) => ({ ...current, fromAccountId: String(acc.id) }));
                                  setFormError(null);
                                }}
                                className={cn(
                                  'rounded-full border px-2 py-0.5 text-[11px] transition-colors',
                                  active
                                    ? 'border-primary/40 bg-primary/15 font-medium text-primary-strong'
                                    : 'border-border/70 bg-card text-muted-foreground hover:text-foreground',
                                )}
                              >
                                {acc.name}
                              </button>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex justify-center sm:pb-1">
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label="Swap accounts"
                        title="Swap accounts"
                        onClick={() => {
                          markTouched();
                          setSimpleForm((current) => ({
                            ...current,
                            fromAccountId: current.toAccountId,
                            toAccountId: current.fromAccountId,
                          }));
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-xs transition-colors hover:border-primary/45 hover:text-primary-strong active:scale-95"
                      >
                        <ArrowUpDown className="size-3.5" aria-hidden />
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tx-to" className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground sm:text-sm sm:text-foreground">
                        <ArrowDownLeft className="size-3.5 text-income" aria-hidden /> {toLabel}
                      </Label>
                      <AccountPicker
                        id="tx-to"
                        label={toLabel}
                        value={simpleForm.toAccountId}
                        onChange={(accountId) => {
                          markTouched();
                          setSimpleForm((current) => ({ ...current, toAccountId: accountId }));
                          setFormError(null);
                        }}
                        onCreateAccount={(seed) => requestCreate('to', seed)}
                        accounts={accounts ?? []}
                        recentKey="fynd.tx.recent.to"
                        excludeIds={[simpleForm.fromAccountId]}
                        preferredFilter={toPreferredFilter}
                        preferredLabel="Bank & cash"
                        invalid={Boolean(fieldErrors.accounts && !simpleForm.toAccountId)}
                        describedBy={fieldErrors.accounts ? 'tx-accounts-error' : undefined}
                      />
                      {quickToAccounts.length > 0 && (isExpenseEntry || isIncomeEntry) ? (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {quickToAccounts.map((acc) => {
                            const active = String(acc.id) === simpleForm.toAccountId;
                            return (
                              <button
                                key={acc.id}
                                type="button"
                                onClick={() => {
                                  markTouched();
                                  setSimpleForm((current) => ({ ...current, toAccountId: String(acc.id) }));
                                  setFormError(null);
                                }}
                                className={cn(
                                  'rounded-full border px-2 py-0.5 text-[11px] transition-colors',
                                  active
                                    ? 'border-primary/40 bg-primary/15 font-medium text-primary-strong'
                                    : 'border-border/70 bg-card text-muted-foreground hover:text-foreground',
                                )}
                              >
                                {acc.name}
                              </button>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  {fieldErrors.accounts && (
                    <p id="tx-accounts-error" role="alert" className="text-xs text-destructive">{fieldErrors.accounts}</p>
                  )}
                  {showSimpleUnitsInput && (
                    <div className="space-y-1.5 rounded-control border border-primary/25 bg-primary/10 p-3">
                      <Label htmlFor="tx-units">Quantity (units bought or sold)</Label>
                      <Input
                        id="tx-units"
                        inputMode="decimal"
                        placeholder="0.0000"
                        value={simpleForm.units}
                        onChange={(event) => {
                          markTouched();
                          setSimpleForm((current) => ({ ...current, units: event.target.value }));
                        }}
                      />
                      <p className="text-[11px] text-muted-foreground">
                        {(() => {
                          const qty = Math.abs(parseFloat(simpleForm.units || '0'));
                          if (!(qty > 0 && simplePaise && simplePaise > 0)) {
                            return 'Used to compute purchase/sale price and update your weighted average cost.';
                          }
                          const tradePrice = simplePaise / 100 / qty;
                          if (isInvestmentAccount(simpleForm.toAccountId) && !isInvestmentAccount(simpleForm.fromAccountId)) {
                            const prevUnits = Number(toAccount?.units ?? 0);
                            const prevAvgPaise = Number(toAccount?.averageBuyPrice ?? 0);
                            const prevCostPaise =
                              prevUnits > 0 && prevAvgPaise > 0
                                ? prevUnits * prevAvgPaise
                                : prevUnits > 0 && Number(toAccount?.balance ?? 0) > 0
                                  ? Number(toAccount?.balance)
                                  : 0;
                            const nextUnits = prevUnits + qty;
                            const nextAvg = nextUnits > 0 ? (prevCostPaise + simplePaise) / 100 / nextUnits : tradePrice;
                            return `Trade price: ₹${tradePrice.toFixed(2)}/unit · New avg purchase price: ₹${nextAvg.toFixed(2)}/unit (${nextUnits} units total)`;
                          }
                          return `Trade price: ₹${tradePrice.toFixed(2)}/unit`;
                        })()}
                      </p>
                    </div>
                  )}
                  </>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>Postings</Label>
                      <span
                        className={cn(
                          'rounded-full border px-2 py-0.5 font-mono text-[11px] tabular-nums',
                          totals.balanced
                            ? 'border-income/40 bg-income/10 text-income'
                            : 'border-warning/40 bg-warning/10 text-warning',
                        )}
                        aria-live="polite"
                      >
                        {balanceLabel}
                      </span>
                    </div>
                    <div className="space-y-2">
                      <div className="hidden gap-x-2 px-2 text-[11px] font-medium text-muted-foreground sm:grid sm:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_auto]">
                        <span>Account</span>
                        <span>Debit</span>
                        <span>Credit</span>
                        <span className="w-9" aria-hidden />
                      </div>
                      <div className="space-y-1.5">
                        {advancedSplits.map((split, index) => (
                          <div
                            key={index}
                            className="rounded-control border border-border bg-surface/60 p-2"
                          >
                            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 sm:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_auto]">
                              <div className="col-start-1 row-start-1 min-w-0">
                                <Label htmlFor={`split-account-${index}`} className="sr-only">
                                  Account
                                </Label>
                                <AccountPicker
                                  id={`split-account-${index}`}
                                  label={`Posting ${index + 1} account`}
                                  value={split.accountId}
                                  onChange={(accountId) => {
                                    markTouched();
                                    updateSplit(index, 'accountId', accountId);
                                  }}
                                  onCreateAccount={(seed) => requestCreate('split', seed, index)}
                                  accounts={accounts ?? []}
                                  recentKey="fynd.tx.recent.from"
                                />
                              </div>
                              <div className="col-span-2 row-start-2 grid grid-cols-2 gap-2 sm:contents">
                                <div className="space-y-1 sm:space-y-0">
                                  <Label htmlFor={`split-debit-${index}`} className="text-[11px] text-muted-foreground sm:sr-only">
                                    Debit
                                  </Label>
                                  <Input
                                    id={`split-debit-${index}`}
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    value={split.debit}
                                    onChange={(event) => {
                                      markTouched();
                                      updateSplit(index, 'debit', event.target.value);
                                    }}
                                    ref={index === 0 ? debitRef : undefined}
                                    className="font-mono tabular-nums"
                                  />
                                </div>
                                <div className="space-y-1 sm:space-y-0">
                                  <Label htmlFor={`split-credit-${index}`} className="text-[11px] text-muted-foreground sm:sr-only">
                                    Credit
                                  </Label>
                                  <Input
                                    id={`split-credit-${index}`}
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    value={split.credit}
                                    onChange={(event) => {
                                      markTouched();
                                      updateSplit(index, 'credit', event.target.value);
                                    }}
                                    className="font-mono tabular-nums"
                                  />
                                </div>
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                tabIndex={-1}
                                onClick={() => removeSplit(index)}
                                disabled={advancedSplits.length <= 2}
                                aria-label={`Remove line ${index + 1}`}
                                className="col-start-2 row-start-1 justify-self-end sm:col-start-4"
                              >
                                <Trash2 className="size-4 text-destructive" aria-hidden />
                              </Button>
                            </div>
                            {isInvestmentAccount(split.accountId) && (
                              <Input
                                placeholder="Units"
                                inputMode="decimal"
                                value={split.units}
                                onChange={(event) => updateSplit(index, 'units', event.target.value)}
                                className="mt-1.5 font-mono tabular-nums"
                                aria-label={`Line ${index + 1} units`}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                    {fieldErrors.splits && (
                      <p id="tx-splits-error" role="alert" className="text-xs text-destructive">{fieldErrors.splits}</p>
                    )}
                    <div className="flex items-center gap-2">
                      <Button type="button" variant="outline" size="sm" tabIndex={-1} onClick={addSplit} className="flex-1">
                        <PlusCircle className="size-4" aria-hidden /> Add line
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        tabIndex={-1}
                        onClick={() => setAdvancedSplits(applyRemainder(advancedSplits))}
                        disabled={!remainder}
                        title={
                          !remainder
                            ? 'Already balanced'
                            : remainder.action === 'add'
                              ? `Add a line of ${formatINR(remainder.paise)} to balance`
                              : remainder.action === 'adjust'
                                ? `Adjust line ${remainder.index + 1} to ${formatINR(remainder.paise)} to balance`
                                : `Put ${formatINR(remainder.paise)} on posting ${remainder.index + 1}`
                        }
                      >
                        <Check className="size-4" aria-hidden /> Balance it
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid gap-2.5 sm:grid-cols-[minmax(0,13rem)_1fr]">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="tx-date">Date</Label>
                    <div className="flex items-center gap-1 sm:hidden">
                      {[
                        { label: 'Today', offset: 0 },
                        { label: 'Yesterday', offset: -1 },
                      ].map((preset) => {
                        const d = new Date();
                        d.setDate(d.getDate() + preset.offset);
                        const iso = toDateInputValue(d);
                        const currentIso = mode === 'simple' ? simpleForm.date : advancedForm.date;
                        const active = currentIso === iso;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              markTouched();
                              setSimpleForm((current) => ({ ...current, date: iso }));
                              setAdvancedForm((current) => ({ ...current, date: iso }));
                            }}
                            className={cn(
                              'rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
                              active
                                ? 'border-primary/45 bg-primary-soft text-primary-strong'
                                : 'border-border bg-surface text-muted-foreground',
                            )}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <DateField
                    id="tx-date"
                    label="Date"
                    value={new Date(`${mode === 'simple' ? simpleForm.date : advancedForm.date}T00:00:00`)}
                    onChange={(date) => {
                      markTouched();
                      const value = toDateInputValue(date);
                      setSimpleForm((current) => ({ ...current, date: value }));
                      setAdvancedForm((current) => ({ ...current, date: value }));
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tx-description">Description</Label>
                  <Input
                    id="tx-description"
                    aria-invalid={Boolean(fieldErrors.description) || undefined}
                    aria-describedby={fieldErrors.description ? 'tx-description-error' : undefined}
                    placeholder="What is this for?"
                    value={mode === 'simple' ? simpleForm.description : advancedForm.description}
                    onChange={(event) => {
                      markTouched();
                      const value = event.target.value;
                      setSimpleForm((current) => ({ ...current, description: value }));
                      setAdvancedForm((current) => ({ ...current, description: value }));
                    }}
                  />
                  {fieldErrors.description && (
                    <p id="tx-description-error" role="alert" className="text-xs text-destructive">{fieldErrors.description}</p>
                  )}
                </div>
              </div>
            </div>

            {/* Mobile compact toggles matching native EntryScreen so keyboard never buries the CTA */}
            <div className="scrollbar-hide flex flex-nowrap items-center gap-2 overflow-x-auto pt-0.5 sm:hidden">
              <button
                type="button"
                onClick={() => setShowMobileTags((v) => !v)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                  showMobileTags || tagList.length > 0
                    ? 'border-primary/45 bg-primary-soft text-primary-strong'
                    : 'border-border bg-surface text-muted-foreground',
                )}
              >
                <Tag className="size-3.5" aria-hidden />
                {tagList.length > 0 ? `Tags (${tagList.length})` : '+ Tags'}
              </button>
              <button
                type="button"
                onClick={() => setShowMobileReceipts((v) => !v)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                  showMobileReceipts || pendingFiles.length > 0 || linkedReceipts.length > 0 || Boolean(transaction)
                    ? 'border-primary/45 bg-primary-soft text-primary-strong'
                    : 'border-border bg-surface text-muted-foreground',
                )}
              >
                <Paperclip className="size-3.5" aria-hidden />
                {pendingFiles.length + linkedReceipts.length > 0
                  ? `Receipts (${pendingFiles.length + linkedReceipts.length})`
                  : transaction
                    ? 'Receipts'
                    : '+ Receipt'}
              </button>
            </div>

            <div className={cn('space-y-1.5 border-t border-border pt-2.5', !showMobileTags && tagList.length === 0 && 'hidden sm:block')}>
              <TagEditor
                id={`transaction-tags-${mode}`}
                tags={tagList}
                onChange={(next) => {
                  markTouched();
                  setTagInput(next.join(', '));
                }}
                suggestions={tagSuggestions}
              />
            </div>

            <div className={cn(!showMobileReceipts && pendingFiles.length === 0 && linkedReceipts.length === 0 && !transaction && 'hidden sm:block')}>
              {transaction ? (
                <div className="border-t border-border pt-2.5">
                  <TransactionAttachmentsPanel transactionId={transaction.id} compact />
                </div>
              ) : (
                <PendingAttachmentsPicker
                  files={pendingFiles}
                  onChange={(next) => {
                    markTouched();
                    setPendingFiles(next);
                  }}
                  linkedReceipts={linkedReceipts}
                  onLinkedChange={(next) => {
                    markTouched();
                    setLinkedReceipts(next);
                  }}
                />
              )}
            </div>

            {pendingConfirm && (
              <div role="alertdialog" aria-label={pendingConfirm.kind === 'large' ? 'Confirm large amount' : 'Confirm overdraft'} className="space-y-2 rounded-control border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs text-foreground">
                <p>
                  {pendingConfirm.kind === 'large' ? (
                    <>This entry moves <strong>{formatINR(pendingConfirm.amountPaise)}</strong> - at or above ₹10,00,000. Large amounts are easy to mistype; record it exactly as shown?</>
                  ) : (
                    <>{pendingConfirm.accountName ? <><strong>{pendingConfirm.accountName}</strong> would go to <strong>{formatINR(pendingConfirm.balanceAfterPaise ?? -pendingConfirm.amountPaise)}</strong>. </> : null}This spends more than the account holds. Record it anyway?</>
                  )}
                </p>
                <span className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" autoFocus onClick={confirmPending}>
                    {pendingConfirm.kind === 'large' ? `Yes, record ${formatINR(pendingConfirm.amountPaise)}` : 'Yes, record anyway'}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPendingConfirm(null)}>
                    Go back and check
                  </Button>
                </span>
              </div>
            )}

            {formError && !pendingConfirm && (
              <p role="alert" className="flex items-start gap-1.5 rounded-control border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {formError}
              </p>
            )}
          </div>

          {confirmDiscard && (
            <div role="alertdialog" aria-label="Discard this entry" className="flex flex-wrap items-center justify-between gap-2 border-t border-warning/40 bg-warning/10 px-4 py-2 text-xs text-foreground sm:px-5">
              <span>Discard what you have typed?</span>
              <span className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" autoFocus onClick={() => setConfirmDiscard(false)}>
                  Keep editing
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    setConfirmDiscard(false);
                    resetForms();
                    onOpenChange(false);
                  }}
                >
                  Discard
                </Button>
              </span>
            </div>
          )}

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-card/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-md sm:px-5 sm:py-2.5">
            <p className="hidden text-[11px] text-muted-foreground sm:block">
              <kbd className="rounded border border-border bg-surface px-1 font-mono">⌘</kbd>
              <kbd className="ml-0.5 rounded border border-border bg-surface px-1 font-mono">↵</kbd> saves
              {!transaction && ' and starts another'}
            </p>
            <div className="flex flex-1 items-center gap-2 sm:flex-none sm:justify-end">
              <Button type="button" variant="ghost" className="hidden min-h-11 sm:inline-flex" onClick={askClose}>
                Cancel
              </Button>
              {!transaction && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={(event) => void handleSubmit(event, true)}
                  disabled={saving}
                  className="hidden min-h-11 sm:inline-flex"
                >
                  Save & add another
                </Button>
              )}
              <Button type="submit" variant="cta" disabled={saving} className="min-h-12 flex-1 rounded-full text-[15px] font-semibold sm:min-h-11 sm:min-w-[7.5rem] sm:flex-none sm:rounded-control sm:text-sm">
                {saving ? 'Saving…' : transaction ? 'Save changes' : 'Record entry'}
              </Button>
            </div>
          </div>
        </form>
        )}
      </DialogContent>
    </Dialog>
      <CreateAccountDialog
        open={createTarget !== null}
        initialName={createSeed}
        onOpenChange={(next) => {
          if (!next) setCreateTarget(null);
        }}
        onCreated={(account) => {
          const target = createTarget;
          if (!target) return;
          const id = String(account.id);
          if (target.kind === 'from') setSimpleForm((current) => ({ ...current, fromAccountId: id }));
          if (target.kind === 'to') setSimpleForm((current) => ({ ...current, toAccountId: id }));
          if (target.kind === 'split' && target.index !== undefined) updateSplit(target.index, 'accountId', id);
          markTouched();
          setCreateTarget(null);
        }}
      />
    </>
  );
}
