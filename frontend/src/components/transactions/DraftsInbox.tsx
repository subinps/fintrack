import { useMemo, useState } from 'react';
import { Check, CheckCheck, Clock3, Pencil, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { SourceBadge } from '@/components/system/SourceBadge';
import { Hint } from '@/components/system/Hint';
import { useBulkTransactionAction } from '@/hooks/useMcp';
import { useTransactionDrafts, type Transaction } from '@/hooks/useQueries';
import { transactionSourceLabel } from '@/lib/transaction-sources';
import { formatINR } from '@/lib/finance';
import { calendarDay, cn } from '@/lib/utils';

const amountOf = (draft: Transaction) =>
    draft.splits.reduce((sum, split) => sum + Math.max(Number(split.amount), 0), 0);

const accountsOf = (draft: Transaction) =>
    draft.splits
        .map((split) => split.account?.name)
        .filter(Boolean)
        .slice(0, 3)
        .join(' · ');

/**
 * Everything a machine wrote and a person still has to accept: automation runs,
 * recurring rules set to ask first, MCP/API calls and imports. Editing first is
 * the point — the draft is a proposal, not history.
 */
export function DraftsInbox({ onEdit }: { onEdit: (draft: Transaction) => void }) {
    const drafts = useTransactionDrafts();
    const bulk = useBulkTransactionAction();
    const [sourceFilter, setSourceFilter] = useState<string>('all');

    const groups = useMemo(() => {
        const rows = (drafts.data?.data ?? []).filter((draft) => sourceFilter === 'all' || (draft.source || 'MANUAL') === sourceFilter);
        const map = new Map<string, Transaction[]>();
        for (const row of rows) {
            const key = row.source || 'MANUAL';
            map.set(key, [...(map.get(key) ?? []), row]);
        }
        return [...map.entries()];
    }, [drafts.data, sourceFilter]);

    const visibleIds = groups.flatMap(([, rows]) => rows.map((row) => row.id));
    const visibleTotal = groups.flatMap(([, rows]) => rows).reduce((sum, row) => sum + amountOf(row), 0);

    const approve = (ids: number[]) =>
        bulk.mutate(
            { ids, action: 'approve' },
            {
                onSuccess: () => toast.success(ids.length === 1 ? 'Draft approved and posted' : `${ids.length} drafts approved and posted`),
                onError: () => toast.error('Could not approve those drafts'),
            }
        );

    const reject = (ids: number[]) =>
        bulk.mutate(
            { ids, action: 'void' },
            {
                onSuccess: () => toast.success(ids.length === 1 ? 'Draft rejected' : `${ids.length} drafts rejected`),
                onError: () => toast.error('Could not reject those drafts'),
            }
        );

    if (drafts.isLoading) {
        return (
            <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                    <div key={i} className="h-20 animate-pulse rounded-xl border border-border bg-card/40" />
                ))}
            </div>
        );
    }

    if (drafts.isError) {
        return (
            <div className="rounded-xl border border-dashed border-border p-8 text-center">
                <p className="text-sm font-medium">Could not load the drafts</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => drafts.refetch()}>
                    Try again
                </Button>
            </div>
        );
    }

    if (!drafts.data?.total) {
        return (
            <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-card/60">
                    <CheckCheck className="h-5 w-5 text-success" aria-hidden="true" />
                </div>
                <p className="mt-4 text-[15px] font-semibold text-foreground">Nothing is waiting for you</p>
                <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-muted-foreground">
                    Automation runs, recurring rules set to “ask first”, and MCP or API calls land here as drafts. You approve them, edit
                    them first, or reject them — nothing reaches the ledger until you do.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => setSourceFilter('all')}
                        className={cn(
                            'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                            sourceFilter === 'all'
                                ? 'border-primary/40 bg-primary-soft text-primary-strong'
                                : 'border-border text-muted-foreground hover:text-foreground'
                        )}
                    >
                        All · {drafts.data.total}
                    </button>
                    {drafts.data.bySource.map((entry) => (
                        <button
                            key={entry.source}
                            type="button"
                            onClick={() => setSourceFilter(entry.source)}
                            className={cn(
                                'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                                sourceFilter === entry.source
                                    ? 'border-primary/40 bg-primary-soft text-primary-strong'
                                    : 'border-border text-muted-foreground hover:text-foreground'
                            )}
                        >
                            {transactionSourceLabel(entry.source)} · {entry.count}
                        </button>
                    ))}
                </div>
                {visibleIds.length > 1 ? (
                    <Button size="sm" className="h-9 gap-1.5" disabled={bulk.isPending} onClick={() => approve(visibleIds)}>
                        <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Approve {visibleIds.length}
                    </Button>
                ) : null}
            </div>

            <p className="mono text-[11px] text-muted-foreground">
                {visibleIds.length} waiting · {formatINR(visibleTotal)} of proposed postings
            </p>

            {groups.map(([source, rows]) => (
                <section key={source} className="space-y-2">
                    <header className="flex items-center gap-2">
                        <SourceBadge source={source} />
                        <span className="text-[11px] text-muted-foreground">
                            {transactionSourceLabel(source)} · {rows.length} waiting
                        </span>
                    </header>
                    <ul className="space-y-2">
                        {rows.map((draft) => (
                            <li
                                key={draft.id}
                                className="flex flex-col gap-3 rounded-xl border border-border bg-card/40 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                            >
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-medium text-foreground">{draft.description || 'Untitled draft'}</p>
                                    <p className="mono mt-1 truncate text-[11px] text-muted-foreground">
                                        {calendarDay(draft.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                                        {accountsOf(draft) ? ` · ${accountsOf(draft)}` : ''}
                                    </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                    <span className="mono text-sm tabular-nums text-foreground">{formatINR(amountOf(draft))}</span>
                                    <div className="flex items-center gap-1">
                                        <Hint label="Edit before approving" side="top">
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="h-9 w-9 text-muted-foreground hover:text-foreground"
                                                aria-label={`Edit ${draft.description}`}
                                                onClick={() => onEdit(draft)}
                                            >
                                                <Pencil className="h-3.5 w-3.5" />
                                            </Button>
                                        </Hint>
                                        <Hint label="Approve and post" side="top">
                                            <Button
                                                size="sm"
                                                className="h-9 gap-1.5"
                                                disabled={bulk.isPending}
                                                aria-label={`Approve ${draft.description}`}
                                                onClick={() => approve([draft.id])}
                                            >
                                                <Check className="h-3.5 w-3.5" />
                                                Approve
                                            </Button>
                                        </Hint>
                                        <Hint label="Reject — never posts" side="top">
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="h-9 w-9 text-muted-foreground hover:text-destructive"
                                                disabled={bulk.isPending}
                                                aria-label={`Reject ${draft.description}`}
                                                onClick={() => reject([draft.id])}
                                            >
                                                <X className="h-3.5 w-3.5" />
                                            </Button>
                                        </Hint>
                                    </div>
                                </div>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}

            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Clock3 className="h-3 w-3" aria-hidden="true" />
                Approving posts the entry exactly as shown and keeps its source, so the ledger still says where it came from. Rejecting
                voids it.
            </p>
        </div>
    );
}
