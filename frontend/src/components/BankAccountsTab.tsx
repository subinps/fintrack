import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useGetBankAccounts, useGetArchivedAccounts, useRestoreAccount, useAddAccount, useEditAccount, useGetBankCashflow } from '../hooks/useQueries';
import { Archive, RotateCcw } from 'lucide-react';
import { useAccountDeletion } from './AccountDeleteDialog';
import { barProps, barGradientDefs, barAxisTick, barColor, barCursor, barGrid, useBarScope } from '@/components/charts/bars';
import { ChartTooltip } from '@/components/charts/ChartTooltip';
import { Plus, Wallet, Building2, Edit, Trash2, CreditCard, ArrowLeft, ArrowDownRight, ArrowUpRight, ChevronRight, FileSpreadsheet } from 'lucide-react';
import { formatINR } from '../lib/finance';
import { extractServerError } from '@/lib/server-error';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import type { Account } from '../hooks/useQueries';
import { AccountBalanceHistoryDialog } from './AccountBalanceHistoryDialog';
import { History } from 'lucide-react';

import { AnimatedNumber } from '@/components/system/SurfacePrimitives';
import { LedgerViewDialog } from './LedgerViewDialog';
import { OnboardingWizard } from './OnboardingWizard';
import { InfoButton, PageHelpButton } from '@/components/system/PageGuide';
import { accountCategoryKind } from '@/lib/categories';
import {
  CategoryAccountFields,
  EMPTY_CATEGORY_TERMS,
  termsFromAccount,
  termsToAccountPayload,
  type CategoryAccountTerms,
} from './CategoryAccountFields';

