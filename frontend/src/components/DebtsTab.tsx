import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useGetDebts, useGetReceivables, useAddDebt, useEditDebt, useDeleteDebt, useGetLiabilityCycles, useGetAccounts } from '../hooks/useQueries';
import { useSplitPeople } from '../hooks/useSplits';
import { SettleUpDialog, type SettlementTarget } from './SplitsTab';
import { Plus, CreditCard, AlertCircle, Edit, Trash2, TrendingUp, Users, Check } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Account } from '../hooks/useQueries';
import { accountCategoryKind } from '@/lib/categories';
import {
  CategoryAccountFields,
  EMPTY_CATEGORY_TERMS,
  termsFromAccount,
  termsToAccountPayload,
  type CategoryAccountTerms,
} from './CategoryAccountFields';

import { LedgerViewDialog } from './LedgerViewDialog';
import { describeCycle, type LiabilityCycle } from '../lib/liability-due';
import { PageHelpButton } from '@/components/system/PageGuide';
import { DatePicker } from '@/components/system/DatePicker';
import { LoansPanel } from './LoansPanel';
import { formatINR } from '../lib/finance';

export function DebtsTab() {
  const { data: debts, isLoading: debtsLoading } = useGetDebts();
  const { data: receivables, isLoading: receivablesLoading } = useGetReceivables();
  const { data: liabilityCycles } = useGetLiabilityCycles();
  const addDebt = useAddDebt();
  const editDebt = useEditDebt();
  const deleteDebt = useDeleteDebt();
  // Shared-group people are read from the ledger, so their nature follows the closing
  // balance: a receivable while they owe, a payable once the owner owes them.
  const { data: people, refetch: refetchPeople } = useSplitPeople();
  const { data: allAccounts } = useGetAccounts();
  const [settlePerson, setSettlePerson] = useState<{
    groupId: string;
    myMemberId: string;
    target: SettlementTarget;
  } | null>(null);
  const [open, setOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editingDebt, setEditingDebt] = useState<Account | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    subType: 'loan',
    amount: '',
    interestRate: '',
    dueDate: '',
    isReceivable: false,
    openingBalance: '',
  });
  const [categoryTerms, setCategoryTerms] = useState<CategoryAccountTerms>(EMPTY_CATEGORY_TERMS);

  // Ledger Dialog State
  const [ledgerDialog, setLedgerDialog] = useState<{ open: boolean; accountId: number | null; accountName: string }>({
    open: false,
    accountId: null,
    accountName: '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !formData.amount) {
      toast.error('Please fill in required fields');
      return;
    }

    try {
      // In double entry, amount is balance. But for creating account, we might not set balance directly.
      // However, for debts, we usually want to record the initial loan amount.
      // We'll assume creating the account sets the properties.
      // If we want to set initial balance, we'd need a transaction.
      // For now, we'll just set the account metadata.

      const type = formData.isReceivable ? 'ASSET' : 'LIABILITY';
      const subType = formData.isReceivable ? 'receivable' : formData.subType || 'loan';
      const opening = formData.openingBalance || formData.amount;
      const categoryKind = accountCategoryKind(type, subType);
      const categoryPayload = termsToAccountPayload(categoryKind, categoryTerms, {
        editMode,
        openingBalance: opening,
      });

      const payload = {
        name: formData.name,
        type,
        subType,
        interestRate: formData.interestRate ? parseFloat(formData.interestRate) : undefined,
        dueDate: formData.dueDate ? new Date(formData.dueDate).toISOString() : undefined,
        openingBalance: opening,
        ...categoryPayload,
      };

      if (editMode && editingDebt) {
        await editDebt.mutateAsync({
          id: editingDebt.id,
          ...payload,
        });
        toast.success(formData.isReceivable ? 'Receivable updated successfully' : 'Debt updated successfully');
      } else {
        await addDebt.mutateAsync(payload);
        toast.success(formData.isReceivable ? 'Receivable added successfully' : 'Debt added successfully');
      }
      setOpen(false);
      setEditMode(false);
      setEditingDebt(null);
      setFormData({ name: '', subType: 'loan', amount: '', interestRate: '', dueDate: '', isReceivable: false, openingBalance: '' });
      setCategoryTerms(EMPTY_CATEGORY_TERMS);
    } catch (error) {
      toast.error(editMode ? 'Failed to update' : 'Failed to add');
    }
  };

  const handleEdit = (debt: Account) => {
    setEditingDebt(debt);
    setEditMode(true);
    const isReceivable = debt.type === 'ASSET';
    setFormData({
      name: debt.name,
      subType: debt.subType || (isReceivable ? 'receivable' : 'loan'),
      amount: debt.balance, // Current balance
      interestRate: debt.interestRate?.toString() || '',
      dueDate: debt.dueDate ? new Date(debt.dueDate).toISOString().split('T')[0] : '',
      isReceivable: isReceivable,
      openingBalance: '',
    });
    setCategoryTerms(termsFromAccount(debt));
    setOpen(true);
  };

  const handleDelete = async (debtId: number) => {
    try {
      await deleteDebt.mutateAsync(debtId);
      toast.success('Deleted successfully');
    } catch (error) {
      toast.error('Failed to delete');
    }
  };

  const handleDialogClose = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      setEditMode(false);
      setEditingDebt(null);
      setFormData({ name: '', subType: 'loan', amount: '', interestRate: '', dueDate: '', isReceivable: false, openingBalance: '' });
      setCategoryTerms(EMPTY_CATEGORY_TERMS);
    }
  };

  const formatCurrency = (value: number) => {
    return formatINR(value);
  };

  if (debtsLoading || receivablesLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Card key={i}>
              <CardHeader>
                <Skeleton className="h-6 w-32" />
                <Skeleton className="h-4 w-24" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-40" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  const personAccountIds = new Set((people ?? []).map((person) => person.accountId));
  const liabilities = (debts || []).filter((debt) => !personAccountIds.has(debt.id));
  const assets = (receivables || []).filter((debt) => !personAccountIds.has(debt.id));
  const peopleOweMe = (people ?? []).filter((person) => person.nature === 'RECEIVABLE');
  const iOwePeople = (people ?? []).filter((person) => person.nature === 'PAYABLE');

  // Balance is string from backend, convert to number.
  // Liability balance is usually negative (credit), but we display magnitude.
  const totalDebt =
    liabilities.reduce((sum, debt) => sum + Math.abs(Number(debt.balance)), 0) +
    iOwePeople.reduce((sum, person) => sum + Math.abs(Number(person.balancePaise)), 0);
  const totalReceivables =
    assets.reduce((sum, debt) => sum + Number(debt.balance), 0) +
    peopleOweMe.reduce((sum, person) => sum + Number(person.balancePaise), 0);

  const renderDebtCard = (debt: Account) => {
    const isReceivable = debt.type === 'ASSET';
    // Liabilities derive their next instalment from payments actually posted, so
    // paying on time clears the reminder instead of waiting for the stored date.
    const rawCycle = !isReceivable && debt.dueDate ? liabilityCycles?.[String(debt.id)] : null;
    const cycle: LiabilityCycle | null = rawCycle
      ? {
          ...rawCycle,
          due: new Date(rawCycle.due),
          lastPaidOn: rawCycle.lastPaidOn ? new Date(rawCycle.lastPaidOn) : null,
        }
      : null;
    const fallbackDue = isReceivable && debt.dueDate ? new Date(debt.dueDate) : null;
    const dueDate = cycle ? cycle.due : fallbackDue;
    const daysUntilDue = dueDate
      ? cycle
        ? cycle.days
        : Math.ceil((dueDate.getTime() - Date.now()) / 86_400_000)
      : null;
    const isOverdue = daysUntilDue !== null && daysUntilDue < 0;
    const balance = Math.abs(Number(debt.balance));

    return (
      <Card
        key={debt.id.toString()}
        className="ft-card card-hover cursor-pointer"
        onClick={() => setLedgerDialog({ open: true, accountId: debt.id, accountName: debt.name })}
      >
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {isReceivable ? (
                <TrendingUp className="h-5 w-5 text-success" />
              ) : (
                <CreditCard className="h-5 w-5 text-destructive" />
              )}
              <span className="truncate">{debt.name}</span>
            </div>
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => handleEdit(debt)}
              >
                <Edit className="h-4 w-4" />
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will permanently delete this {isReceivable ? 'receivable' : 'debt'}. This action cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => handleDelete(debt.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </CardTitle>
          <CardDescription>
            {debt.interestRate ? `${debt.interestRate}% interest rate` : 'No interest rate set'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div>
            <p className="text-sm text-muted-foreground">{isReceivable ? 'Amount to Receive' : 'Outstanding Amount'}</p>
            <p className={`tabular text-2xl font-semibold ${isReceivable ? 'text-success' : 'text-destructive'}`}>
              {formatCurrency(balance)}
            </p>
          </div>
          {dueDate && daysUntilDue !== null ? (
            <div>
              <div className="flex justify-between gap-2 text-sm mb-1">
                <span className="text-muted-foreground">{cycle ? 'Next instalment' : 'Due Date'}</span>
                <span className={`tabular ${isOverdue ? 'text-destructive font-medium' : 'text-foreground'}`}>
                  {dueDate.toLocaleDateString('en-IN')}
                </span>
              </div>
              {isOverdue ? (
                <p className="text-xs text-destructive font-medium">Overdue by {Math.abs(daysUntilDue)} days</p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {daysUntilDue === 0 ? 'Due today' : `${daysUntilDue} ${daysUntilDue === 1 ? 'day' : 'days'} remaining`}
                </p>
              )}
              {cycle && <p className="mt-1 text-xs text-muted-foreground">{describeCycle(cycle)}</p>}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {!isReceivable && debt.dueDate ? 'All instalments recorded' : 'No due date set'}
            </p>
          )}
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-2.5">Commitments</p>
          <div className="flex items-center gap-2">
            <h1 className="text-display-sm">Debts &amp; receivables</h1>
            <PageHelpButton pageKey="debts" label="Debts & receivables" />
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">Loans and obligations on one side, money owed to you on the other.</p>
        </div>
        <Dialog open={open} onOpenChange={handleDialogClose}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="h-4 w-4" />
              Add entry
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editMode ? 'Edit Entry' : 'Add Debt or Receivable'}</DialogTitle>
              <DialogDescription>Enter the details of your debt or receivable</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit}>
              <div className="space-y-4 py-4">
                <div className="flex items-center justify-between space-x-2">
                  <Label htmlFor="isReceivable" className="flex-1">
                    <div className="font-medium">Receivable (Money Owed to You)</div>
                    <div className="text-xs text-muted-foreground">Toggle on if this is money someone owes you</div>
                  </Label>
                  <Switch
                    id="isReceivable"
                    checked={formData.isReceivable}
                    onCheckedChange={(checked) => setFormData({ ...formData, isReceivable: checked })}
                  />
                </div>
                {!formData.isReceivable && (
                  <div className="space-y-2">
                    <Label htmlFor="debt-subtype">Category</Label>
                    <Select
                      value={formData.subType}
                      onValueChange={(value) => {
                        setFormData({ ...formData, subType: value });
                        setCategoryTerms(EMPTY_CATEGORY_TERMS);
                      }}
                    >
                      <SelectTrigger id="debt-subtype">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="loan">Loan</SelectItem>
                        <SelectItem value="mortgage">Mortgage</SelectItem>
                        <SelectItem value="credit-card">Credit Card</SelectItem>
                        <SelectItem value="payable">Payable</SelectItem>
                        <SelectItem value="overdraft">Overdraft</SelectItem>
                        <SelectItem value="other-liability">Other Liability</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="name">{formData.isReceivable ? 'Receivable Name' : 'Debt Name'}</Label>
                  <Input
                    id="name"
                    placeholder={formData.isReceivable ? 'e.g., Loan to John, Money Lent' : 'e.g., Home Loan, Credit Card'}
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="amount">Original loan amount (₹)</Label>
                  <Input
                    id="amount"
                    type="number"
                    step="0.01"
                    placeholder="500000"
                    value={formData.amount}
                    onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">Total amount originally borrowed or lent</p>
                </div>
                {!editMode && (
                  <div className="space-y-2">
                    <Label htmlFor="openingBalance">Current amount still owed (₹)</Label>
                    <Input
                      id="openingBalance"
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={formData.openingBalance}
                      onChange={(e) => setFormData({ ...formData, openingBalance: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">Leave blank if the full amount is still owed</p>
                  </div>
                )}
                {accountCategoryKind(formData.isReceivable ? 'ASSET' : 'LIABILITY', formData.isReceivable ? 'receivable' : formData.subType) ? (
                  <CategoryAccountFields
                    type={formData.isReceivable ? 'ASSET' : 'LIABILITY'}
                    subType={formData.isReceivable ? 'receivable' : formData.subType}
                    terms={categoryTerms}
                    onChange={setCategoryTerms}
                    openingBalance={formData.openingBalance || formData.amount}
                    editMode={editMode}
                    idPrefix="debt"
                  />
                ) : (
                  <div className="space-y-2">
                    <Label htmlFor="interestRate">Interest Rate (%)</Label>
                    <Input
                      id="interestRate"
                      type="number"
                      step="0.01"
                      placeholder="8.5"
                      value={formData.interestRate}
                      onChange={(e) => setFormData({ ...formData, interestRate: e.target.value })}
                    />
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="dueDate">Due Date (Optional)</Label>
                  <DatePicker
                    id="dueDate"
                    label="Due date"
                    placeholder="Optional"
                    value={formData.dueDate}
                    onChange={(next) => setFormData({ ...formData, dueDate: next })}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => handleDialogClose(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={addDebt.isPending || editDebt.isPending}>
                  {addDebt.isPending || editDebt.isPending
                    ? editMode
                      ? 'Updating...'
                      : 'Adding...'
                    : editMode
                      ? 'Update'
                      : 'Add Entry'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="glass-card border-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <AlertCircle className="h-4 w-4 text-destructive" />
              Total Outstanding Debt
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="tabular break-words text-2xl font-bold text-destructive sm:text-3xl lg:text-4xl">{formatCurrency(totalDebt)}</div>
            <p className="text-sm text-muted-foreground mt-2">{liabilities.length} debt account{liabilities.length === 1 ? '' : 's'}</p>
          </CardContent>
        </Card>

        <Card className="glass-card border-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <TrendingUp className="h-4 w-4 text-success" />
              Total Receivables
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="tabular break-words text-2xl font-semibold tracking-[-0.02em] text-success sm:text-3xl lg:text-4xl">{formatCurrency(totalReceivables)}</div>
            <p className="text-sm text-muted-foreground mt-2">{assets.length} receivable accounts</p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="debts" className="space-y-4">
        <TabsList className="scrollbar-hide h-auto w-full justify-start overflow-x-auto sm:w-auto">
          <TabsTrigger value="debts">Debts ({liabilities.length})</TabsTrigger>
          <TabsTrigger value="receivables">Receivables ({assets.length})</TabsTrigger>
          <TabsTrigger value="people">People ({people?.length ?? 0})</TabsTrigger>
          <TabsTrigger value="loans">Loans &amp; cards</TabsTrigger>
        </TabsList>

        <TabsContent value="loans" className="space-y-4">
          <LoansPanel />
        </TabsContent>

        <TabsContent value="people" className="space-y-4">
          {(people ?? []).length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {(people ?? []).map((person) => {
                const receivable = person.nature === 'RECEIVABLE';
                const settled = person.nature === 'SETTLED';
                return (
                  <Card key={person.accountId} className="glass-card border-0">
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          {receivable ? (
                            <TrendingUp className="h-5 w-5 shrink-0 text-success" />
                          ) : (
                            <CreditCard className="h-5 w-5 shrink-0 text-destructive" />
                          )}
                          <span className="truncate">{person.name}</span>
                        </span>
                        <span
                          className={`mono shrink-0 rounded-full px-2 py-0.5 text-[9px] uppercase tracking-[0.08em] ${
                            settled
                              ? 'bg-surface text-muted-foreground'
                              : receivable
                                ? 'bg-success/10 text-success'
                                : 'bg-destructive/10 text-destructive'
                          }`}
                        >
                          {settled ? 'Settled' : receivable ? 'Receivable' : 'Payable'}
                        </span>
                      </CardTitle>
                      <CardDescription>
                        {person.groupName}
                        {person.email ? ` · ${person.email}` : ''}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <p className="text-sm text-muted-foreground">
                        {settled ? 'Nothing outstanding' : receivable ? 'Owes you' : 'You owe'}
                      </p>
                      <p
                        className={`tabular text-2xl font-semibold ${
                          settled ? 'text-muted-foreground' : receivable ? 'text-success' : 'text-destructive'
                        }`}
                      >
                        {formatCurrency(Math.abs(Number(person.balancePaise)))}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {person.transactionCount} shared {person.transactionCount === 1 ? 'entry' : 'entries'} ·{' '}
                        {receivable ? 'They owe you' : settled ? 'All settled up' : 'You owe them'}
                      </p>
                      <div className="flex flex-wrap gap-2 pt-2">
                        {!settled && person.myMemberId ? (
                          <Button
                            size="sm"
                            variant={receivable ? 'outline' : 'default'}
                            onClick={() => {
                              const absAmount = String(Math.abs(Number(person.balancePaise)));
                              const target: SettlementTarget = receivable
                                ? {
                                    fromId: person.memberId,
                                    toId: person.myMemberId!,
                                    fromName: person.name,
                                    toName: 'You',
                                    amountPaise: absAmount,
                                  }
                                : {
                                    fromId: person.myMemberId!,
                                    toId: person.memberId,
                                    fromName: 'You',
                                    toName: person.name,
                                    amountPaise: absAmount,
                                  };
                              setSettlePerson({
                                groupId: person.groupId,
                                myMemberId: person.myMemberId!,
                                target,
                              });
                            }}
                          >
                            <Check className="mr-1.5 h-3.5 w-3.5" />
                            Settle
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setLedgerDialog({ open: true, accountId: person.accountId, accountName: person.name })
                          }
                        >
                          View ledger
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : (
            <Card className="glass-card border-0">
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Users className="h-12 w-12 text-muted-foreground mb-4" />
                <p className="text-lg font-medium mb-2">No shared groups yet</p>
                <p className="text-sm text-muted-foreground">Add a group in Splits and every member&apos;s balance lands here.</p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="debts" className="space-y-4">
          {liabilities.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {liabilities.map(renderDebtCard)}
            </div>
          ) : (
            <Card className="glass-card border-0">
              <CardContent className="flex flex-col items-center justify-center py-12">
                <CreditCard className="h-12 w-12 text-muted-foreground mb-4" />
                <p className="text-lg font-medium mb-2">No debts recorded</p>
                <p className="text-sm text-muted-foreground mb-4">Track your loans and credit obligations here</p>
                <Button onClick={() => setOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Debt
                </Button>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="receivables" className="space-y-4">
          {assets.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {assets.map(renderDebtCard)}
            </div>
          ) : (
            <Card className="glass-card border-0">
              <CardContent className="flex flex-col items-center justify-center py-12">
                <TrendingUp className="h-12 w-12 text-muted-foreground mb-4" />
                <p className="text-lg font-medium mb-2">No receivables recorded</p>
                <p className="text-sm text-muted-foreground mb-4">Track money owed to you here</p>
                <Button onClick={() => setOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Receivable
                </Button>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      <LedgerViewDialog
        open={ledgerDialog.open}
        onOpenChange={(open) => setLedgerDialog(prev => ({ ...prev, open }))}
        accountId={ledgerDialog.accountId}
        accountName={ledgerDialog.accountName}
        onAccountChange={(id: number, name: string) => setLedgerDialog({ open: true, accountId: id, accountName: name })}
      />

      {settlePerson ? (
        <SettleUpDialog
          key={`${settlePerson.groupId}:${settlePerson.target.fromId}:${settlePerson.target.toId}`}
          target={settlePerson.target}
          groupId={settlePerson.groupId}
          myMemberId={settlePerson.myMemberId}
          myPostAccountId={null}
          accounts={allAccounts ?? []}
          onClose={() => setSettlePerson(null)}
          onSaved={() => void refetchPeople()}
        />
      ) : null}
    </div>
  );
}
