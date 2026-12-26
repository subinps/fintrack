import { useMemo, useState } from 'react';
import { Pencil, Plus, Settings2, Sparkles, Trash2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatINR } from '@/lib/finance';
import { parseRupeesToPaiseString } from '@/lib/money';
import { extractServerError } from '@/lib/server-error';
import { cn } from '@/lib/utils';
import { useGetAccounts } from '@/hooks/useQueries';
import {
  type BudgetItemStatus,
  type BudgetPeriod,
  type BudgetStatus,
  useBudgetFromTemplate,
  useBudgetItems,
  useBudgets,
  useBudgetTemplates,
  useCreateBudget,
  useDeleteBudget,
  useUpdateBudget,
} from '@/hooks/useBudgets';
import { AccountGroupPicker, CategoryGroupPicker } from './BudgetPickers';

const rupees = (paise: string | number | null | undefined) => formatINR(Number(paise ?? 0));

const paceBadge: Record<BudgetStatus['pace'], { label: string; cls: string }> = {
  ON_TRACK: { label: 'On track', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  WATCH: { label: 'Watch pace', cls: 'border-amber-500/30 bg-amber-500/12 text-amber-300' },
  OVER: { label: 'Over limit', cls: 'border-rose-500/30 bg-rose-500/12 text-rose-300' },
};

function NewEnvelopeDialog({ onClose }: { onClose: () => void }) {
  const { data: accounts = [] } = useGetAccounts();
  const templates = useBudgetTemplates();
  const createBudget = useCreateBudget();
  const fromTemplate = useBudgetFromTemplate();

  const [tab, setTab] = useState<'custom' | 'template'>('custom');
  const [name, setName] = useState('');
  const [period, setPeriod] = useState<BudgetPeriod>('MONTHLY');
  const [endDate, setEndDate] = useState('');
  const [rollover, setRollover] = useState(true);
  const [rolloverCap, setRolloverCap] = useState('');
  const [itemName, setItemName] = useState('');
  const [limit, setLimit] = useState('');
  const [trackMode, setTrackMode] = useState<'CATEGORIES' | 'ACCOUNTS'>('CATEGORIES');
  const [categoryKeys, setCategoryKeys] = useState<string[]>([]);
  const [accountIds, setAccountIds] = useState<number[]>([]);
  const [tag, setTag] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const usedEmptyAccounts = useMemo(() => new Map<number, string>(), []);
  const usedEmptyCategories = useMemo(() => new Map<string, string>(), []);

  const submitCustom = async (event: React.FormEvent) => {
    event.preventDefault();
    const budgetName = name.trim() || itemName.trim();
    const limitPaise = parseRupeesToPaiseString(limit);
    if (!budgetName) {
      setFormError('Give this envelope budget a name.');
      return;
    }
    if (!limitPaise || BigInt(limitPaise) <= 0n) {
      setFormError('Enter a limit above zero.');
      return;
    }
    if (accountIds.length === 0 && categoryKeys.length === 0 && !tag.trim()) {
      setFormError('Select at least one category, account, or #tag so spending is tracked.');
      return;
    }
    if (period === 'CUSTOM' && !endDate) {
      setFormError('Custom periods need an end date.');
      return;
    }
    setFormError(null);
    const capPaise = rollover && rolloverCap.trim() ? parseRupeesToPaiseString(rolloverCap) : null;
    try {
      await createBudget.mutateAsync({
        name: budgetName,
        period,
        type: rollover ? 'ENVELOPE' : 'FIXED',
        startDate: new Date().toISOString().slice(0, 10),
        endDate: period === 'CUSTOM' ? endDate : null,
        rollover,
        rolloverCapPaise: capPaise,
        items: [
          {
            name: itemName.trim() || budgetName,
            accountIds,
            categoryKeys,
            tag: tag.replace(/^#/, '').trim() || null,
            amountPaise: limitPaise,
          },
        ],
      });
      toast.success(`${budgetName} created`);
      onClose();
    } catch (error) {
      const msg = extractServerError(error, 'Could not create that envelope budget').message;
      setFormError(msg);
      toast.error(msg);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] w-[min(520px,95vw)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-primary" aria-hidden="true" />
            New spending jar (envelope)
          </DialogTitle>
          <DialogDescription>
            Like a physical cash envelope: put a fixed amount (say ₹5,000) into a jar for Dining or Travel. When it hits ₹0, stop spending. If ₹1,000 is left at month end, it stays in the jar for next month automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="flex rounded-sm border border-border bg-recessed p-1">
          <button
            type="button"
            onClick={() => setTab('custom')}
            className={cn(
              'flex-1 rounded-sm py-1.5 text-[12px] font-medium transition-colors',
              tab === 'custom' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            Custom envelope
          </button>
          <button
            type="button"
            onClick={() => setTab('template')}
            className={cn(
              'flex-1 rounded-sm py-1.5 text-[12px] font-medium transition-colors',
              tab === 'template' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            Starter templates
          </button>
        </div>

        {tab === 'template' ? (
          <div className="space-y-2.5 pt-1">
            {(templates.data ?? [])
              .filter((tpl) => {
                const lower = `${tpl.id} ${tpl.name}`.toLowerCase();
                return !lower.includes('50') && !lower.includes('zero');
              })
              .map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                disabled={fromTemplate.isPending}
                onClick={async () => {
                  try {
                    const created = await fromTemplate.mutateAsync({
                      templateId: tpl.id,
                      startDate: new Date().toISOString().slice(0, 10),
                    });
                    toast.success(`${created.name} created from template`);
                    onClose();
                  } catch (error) {
                    toast.error(extractServerError(error, 'Could not apply template').message);
                  }
                }}
                className="flex w-full items-start justify-between gap-3 rounded-sm border border-border bg-card p-3 text-left transition-colors hover:border-primary/40 hover:bg-recessed"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-foreground">{tpl.name}</p>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">{tpl.description}</p>
                </div>
                <Plus className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              </button>
            ))}
            <p className="pt-1 text-[11.5px] text-muted-foreground">
              Looking for 50/30/20 or Zero-based income splits? Use <span className="font-medium text-foreground">New income plan</span> instead so you can map which categories go under Needs, Wants, and Savings.
            </p>
          </div>
        ) : (
          <form onSubmit={(event) => void submitCustom(event)} noValidate className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="env-name">Budget name</Label>
                <Input
                  id="env-name"
                  placeholder="e.g. Dining & Delivery"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setFormError(null);
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="env-limit">Spending limit (₹)</Label>
                <Input
                  id="env-limit"
                  inputMode="decimal"
                  placeholder="8000"
                  value={limit}
                  onChange={(e) => {
                    setLimit(e.target.value);
                    setFormError(null);
                  }}
                />
              </div>
            </div>

            <div className="space-y-2 rounded-sm border border-border bg-recessed p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-[12px]">What does it track?</Label>
                <div className="flex rounded-sm border border-border bg-card p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setTrackMode('CATEGORIES')}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-sm px-2 py-1 font-medium',
                      trackMode === 'CATEGORIES' ? 'bg-primary-solid text-white' : 'text-muted-foreground',
                    )}
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    Categories
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrackMode('ACCOUNTS')}
                    className={cn(
                      'rounded-sm px-2 py-1 font-medium',
                      trackMode === 'ACCOUNTS' ? 'bg-primary-solid text-white' : 'text-muted-foreground',
                    )}
                  >
                    Accounts
                  </button>
                </div>
              </div>

              {trackMode === 'CATEGORIES' ? (
                <CategoryGroupPicker value={categoryKeys} accounts={accounts} usedBy={usedEmptyCategories} onChange={setCategoryKeys} />
              ) : (
                <AccountGroupPicker value={accountIds} accounts={accounts} usedBy={usedEmptyAccounts} onChange={setAccountIds} />
              )}

              <div className="grid gap-2 pt-1 sm:grid-cols-2">
                <Input
                  placeholder="Bucket label (optional)"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  className="h-8 text-[12px]"
                  aria-label="Bucket label"
                />
                <Input
                  placeholder="Filter by #tag (optional)"
                  value={tag}
                  onChange={(e) => setTag(e.target.value.replace(/^#/, ''))}
                  className="h-8 text-[12px]"
                  aria-label="Tag filter"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="env-period">Reset period</Label>
                <Select value={period} onValueChange={(v) => setPeriod(v as BudgetPeriod)}>
                  <SelectTrigger id="env-period">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="WEEKLY">Weekly</SelectItem>
                    <SelectItem value="MONTHLY">Monthly</SelectItem>
                    <SelectItem value="QUARTERLY">Quarterly</SelectItem>
                    <SelectItem value="YEARLY">Yearly</SelectItem>
                    <SelectItem value="CUSTOM">Custom range</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {period === 'CUSTOM' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="env-end">End date</Label>
                  <Input id="env-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                </div>
              ) : rollover ? (
                <div className="space-y-1.5">
                  <Label htmlFor="env-cap">Rollover cap (₹, optional)</Label>
                  <Input
                    id="env-cap"
                    inputMode="decimal"
                    placeholder="No cap"
                    value={rolloverCap}
                    onChange={(e) => setRolloverCap(e.target.value)}
                  />
                </div>
              ) : null}
            </div>

            <label className="flex items-start gap-2.5 text-[12.5px] text-foreground">
              <input
                type="checkbox"
                checked={rollover}
                onChange={(e) => setRollover(e.target.checked)}
                className="mt-1 accent-[hsl(var(--primary))]"
              />
              <span>
                <span className="font-medium">Roll over unspent balance (Cash Envelope)</span>
                <span className="block text-[11.5px] text-muted-foreground">
                  Unspent money carries forward into next month instead of resetting to zero.
                </span>
              </span>
            </label>

            {formError ? (
              <p role="alert" className="text-xs text-destructive">
                {formError}
              </p>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={createBudget.isPending}>
                {createBudget.isPending ? 'Creating…' : 'Create envelope'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditEnvelopeDialog({ budget, onClose }: { budget: BudgetStatus; onClose: () => void }) {
  const updateBudget = useUpdateBudget();
  const [name, setName] = useState(budget.name);
  const [period, setPeriod] = useState<BudgetPeriod>(budget.period);
  const [endDate, setEndDate] = useState(budget.endDate ? budget.endDate.slice(0, 10) : '');
  const [rollover, setRollover] = useState(budget.rollover);
  const [rolloverCap, setRolloverCap] = useState(
    budget.rolloverCapPaise ? String(Math.round(Number(budget.rolloverCapPaise) / 100)) : '',
  );
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError('Give this budget a name.');
      return;
    }
    if (period === 'CUSTOM' && !endDate) {
      setError('Custom budgets need an end date.');
      return;
    }
    setError(null);
    const capPaise = rollover && rolloverCap.trim() ? parseRupeesToPaiseString(rolloverCap) : null;
    try {
      await updateBudget.mutateAsync({
        id: budget.id,
        name: name.trim(),
        period,
        type: rollover ? 'ENVELOPE' : 'FIXED',
        endDate: period === 'CUSTOM' ? endDate : null,
        rollover,
        rolloverCapPaise: capPaise,
      });
      toast.success('Budget settings updated');
      onClose();
    } catch (err) {
      const msg = extractServerError(err, 'Could not update budget settings').message;
      setError(msg);
      toast.error(msg);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(460px,95vw)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-primary" aria-hidden="true" />
            Edit budget settings
          </DialogTitle>
          <DialogDescription>Rename this envelope budget, change how often it resets, or configure rollover.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="edit-env-name">Budget name</Label>
            <Input id="edit-env-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-env-period">Reset period</Label>
              <Select value={period} onValueChange={(v) => setPeriod(v as BudgetPeriod)}>
                <SelectTrigger id="edit-env-period">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="WEEKLY">Weekly</SelectItem>
                  <SelectItem value="MONTHLY">Monthly</SelectItem>
                  <SelectItem value="QUARTERLY">Quarterly</SelectItem>
                  <SelectItem value="YEARLY">Yearly</SelectItem>
                  <SelectItem value="CUSTOM">Custom range</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {period === 'CUSTOM' ? (
              <div className="space-y-1.5">
                <Label htmlFor="edit-env-end">End date</Label>
                <Input id="edit-env-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
            ) : rollover ? (
              <div className="space-y-1.5">
                <Label htmlFor="edit-env-cap">Rollover cap (₹)</Label>
                <Input
                  id="edit-env-cap"
                  inputMode="decimal"
                  placeholder="No cap"
                  value={rolloverCap}
                  onChange={(e) => setRolloverCap(e.target.value)}
                />
              </div>
            ) : null}
          </div>
          <label className="flex items-center gap-2 text-[12.5px] text-foreground">
            <input
              type="checkbox"
              checked={rollover}
              onChange={(e) => setRollover(e.target.checked)}
              className="accent-[hsl(var(--primary))]"
            />
            Carry unspent balance forward (Envelope rollover)
          </label>
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={updateBudget.isPending}>
              {updateBudget.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EnvelopeItemDialog({
  budget,
  item,
  onClose,
}: {
  budget: BudgetStatus;
  item?: BudgetItemStatus | null;
  onClose: () => void;
}) {
  const { data: accounts = [] } = useGetAccounts();
  const { add, update, remove } = useBudgetItems(budget.id);
  const isPercent = budget.type === 'PERCENT_INCOME';

  const initialCategories = item?.categoryKeys ?? [];
  const initialAccounts = item?.accountIds?.length ? item.accountIds : item?.accountId ? [item.accountId] : [];
  const [trackMode, setTrackMode] = useState<'CATEGORIES' | 'ACCOUNTS'>(
    initialCategories.length > 0 ? 'CATEGORIES' : initialAccounts.length > 0 ? 'ACCOUNTS' : 'CATEGORIES',
  );
  const [name, setName] = useState(item?.name ?? '');
  const [limit, setLimit] = useState(item ? String(Math.round(Number(item.amountPaise) / 100)) : '');
  const [percent, setPercent] = useState(item?.percent != null ? String(item.percent) : '');
  const [accountIds, setAccountIds] = useState<number[]>(initialAccounts);
  const [categoryKeys, setCategoryKeys] = useState<string[]>(initialCategories);
  const [tag, setTag] = useState(item?.tag ?? '');
  const [error, setError] = useState<string | null>(null);

  const emptyUsedAccounts = useMemo(() => new Map<number, string>(), []);
  const emptyUsedCategories = useMemo(() => new Map<string, string>(), []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanName = name.trim();
    const limitPaise = parseRupeesToPaiseString(limit);
    const pct = Number(percent);
    if (isPercent) {
      if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
        setError('Enter a percentage between 1 and 100.');
        return;
      }
    } else if (!limitPaise || BigInt(limitPaise) <= 0n) {
      setError('Enter a limit above zero.');
      return;
    }
    if (accountIds.length === 0 && categoryKeys.length === 0 && !tag.trim()) {
      setError('Select at least one category, account, or #tag.');
      return;
    }
    setError(null);
    const payload = {
      name: cleanName || null,
      accountIds,
      categoryKeys,
      tag: tag.replace(/^#/, '').trim() || null,
      amountPaise: isPercent ? '0' : limitPaise ?? '0',
      percent: isPercent ? pct : null,
    };
    try {
      if (item) {
        await update.mutateAsync({ itemId: item.id, ...payload });
        toast.success('Bucket updated');
      } else {
        await add.mutateAsync(payload);
        toast.success('Bucket added');
      }
      onClose();
    } catch (err) {
      const msg = extractServerError(err, 'Could not save bucket').message;
      setError(msg);
      toast.error(msg);
    }
  };

  const busy = add.isPending || update.isPending || remove.isPending;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] w-[min(480px,95vw)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{item ? `Edit ${item.name}` : `Add bucket to ${budget.name}`}</DialogTitle>
          <DialogDescription>Link one or multiple categories, ledgers, or a #tag.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="item-name">Label</Label>
            <Input id="item-name" placeholder="Auto-filled from selection if blank" value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="space-y-2 rounded-sm border border-border bg-recessed p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-[12px]">Tracked categories or accounts</Label>
              <div className="flex rounded-sm border border-border bg-card p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTrackMode('CATEGORIES')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-sm px-2 py-1 font-medium',
                    trackMode === 'CATEGORIES' ? 'bg-primary-solid text-white' : 'text-muted-foreground',
                  )}
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  Categories
                </button>
                <button
                  type="button"
                  onClick={() => setTrackMode('ACCOUNTS')}
                  className={cn(
                    'rounded-sm px-2 py-1 font-medium',
                    trackMode === 'ACCOUNTS' ? 'bg-primary-solid text-white' : 'text-muted-foreground',
                  )}
                >
                  Accounts
                </button>
              </div>
            </div>

            {trackMode === 'CATEGORIES' ? (
              <CategoryGroupPicker value={categoryKeys} accounts={accounts} usedBy={emptyUsedCategories} onChange={setCategoryKeys} />
            ) : (
              <AccountGroupPicker value={accountIds} accounts={accounts} usedBy={emptyUsedAccounts} onChange={setAccountIds} />
            )}

            <Input
              placeholder="Optional #tag filter"
              value={tag}
              onChange={(e) => setTag(e.target.value.replace(/^#/, ''))}
              className="h-8 text-[12px]"
              aria-label="Tag filter"
            />
          </div>

          {isPercent ? (
            <div className="space-y-1.5">
              <Label htmlFor="item-pct">Percent of income (%)</Label>
              <Input id="item-pct" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} />
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="item-limit">Limit (₹)</Label>
              <Input id="item-limit" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} />
            </div>
          )}

          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter className="gap-2">
            {item ? (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                className="mr-auto text-destructive hover:text-destructive"
                onClick={async () => {
                  try {
                    await remove.mutateAsync(item.id);
                    toast.success(`${item.name} removed`);
                    onClose();
                  } catch (err) {
                    toast.error(extractServerError(err, 'Could not remove item').message);
                  }
                }}
              >
                <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Remove
              </Button>
            ) : null}
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : item ? 'Save changes' : 'Add bucket'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CategoryEnvelopesSection() {
  const budgetsQuery = useBudgets();
  const deleteBudget = useDeleteBudget();
  const [creating, setCreating] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetStatus | null>(null);
  const [itemModal, setItemModal] = useState<{ budget: BudgetStatus; item?: BudgetItemStatus | null } | null>(null);
  const [deleting, setDeleting] = useState<BudgetStatus | null>(null);

  const budgets = budgetsQuery.data ?? [];

  return (
    <section className="space-y-4 pt-2" aria-label="Category & envelope budgets">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow flex items-center gap-1.5">
            <Wallet className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Category envelopes (rollover jars)
          </p>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">
            Separate spending jars for things like Dining or Travel. Unspent money carries over automatically and does not change your monthly plan above.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
          <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          New envelope
        </Button>
      </div>

      {budgets.length === 0 ? (
        <div className="panel px-5 py-6 text-center">
          <p className="text-[13px] font-medium text-foreground">No envelope budgets yet</p>
          <p className="mx-auto mt-1 max-w-[460px] text-[12px] text-muted-foreground">
            Use an Envelope Budget when you want a self-contained cash pot (like Dining, Travel, or Shopping) where unspent balance rolls over to the next period.
          </p>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => setCreating(true)}>
            <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Create envelope budget
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {budgets.map((budget) => {
            const pace = paceBadge[budget.pace];
            const pct = Math.max(0, Math.min(100, Math.round(budget.percentUsed)));
            const barTone =
              budget.pace === 'OVER' ? 'bg-rose-500' : budget.pace === 'WATCH' ? 'bg-amber-400' : 'bg-primary-solid';
            return (
              <div key={budget.id} className="panel flex flex-col gap-3.5 p-4 sm:p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                        {budget.period.toLowerCase()} · {budget.daysLeft}d left
                      </span>
                      {budget.rollover ? (
                        <span className="mono rounded-full border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[9.5px] uppercase tracking-[0.06em] text-primary-strong">
                          Rollover
                        </span>
                      ) : null}
                      <span className={cn('mono rounded-full border px-1.5 py-0.5 text-[9.5px] uppercase tracking-[0.06em]', pace.cls)}>
                        {pace.label}
                      </span>
                    </div>
                    <h3 className="mt-1 truncate text-[15px] font-semibold text-foreground">{budget.name}</h3>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 text-muted-foreground hover:text-foreground"
                      onClick={() => setEditingBudget(budget)}
                      aria-label={`Edit ${budget.name} settings`}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 text-muted-foreground hover:text-rose-300"
                      onClick={() => setDeleting(budget)}
                      aria-label={`Delete ${budget.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
                    <span className="mono font-semibold tabular-nums text-foreground">
                      {rupees(budget.totalSpentPaise)} <span className="font-normal text-muted-foreground">of {rupees(budget.totalLimitPaise)}</span>
                    </span>
                    <span className="mono text-[11.5px] tabular-nums text-muted-foreground">{Math.round(budget.percentUsed)}%</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                    <div className={cn('h-full rounded-full transition-all duration-300', barTone)} style={{ width: `${pct}%` }} />
                  </div>
                  {Number(budget.rolloverPaise) > 0 ? (
                    <p className="mt-1 text-[11px] text-primary-strong">Includes +{rupees(budget.rolloverPaise)} carried over from previous period</p>
                  ) : null}
                </div>

                <div className="divide-y divide-border border-t border-border pt-1">
                  {budget.items.map((item) => {
                    const tracks = [
                      ...(item.categoryNames?.length ? item.categoryNames : []),
                      ...(item.accountNames?.length ? item.accountNames : item.accountName ? [item.accountName] : []),
                      ...(item.tag ? [`#${item.tag}`] : []),
                    ];
                    return (
                      <div key={item.id} className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-foreground">{item.name}</p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {tracks.length > 0 ? tracks.join(', ') : 'Unlinked'} · {rupees(item.spentPaise)} / {rupees(item.limitPaise)}
                          </p>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-[11.5px]"
                          onClick={() => setItemModal({ budget, item })}
                        >
                          Edit
                        </Button>
                      </div>
                    );
                  })}
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-auto justify-start px-2 text-[12px] text-primary-strong"
                  onClick={() => setItemModal({ budget, item: null })}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  Add tracked category or account
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {creating ? <NewEnvelopeDialog onClose={() => setCreating(false)} /> : null}
      {editingBudget ? <EditEnvelopeDialog budget={editingBudget} onClose={() => setEditingBudget(null)} /> : null}
      {itemModal ? (
        <EnvelopeItemDialog budget={itemModal.budget} item={itemModal.item} onClose={() => setItemModal(null)} />
      ) : null}
      {deleting ? (
        <Dialog open onOpenChange={(open) => !open && setDeleting(null)}>
          <DialogContent className="w-[min(420px,95vw)]">
            <DialogHeader>
              <DialogTitle>Delete {deleting.name}?</DialogTitle>
              <DialogDescription>The envelope budget and its limits are removed; transactions remain untouched.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDeleting(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={deleteBudget.isPending}
                onClick={async () => {
                  try {
                    await deleteBudget.mutateAsync(deleting.id);
                    toast.success('Envelope deleted');
                    setDeleting(null);
                  } catch (err) {
                    toast.error(extractServerError(err, 'Could not delete envelope').message);
                  }
                }}
              >
                {deleteBudget.isPending ? 'Deleting…' : 'Delete'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </section>
  );
}