export function BankAccountsTab({ initialType }: { initialType?: string | null } = {}) {
  const { data: accounts, isLoading } = useGetBankAccounts();
  const [showArchived, setShowArchived] = useState(false);
  const archivedQuery = useGetArchivedAccounts(showArchived);
  const restoreAccount = useRestoreAccount();
  const barScope = useBarScope('bank-flow');
  const addAccount = useAddAccount();
  const editAccount = useEditAccount();
  const { requestDelete, dialog: accountDeleteDialog } = useAccountDeletion();
  const [open, setOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    subType: 'savings',
    openingBalance: '',
  });
  const [categoryTerms, setCategoryTerms] = useState<CategoryAccountTerms>(EMPTY_CATEGORY_TERMS);
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState<string | null>(initialType ?? null);

  // Six months of money in and out of liquid ASSET accounts, aggregated server-side.
  const { data: cashflow = [] } = useGetBankCashflow(6);

  const liquidTotal = (accounts ?? []).filter((a: Account) => a.type === 'ASSET').reduce((sum: number, a: Account) => sum + Number(a.balance), 0);
  const cardOwed = (accounts ?? []).filter((a: Account) => a.type === 'LIABILITY').reduce((sum: number, a: Account) => sum + Math.abs(Number(a.balance)), 0);
  const sixMonthIn = cashflow.reduce((sum, point) => sum + point.inflow, 0);
  const sixMonthOut = cashflow.reduce((sum, point) => sum + point.outflow, 0);

  useEffect(() => {
    if (initialType) setSelectedType(initialType);
  }, [initialType]);
  const [historyDialogOpen, setHistoryDialogOpen] = useState(false);
  const [historyAccount, setHistoryAccount] = useState<{ id: number; name: string } | null>(null);

  // Ledger Dialog State
  const [ledgerDialog, setLedgerDialog] = useState<{ open: boolean; accountId: number | null; accountName: string }>({
    open: false,
    accountId: null,
    accountName: '',
  });

  const handleHistory = (account: Account) => {
    setHistoryAccount({ id: account.id, name: account.name });
    setHistoryDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!formData.name.trim() || !formData.subType) {
      const msg = 'Please fill in all fields';
      setFormError(msg);
      toast.error(msg);
      return;
    }

    const accountType = formData.subType === 'credit-card' ? 'LIABILITY' : 'ASSET';
    const categoryPayload = termsToAccountPayload(accountCategoryKind(accountType, formData.subType), categoryTerms, {
      editMode,
      openingBalance: formData.openingBalance,
    });

    try {
      if (editMode && editingAccount) {
        await editAccount.mutateAsync({
          id: editingAccount.id,
          name: formData.name,
          type: accountType,
          subType: formData.subType,
          ...categoryPayload,
        });
        toast.success('Account updated successfully');
      } else {
        await addAccount.mutateAsync({
          name: formData.name,
          type: accountType,
          subType: formData.subType,
          openingBalance: formData.openingBalance,
          ...categoryPayload,
        });
        toast.success('Account added successfully');
      }
      setOpen(false);
      setEditMode(false);
      setEditingAccount(null);
      setFormData({ name: '', subType: 'savings', openingBalance: '' });
      setCategoryTerms(EMPTY_CATEGORY_TERMS);
      setFormError(null);
    } catch (error) {
      const msg = extractServerError(error, editMode ? 'Failed to update account' : 'Failed to add account').message;
      setFormError(msg);
      toast.error(msg);
    }
  };

  const handleEdit = (account: Account) => {
    setEditingAccount(account);
    setEditMode(true);
    setFormData({
      name: account.name,
      subType: account.subType || 'savings',
      openingBalance: '', // Cannot edit opening balance easily after creation without complex logic
    });
    setCategoryTerms(termsFromAccount(account));
    setFormError(null);
    setOpen(true);
  };

  const handleDelete = async (account: Account) => {
    await requestDelete(account);
  };

  const handleDialogClose = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      setEditMode(false);
      setEditingAccount(null);
      setFormData({ name: '', subType: 'savings', openingBalance: '' });
      setCategoryTerms(EMPTY_CATEGORY_TERMS);
      setFormError(null);
    }
  };

  const formatCurrency = (value: number) => {
    return formatINR(value);
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Card key={i}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-4" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-32" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-2.5">Liquidity</p>
          <div className="flex items-center gap-2">
            <h1 className="text-display-sm">Bank &amp; cash</h1>
            <PageHelpButton pageKey="accounts" label="Bank &amp; cash" className="mt-1" />
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">Every liquid account, balance and card, in one place.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setOnboardingOpen(true)}>
            <FileSpreadsheet className="h-4 w-4" />
            Guided setup &amp; Excel
          </Button>
          <Dialog open={open} onOpenChange={handleDialogClose}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="h-4 w-4" />
                Add account
              </Button>
            </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editMode ? 'Edit Account' : 'Add New Account'}</DialogTitle>
              <DialogDescription>
                {editMode ? 'Update account details' : 'Enter the details of your new bank account'}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit}>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="name">Account Name</Label>
                  <Input
                    id="name"
                    placeholder="e.g., HDFC Savings, Wallet, Cash"
                    value={formData.name}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="type">Account Type</Label>
                  <Select value={formData.subType} onValueChange={(value: string) => setFormData({ ...formData, subType: value })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="savings">Savings Account</SelectItem>
                      <SelectItem value="current">Current Account</SelectItem>
                      <SelectItem value="bank">Bank Account</SelectItem>
                      <SelectItem value="wallet">Wallet / Cash</SelectItem>
                      <SelectItem value="credit-card">Credit Card</SelectItem>
                      <SelectItem value="other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {!editMode && (
                  <div className="space-y-2">
                    <Label htmlFor="openingBalance">Opening Balance (₹)</Label>
                    <Input
                      id="openingBalance"
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={formData.openingBalance}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, openingBalance: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">
                      Initial balance in this account. Use a negative value for an overpaid credit card or overdrawn account.
                    </p>
                  </div>
                )}
                <CategoryAccountFields
                  type={formData.subType === 'credit-card' ? 'LIABILITY' : 'ASSET'}
                  subType={formData.subType}
                  terms={categoryTerms}
                  onChange={setCategoryTerms}
                  openingBalance={formData.openingBalance}
                  editMode={editMode}
                  idPrefix="bank"
                />
                {formError && (
                  <p role="alert" className="rounded-control border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {formError}
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => handleDialogClose(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={addAccount.isPending || editAccount.isPending}>
                  {addAccount.isPending || editAccount.isPending
                    ? editMode
                      ? 'Updating...'
                      : 'Adding...'
                    : editMode
                      ? 'Update Account'
                      : 'Add Account'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="ft-kpi p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Liquid balance</p>
                <InfoButton
                  label="Liquid balance"
                  summary="Total cash and bank balances across all savings, current, and wallet asset accounts."
                  guideHref="/guide#accounts-categories"
                />
              </div>
              <div className="mono mt-2 text-2xl font-bold tabular-nums text-foreground">
                <AnimatedNumber value={liquidTotal} format={(n) => formatINR(n)} />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                Across {(accounts ?? []).filter((a: Account) => a.type === 'ASSET').length} accounts
              </p>
            </div>
            <span className="ft-orb flex h-10 w-10 items-center justify-center text-white">
              <Wallet className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
        </div>
        <div className="ft-kpi p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Owed on cards</p>
                <InfoButton
                  label="Owed on cards"
                  summary="Total outstanding credit card liability. Net liquid subtracts card debt from your liquid cash."
                  guideHref="/guide#debts"
                />
              </div>
              <div className={cn('mono mt-2 text-2xl font-bold tabular-nums', cardOwed > 0 ? 'text-expense' : 'text-foreground')}>
                <AnimatedNumber value={cardOwed} format={(n) => formatINR(n)} />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">Net liquid {formatINR(liquidTotal - cardOwed)}</p>
            </div>
            <span className="ft-orb ft-orb-amber flex h-10 w-10 items-center justify-center text-white">
              <CreditCard className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
        </div>
        <div className="ft-kpi p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">In, last 6 months</p>
              <div className="mono mt-2 text-2xl font-bold tabular-nums text-income">
                <AnimatedNumber value={sixMonthIn} format={(n) => formatINR(n, { compact: true })} />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">{formatINR(Math.round(sixMonthIn / 6), { compact: true })} a month</p>
            </div>
            <span className="ft-orb ft-orb-income flex h-10 w-10 items-center justify-center text-white">
              <ArrowDownRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
        </div>
        <div className="ft-kpi p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Out, last 6 months</p>
              <div className="mono mt-2 text-2xl font-bold tabular-nums text-expense">
                <AnimatedNumber value={sixMonthOut} format={(n) => formatINR(n, { compact: true })} />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">Net {formatINR(sixMonthIn - sixMonthOut, { compact: true, signed: true })}</p>
            </div>
            <span className="ft-orb ft-orb-expense flex h-10 w-10 items-center justify-center text-white">
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
        </div>
      </div>

      {sixMonthIn + sixMonthOut > 0 ? (
        <Card className="glass-card border-0">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Money through your bank and cash accounts</CardTitle>
          </CardHeader>
          <CardContent className="h-[220px] pl-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cashflow} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="28%">
                {barGradientDefs({
                  scope: barScope,
                  series: [
                    { key: 'inflow', color: barColor.income },
                    { key: 'outflow', color: barColor.expense },
                  ],
                })}
                <CartesianGrid {...barGrid} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={barAxisTick} interval="preserveStartEnd" padding={{ left: 8, right: 12 }} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  width={52}
                  tickMargin={6}
                  tick={barAxisTick}
                  tickFormatter={(value: number) => formatINR(value, { compact: true })}
                />
                <Tooltip
                  cursor={barCursor}
                  content={
                    <ChartTooltip
                      formatter={(value: number) => formatINR(value)}
                      colors={{ inflow: barColor.income, outflow: barColor.expense }}
                    />
                  }
                />
                <Bar {...barProps({ scope: barScope, dataKey: 'inflow', name: 'In', color: barColor.income })} />
                <Bar {...barProps({ scope: barScope, dataKey: 'outflow', name: 'Out', color: barColor.expense })} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      ) : null}

      {accounts && accounts.length > 0 ? (
        <div className="space-y-4">
          {!selectedType ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {Array.from(new Set(accounts.map((acc: Account) => acc.subType || 'other')))
                .sort((a, b) => {
                  const order = ['savings', 'current', 'wallet', 'credit-card', 'bank', 'other'];
                  const ia = order.indexOf(a);
                  const ib = order.indexOf(b);
                  if (ia !== ib) return (ia < 0 ? order.length : ia) - (ib < 0 ? order.length : ib);
                  return a.localeCompare(b);
                })
                .map(type => {
                const typeAccounts = accounts.filter((acc: Account) => (acc.subType || 'other') === type);
                if (typeAccounts.length === 0) return null;

                const typeTotal = typeAccounts.reduce((sum: number, acc: Account) => sum + parseFloat(acc.balance), 0);

                return (
                  <Card
                    key={type}
                    className="ft-card card-hover cursor-pointer group"
                    onClick={() => setSelectedType(type)}
                  >
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                      <CardTitle className="text-lg font-medium capitalize">
                        {type.replace('-', ' ')}
                      </CardTitle>
                      {type === 'wallet' ? (
                        <Wallet className="h-5 w-5 text-muted-foreground group-hover:text-primary transition-colors" />
                      ) : type === 'credit-card' ? (
                        <CreditCard className="h-5 w-5 text-muted-foreground group-hover:text-primary transition-colors" />
                      ) : (
                        <Building2 className="h-5 w-5 text-muted-foreground group-hover:text-primary transition-colors" />
                      )}
                    </CardHeader>
                    <CardContent>
                      <div className={`text-2xl font-bold ${type === 'credit-card' ? 'text-destructive' : ''}`}>
                        {formatCurrency(typeTotal)}
                      </div>
                      <div className="flex items-center justify-between mt-2">
                        <p className="text-xs text-muted-foreground">
                          {typeAccounts.length} {typeAccounts.length === 1 ? 'Account' : 'Accounts'}
                        </p>
                        <ChevronRight className="h-4 w-4 text-muted-foreground/50 group-hover:text-primary transition-colors" />
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : (
            <div className="space-y-4">
              <Button variant="ghost" className="pl-0 hover:bg-transparent hover:text-primary" onClick={() => setSelectedType(null)}>
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to Categories
              </Button>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-2xl font-bold capitalize">{selectedType.replace('-', ' ')}</h2>
                <span className="text-muted-foreground bg-secondary/50 px-3 py-1 rounded-full text-sm">
                  {(() => {
                    const count = accounts.filter((acc: Account) => (acc.subType || 'other') === selectedType).length;
                    return `${count} ${count === 1 ? 'Account' : 'Accounts'}`;
                  })()}
                </span>
              </div>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {accounts.filter((acc: Account) => (acc.subType || 'other') === selectedType).map((account: Account) => (
                  <Card
                    key={account.id}
                    className="transition-all duration-300 hover:shadow-xl hover:scale-[1.02] glass-card border-0 cursor-pointer"
                    onClick={() => setLedgerDialog({ open: true, accountId: account.id, accountName: account.name })}
                  >
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                      <CardTitle className="text-sm font-medium">
                        {account.name}
                      </CardTitle>
                      {account.subType === 'wallet' ? (
                        <Wallet className="h-4 w-4 text-muted-foreground" />
                      ) : account.subType === 'credit-card' ? (
                        <CreditCard className="h-4 w-4 text-muted-foreground" />
                      ) : (
                        <Building2 className="h-4 w-4 text-muted-foreground" />
                      )}
                    </CardHeader>
                    <CardContent>
                      <div className={`text-2xl font-bold ${account.type === 'LIABILITY' ? 'text-destructive' : ''}`}>
                        {formatCurrency(parseFloat(account.balance))}
                      </div>
                      <p className="text-xs text-muted-foreground capitalize mt-1">
                        {account.subType?.replace('-', ' ') || 'Bank Account'}
                      </p>
                      <div className="flex gap-2 mt-4" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
                        <Button variant="outline" size="sm" className="flex-1 hover:bg-primary/10 hover:text-primary-strong border-primary/20" onClick={() => handleEdit(account)}>
                          <Edit className="mr-2 h-4 w-4" /> Edit
                        </Button>
                        <Button variant="outline" size="sm" className="min-w-[4.5rem] flex-1 hover:bg-primary/10 hover:text-primary-strong border-primary/20" onClick={() => handleHistory(account)}>
                          <History className="mr-1.5 h-3.5 w-3.5" /> History
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="outline" size="sm" className="shrink-0 border-destructive/50 px-2.5 text-destructive hover:bg-destructive/10 sm:flex-1 sm:px-3" aria-label={`Delete ${account.name}`}>
                              <Trash2 className="h-3.5 w-3.5 sm:mr-1.5" />
                              <span className="hidden sm:inline">Delete</span>
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Delete Account?</AlertDialogTitle>
                              <AlertDialogDescription>
                                Accounts with no transactions are deleted. If this account has transactions, you can archive it or permanently delete it instead.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction onClick={() => handleDelete(account)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                Delete
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <Card className="glass-card border-0">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Building2 className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-lg font-medium mb-2">No accounts yet</p>
            <p className="text-sm text-muted-foreground mb-4">Add your first bank account, use starter templates, or import from Excel</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="cta" onClick={() => setOnboardingOpen(true)}>
                <FileSpreadsheet className="mr-2 h-4 w-4" />
                Guided setup &amp; templates
              </Button>
              <Button variant="outline" onClick={() => setOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Add Account
              </Button>
            </div>
          </CardContent>
        </Card>
      )}


      <div className="mt-6 border-t border-border/60 pt-4">
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground hover:text-foreground"
            onClick={() => setShowArchived((prev) => !prev)}
          >
            <Archive className="h-3.5 w-3.5" />
            {showArchived ? 'Hide archived accounts' : 'Show archived accounts'}
          </Button>
        </div>
        {showArchived ? (
          <div className="mt-3 space-y-2">
            {archivedQuery.isLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : (archivedQuery.data ?? []).length === 0 ? (
              <p className="text-[12.5px] text-muted-foreground">No archived accounts.</p>
            ) : (
              <div className="divide-y divide-border/60 rounded-panel border border-border/70 bg-card">
                {(archivedQuery.data ?? []).map((acc) => {
                  const bal = Number(acc.balance ?? 0);
                  return (
                    <div key={acc.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-medium text-foreground">{acc.name}</p>
                        <p className="text-[11.5px] text-muted-foreground">
                          {acc.type}
                          {acc.subType ? ` · ${acc.subType}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={cn('mono text-[12.5px] tabular-nums', bal < 0 ? 'text-destructive' : 'text-muted-foreground')}>
                          {formatINR(Math.round(bal * 100))}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 gap-1"
                          disabled={restoreAccount.isPending}
                          onClick={async () => {
                            try {
                              await restoreAccount.mutateAsync(acc.id);
                              toast.success(`Restored "${acc.name}"`);
                            } catch (error) {
                              toast.error(extractServerError(error, 'Could not restore account').message);
                            }
                          }}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Restore
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 gap-1 text-destructive hover:text-destructive"
                          onClick={() => requestDelete(acc)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </div>

      <AccountBalanceHistoryDialog
        accountId={historyAccount?.id || null}
        accountName={historyAccount?.name || ''}
        isOpen={historyDialogOpen}
        onClose={setHistoryDialogOpen}
      />

      <LedgerViewDialog
        open={ledgerDialog.open}
        onOpenChange={(open) => setLedgerDialog((prev: any) => ({ ...prev, open }))}
        accountId={ledgerDialog.accountId}
        accountName={ledgerDialog.accountName}
        onAccountChange={(id: number, name: string) => setLedgerDialog({ open: true, accountId: id, accountName: name })}
      />

      <OnboardingWizard open={onboardingOpen} onOpenChange={setOnboardingOpen} />
      {accountDeleteDialog}
    </div>
  );
}
