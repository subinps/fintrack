import { useState, useEffect, useMemo, useRef } from 'react';
import { RefreshingIndicator } from '@/components/system/RefreshingIndicator';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { fetchAllTransactionPages, useGetAccounts, useDeleteTransaction, useRestoreTransaction, Transaction, useGetTransactionsInfinite, useTransactionTags, useTransactionSources, useTransactionDrafts, useAttachmentUsage, type TransactionAttachment } from '../hooks/useQueries';
import { Plus, Download, ArrowRight, Trash2, Edit, Calendar as CalendarIcon, Search, Repeat, MoreVertical, Paperclip } from 'lucide-react';
import { SparkBars } from '@/components/system/FinanceLoader';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { toCsvLine } from '@/lib/safe-csv';
import { Check, ChevronsUpDown, FileUp, Hash } from 'lucide-react';
import { DraftsInbox } from './transactions/DraftsInbox';
import { SourceBadge } from '@/components/system/SourceBadge';
import { TRANSACTION_SOURCES } from '@/lib/transaction-sources';
import { TransactionDialog } from './TransactionDialog';
import { TransactionDetailDrawer } from './TransactionDetailDrawer';
import { ReceiptsVaultView } from './transaction/TransactionAttachments';
import { InfoButton, PageHelpButton } from '@/components/system/PageGuide';
import { DatePicker } from '@/components/system/DatePicker';
import { FIELD_HELP } from '@/lib/page-help';
import { calendarDay, dayKey } from '@/lib/utils';
import { useCreateRuleFromTransaction } from '../hooks/useRecurring';
import { format, isToday, isYesterday } from 'date-fns';
import { formatINR } from '@/lib/finance';

