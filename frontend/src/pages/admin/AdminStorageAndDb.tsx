import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
    AlertTriangle,
    CheckCircle2,
    Cloud,
    Database,
    FileText,
    HardDrive,
    RefreshCw,
    Search,
    Sparkles,
    Trash2,
} from 'lucide-react';
import { adminApi, errorMessage, type RetentionScope } from '@/lib/adminApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BandCell, EmptyState, ErrorState, PageHeader, formatBytes, formatNumber, formatRelative } from './ui';
import { useStepUp } from './StepUp';
import { cn } from '@/lib/utils';

const HYGIENE_SCOPES: Array<{ id: RetentionScope; label: string; hint: string }> = [
    { id: 'metrics', label: 'Traffic rollups', hint: 'Older than configured metrics retention days' },
    { id: 'otp', label: 'Expired & consumed OTPs', hint: 'Expired challenges and challenges consumed > 24h ago' },
    { id: 'sessions', label: 'Stale sessions', hint: 'Sessions inactive for more than 30 days' },
    { id: 'oauth', label: 'Expired MCP OAuth', hint: 'Expired OAuth authorization codes and refresh tokens' },
    { id: 'audit', label: 'Old admin audit rows', hint: 'Entries older than configured audit retention days' },
];

export function AdminStorageAndDb() {
    const queryClient = useQueryClient();
    const { runWithStepUp } = useStepUp();
    const [tableFilter, setTableFilter] = useState('');
    const [probingR2, setProbingR2] = useState(false);
    const [cleaning, setCleaning] = useState(false);
    const [selectedScopes, setSelectedScopes] = useState<RetentionScope[]>(['metrics', 'otp', 'sessions', 'oauth']);

    const dbQuery = useQuery({ queryKey: ['admin', 'database'], queryFn: adminApi.database, refetchInterval: 60_000 });
    const storageQuery = useQuery({ queryKey: ['admin', 'storage'], queryFn: () => adminApi.storage(false) });

    const refreshR2 = async () => {
        setProbingR2(true);
        try {
            const fresh = await adminApi.storage(true);
            queryClient.setQueryData(['admin', 'storage'], fresh);
            toast.success(fresh.r2.configured ? 'Live R2 bucket probe completed' : 'Storage stats refreshed');
        } catch (err) {
            toast.error(errorMessage(err, 'Failed to probe storage'));
        } finally {
            setProbingR2(false);
        }
    };

    const toggleScope = (scope: RetentionScope) => {
        setSelectedScopes((prev) => (prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]));
    };

    const runHygiene = async () => {
        if (selectedScopes.length === 0) {
            toast.error('Select at least one cleanup scope.');
            return;
        }
        setCleaning(true);
        try {
            const res = await runWithStepUp({ action: 'retention.run' }, (token) => adminApi.runRetention(token, selectedScopes));
            toast.success(
                `Cleaned ${formatNumber(res.metricsRemoved)} metrics, ${formatNumber(res.otpRemoved)} OTPs, ${formatNumber(res.sessionsRemoved)} sessions, ${formatNumber(res.oauthRemoved)} OAuth rows`
            );
            void dbQuery.refetch();
            void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
        } catch (err) {
            toast.error(errorMessage(err, 'Database cleanup failed'));
        } finally {
            setCleaning(false);
        }
    };

    const db = dbQuery.data;
    const storage = storageQuery.data;

    const filteredTables = useMemo(() => {
        if (!db) return [];
        const needle = tableFilter.trim().toLowerCase();
        if (!needle) return db.tables;
        return db.tables.filter((t) => `${t.schema}.${t.table}`.toLowerCase().includes(needle));
    }, [db, tableFilter]);

    const diskUsedPercent =
        storage?.disk?.totalBytes && storage.disk.availableBytes !== null
            ? Math.round(((storage.disk.totalBytes - storage.disk.availableBytes) / storage.disk.totalBytes) * 100)
            : null;

    const hygieneBacklog = db
        ? db.volumes.expiredOtpChallenges + db.volumes.staleSessions + db.volumes.expiredMcpCodes
        : 0;

    return (
        <div className="space-y-5">
            <PageHeader
                eyebrow="Infrastructure · Data & Object Store"
                title="PostgreSQL & Cloudflare R2"
                description="Live database footprint, buffer cache health, per-table tuple bloat, and Cloudflare R2 bucket reconciliation against Prisma Attachment records."
                actions={
                    <Button
                        variant="outline"
                        className="h-10 rounded-xl"
                        disabled={probingR2}
                        onClick={refreshR2}
                    >
                        <RefreshCw className={cn('mr-2 h-3.5 w-3.5', probingR2 && 'animate-spin')} aria-hidden />
                        {probingR2 ? 'Probing R2...' : 'Probe R2 live'}
                    </Button>
                }
            />

            {dbQuery.isError && storageQuery.isError ? (
                <ErrorState
                    message="Could not load database and storage telemetry."
                    onRetry={() => {
                        void dbQuery.refetch();
                        void storageQuery.refetch();
                    }}
                />
            ) : null}

            <section aria-label="Database and storage summary">
                {!db || !storage ? (
                    <div className="aw-band" aria-busy="true">
                        {Array.from({ length: 4 }).map((_, index) => (
                            <div key={index} className="aw-cell">
                                <span className="h-2.5 w-24 animate-pulse rounded-sm bg-muted" />
                                <span className="mt-2 h-6 w-20 animate-pulse rounded-sm bg-muted" />
                                <span className="h-2.5 w-32 animate-pulse rounded-sm bg-muted" />
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="aw-band">
                        <BandCell
                            label="Postgres size"
                            icon={<Database className="h-3.5 w-3.5" aria-hidden />}
                            value={formatBytes(db.engine.databaseBytes)}
                            hint={
                                db.engine.cacheHitRatio !== null
                                    ? `Cache hit ${db.engine.cacheHitRatio}% · ${formatBytes(db.engine.indexBytes)} indexes`
                                    : `${formatBytes(db.engine.indexBytes)} indexes`
                            }
                            tone={db.engine.cacheHitRatio !== null && db.engine.cacheHitRatio < 95 ? 'warn' : 'good'}
                        />
                        <BandCell
                            label="DB connections"
                            icon={<Database className="h-3.5 w-3.5" aria-hidden />}
                            value={`${db.engine.connections.active}`}
                            unit={db.engine.connections.max ? `/ ${db.engine.connections.max} max` : 'active'}
                            hint={`${db.engine.connections.idle} idle · ${db.engine.connections.waiting} waiting · ${db.engine.deadlocks} deadlocks`}
                            tone={db.engine.connections.waiting > 0 || db.engine.deadlocks > 0 ? 'warn' : 'default'}
                        />
                        <BandCell
                            label={storage.provider === 'r2' ? 'Cloudflare R2' : 'Local storage'}
                            icon={<Cloud className="h-3.5 w-3.5" aria-hidden />}
                            value={formatBytes(storage.totalBytes)}
                            hint={`${formatNumber(storage.attachmentCount)} tracked files${storage.r2.reachable && storage.r2.liveObjectCount !== null ? ` · ${formatNumber(storage.r2.liveObjectCount)} live in R2` : ''}`}
                            tone={storage.r2.configured && !storage.r2.reachable ? 'warn' : 'default'}
                        />
                        <BandCell
                            label="Hygiene backlog"
                            icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />}
                            value={formatNumber(hygieneBacklog)}
                            unit="rows"
                            hint={`${formatNumber(db.engine.deadTuples)} dead tuples · ${formatNumber(db.volumes.expiredOtpChallenges)} expired OTPs`}
                            tone={hygieneBacklog > 500 || db.engine.deadTuples > 10_000 ? 'warn' : 'default'}
                        />
                    </div>
                )}
            </section>

            {storage ? (
                <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
                    <section className="panel p-5" aria-labelledby="r2-heading">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                                <p className="eyebrow text-muted-foreground">Object store & attachments</p>
                                <h2 id="r2-heading" className="mt-1 text-base font-semibold text-foreground">
                                    Cloudflare R2 & Local Disk Reconciliation
                                </h2>
                            </div>
                            <span
                                className={cn(
                                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium',
                                    storage.provider === 'r2'
                                        ? storage.r2.reachable
                                            ? 'border-success/30 bg-success/10 text-success'
                                            : 'border-destructive/30 bg-destructive/10 text-destructive'
                                        : 'border-primary/30 bg-primary-soft text-primary'
                                )}
                            >
                                {storage.provider === 'r2' ? (
                                    storage.r2.reachable ? (
                                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                                    ) : (
                                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                                    )
                                ) : (
                                    <HardDrive className="h-3.5 w-3.5" aria-hidden />
                                )}
                                {storage.provider === 'r2'
                                    ? storage.r2.reachable
                                        ? 'R2 Connected'
                                        : 'R2 Unreachable'
                                    : 'Local Disk Mode'}
                            </span>
                        </div>

                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                            <div className="rounded-xl border border-border/70 bg-surface p-3.5">
                                <p className="eyebrow text-muted-foreground">Cloudflare R2 Bucket</p>
                                {storage.r2.configured ? (
                                    <dl className="mt-2 space-y-1.5 text-xs">
                                        <Kv label="Bucket" value={storage.r2.bucket ?? '-'} mono />
                                        <Kv label="Endpoint" value={storage.r2.endpointHost ?? '-'} mono />
                                        <Kv label="Key prefix" value={storage.r2.prefix ?? '(root)'} mono />
                                        <Kv
                                            label="Probe latency"
                                            value={storage.r2.latencyMs !== null && storage.r2.latencyMs !== undefined ? `${storage.r2.latencyMs} ms` : '-'}
                                            mono
                                        />
                                        <Kv
                                            label="Live objects"
                                            value={
                                                storage.r2.liveObjectCount !== null && storage.r2.liveObjectCount !== undefined
                                                    ? `${formatNumber(storage.r2.liveObjectCount)}${storage.r2.sampleTruncated ? '+' : ''} (${formatBytes(storage.r2.liveBytes)})`
                                                    : 'Unavailable'
                                            }
                                            mono
                                        />
                                    </dl>
                                ) : (
                                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                                        R2 environment variables (<span className="mono">R2_BUCKET</span>, <span className="mono">R2_ACCOUNT_ID</span>, access keys) are not set. Uploads are saved to local disk.
                                    </p>
                                )}
                                {storage.r2.error ? (
                                    <p className="mt-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
                                        {storage.r2.error}
                                    </p>
                                ) : null}
                            </div>

                            <div className="rounded-xl border border-border/70 bg-surface p-3.5">
                                <p className="eyebrow text-muted-foreground">Local Disk & Attachment Links</p>
                                <dl className="mt-2 space-y-1.5 text-xs">
                                    <Kv label="Linked to transactions" value={formatNumber(storage.linking.transactionLinked)} mono />
                                    <Kv label="Linked to splits" value={formatNumber(storage.linking.splitLinked)} mono />
                                    <Kv
                                        label="Unlinked attachments"
                                        value={formatNumber(storage.linking.unlinked)}
                                        mono
                                        warn={storage.linking.unlinked > 0}
                                    />
                                    <Kv
                                        label="Missing storageKey"
                                        value={formatNumber(storage.linking.missingStorageKey)}
                                        mono
                                        warn={storage.linking.missingStorageKey > 0}
                                    />
                                    <Kv
                                        label="Files on local disk"
                                        value={`${formatNumber(storage.localDiskFiles.files)}${storage.localDiskFiles.truncated ? '+' : ''} (${formatBytes(storage.localDiskFiles.bytes)})`}
                                        mono
                                        warn={storage.provider === 'r2' && storage.localDiskFiles.files > 0}
                                    />
                                </dl>
                                {storage.provider === 'r2' && storage.localDiskFiles.files > 0 ? (
                                    <p className="mt-2 text-[11px] leading-relaxed text-warning">
                                        Legacy local files detected while running in R2 mode. Run the attachment offload script to move them to R2.
                                    </p>
                                ) : null}
                            </div>
                        </div>

                        {storage.disk ? (
                            <div className="mt-4 rounded-xl border border-border/70 bg-surface p-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="font-medium text-foreground">Host volume capacity</span>
                                    <span className="mono text-muted-foreground">{storage.disk.path}</span>
                                </div>
                                <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                                    <span>{formatBytes(storage.disk.availableBytes)} free</span>
                                    <span>{formatBytes(storage.disk.totalBytes)} total ({diskUsedPercent ?? 0}% used)</span>
                                </div>
                                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                                    <div
                                        className={cn('h-full rounded-full', (diskUsedPercent ?? 0) > 85 ? 'bg-destructive' : 'bg-primary')}
                                        style={{ width: `${diskUsedPercent ?? 0}%` }}
                                    />
                                </div>
                            </div>
                        ) : null}
                    </section>

                    <section className="panel flex flex-col gap-4 p-5" aria-labelledby="mime-heading">
                        <div>
                            <p className="eyebrow text-muted-foreground">Storage mix</p>
                            <h2 id="mime-heading" className="mt-1 text-base font-semibold text-foreground">
                                Attachments by Content Type
                            </h2>
                        </div>

                        {storage.byMimeType.length === 0 ? (
                            <EmptyState title="No receipts stored yet" body="Attachment MIME breakdown and top owners appear once users upload files." />
                        ) : (
                            <div className="space-y-2.5">
                                {storage.byMimeType.map((item) => {
                                    const pct = storage.totalBytes > 0 ? Math.round((item.bytes / storage.totalBytes) * 100) : 0;
                                    return (
                                        <div key={item.mimeType} className="space-y-1">
                                            <div className="flex items-center justify-between text-xs">
                                                <span className="mono flex items-center gap-1.5 text-foreground">
                                                    <FileText className="h-3.5 w-3.5 text-primary" aria-hidden />
                                                    {item.mimeType}
                                                </span>
                                                <span className="mono text-muted-foreground">
                                                    {formatBytes(item.bytes)} · {formatNumber(item.count)} files ({pct}%)
                                                </span>
                                            </div>
                                            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                                                <div className="h-full rounded-full bg-primary/80" style={{ width: `${Math.max(pct, 2)}%` }} />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {storage.topUsers.length > 0 ? (
                            <div className="mt-2 border-t border-border/60 pt-3">
                                <p className="eyebrow mb-2 text-muted-foreground">Top storage accounts</p>
                                <ul className="divide-y divide-border/50 text-xs">
                                    {storage.topUsers.map((owner) => (
                                        <li key={owner.userId} className="flex items-center justify-between gap-2 py-2">
                                            <Link
                                                to={`/admin/users/${owner.userId}`}
                                                className="min-w-0 truncate font-medium text-foreground hover:text-primary"
                                            >
                                                {owner.email ?? owner.userId}
                                            </Link>
                                            <span className="mono shrink-0 text-muted-foreground">
                                                {formatNumber(owner.attachments)} · {formatBytes(owner.bytes)}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ) : null}
                    </section>
                </div>
            ) : null}

            {db ? (
                <>
                    <div className="grid gap-4 lg:grid-cols-[1.55fr_1fr]">
                        <section className="panel overflow-hidden p-5" aria-labelledby="tables-heading">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <p className="eyebrow text-muted-foreground">PostgreSQL internals</p>
                                    <h2 id="tables-heading" className="mt-1 text-base font-semibold text-foreground">
                                        Largest Tables & Tuple Health
                                    </h2>
                                    <p className="text-xs text-muted-foreground">
                                        {db.engine.version} · {formatNumber(db.engine.commits)} commits · {formatNumber(db.engine.rollbacks)} rollbacks
                                    </p>
                                </div>
                                <div className="relative w-full sm:w-56">
                                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                                    <Input
                                        value={tableFilter}
                                        onChange={(e) => setTableFilter(e.target.value)}
                                        placeholder="Filter table..."
                                        aria-label="Filter tables"
                                        className="h-9 rounded-xl pl-8 text-xs"
                                    />
                                </div>
                            </div>

                            <div className="mt-4 overflow-x-auto rounded-xl border border-border/70">
                                <table className="w-full border-collapse text-xs">
                                    <thead>
                                        <tr className="border-b border-border/70 bg-surface text-left">
                                            <th className="eyebrow px-3 py-2.5 text-muted-foreground">Table</th>
                                            <th className="eyebrow px-3 py-2.5 text-right text-muted-foreground">Live rows</th>
                                            <th className="eyebrow px-3 py-2.5 text-right text-muted-foreground">Dead</th>
                                            <th className="eyebrow px-3 py-2.5 text-right text-muted-foreground">Data</th>
                                            <th className="eyebrow px-3 py-2.5 text-right text-muted-foreground">Indexes</th>
                                            <th className="eyebrow px-3 py-2.5 text-right text-muted-foreground">Total</th>
                                            <th className="eyebrow hidden px-3 py-2.5 text-right text-muted-foreground sm:table-cell">Autovacuum</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/50">
                                        {filteredTables.map((row) => (
                                            <tr key={`${row.schema}.${row.table}`} className="hover:bg-accent/40">
                                                <td className="mono px-3 py-2 font-medium text-foreground">
                                                    {row.schema === 'pgboss' ? (
                                                        <span className="text-primary">{row.schema}.{row.table}</span>
                                                    ) : (
                                                        row.table
                                                    )}
                                                </td>
                                                <td className="mono px-3 py-2 text-right text-muted-foreground">{formatNumber(row.liveRows)}</td>
                                                <td className={cn('mono px-3 py-2 text-right', row.deadRows > 1000 ? 'text-warning' : 'text-muted-foreground')}>
                                                    {formatNumber(row.deadRows)}
                                                </td>
                                                <td className="mono px-3 py-2 text-right text-muted-foreground">{formatBytes(row.tableBytes)}</td>
                                                <td className="mono px-3 py-2 text-right text-muted-foreground">{formatBytes(row.indexBytes)}</td>
                                                <td className="mono px-3 py-2 text-right font-medium text-foreground">{formatBytes(row.totalBytes)}</td>
                                                <td className="hidden px-3 py-2 text-right text-muted-foreground sm:table-cell">
                                                    {formatRelative(row.lastAutovacuum ?? row.lastVacuum)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>

                        <div className="space-y-4">
                            <section className="panel p-5" aria-labelledby="volumes-heading">
                                <p className="eyebrow text-muted-foreground">Domain volume insights</p>
                                <h2 id="volumes-heading" className="mt-1 text-base font-semibold text-foreground">
                                    Ledger, Automations & AI Adoption
                                </h2>
                                <dl className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
                                    <MiniStat label="Transactions" value={formatNumber(db.volumes.transactions)} hint={`${formatNumber(db.volumes.transactions24h)} in 24h · ${formatNumber(db.volumes.draftTransactions)} drafts`} />
                                    <MiniStat label="Accounts & Ledgers" value={formatNumber(db.volumes.accounts)} hint={`${formatNumber(db.volumes.categories)} categories · ${formatNumber(db.volumes.goals)} goals`} />
                                    <MiniStat label="Splits" value={formatNumber(db.volumes.splitGroups)} hint={`${formatNumber(db.volumes.splitExpenses)} shared expenses`} />
                                    <MiniStat label="Automations" value={`${formatNumber(db.volumes.activeAutomations)} / ${formatNumber(db.volumes.automations)}`} hint={`${formatNumber(db.volumes.automationRuns24h)} runs 24h (${formatNumber(db.volumes.automationFailures24h)} failed)`} />
                                    <MiniStat label="Recurring rules" value={`${formatNumber(db.volumes.activeRecurringRules)} / ${formatNumber(db.volumes.recurringRules)}`} hint={`${formatNumber(db.volumes.budgets)} budgets · ${formatNumber(db.volumes.webhookEndpoints)} webhooks`} />
                                    <MiniStat label="BYOK AI & MCP" value={formatNumber(db.volumes.aiConfiguredUsers)} hint={`${formatNumber(db.volumes.personalAccessTokens)} PATs · ${formatNumber(db.volumes.mcpOAuthClients)} OAuth apps`} />
                                </dl>

                                {db.topMcpTools.length > 0 ? (
                                    <div className="mt-4 border-t border-border/60 pt-3">
                                        <p className="eyebrow mb-2 flex items-center gap-1.5 text-muted-foreground">
                                            <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden /> Top AI / MCP tools (7d)
                                        </p>
                                        <ul className="space-y-1.5 text-xs">
                                            {db.topMcpTools.map((tool) => (
                                                <li key={tool.tool} className="flex items-center justify-between gap-2">
                                                    <span className="mono truncate text-foreground">{tool.tool}</span>
                                                    <span className="mono text-muted-foreground">{formatNumber(tool.calls)}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                ) : null}
                            </section>

                            <section className="panel p-5" aria-labelledby="hygiene-heading">
                                <p className="eyebrow text-muted-foreground">Database maintenance</p>
                                <h2 id="hygiene-heading" className="mt-1 text-base font-semibold text-foreground">
                                    Prune Stale & Expired Rows
                                </h2>
                                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                    Remove expired challenges, stale sessions, expired OAuth codes, and old telemetry without touching user ledger data.
                                </p>
                                <div className="mt-3 space-y-2">
                                    {HYGIENE_SCOPES.map((item) => {
                                        const checked = selectedScopes.includes(item.id);
                                        return (
                                            <label
                                                key={item.id}
                                                className={cn(
                                                    'flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition-colors',
                                                    checked ? 'border-primary/40 bg-primary-soft/50' : 'border-border/70 bg-surface hover:border-border-strong'
                                                )}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => toggleScope(item.id)}
                                                    className="mt-0.5 accent-[hsl(var(--primary))]"
                                                />
                                                <span className="min-w-0 flex-1">
                                                    <span className="block text-xs font-medium text-foreground">{item.label}</span>
                                                    <span className="block text-[11px] text-muted-foreground">{item.hint}</span>
                                                </span>
                                            </label>
                                        );
                                    })}
                                </div>
                                <Button
                                    variant="default"
                                    className="mt-4 h-10 w-full rounded-xl"
                                    disabled={cleaning || selectedScopes.length === 0}
                                    onClick={runHygiene}
                                >
                                    <Trash2 className="mr-2 h-3.5 w-3.5" aria-hidden />
                                    {cleaning ? 'Cleaning database...' : 'Run selected cleanup (step-up)'}
                                </Button>
                            </section>
                        </div>
                    </div>
                </>
            ) : null}
        </div>
    );
}

function Kv({ label, value, mono, warn }: { label: string; value: string; mono?: boolean; warn?: boolean }) {
    return (
        <div className="flex items-baseline justify-between gap-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={cn('truncate text-right', mono && 'mono', warn ? 'font-medium text-warning' : 'text-foreground')} title={value}>
                {value}
            </dd>
        </div>
    );
}

function MiniStat({ label, value, hint }: { label: string; value: string; hint: string }) {
    return (
        <div className="rounded-xl border border-border/70 bg-surface p-3">
            <dt className="eyebrow text-muted-foreground">{label}</dt>
            <dd className="mono mt-1 text-base font-semibold text-foreground">{value}</dd>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{hint}</p>
        </div>
    );
}
