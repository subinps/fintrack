import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Copy, Pencil, Trash2 } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useGetTransaction, type Transaction } from '@/hooks/useQueries';
import { SourceBadge } from '@/components/system/SourceBadge';
import { TransactionAttachmentsPanel } from '@/components/transaction/TransactionAttachments';
import { formatINR } from '@/lib/finance';
import { cn } from '@/lib/utils';

export function formatEntryDate(value: string): string {
  return new Date(value).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

type DrawerProps = {
  transactionId: number | null;
  onClose: () => void;
  onEdit: (transaction: Transaction) => void;
  onDuplicate: (transaction: Transaction) => void;
  onDelete: (transaction: Transaction) => void;
  ids: number[];
  onNavigate: (id: number) => void;
};

export function TransactionDetailDrawer({
  transactionId,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
  ids,
  onNavigate,
}: DrawerProps) {
  const { data: transaction, isLoading } = useGetTransaction(transactionId);
  const position = transactionId != null ? ids.indexOf(transactionId) : -1;
  const previousId = position > 0 ? ids[position - 1] : null;
  const nextId = position >= 0 && position < ids.length - 1 ? ids[position + 1] : null;

  useEffect(() => {
    if (transactionId == null) return;
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // The drawer is one open dialog; anything else on top of it owns the keyboard.
      if (document.querySelectorAll('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]').length > 1) return;
      if (event.key === 'j' && nextId != null) {
        event.preventDefault();
        onNavigate(nextId);
      }
      if (event.key === 'k' && previousId != null) {
        event.preventDefault();
        onNavigate(previousId);
      }
      if (event.key === 'e' && transaction) {
        event.preventDefault();
        onEdit(transaction);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [transactionId, nextId, previousId, transaction, onNavigate, onEdit]);

  const total = transaction
    ? transaction.splits.reduce((sum, split) => sum + Math.max(Number(split.amount), 0), 0)
    : 0;

  return (
    <Sheet open={transactionId != null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] sm:m-3 sm:h-[calc(100%-1.5rem)] sm:max-w-md sm:rounded-[26px] sm:pb-0 sm:pt-0"
      >
        <SheetHeader className="space-y-2.5 border-b border-border/80 bg-surface/60 px-5 pb-4 pt-5 text-left">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="eyebrow text-primary-strong">Entry #{transactionId}</p>
              <SheetTitle className="truncate text-lg leading-tight">
                {transaction?.description || (isLoading ? 'Loading…' : 'Untitled entry')}
              </SheetTitle>
              <SheetDescription className="flex flex-wrap items-center gap-2 text-xs">
                <span>{transaction ? formatEntryDate(transaction.date) : ' '}</span>
                {transaction ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="text-muted-foreground/60">·</span>
                    <SourceBadge source={transaction.source} />
                  </span>
                ) : null}
              </SheetDescription>
            </div>
            {transaction?.status && (
              <Badge variant={transaction.status === 'posted' ? 'default' : 'outline'} className="mt-1 shrink-0 capitalize">
                {transaction.status}
              </Badge>
            )}
          </div>
          <p className="font-mono text-2xl font-bold tracking-tight tabular-nums text-foreground">{formatINR(total)}</p>
          {transaction && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="rounded-[14px] border border-border/70 bg-card/85 px-3 py-2">
                <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-muted-foreground">Lines</p>
                <p className="mt-0.5 text-xs font-semibold text-foreground tabular-nums">{transaction.splits.length} postings</p>
              </div>
              <div className="rounded-[14px] border border-border/70 bg-card/85 px-3 py-2">
                <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-muted-foreground">Reconciliation</p>
                <p className="mt-0.5 text-xs font-semibold text-success">Balanced ₹0</p>
              </div>
            </div>
          )}
        </SheetHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <section aria-labelledby="drawer-postings" className="space-y-2">
            <h3 id="drawer-postings" className="eyebrow text-muted-foreground">
              Postings
            </h3>
            {isLoading && (
              <div className="space-y-2" aria-hidden>
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            )}
            <ul className="divide-y divide-border/75 rounded-[16px] border border-border/80 bg-surface/40">
              {transaction?.splits.map((split) => {
                const amount = Number(split.amount);
                return (
                  <li key={split.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-foreground">{split.account?.name ?? `Account ${split.accountId}`}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {split.account?.subType ?? split.account?.type ?? ''}
                        {split.units ? ` · ${split.units} units` : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={cn('font-mono text-sm tabular-nums', amount >= 0 ? 'text-income' : 'text-expense')}>
                        {amount >= 0 ? '+' : '−'}
                        {formatINR(Math.abs(amount))}
                      </p>
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{amount >= 0 ? 'Debit' : 'Credit'}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {transaction?.tags && transaction.tags.length > 0 && (
            <section aria-labelledby="drawer-tags" className="space-y-2">
              <h3 id="drawer-tags" className="eyebrow text-muted-foreground">
                Tags
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {transaction.tags.map((tag) => (
                  <span key={tag} className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground">
                    #{tag}
                  </span>
                ))}
              </div>
            </section>
          )}

          {transaction && <TransactionAttachmentsPanel transactionId={transaction.id} />}

          <section aria-labelledby="drawer-rule" className="space-y-1 rounded-control border border-border bg-surface/60 p-3">
            <h3 id="drawer-rule" className="eyebrow text-muted-foreground">
              Why it is a double entry
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Every rupee that leaves one account lands in another, so debits and credits always add up to zero. That is what keeps
              your reports reconciled.
            </p>
          </section>
        </div>

        <div className="space-y-2 border-t border-border/80 bg-surface/60 px-5 py-3.5">
          <div className="flex gap-2">
            <Button
              type="button"
              className="flex-1"
              onClick={() => transaction && onEdit(transaction)}
              disabled={!transaction}
            >
              <Pencil className="size-4" aria-hidden /> Edit
            </Button>
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => transaction && onDuplicate(transaction)}
              disabled={!transaction}
            >
              <Copy className="size-4" aria-hidden /> Duplicate
            </Button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Previous entry"
                disabled={previousId == null}
                onClick={() => previousId != null && onNavigate(previousId)}
              >
                <ChevronLeft className="size-4" aria-hidden />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Next entry"
                disabled={nextId == null}
                onClick={() => nextId != null && onNavigate(nextId)}
              >
                <ChevronRight className="size-4" aria-hidden />
              </Button>
            </div>
            <Button
              type="button"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={() => transaction && onDelete(transaction)}
              disabled={!transaction}
            >
              <Trash2 className="size-4" aria-hidden /> Delete
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