export function TransactionsTab({
  initialFilterAccountId,
  initialAddOpen,
  onInitialAddConsumed,
  onAddDismissed,
}: {
  initialFilterAccountId?: string;
  initialAddOpen?: boolean;
  onInitialAddConsumed?: () => void;
  onAddDismissed?: () => void;
}) {
  const { data: accounts } = useGetAccounts();
  const deleteTransaction = useDeleteTransaction();
  const restoreTransaction = useRestoreTransaction();

  const [open, setOpen] = useState(false);
  const [seedAttachment, setSeedAttachment] = useState<TransactionAttachment | null>(null);
  const [view, setView] = useState<'ledger' | 'drafts' | 'receipts'>('ledger');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const entrySavedRef = useRef(false);
  const { data: draftCount } = useTransactionDrafts();
  const { data: sourceCounts } = useTransactionSources();
  const { data: attachmentUsage } = useAttachmentUsage();

  // Filters
  const [filterAccountId, setFilterAccountId] = useState<string>(initialFilterAccountId || 'all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [transactionType, setTransactionType] = useState<string>('all');
  const [filterTag, setFilterTag] = useState<string>('all');
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [tagSearch, setTagSearch] = useState('');
  const { data: availableTags } = useTransactionTags();
  const typedTag = tagSearch.trim();
  const visibleTags = useMemo(
    () => (availableTags ?? []).filter((tag) => !typedTag || tag.name.toLowerCase().includes(typedTag.toLowerCase())),
    [availableTags, typedTag]
  );

  useEffect(() => {
    if (initialFilterAccountId) {
      setFilterAccountId(initialFilterAccountId);
    }
  }, [initialFilterAccountId]);

  useEffect(() => {
    if (initialAddOpen) {
      setOpen(true);
      onInitialAddConsumed?.();
    }
  }, [initialAddOpen, onInitialAddConsumed]);

  // Server-filtered cursor pagination - never fetches unbounded history.
  const isFiltered = filterAccountId !== 'all' || !!startDate || !!endDate || !!searchQuery || !!minAmount || !!maxAmount || transactionType !== 'all' || filterTag !== 'all' || sourceFilter !== 'all';

  const serverFilters = useMemo(
    () => ({
      status: 'COMPLETED' as const,
      accountId: filterAccountId !== 'all' ? filterAccountId : undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      q: searchQuery.trim() || undefined,
      minAmount: minAmount.trim() || undefined,
      maxAmount: maxAmount.trim() || undefined,
      type: transactionType !== 'all' ? transactionType : undefined,
      tag: filterTag !== 'all' ? filterTag : undefined,
      source: sourceFilter !== 'all' ? sourceFilter : undefined,
    }),
    [filterAccountId, startDate, endDate, searchQuery, minAmount, maxAmount, transactionType, filterTag, sourceFilter]
  );

  const {
    data: infiniteData,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetching: transactionsFetching,
    isLoading: transactionsLoading
  } = useGetTransactionsInfinite(50, serverFilters);

  const filteredTransactions = useMemo(
    () => (infiniteData?.pages.flatMap((p: any) => p.data) || []) as Transaction[],
    [infiniteData]
  );

  const groupedTransactions = useMemo(() => {
    const groups: Record<string, Transaction[]> = {};
    filteredTransactions.forEach(t => {
      const date = calendarDay(t.date);
      let key = format(date, 'dd MMM yyyy');
      if (isToday(date)) key = 'Today';
      if (isYesterday(date)) key = 'Yesterday';

      if (!groups[key]) groups[key] = [];
      groups[key].push(t);
    });
    return groups;
  }, [filteredTransactions]);

  const handleExport = async () => {
    let rowsToExport = filteredTransactions;
    if (hasNextPage) {
      try {
        const allPages = await fetchAllTransactionPages(serverFilters);
        rowsToExport = allPages.data;
      } catch {
        toast.error('Could not load all matching transactions for export');
        return;
      }
    }
    if (!rowsToExport || rowsToExport.length === 0) {
      toast.error('No transactions to export');
      return;
    }
    const csvContent = [
      ['Date', 'Description', 'Amount', 'Type', 'Splits'].join(','),
      ...rowsToExport.map((t: Transaction) => {
        const totalAmount = t.splits.reduce((sum: number, split: any) => {
          const amt = Number(split.amount);
          return amt > 0 ? sum + amt : sum;
        }, 0) / 100;

        const hasIncome = t.splits.some((s: any) => s.account?.type === 'INCOME');
        const hasExpense = t.splits.some((s: any) => s.account?.type === 'EXPENSE');
        let type = 'Transfer';
        if (hasIncome) type = 'Income';
        if (hasExpense) type = 'Expense';

        const splitsStr = t.splits.map((s: any) => `${s.account?.name}: ${Number(s.amount) / 100}`).join('; ');

        return toCsvLine([
          dayKey(t.date),
          t.description || '',
          Number(totalAmount.toFixed(2)),
          type,
          splitsStr
        ]);
      })
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    if (link.download !== undefined) {
      const url = URL.createObjectURL(blob);
      link.setAttribute('href', url);
      link.setAttribute('download', `transactions_export_${new Date().toISOString().split('T')[0]}.csv`);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }
  };

  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [duplicateOf, setDuplicateOf] = useState<Transaction | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const txParam = searchParams.get('tx');
  const detailId = txParam && /^\d+$/.test(txParam) ? Number(txParam) : null;
  const setDetailId = (id: number | null) => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (id == null) next.delete('tx');
        else next.set('tx', String(id));
        return next;
      },
      { replace: true }
    );
  };

  const handleEdit = (transaction: Transaction) => {
    setDuplicateOf(null);
    setEditingTransaction(transaction);
    setOpen(true);
  };

  const handleDelete = async (id: number) => {
    try {
      const deleted = await deleteTransaction.mutateAsync(id);
      toast.success('Transaction deleted', {
        description: 'It is voided, not erased.',
        duration: 8000,
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              await restoreTransaction.mutateAsync(id);
              toast.success('Transaction restored');
            } catch {
              toast.error('Could not undo the delete');
            }
          },
        },
      });
      return deleted;
    } catch (error) {
      toast.error('Failed to delete transaction');
    }
  };

  const handleDialogClose = (isOpen: boolean) => {
    if (!isOpen) {
      const wasNewEntry = !editingTransaction && !duplicateOf;
      setEditingTransaction(null);
      setDuplicateOf(null);
      setSeedAttachment(null);
      if (wasNewEntry && !entrySavedRef.current) onAddDismissed?.();
      entrySavedRef.current = false;
    }
    setOpen(isOpen);
  };

  const [recurringTx, setRecurringTx] = useState<Transaction | null>(null);
  const [recurName, setRecurName] = useState('');
  const [recurRrule, setRecurRrule] = useState('FREQ=MONTHLY;INTERVAL=1');
  const [recurMode, setRecurMode] = useState<'AUTO_POST' | 'CONFIRM'>('CONFIRM');
  const createRuleFromTx = useCreateRuleFromTransaction();

  const openRecurring = (transaction: Transaction) => {
    setRecurringTx(transaction);
    setRecurName(transaction.description);
    setRecurRrule('FREQ=MONTHLY;INTERVAL=1');
    setRecurMode('CONFIRM');
  };

  const saveRecurring = async () => {
    if (!recurringTx) return;
    try {
      await createRuleFromTx.mutateAsync({
        transactionId: recurringTx.id,
        name: recurName.trim() || recurringTx.description,
        rrule: recurRrule,
        mode: recurMode,
      });
      toast.success('Recurring rule created', { description: 'Find it under Recurring in the sidebar.' });
      setRecurringTx(null);
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(message ?? 'Could not create the rule');
    }
  };

  const formatCurrency = (value: number) => formatINR(Math.round(value * 100));

  if (transactionsLoading && !hasNextPage && !isFiltered) { // Only show full skeleton if initial load
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-2">History</p>
          <div className="flex items-center gap-2">
            <h1 className="text-display-sm">Transactions</h1>
            <PageHelpButton pageKey="transactions" label="Transactions" className="mt-1" />
            <RefreshingIndicator isFetching={transactionsFetching} isLoading={transactionsLoading} />
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">Every income, expense, and transfer in one place.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="h-4 w-4" />
            Export
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link to="/?tab=reconcile">
              <FileUp className="h-4 w-4" />
              Import statement
            </Link>
          </Button>
          <Button size="sm" variant="cta" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            Add transaction
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="grid w-full grid-cols-3 items-center gap-1 rounded-full border border-border/80 bg-surface/90 p-1 text-[12px] font-medium shadow-xs sm:inline-flex sm:w-auto">
          <button
            type="button"
            onClick={() => setView('ledger')}
            aria-pressed={view === 'ledger'}
            className={cn(
              'min-h-[36px] whitespace-nowrap rounded-full px-2 py-1.5 transition-all sm:min-h-0 sm:px-3.5',
              view === 'ledger' ? 'bg-card text-foreground shadow-xs font-semibold' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setView('drafts')}
            aria-pressed={view === 'drafts'}
            className={cn(
              'flex min-h-[36px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 transition-all sm:min-h-0 sm:px-3.5',
              view === 'drafts' ? 'bg-card text-foreground shadow-xs font-semibold' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            Drafts
            <span
              className={cn(
                'mono rounded-full px-1.5 text-[10px] tabular-nums',
                draftCount?.total ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
              )}
            >
              {draftCount?.total ?? 0}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setView('receipts')}
            aria-pressed={view === 'receipts'}
            className={cn(
              'flex min-h-[36px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 transition-all sm:min-h-0 sm:px-3.5',
              view === 'receipts' ? 'bg-card text-foreground shadow-xs font-semibold' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            Receipts
            <span
              className={cn(
                'mono rounded-full px-1.5 text-[10px] tabular-nums',
                attachmentUsage?.count ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
              )}
            >
              {attachmentUsage?.count ?? 0}
            </span>
          </button>
        </div>
        <span className="hidden sm:inline-flex">
          <InfoButton label={FIELD_HELP.journalFilters.label} summary={FIELD_HELP.journalFilters.summary} guideHref={FIELD_HELP.journalFilters.guideHref} />
        </span>
      </div>

      {view === 'drafts' ? (
        <DraftsInbox
          onEdit={(draft) => {
            setEditingTransaction(draft);
            setOpen(true);
          }}
        />
      ) : view === 'receipts' ? (
        <ReceiptsVaultView
          onOpenTransaction={(txId) => setDetailId(txId)}
          onCreateTransaction={(attachment) => {
            setEditingTransaction(null);
            setDuplicateOf(null);
            setSeedAttachment(attachment);
            setOpen(true);
          }}
        />
      ) : (
        <>
      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="relative">
              <Search className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search description…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8"
              />
            </div>
            <Select value={filterAccountId} onValueChange={setFilterAccountId}>
              <SelectTrigger>
                <SelectValue placeholder="Filter by Account" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Accounts</SelectItem>
                {accounts?.map((acc: any) => (
                  <SelectItem key={acc.id} value={acc.id.toString()}>{acc.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Popover open={tagPickerOpen} onOpenChange={(next) => { setTagPickerOpen(next); if (!next) setTagSearch(''); }}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={tagPickerOpen}
                  aria-label="Tags"
                  className="justify-between font-normal"
                >
                  <span className="truncate">{filterTag === 'all' ? 'Tags' : `#${filterTag}`}</span>
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 space-y-2 p-2" align="start">
                <Input
                  value={tagSearch}
                  onChange={(e) => setTagSearch(e.target.value)}
                  placeholder="Find or type a tag…"
                  aria-label="Find or type a tag"
                  className="h-9"
                  autoFocus
                />
                <div className="max-h-64 space-y-0.5 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => { setFilterTag('all'); setTagPickerOpen(false); setTagSearch(''); }}
                    className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                  >
                    <Check className={cn('h-4 w-4 shrink-0', filterTag === 'all' ? 'opacity-100' : 'opacity-0')} />
                    All tags
                  </button>
                  {visibleTags.map((tag) => (
                    <button
                      key={tag.name}
                      type="button"
                      onClick={() => { setFilterTag(tag.name); setTagPickerOpen(false); setTagSearch(''); }}
                      className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    >
                      <Check className={cn('h-4 w-4 shrink-0', filterTag === tag.name ? 'opacity-100' : 'opacity-0')} />
                      <span className="truncate">#{tag.name}</span>
                      <span className="ml-auto pl-2 text-xs tabular-nums text-muted-foreground">
                        {' '}{tag.count}
                      </span>
                    </button>
                  ))}
                  {typedTag && !(availableTags ?? []).some((tag) => tag.name.toLowerCase() === typedTag.toLowerCase()) && (
                    <button
                      type="button"
                      onClick={() => { setFilterTag(typedTag); setTagPickerOpen(false); setTagSearch(''); }}
                      className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    >
                      <Hash className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">Filter by {typedTag}</span>
                    </button>
                  )}
                  {(availableTags ?? []).length === 0 && !typedTag && (
                    <p className="px-2 py-2 text-xs text-muted-foreground">
                      No tags yet. Add one under Tags in any transaction, or type a tag name here.
                    </p>
                  )}
                </div>
              </PopoverContent>
            </Popover>
            <Select value={transactionType} onValueChange={setTransactionType}>
              <SelectTrigger>
                <SelectValue placeholder="Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="income">Income</SelectItem>
                <SelectItem value="expense">Expense</SelectItem>
                <SelectItem value="transfer">Transfer</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sourceFilter} onValueChange={setSourceFilter}>
              <SelectTrigger aria-label="Filter by source">
                <SelectValue placeholder="Entered by" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any source</SelectItem>
                {(() => {
                  const map = new Map<string, { label: string; count: number }>();
                  for (const [key, meta] of Object.entries(TRANSACTION_SOURCES)) {
                    map.set(key, { label: meta.label, count: 0 });
                  }
                  for (const entry of sourceCounts ?? []) {
                    map.set(entry.source, { label: entry.label, count: entry.count });
                  }
                  return [...map.entries()]
                    .sort((a, b) => b[1].count - a[1].count || a[1].label.localeCompare(b[1].label))
                    .map(([source, info]) => (
                      <SelectItem key={source} value={source}>
                        {info.label} · {info.count}
                      </SelectItem>
                    ));
                })()}
              </SelectContent>
            </Select>
            <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-2">
              <DatePicker label="From date" placeholder="From" value={startDate} onChange={setStartDate} className="min-w-0 h-9" />
              <DatePicker label="To date" placeholder="To" value={endDate} onChange={setEndDate} className="min-w-0 h-9" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input type="number" className="min-w-0" placeholder="Min ₹" value={minAmount} onChange={e => setMinAmount(e.target.value)} aria-label="Minimum amount" />
              <Input type="number" className="min-w-0" placeholder="Max ₹" value={maxAmount} onChange={e => setMaxAmount(e.target.value)} aria-label="Maximum amount" />
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-6">
        {Object.entries(groupedTransactions).map(([date, txs]) => (
          <div key={date} className="space-y-3">
            <div className="flex items-center gap-2">
              <CalendarIcon className="h-3.5 w-3.5 text-muted-foreground" />
              <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{date}</h3>
            </div>
            <div className="divide-y divide-border overflow-hidden rounded-panel border border-border bg-card">
              {txs.map((t: Transaction) => {
                const totalAmount = t.splits.reduce((sum: number, split: any) => {
                  const amt = Number(split.amount);
                  return amt > 0 ? sum + amt : sum;
                }, 0) / 100;

                const hasIncome = t.splits.some((s: any) => s.account?.type === 'INCOME');
                const hasExpense = t.splits.some((s: any) => s.account?.type === 'EXPENSE');
                let typeColor = 'text-primary';
                if (hasIncome) typeColor = 'text-success';
                if (hasExpense) typeColor = 'text-destructive';
                // Signed amounts with a spoken type: colour alone must
                // not be the only signal of money in vs money out.
                const kindLabel = hasExpense && hasIncome ? 'mixed entry' : hasExpense ? 'expense' : hasIncome ? 'income' : 'transfer';
                const amountSign = kindLabel === 'expense' ? '−' : kindLabel === 'income' ? '+' : '';

                return (
                  <div key={t.id} className="group flex items-center justify-between gap-2 px-3 py-3 transition-colors hover:bg-surface sm:gap-3 sm:px-4">
                    <button
                      type="button"
                      onClick={() => setDetailId(t.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 rounded-control text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:gap-3"
                      aria-label={`Open ${t.description || 'entry'} in the detail panel`}
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-border bg-surface">
                        {hasIncome ? <Plus className="h-4 w-4 text-success" /> : hasExpense ? <ArrowRight className="h-4 w-4 text-destructive" /> : <ChevronsUpDown className="h-4 w-4 text-primary" />}
                      </div>
                      <div className="min-w-0 flex-1 overflow-hidden">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                          <p className="min-w-0 line-clamp-2 text-[13px] font-medium leading-snug text-foreground sm:line-clamp-1">{t.description}</p>
                          {t.source && t.source !== 'MANUAL' ? <span className="shrink-0"><SourceBadge source={t.source} /></span> : null}
                        </div>
                        <div className="mt-1 flex min-w-0 flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                          {t.splits.slice(0, 2).map((s: any, i: number) => (
                            <span key={i} className="shrink-0 whitespace-nowrap rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.06em]">
                              {s.account?.name}
                            </span>
                          ))}
                          {((t as any).tags ?? []).slice(0, 3).map((tag: string) => (
                            <span key={tag} className="shrink-0 whitespace-nowrap rounded-sm bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] lowercase tracking-[0.02em] text-primary-strong">
                              #{tag}
                            </span>
                          ))}
                          {(t.attachmentCount ?? 0) > 0 && (
                            <span
                              className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                              title={`${t.attachmentCount} receipt${t.attachmentCount === 1 ? '' : 's'} attached`}
                            >
                              <Paperclip className="size-2.5" aria-hidden />
                              {t.attachmentCount}
                            </span>
                          )}
                          {t.splits.length > 2 && <span className="self-center font-mono text-[10px]">+{t.splits.length - 2}</span>}
                        </div>
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-2">
                      <div className={`tabular text-[14px] font-semibold ${typeColor}`} data-money>
                        <span className="sr-only">{kindLabel} </span>
                        {amountSign}
                        {formatCurrency(totalAmount)}
                      </div>
                      <div className="hidden gap-1 md:flex md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                        <Button size="icon-sm" variant="ghost" aria-label={`Make ${t.description} recurring`} onClick={() => openRecurring(t)}>
                          <Repeat className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="icon-sm" variant="ghost" aria-label={`Edit ${t.description}`} onClick={() => handleEdit(t)}>
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="icon-sm" variant="ghost" aria-label={`Delete ${t.description}`} className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => handleDelete(t.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="icon" variant="ghost" className="h-11 w-11 md:hidden" aria-label={`Actions for ${t.description}`}>
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => openRecurring(t)}>
                            <Repeat className="mr-2 h-4 w-4" /> Make recurring
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => handleEdit(t)}>
                            <Edit className="mr-2 h-4 w-4" /> Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => handleDelete(t.id)} className="text-destructive focus:text-destructive">
                            <Trash2 className="mr-2 h-4 w-4" /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {filteredTransactions.length === 0 && !transactionsLoading && (
          <div className="text-center py-20 text-muted-foreground">
            <p>{filterTag !== 'all' ? `No transactions tagged #${filterTag}.` : 'No transactions found.'}</p>
            {isFiltered && (
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => {
                  setFilterAccountId('all');
                  setStartDate('');
                  setEndDate('');
                  setSearchQuery('');
                  setMinAmount('');
                  setMaxAmount('');
                  setTransactionType('all');
                  setFilterTag('all');
                }}
              >
                Clear filters
              </Button>
            )}
          </div>
        )}

        {hasNextPage && (
          <div className="flex justify-center pt-4">
            <Button
              variant="outline"
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
              className="rounded-full px-8 border-primary/20 hover:bg-primary/10 hover:text-primary-strong"
            >
              {isFetchingNextPage ? <SparkBars size="xs" bars={3} className="mr-2" /> : null}
              {isFetchingNextPage ? 'Loading...' : 'Load More'}
            </Button>
          </div>
        )}
      </div>
        </>
      )}

      <TransactionDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) handleDialogClose(false);
        }}
        onSuccess={() => {
          entrySavedRef.current = true;
        }}
        transaction={editingTransaction}
        duplicateOf={duplicateOf}
        initialAttachment={seedAttachment}
      />

      <TransactionDetailDrawer
        transactionId={detailId}
        onClose={() => setDetailId(null)}
        onEdit={(entry) => {
          setDetailId(null);
          handleEdit(entry);
        }}
        onDuplicate={(entry) => {
          setDetailId(null);
          setEditingTransaction(null);
          setDuplicateOf(entry);
          setOpen(true);
        }}
        onDelete={(entry) => {
          setDetailId(null);
          handleDelete(entry.id);
        }}
        ids={filteredTransactions.map((entry) => entry.id)}
        onNavigate={(id) => setDetailId(id)}
      />




      <Dialog open={Boolean(recurringTx)} onOpenChange={(isOpen) => !isOpen && setRecurringTx(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Repeat className="h-4 w-4 text-primary" aria-hidden="true" />
              Make recurring
            </DialogTitle>
            <DialogDescription>
              Reuse this entry's accounts and amounts. You can fine-tune the schedule later.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="recur-name">Rule name</Label>
              <Input id="recur-name" value={recurName} onChange={(event) => setRecurName(event.target.value)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>How often</Label>
                <Select value={recurRrule} onValueChange={setRecurRrule}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FREQ=WEEKLY;INTERVAL=1">Every week</SelectItem>
                    <SelectItem value="FREQ=WEEKLY;INTERVAL=2">Every 2 weeks</SelectItem>
                    <SelectItem value="FREQ=MONTHLY;INTERVAL=1">Every month</SelectItem>
                    <SelectItem value="FREQ=MONTHLY;INTERVAL=3">Every quarter</SelectItem>
                    <SelectItem value="FREQ=YEARLY;INTERVAL=1">Every year</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>When due</Label>
                <Select value={recurMode} onValueChange={(value) => setRecurMode(value as 'AUTO_POST' | 'CONFIRM')}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CONFIRM">Ask me first</SelectItem>
                    <SelectItem value="AUTO_POST">Post automatically</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRecurringTx(null)}>Cancel</Button>
            <Button onClick={saveRecurring} disabled={createRuleFromTx.isPending}>
              {createRuleFromTx.isPending ? 'Creating…' : 'Create rule'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}