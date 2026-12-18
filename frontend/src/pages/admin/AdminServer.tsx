import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowUpRight, CheckCircle2, Play, ShieldCheck, XCircle } from 'lucide-react';
import { adminApi, errorMessage } from '@/lib/adminApi';
import { Button } from '@/components/ui/button';
import { useStepUp } from './StepUp';
import { ErrorState, PageHeader, StatTile, formatBytes, formatDuration, formatNumber } from './ui';
import { cn } from '@/lib/utils';

const QUEUE_DESCRIPTIONS: Record<string, string> = {
    'networth-snapshot': 'Captures daily user net worth snapshots',
    'prices-refresh': 'Refreshes market quotes and asset prices',
    'recurring-runs': 'Evaluates scheduled recurring rules & reminders',
    'budget-checks': 'Checks spending thresholds & fires budget alerts',
    'automation-sweep': 'Executes scheduled FinScript automations',
    'email-delivery': 'Delivers transactional & OTP emails',
    'data-retention': 'Runs nightly rollup & expired row pruning',
};

export function AdminServer() {
    const queryClient = useQueryClient();
    const { runWithStepUp } = useStepUp();
    const [triggeringQueue, setTriggeringQueue] = useState<string | null>(null);
    const health = useQuery({ queryKey: ['admin', 'server'], queryFn: adminApi.serverHealth, refetchInterval: 15_000 });

    const data = health.data;
    const heapPercent = data ? Math.round((data.memory.heapUsed / Math.max(data.memory.heapTotal, 1)) * 100) : 0;
    const diskPercent =
        data?.storage.disk?.totalBytes && data.storage.disk.availableBytes !== null
            ? Math.round(((data.storage.disk.totalBytes - data.storage.disk.availableBytes) / data.storage.disk.totalBytes) * 100)
            : null;

    const triggerQueueNow = async (queueName: string) => {
        setTriggeringQueue(queueName);
        try {
            const res = await runWithStepUp({ action: 'queue.trigger', targetId: queueName }, (token) => adminApi.triggerQueue(queueName, token));
            toast.success(`Enqueued ${queueName} (job ${res.jobId.slice(0, 8)})`);
            void health.refetch();
            void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
        } catch (err) {
            toast.error(errorMessage(err, `Could not trigger ${queueName}`));
        } finally {
            setTriggeringQueue(null);
        }
    };

    const envItems = data?.environment
        ? [
              { label: 'Encryption key (ENCRYPTION_KEY)', ok: data.environment.encryptionKeySet },
              { label: 'Cloudflare R2 storage', ok: data.environment.r2Configured },
              { label: 'SMTP outbound mail', ok: data.environment.smtpConfigured },
              { label: 'Google OAuth sign-in', ok: data.environment.googleOAuthConfigured },
              { label: 'Admin IP allowlist', ok: data.environment.adminIpRestricted },
              { label: 'Inline queue worker', ok: data.environment.workerInline },
          ]
        : [];

    return (
        <div className="space-y-5">
            <PageHeader
                eyebrow="Overview"
                title="Server & job queues"
                description="Live runtime health for this API instance, Postgres pool saturation, pgboss background queues, and active environment posture."
                actions={
                    <span
                        className={cn(
                            'inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-medium',
                            data?.status === 'ok' ? 'border-success/30 bg-success/10 text-success' : 'border-destructive/30 bg-destructive/10 text-destructive'
                        )}
                        role="status"
                    >
                        <span className={cn('status-dot', data?.status === 'ok' ? 'text-success' : 'text-destructive')} aria-hidden />
                        {data ? (data.status === 'ok' ? 'Healthy' : 'Degraded') : 'Checking...'}
                    </span>
                }
            />

            {health.isError ? <ErrorState message="Health check failed to respond." onRetry={() => health.refetch()} /> : null}

            {data ? (
                <>
                    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Health summary">
                        <StatTile label="Uptime" value={formatDuration(data.uptimeSeconds * 1000)} hint={`Node ${data.node} · ${data.environment?.nodeEnv ?? 'runtime'}`} />
                        <StatTile
                            label="Database"
                            value={data.database.ok ? `${data.database.latencyMs} ms` : 'Down'}
                            tone={data.database.ok ? 'good' : 'warn'}
                            hint={
                                data.dbStats
                                    ? `${formatBytes(data.dbStats.sizeBytes)} · ${data.dbStats.activeConnections} active conn`
                                    : data.database.ok
                                      ? 'round-trip for SELECT 1'
                                      : 'every call will fail'
                            }
                        />
                        <StatTile
                            label="Heap used"
                            value={`${heapPercent}%`}
                            tone={heapPercent > 90 ? 'warn' : 'default'}
                            hint={`${formatBytes(data.memory.heapUsed)} of ${formatBytes(data.memory.heapTotal)}`}
                        />
                        <StatTile
                            label="Storage"
                            value={data.storage.provider === 'r2' ? 'Cloudflare R2' : 'Local disk'}
                            hint={
                                data.storage.r2?.configured && data.storage.r2.bucket
                                    ? `Bucket ${data.storage.r2.bucket}`
                                    : data.storage.disk
                                      ? `${formatBytes(data.storage.disk.availableBytes)} free`
                                      : 'disk usage unavailable'
                            }
                        />
                    </section>

                    {data.queues ? (
                        <section className="panel p-5" aria-labelledby="queues-heading">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <p className="eyebrow text-muted-foreground">pgboss worker</p>
                                    <h2 id="queues-heading" className="mt-1 text-base font-semibold text-foreground">
                                        Background Queues & Manual Triggers
                                    </h2>
                                </div>
                                <span
                                    className={cn(
                                        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                                        data.queues.running
                                            ? 'border-success/30 bg-success/10 text-success'
                                            : 'border-border bg-surface text-muted-foreground'
                                    )}
                                >
                                    <span className="status-dot" aria-hidden />
                                    {data.queues.running ? 'Worker running' : 'Worker off in this process'}
                                </span>
                            </div>

                            <div className="mt-4 overflow-x-auto rounded-xl border border-border/70">
                                <table className="w-full border-collapse text-xs">
                                    <thead>
                                        <tr className="border-b border-border/70 bg-surface text-left">
                                            <th className="eyebrow px-3 py-2.5 text-muted-foreground">Queue</th>
                                            <th className="eyebrow px-3 py-2.5 text-right text-muted-foreground">Queued</th>
                                            <th className="eyebrow px-3 py-2.5 text-right text-muted-foreground">Active</th>
                                            <th className="eyebrow px-3 py-2.5 text-right text-muted-foreground">Failed</th>
                                            <th className="eyebrow px-3 py-2.5 text-right text-muted-foreground">Lag</th>
                                            <th className="eyebrow px-3 py-2.5 text-right text-muted-foreground">Control</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/50">
                                        {data.queues.queues.map((q) => (
                                            <tr key={q.name} className="hover:bg-accent/40">
                                                <td className="px-3 py-2.5">
                                                    <span className="mono block font-medium text-foreground">{q.name}</span>
                                                    <span className="block text-[11px] text-muted-foreground">
                                                        {QUEUE_DESCRIPTIONS[q.name] ?? 'Background queue'}
                                                    </span>
                                                </td>
                                                <td className="mono px-3 py-2.5 text-right text-foreground">{formatNumber(q.queued)}</td>
                                                <td className="mono px-3 py-2.5 text-right text-muted-foreground">{formatNumber(q.active)}</td>
                                                <td className={cn('mono px-3 py-2.5 text-right', q.failed > 0 ? 'font-medium text-destructive' : 'text-muted-foreground')}>
                                                    {formatNumber(q.failed)}
                                                </td>
                                                <td className="mono px-3 py-2.5 text-right text-muted-foreground">
                                                    {q.lagSeconds !== null ? formatDuration(q.lagSeconds * 1000) : '-'}
                                                </td>
                                                <td className="px-3 py-2.5 text-right">
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-8 rounded-lg px-2.5 text-[11px]"
                                                        disabled={!data.queues?.running || triggeringQueue !== null}
                                                        onClick={() => triggerQueueNow(q.name)}
                                                    >
                                                        <Play className="mr-1 h-3 w-3" aria-hidden />
                                                        {triggeringQueue === q.name ? 'Running...' : 'Run now'}
                                                    </Button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>
                    ) : null}

                    <div className="grid gap-4 lg:grid-cols-2">
                        <section className="panel p-5" aria-labelledby="process-heading">
                            <h2 id="process-heading" className="text-sm font-semibold text-foreground">Process & Environment Posture</h2>
                            <dl className="mt-3 space-y-2 text-sm">
                                <Row label="Host" value={data.hostname} mono />
                                <Row label="Platform" value={data.platform} />
                                <Row label="Load average" value={data.loadAverage.map((value) => value.toFixed(2)).join('  ')} mono />
                                <Row label="RSS memory" value={formatBytes(data.memory.rss)} mono />
                                <Row label="App version" value={data.version ?? 'not set'} mono />
                            </dl>

                            {envItems.length > 0 ? (
                                <div className="mt-4 border-t border-border/60 pt-3">
                                    <p className="eyebrow mb-2 flex items-center gap-1.5 text-muted-foreground">
                                        <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden /> Configuration signals
                                    </p>
                                    <ul className="grid gap-1.5 sm:grid-cols-2">
                                        {envItems.map((item) => (
                                            <li key={item.label} className="flex items-center gap-2 text-xs text-muted-foreground">
                                                {item.ok ? (
                                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
                                                ) : (
                                                    <XCircle className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" aria-hidden />
                                                )}
                                                <span className={item.ok ? 'text-foreground' : 'text-muted-foreground'}>{item.label}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ) : null}
                        </section>

                        <section className="panel flex flex-col justify-between p-5" aria-labelledby="disk-heading">
                            <div>
                                <div className="flex items-center justify-between gap-2">
                                    <h2 id="disk-heading" className="text-sm font-semibold text-foreground">Attachment Storage</h2>
                                    <Link
                                        to="/admin/storage"
                                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                    >
                                        Deep DB & R2 view <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                                    </Link>
                                </div>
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
                                            Active attachment backend: <span className="mono text-foreground">{data.storage.provider}</span>. Inspect Cloudflare R2 object counts, MIME mix, and table sizes in Database & R2.
                                        </p>
                                    </div>
                                ) : (
                                    <p className="mt-3 text-sm text-muted-foreground">Disk statistics are not available in this environment.</p>
                                )}
                            </div>
                        </section>
                    </div>

                    <p className="text-xs text-muted-foreground">Snapshot taken {formatNumber(Date.now() / 1000)} seconds since epoch · auto-refresh every 15s.</p>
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
