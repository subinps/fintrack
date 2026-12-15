import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { adminApi } from '@/lib/adminApi';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyState, ErrorState, PageHeader, SkeletonRows, formatDateTime, formatNumber } from './ui';

const ACTIONS = [
    { value: 'all', label: 'All actions' },
    { value: 'user.suspend', label: 'Suspensions' },
    { value: 'user.reactivate', label: 'Reactivations' },
    { value: 'user.verify', label: 'Manual email verifications' },
    { value: 'user.automations_toggle', label: 'Automation pauses' },
    { value: 'user.role_change', label: 'Role changes' },
    { value: 'user.sessions_revoked', label: 'Session revocations' },
    { value: 'user.deleted', label: 'Deletions' },
    { value: 'settings.update', label: 'Settings & retention' },
    { value: 'queue.trigger', label: 'Manual queue runs' },
    { value: 'metrics.flush', label: 'Metric flushes' },
    { value: 'admin.step_up', label: 'Identity confirmations' },
    { value: 'admin.bootstrap', label: 'Bootstrap' },
];

export function AdminAuditLog() {
    const [action, setAction] = useState('all');
    const [page, setPage] = useState(1);

    const log = useQuery({
        queryKey: ['admin', 'audit-log', page, action],
        queryFn: () => adminApi.auditLog({ page, pageSize: 25, action: action === 'all' ? undefined : action }),
        placeholderData: (prev) => prev,
    });

    return (
        <div className="space-y-5">
            <PageHeader
                eyebrow="People"
                title="Audit log"
                description="Append-only record of every consequential action: who, what, from which address and when. Entries cannot be edited or deleted from the panel."
                actions={
                    <Select value={action} onValueChange={(value) => { setAction(value); setPage(1); }}>
                        <SelectTrigger className="h-11 w-[210px]" aria-label="Filter by action">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {ACTIONS.map((option) => (
                                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                }
            />

            {log.isError ? <ErrorState message="Could not load the audit log." onRetry={() => log.refetch()} /> : null}
            {!log.data && !log.isError ? <SkeletonRows rows={6} /> : null}

            {log.data && log.data.entries.length === 0 ? (
                <EmptyState title="No entries for this filter" body="Actions taken in the panel will show up here immediately." />
            ) : null}

            {log.data && log.data.entries.length > 0 ? (
                <>
                    <ol className="panel divide-y divide-border/60">
                        {log.data.entries.map((entry) => (
                            <li key={entry.id} className="px-4 py-3">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="mono rounded bg-muted/50 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                                        {entry.action}
                                    </span>
                                    <span className="text-sm text-foreground">{entry.actorEmail}</span>
                                    {entry.targetEmail ? (
                                        <span className="text-sm text-muted-foreground">
                                            → <span className="text-foreground">{entry.targetEmail}</span>
                                        </span>
                                    ) : entry.targetId ? (
                                        <span className="text-sm text-muted-foreground">→ {entry.targetId}</span>
                                    ) : null}
                                    <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                                    <span className="mono">ip {entry.ip ?? 'unknown'}</span>
                                    {entry.metadata ? (
                                        <details className="group">
                                            <summary className="cursor-pointer select-none text-muted-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
                                                details
                                            </summary>
                                            <pre className="mono mt-1.5 max-w-full overflow-x-auto rounded bg-muted/40 p-2 text-[11px] text-foreground">
                                                {JSON.stringify(entry.metadata, null, 2)}
                                            </pre>
                                        </details>
                                    ) : null}
                                </div>
                            </li>
                        ))}
                    </ol>

                    <nav className="flex items-center justify-between gap-3" aria-label="Pagination">
                        <p className="text-xs text-muted-foreground">
                            Page {log.data.page} of {log.data.totalPages} · {formatNumber(log.data.total)} entries
                        </p>
                        <div className="flex gap-2">
                            <Button variant="outline" className="h-11" disabled={log.data.page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>
                                <ChevronLeft className="mr-1 h-4 w-4" aria-hidden /> Previous
                            </Button>
                            <Button
                                variant="outline"
                                className="h-11"
                                disabled={log.data.page >= log.data.totalPages}
                                onClick={() => setPage((current) => Math.min(log.data!.totalPages, current + 1))}
                            >
                                Next <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
                            </Button>
                        </div>
                    </nav>
                </>
            ) : null}
        </div>
    );
}
