import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, Check, ChevronDown, History, Plus, PlusCircle, Trash2, X } from 'lucide-react';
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
import { AccountPicker } from '@/components/transaction/AccountPicker';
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
  simpleToDraftSplits,
  splitTotals,
  toDateInputValue,
  type DraftSplit,
} from '@/lib/transaction-draft';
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
    } catch {
      setError('Could not create the account. Try again.');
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
                        className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary"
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
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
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
  const prefill = useRef({ transaction, duplicateOf, initialAttachment, initialDate });
  useEffect(() => {
    prefill.current = { transaction, duplicateOf, initialAttachment, initialDate };
  });

  const resetForms = useCallback((dateValue?: string) => {
    const date = dateValue ?? toDateInputValue(prefill.current.initialDate ?? new Date());
    touchedRef.current = false;
    setSimpleForm({
      amount: '',
      fromAccountId: readRemembered(RECENT_FROM),
      toAccountId: readRemembered(RECENT_TO),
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
    setMode('simple');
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
    const timer = window.setTimeout(() => {
      // Simple mode starts on the amount; multi starts on the first posting amount.
      (amountRef.current ?? debitRef.current)?.focus();
    }, 80);
    return () => window.clearTimeout(timer);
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
  const showSimpleUnitsInput = isInvestmentAccount(simpleForm.fromAccountId) || isInvestmentAccount(simpleForm.toAccountId);
  const activeSplitCount = advancedSplits.filter((split) => split.accountId && (split.debit || split.credit)).length;

  const summary = describeDraft({
    amountPaise: mode === 'simple' ? simplePaise : totals.debitPaise || totals.creditPaise || null,
    fromName: mode === 'simple' ? fromAccount?.name : undefined,
    toName: mode === 'simple' ? toAccount?.name : undefined,
    splitCount: mode === 'advanced' ? activeSplitCount : undefined,
    format: formatINR,
  });

  const handleSubmit = async (event: { preventDefault: () => void }, repeat = false) => {
    event.preventDefault();
    setFormError(null);

    try {
      const splits: { accountId: number; amount: number; units?: number }[] = [];
      let description = '';
      let date: string | Date = new Date();

      if (mode === 'simple') {
        if (!simpleForm.fromAccountId || !simpleForm.toAccountId) {
          setFormError('Pick both accounts, one money leaves and one it lands in.');
          return;
        }
        if (simpleForm.fromAccountId === simpleForm.toAccountId) {
          setFormError('The two accounts must be different.');
          return;
        }
        if (!simplePaise) {
          setFormError('Enter an amount above zero.');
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
                } catch {
                  toast.error('Failed to create Realized Gain/Loss account');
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
          setFormError('A double entry needs at least two postings.');
          setMode('advanced');
          return;
        }
        if (rows.some((split) => !parseRupeesToPaise(split.debit) && !parseRupeesToPaise(split.credit))) {
          setFormError('Every posting needs an amount.');
          return;
        }
        if (!totals.balanced) {
          setFormError(`Debits and credits differ by ${formatINR(Math.abs(totals.differencePaise))}.`);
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

      const payload = { description, date, splits, tags: tagList };

      if (transaction) {
        await editTransaction.mutateAsync({ id: transaction.id, ...payload });
        toast.success('Transaction updated');
        onOpenChange(false);
        resetForms();
        onSuccess?.();
        return;
      }

      const created = await addTransaction.mutateAsync(payload);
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
      toast.success('Transaction added');
      onSuccess?.();

      if (repeat) {
        const date = simpleForm.date;
        const from = simpleForm.fromAccountId;
        const to = simpleForm.toAccountId;
        resetForms();
        setSimpleForm((current) => ({ ...current, date, fromAccountId: from, toAccountId: to }));
        setAdvancedForm((current) => ({ ...current, date }));
        window.setTimeout(() => amountRef.current?.focus(), 60);
        return;
      }

      onOpenChange(false);
      resetForms(toDateInputValue(initialDate ?? new Date()));
    } catch {
      setFormError(transaction ? 'Could not save the changes.' : 'Could not save the transaction.');
    }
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
        showClose={false}
        container={typeof document === 'undefined' ? null : document.getElementById('main-content')}
        className="flex max-h-[calc(100dvh-1rem)] w-[calc(100vw-1.5rem)] max-w-[38rem] flex-col gap-0 overflow-hidden p-0 sm:max-h-[calc(100dvh-2rem)] sm:w-full"
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          if (createTarget !== null) return;
          askClose();
        }}
        onInteractOutside={(event) => {
          event.preventDefault();
          if (createTarget !== null) return;
          // The account list and calendar portal to <body>, so Radix reports their
          // clicks as "outside". They belong to the sheet: never dismiss on them.
          if ((event.target as HTMLElement | null)?.closest('[data-radix-popper-content-wrapper]')) return;
          askClose();
        }}
      >
        <DialogHeader className="flex-row items-center justify-between gap-3 space-y-0 border-b border-border px-4 py-2 text-left sm:px-5">
          <div className="min-w-0">
            <DialogTitle className="text-base leading-tight tracking-[-0.02em]">
              {historyOpen && transaction ? 'Edit history' : transaction ? 'Edit transaction' : 'New transaction'}
            </DialogTitle>
            <DialogDescription className="text-[11px] text-muted-foreground">
              {historyOpen && transaction
                ? 'Audit trail of changes made to this entry.'
                : mode === 'simple'
                  ? 'Amount first, then Tab through account, date, note and tags.'
                  : 'Every posting needs an account; debits must equal credits.'}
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
                className="h-8 gap-1.5 px-2.5 text-xs"
              >
                <History className="size-3.5" aria-hidden />
                {historyOpen ? 'Back to edit' : 'History'}
              </Button>
            )}
            <Button type="button" variant="ghost" size="icon" onClick={askClose} aria-label="Close" title="Close transaction form" className="shrink-0">
              <X className="size-4" aria-hidden />
            </Button>
          </div>
        </DialogHeader>

        {historyOpen && transaction?.id != null ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
            <TransactionHistoryList transactionId={transaction.id} enabled={historyOpen} />
          </div>
        ) : (
        <form onSubmit={(event) => void handleSubmit(event)} onKeyDown={onFormKeyDown} className="flex min-h-0 flex-1 flex-col">
          <div data-sheet-body="" className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-2 [scroll-behavior:auto] sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="group" aria-label="Entry mode" className="inline-flex rounded-full border border-border bg-surface p-0.5">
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
                      title={disabled ? 'This entry has more than two postings, so it needs the multi editor.' : undefined}
                      className={cn(
                        'rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                        mode === entry ? 'bg-primary-solid text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                        disabled && 'cursor-not-allowed opacity-50',
                      )}
                    >
                      {entry === 'simple' ? 'Simple' : 'Multi'}
                    </button>
                  );
                })}
              </div>
              <p className="hidden text-[11px] text-muted-foreground sm:block">
                <kbd className="rounded border border-border bg-surface px-1 font-mono">Shift</kbd>
                <kbd className="ml-0.5 rounded border border-border bg-surface px-1 font-mono">←</kbd>
                <kbd className="ml-0.5 rounded border border-border bg-surface px-1 font-mono">→</kbd> switches mode
              </p>
              {!canUseSimple && <p className="text-[11px] text-warning">Three or more postings - Multi only.</p>}
            </div>

            <div className="space-y-3">
              <div className="space-y-2.5">
                {mode === 'simple' && (
                  <div className="space-y-2">
                    <Label htmlFor="tx-amount" className="sr-only">Amount</Label>
                    <div className="flex h-12 items-center gap-1.5 rounded-control border border-input bg-card px-3 transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25">
                      <span className="font-mono text-xl text-muted-foreground" aria-hidden>₹</span>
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
                        }}
                        aria-label="Amount"
                        aria-invalid={Boolean(formError && !simplePaise) || undefined}
                        className="money-field h-11 flex-1"
                      />
                      <span className="hidden text-[11px] text-muted-foreground sm:block">Tab next</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {QUICK_AMOUNTS.map((value) => (
                        <button
                          key={value}
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            markTouched();
                            setSimpleForm((current) => ({ ...current, amount: String(value) }));
                          }}
                          className="rounded-full border border-border bg-surface px-2.5 py-1 font-mono text-[11px] tabular-nums text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                        >
                          +₹{value.toLocaleString('en-IN')}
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
                          className="rounded-full px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                        >
                          Clear
                        </button>
                      )}
                      <p className="ml-auto text-[12px] text-muted-foreground" aria-live="polite">
                        {summary}
                      </p>
                    </div>
                  </div>
                )}

              </div>

              <div className="space-y-2.5">
                {mode === 'simple' ? (
                  <>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="tx-from" className="flex items-center gap-1.5">
                        <ArrowUpRight className="size-3.5 text-expense" aria-hidden /> Money leaves
                      </Label>
                      <AccountPicker
                        id="tx-from"
                        label="Money leaves"
                        value={simpleForm.fromAccountId}
                        onChange={(accountId) => {
                          markTouched();
                          setSimpleForm((current) => ({ ...current, fromAccountId: accountId }));
                          setFormError(null);
                        }}
                        onCreateAccount={(seed) => requestCreate('from', seed)}
                        accounts={accounts ?? []}
                        recentKey="fynd.tx.recent.from"
                        invalid={Boolean(formError && !simpleForm.fromAccountId)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tx-to" className="flex items-center gap-1.5">
                        <ArrowDownLeft className="size-3.5 text-income" aria-hidden /> Money lands in
                      </Label>
                      <AccountPicker
                        id="tx-to"
                        label="Money lands in"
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
                        invalid={Boolean(formError && !simpleForm.toAccountId)}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => requestCreate('from', '')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary-strong hover:underline"
                    >
                      <Plus className="size-3.5" aria-hidden /> New account
                    </button>
                  </div>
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
                      <div className="hidden gap-x-2 px-2 text-[11px] font-medium text-muted-foreground sm:grid sm:grid-cols-[minmax(0,1fr)_8rem_8rem_auto]">
                        <span>Account</span>
                        <span>Debit (in)</span>
                        <span>Credit (out)</span>
                        <span className="w-9" aria-hidden />
                      </div>
                      <div className="space-y-1.5">
                        {advancedSplits.map((split, index) => (
                          <div
                            key={index}
                            className="rounded-control border border-border bg-surface/60 p-2"
                          >
                            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_auto]">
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
                                    Debit (in)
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
                                    Credit (out)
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
                                aria-label={`Remove posting ${index + 1}`}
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
                                aria-label={`Posting ${index + 1} units`}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button type="button" variant="outline" size="sm" tabIndex={-1} onClick={addSplit} className="flex-1">
                        <PlusCircle className="size-4" aria-hidden /> Add posting
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        tabIndex={-1}
                        onClick={() => setAdvancedSplits(applyRemainder(advancedSplits))}
                        disabled={!remainder}
                        title={remainder ? `Put ${formatINR(remainder.paise)} on posting ${remainder.index + 1}` : 'Already balanced'}
                      >
                        <Check className="size-4" aria-hidden /> Balance it
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid gap-2.5 sm:grid-cols-[minmax(0,13rem)_1fr]">
                <div className="space-y-1.5">
                  <Label htmlFor="tx-date">Date</Label>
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
                    placeholder="What is this for?"
                    value={mode === 'simple' ? simpleForm.description : advancedForm.description}
                    onChange={(event) => {
                      markTouched();
                      const value = event.target.value;
                      setSimpleForm((current) => ({ ...current, description: value }));
                      setAdvancedForm((current) => ({ ...current, description: value }));
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-border pt-2.5">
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

            {formError && (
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

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 sm:px-5">
            <p className="hidden text-[11px] text-muted-foreground sm:block">
              <kbd className="rounded border border-border bg-surface px-1 font-mono">⌘</kbd>
              <kbd className="ml-0.5 rounded border border-border bg-surface px-1 font-mono">↵</kbd> saves
              {!transaction && ' and starts another'}
            </p>
            <div className="flex flex-1 justify-end gap-2 sm:flex-none">
              <Button type="button" variant="ghost" className="min-h-11" onClick={askClose}>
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
              <Button type="submit" variant="cta" disabled={saving} className="min-h-11 min-w-[7.5rem]">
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
