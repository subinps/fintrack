import { useQuery } from '@tanstack/react-query';
import { adminApi } from '@/lib/adminApi';
import { ErrorState, PageHeader, StatTile, formatBytes, formatDuration, formatNumber } from './ui';
import { cn } from '@/lib/utils';

export function AdminServer() {
    const health = useQuery({ queryKey: ['admin', 'server'], queryFn: adminApi.serverHealth, refetchInterval: 15_000 });

    const data = health.data;
    const heapPercent = data ? Math.round((data.memory.heapUsed / Math.max(data.memory.heapTotal, 1)) * 100) : 0;
    const diskPercent =
        data?.storage.disk?.totalBytes && data.storage.disk.availableBytes !== null
            ? Math.round(((data.storage.disk.totalBytes - data.storage.disk.availableBytes) / data.storage.disk.totalBytes) * 100)
            : null;

    return (
        <div className="space-y-5">
            <PageHeader
                eyebrow="Overview"
                title="Server health"
                description="Live view of this API instance: uptime, database round-trip, memory pressure and attachment storage. Refreshes every 15 seconds."
                actions={
                    <span
                        className={cn(
                            'inline-flex min-h-11 items-center gap-2 rounded-md border px-3 text-xs',
                            data?.status === 'ok' ? 'border-success/30 text-success' : 'border-destructive/30 text-destructive'
                        )}
                        role="status"
                    >
                        <span className={cn('status-dot', data?.status === 'ok' ? 'text-success' : 'text-destructive')} aria-hidden />
                        {data ? (data.status === 'ok' ? 'Healthy' : 'Degraded') : 'Checking…'}
                    </span>
                }
            />

            {health.isError ? <ErrorState message="Health check failed to respond." onRetry={() => health.refetch()} /> : null}

            {data ? (
                <>
                    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Health summary">
                        <StatTile label="Uptime" value={formatDuration(data.uptimeSeconds * 1000)} hint={`Node ${data.node}`} />
                        <StatTile
                            label="Database"
                            value={data.database.ok ? `${data.database.latencyMs} ms` : 'Down'}
                            tone={data.database.ok ? 'good' : 'warn'}
                            hint={data.database.ok ? 'round-trip for SELECT 1' : 'every call will fail'}
                        />
                        <StatTile label="Heap used" value={`${heapPercent}%`} tone={heapPercent > 90 ? 'warn' : 'default'} hint={`${formatBytes(data.memory.heapUsed)} of ${formatBytes(data.memory.heapTotal)}`} />
                        <StatTile
                            label="Storage"
                            value={data.storage.provider === 'r2' ? 'S3 / R2' : 'Local disk'}
                            hint={data.storage.disk ? `${formatBytes(data.storage.disk.availableBytes)} free` : 'disk usage unavailable'}
                        />
                    </section>

                    <div className="grid gap-4 lg:grid-cols-2">
                        <section className="panel p-5" aria-labelledby="process-heading">
                            <h2 id="process-heading" className="text-sm font-medium text-foreground">Process</h2>
                            <dl className="mt-3 space-y-2 text-sm">
                                <Row label="Host" value={data.hostname} mono />
                                <Row label="Platform" value={data.platform} />
                                <Row label="Load average" value={data.loadAverage.map((value) => value.toFixed(2)).join('  ')} mono />
                                <Row label="RSS" value={formatBytes(data.memory.rss)} mono />
                                <Row label="App version" value={data.version ?? 'not set'} mono />
                            </dl>
                        </section>

                        <section className="panel p-5" aria-labelledby="disk-heading">
                            <h2 id="disk-heading" className="text-sm font-medium text-foreground">Attachment storage</h2>
                            {data.storage.disk ? (
                                <div className="mt-3 space-y-3">
                                    <p className="mono break-all text-xs text-muted-foreground">{data.storage.disk.path}</p>
                                    <div>
                                        <div className="flex justify-between text-xs text-muted-foreground">
                                            <span>{formatBytes(data.storage.disk.availableBytes)} available</span>
                                            <span>{formatBytes(data.storage.disk.totalBytes)} total</span>
                                        </div>
                                        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted/60" role="img" aria-label={`Disk ${diskPercent ?? 0}% used`}>
                                            <div
                                                className={cn('h-full rounded-full', (diskPercent ?? 0) > 90 ? 'bg-destructive' : 'bg-primary')}
                                                style={{ width: `${diskPercent ?? 0}%` }}
                                            />
                                        </div>
                                    </div>
                                    <p className="text-xs leading-relaxed text-muted-foreground">
                                        New attachments are refused before this disk fills; offload to S3/R2 with the attachment offload script when it runs low.
                                    </p>
                                </div>
                            ) : (
                                <p className="mt-3 text-sm text-muted-foreground">Disk statistics are not available in this environment.</p>
                            )}
                        </section>
                    </div>

                    <p className="text-xs text-muted-foreground">Snapshot taken {formatNumber(Date.now() / 1000)} seconds since epoch · auto-refresh on.</p>
                </>
            ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {Array.from({ length: 4 }).map((_, index) => (
                        <div key={index} className="panel h-[92px] animate-pulse bg-muted/30" />
                    ))}
                </div>
            )}
        </div>
    );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
    return (
        <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={cn('truncate text-right text-foreground', mono && 'mono text-xs')} title={value}>
                {value}
            </dd>
        </div>
    );
}
