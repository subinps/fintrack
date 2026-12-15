import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
    AlertTriangle,
    ArrowUpRight,
    Bot,
    Cloud,
    Database,
    Layers,
    Receipt,
    RefreshCw,
    SlidersHorizontal,
    Sparkles,
    UserPlus,
    Users,
} from 'lucide-react';
import { adminApi, errorMessage } from '@/lib/adminApi';
import { Button } from '@/components/ui/button';
import { BandCell, EmptyState, ErrorState, PageHeader, formatBytes, formatDuration, formatNumber, formatRelative } from './ui';
import { cn } from '@/lib/utils';

const RANGES = [7, 30, 90] as const;

export function AdminDashboard() {
    const queryClient = useQueryClient();
    const [days, setDays] = useState<(typeof RANGES)[number]>(30);
    const [flushing, setFlushing] = useState(false);
    const stats = useQuery({ queryKey: ['admin', 'dashboard', days], queryFn: () => adminApi.dashboard(days) });

    if (stats.isError) return <ErrorState message="The dashboard could not be loaded." onRetry={() => stats.refetch()} />;

    const data = stats.data;
    const signupTotal = (data?.signups.registeredByMethod.email ?? 0) + (data?.signups.registeredByMethod.google ?? 0);

    const flushNow = async () => {
        setFlushing(true);
        try {
            const res = await adminApi.flushMetrics();
            toast.success(`Flushed ${formatNumber(res.flushed)} traffic buckets to Postgres`);
            void stats.refetch();
            void queryClient.invalidateQueries({ queryKey: ['admin', 'traffic'] });
        } catch (err) {
            toast.error(errorMessage(err, 'Could not flush traffic buffer'));
        } finally {
            setFlushing(false);
        }
    };

    return (
        <div className="space-y-5">
            <PageHeader
                eyebrow="fynd admin · overview"
                title="Operations & Deployment Pulse"
                description="Real-time telemetry across accounts, API health, Postgres storage, Cloudflare R2, background queues, and AI automation usage."
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        {data && (data.today.pendingMetrics ?? 0) > 0 ? (
                            <Button variant="outline" className="h-9 rounded-xl text-xs" disabled={flushing} onClick={flushNow}>
                                <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', flushing && 'animate-spin')} aria-hidden />
                                Flush {formatNumber(data.today.pendingMetrics)} buffered
                            </Button>
                        ) : null}
                        <div className="inline-flex rounded-xl border border-border/80 bg-card p-1" role="group" aria-label="Date range">
                            {RANGES.map((range) => (
                                <button
                                    key={range}
                                    type="button"
                                    onClick={() => setDays(range)}
                                    aria-pressed={days === range}
                                    className={cn(
                                        'min-h-8 min-w-10 rounded-lg px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                        days === range ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                                    )}
                                >
                                    {range}d
                                </button>
                            ))}
                        </div>
                    </div>
                }
            />

            <section aria-label="Today" aria-labelledby="today-heading">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <h2 id="today-heading" className="text-[13px] font-semibold tracking-tight text-foreground">
                        Last 24 hours
                    </h2>
                    <HealthMark today={data?.today} />
                </div>

                {!data ? (
                    <div className="aw-band" aria-busy="true">
                        {Array.from({ length: 4 }).map((_, index) => (
                            <div key={index} className="aw-cell">
                                <span className="h-2.5 w-24 animate-pulse rounded-sm bg-muted" />
                                <span className="mt-2 h-6 w-16 animate-pulse rounded-sm bg-muted" />
                                <span className="h-2.5 w-32 animate-pulse rounded-sm bg-muted" />
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="aw-band">
                        <BandCell
                            label="New accounts"
                            icon={<UserPlus className="h-3.5 w-3.5" aria-hidden />}
                            value={formatNumber(data.today.signups)}
                            hint={`${formatNumber(data.users.dau)} active in the last day`}
                            to="/admin/users"
                        />
                        <BandCell
                            label="Server errors"
                            icon={<AlertTriangle className="h-3.5 w-3.5" aria-hidden />}
                            value={formatNumber(data.today.errors)}
                            unit="5xx"
                            tone={data.today.errors > 0 ? 'warn' : 'default'}
                            hint={`${data.today.errorRate.toFixed(2)}% of ${formatNumber(data.today.requests)} requests · p95 ${formatDuration(data.today.p95)}`}
                            to="/admin/traffic"
                        />
                        <BandCell
                            label="Queue lag"
                            icon={<Layers className="h-3.5 w-3.5" aria-hidden />}
                            value={
                                data.today.queue.running
                                    ? data.today.queue.lagSeconds === null
                                        ? '0s'
                                        : formatDuration(data.today.queue.lagSeconds * 1000)
                                    : '-'
                            }
                            tone={data.today.queue.running && (data.today.queue.lagSeconds ?? 0) >= 60 ? 'warn' : 'default'}
                            hint={
                                data.today.queue.running
                                    ? `${formatNumber(data.today.queue.queued)} queued · ${formatNumber(data.today.queue.active)} running · ${formatNumber(data.today.queue.failed)} failed`
                                    : 'Queue worker is not running in this process.'
                            }
                            to="/admin/server"
                        />
                        <BandCell
                            label="AI & MCP tool calls"
                            icon={<Sparkles className="h-3.5 w-3.5" aria-hidden />}
                            value={formatNumber(data.today.aiToolCalls)}
                            tone={data.today.aiToolFailures > 0 ? 'warn' : 'default'}
                            hint={
                                data.today.aiToolFailures > 0
                                    ? `${formatNumber(data.today.aiToolFailures)} failed or denied`
                                    : 'No tool failures recorded'
                            }
                            to="/admin/storage"
                        />
                    </div>
                )}
            </section>

            {data ? (
                <>
                    {data.engagement ? (
                        <section aria-label="Product and ledger activity">
                            <h2 className="mb-2 text-[13px] font-semibold tracking-tight text-foreground">
                                Platform activity & adoption
                            </h2>
                            <div className="aw-band">
                                <BandCell
                                    label="Transactions"
                                    icon={<Receipt className="h-3.5 w-3.5" aria-hidden />}
                                    value={formatNumber(data.engagement.transactions24h)}
                                    unit="24h"
                                    hint={`${formatNumber(data.engagement.transactionsTotal)} total · ${formatNumber(data.engagement.draftsCount)} pending drafts`}
                                    to="/admin/storage"
                                />
                                <BandCell
                                    label="Automations"
                                    icon={<Bot className="h-3.5 w-3.5" aria-hidden />}
                                    value={formatNumber(data.engagement.automationRuns24h)}
                                    unit="runs"
                                    tone={data.engagement.automationFailures24h > 0 ? 'warn' : 'default'}
                                    hint={`${formatNumber(data.engagement.automationsTotal)} scripts · ${formatNumber(data.engagement.automationFailures24h)} failed 24h`}
                                    to="/admin/server"
                                />
                                <BandCell
                                    label="AI & Integrations"
                                    icon={<Sparkles className="h-3.5 w-3.5" aria-hidden />}
                                    value={formatNumber(data.engagement.aiConfiguredUsers)}
                                    unit="BYOK"
                                    hint={`${formatNumber(data.engagement.activePersonalTokens)} PATs · ${formatNumber(data.engagement.activeWebhooks)} webhooks`}
                                    to="/admin/storage"
                                />
                                <BandCell
                                    label="Sessions & Splits"
                                    icon={<Users className="h-3.5 w-3.5" aria-hidden />}
                                    value={formatNumber(data.engagement.activeSessions)}
                                    unit="sessions"
                                    hint={`${formatNumber(data.engagement.accountsTotal)} ledgers · ${formatNumber(data.engagement.splitGroupsTotal)} split groups`}
                                    to="/admin/users"
                                />
                            </div>
                        </section>
                    ) : null}

                    <div className="grid gap-4 lg:grid-cols-[1.65fr_1fr]">
                        <section className="panel p-5" aria-labelledby="signups-heading">
                            <div className="flex items-baseline justify-between gap-3">
                                <div>
                                    <p className="eyebrow text-muted-foreground">New accounts</p>
                                    <h2 id="signups-heading" className="mt-1 text-sm font-medium text-foreground">
                                        <span className="mono tabular-nums">{formatNumber(data.signups.series.reduce((sum, point) => sum + point.count, 0))}</span> in the
                                        last {data.range.days} days
                                    </h2>
                                </div>
                                <span className="mono text-xs text-muted-foreground">{data.range.days}d</span>
                            </div>
                            <SignupBars series={data.signups.series} />
                        </section>

                        <section className="panel p-5" aria-labelledby="methods-heading">
                            <p className="eyebrow text-muted-foreground">Registered by</p>
                            <h2 id="methods-heading" className="mt-1 text-sm font-medium text-foreground">
                                Sign-in method
                            </h2>
                            <div className="mt-4 space-y-3">
                                <Meter label="Email & password" value={data.signups.registeredByMethod.email} total={signupTotal} tone="primary" />
                                <Meter label="Google" value={data.signups.registeredByMethod.google} total={signupTotal} tone="success" />
                            </div>

                            <p className="eyebrow mt-5 text-muted-foreground">Push devices</p>
                            <ul className="mt-2 space-y-1.5">
                                {data.platforms.length === 0 ? (
                                    <li className="text-xs text-muted-foreground">No push devices registered yet.</li>
                                ) : (
                                    data.platforms.map((row) => (
                                        <li key={row.platform} className="flex items-center justify-between text-[13px]">
                                            <span className="capitalize text-muted-foreground">{row.platform}</span>
                                            <span className="mono tabular-nums text-foreground">{formatNumber(row.devices)}</span>
                                        </li>
                                    ))
                                )}
                            </ul>
                        </section>
                    </div>

                    <section aria-label="Deployment totals" className="aw-band">
                        <BandCell
                            label="Accounts"
                            icon={<Users className="h-3.5 w-3.5" aria-hidden />}
                            value={formatNumber(data.users.total)}
                            hint={`${formatNumber(data.users.verified)} verified · ${formatNumber(data.users.suspended)} suspended`}
                            to="/admin/users"
                        />
                        <BandCell
                            label="Active users"
                            icon={<Sparkles className="h-3.5 w-3.5" aria-hidden />}
                            value={formatNumber(data.users.dau)}
                            unit="DAU"
                            hint={`Weekly ${formatNumber(data.users.wau)} · Monthly ${formatNumber(data.users.mau)}`}
                            to="/admin/users"
                        />
                        <BandCell
                            label="PostgreSQL DB"
                            icon={<Database className="h-3.5 w-3.5" aria-hidden />}
                            value={formatBytes(data.database?.sizeBytes)}
                            hint={
                                data.database
                                    ? `${data.database.tableCount} tables · ${data.database.activeConnections} active conn${data.database.cacheHitRatio !== null ? ` · ${data.database.cacheHitRatio}% cache hit` : ''}`
                                    : 'View DB breakdown'
                            }
                            to="/admin/storage"
                        />
                        <BandCell
                            label={data.storage.r2Configured ? 'Cloudflare R2' : 'Disk Storage'}
                            icon={<Cloud className="h-3.5 w-3.5" aria-hidden />}
                            value={formatBytes(data.storage.totalBytes)}
                            hint={`${formatNumber(data.storage.attachmentCount)} attachments · Inspect R2 & MIME`}
                            to="/admin/storage"
                        />
                    </section>

                    <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
                        <section className="panel p-5" aria-labelledby="activity-heading">
                            <div className="flex items-center justify-between gap-3">
                                <h2 id="activity-heading" className="text-sm font-medium text-foreground">
                                    Recent admin activity
                                </h2>
                                <Link
                                    to="/admin/audit-log"
                                    className="inline-flex min-h-9 items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                                >
                                    Open audit log
                                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                                </Link>
                            </div>
                            {data.recentActivity.length === 0 ? (
                                <div className="mt-3">
                                    <EmptyState
                                        title="Nothing logged yet"
                                        body="Suspensions, role changes, queue runs and settings updates appear here."
                                    />
                                </div>
                            ) : (
                                <ul className="mt-2 divide-y divide-border/60">
                                    {data.recentActivity.map((entry) => (
                                        <li key={entry.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                                            <span className="flex min-w-0 items-center gap-2">
                                                <span className="mono rounded-md border border-border/70 bg-surface px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                                                    {entry.action}
                                                </span>
                                                <span className="truncate text-muted-foreground">{entry.actorEmail}</span>
                                            </span>
                                            <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">{formatRelative(entry.createdAt)}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>

                        <section className="panel flex flex-col justify-between gap-4 p-5" aria-labelledby="quick-controls-heading">
                            <div>
                                <p className="eyebrow text-muted-foreground">Operator shortcuts</p>
                                <h2 id="quick-controls-heading" className="mt-1 text-sm font-medium text-foreground">
                                    Common controls
                                </h2>
                                <div className="mt-3 grid gap-2">
                                    <Link
                                        to="/admin/storage"
                                        className="flex items-center justify-between rounded-xl border border-border/70 bg-surface px-3.5 py-2.5 text-xs font-medium text-foreground transition-colors hover:border-border-strong hover:bg-accent"
                                    >
                                        <span className="flex items-center gap-2">
                                            <Database className="h-3.5 w-3.5 text-primary" aria-hidden /> Inspect R2 bucket & DB tables
                                        </span>
                                        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                                    </Link>
                                    <Link
                                        to="/admin/server"
                                        className="flex items-center justify-between rounded-xl border border-border/70 bg-surface px-3.5 py-2.5 text-xs font-medium text-foreground transition-colors hover:border-border-strong hover:bg-accent"
                                    >
                                        <span className="flex items-center gap-2">
                                            <Layers className="h-3.5 w-3.5 text-primary" aria-hidden /> Trigger background queues
                                        </span>
                                        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                                    </Link>
                                    <Link
                                        to="/admin/settings"
                                        className="flex items-center justify-between rounded-xl border border-border/70 bg-surface px-3.5 py-2.5 text-xs font-medium text-foreground transition-colors hover:border-border-strong hover:bg-accent"
                                    >
                                        <span className="flex items-center gap-2">
                                            <SlidersHorizontal className="h-3.5 w-3.5 text-primary" aria-hidden /> Signup & maintenance switches
                                        </span>
                                        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                                    </Link>
                                </div>
                            </div>
                        </section>
                    </div>
                </>
            ) : null}
        </div>
    );
}

function HealthMark({ today }: { today?: { errors: number; queue: { running: boolean; lagSeconds: number | null } } }) {
    if (!today) return null;

    const lagging = today.queue.running && (today.queue.lagSeconds ?? 0) >= 60;
    const failing = today.errors > 0 || lagging;

    return (
        <span className="aw-state" data-tone={failing ? 'bad' : 'ok'}>
            {failing ? 'Needs attention' : today.queue.running ? 'All systems nominal' : 'Queue worker off'}
        </span>
    );
}

function SignupBars({ series }: { series: Array<{ date: string; count: number }> }) {
    const max = Math.max(1, ...series.map((point) => point.count));
    const labelled = series.filter((_, index) => index % Math.ceil(series.length / 6) === 0);
    const total = series.reduce((sum, point) => sum + point.count, 0);

    return (
        <div className="mt-4">
            {total === 0 ? (
                <p className="flex h-32 items-center justify-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
                    No accounts were created in this window.
                </p>
            ) : (
                <div className="flex h-32 items-end gap-[3px]" role="img" aria-label={`New accounts per day, highest day ${max}`}>
                    {series.map((point) => (
                        <div key={point.date} className="group relative flex flex-1 flex-col items-center justify-end" style={{ height: '100%' }}>
                            <span className="pointer-events-none absolute -top-6 hidden whitespace-nowrap rounded-md bg-popover px-1.5 py-0.5 text-[10px] text-popover-foreground shadow group-hover:block">
                                {point.count} · {point.date.slice(5)}
                            </span>
                            <div
                                className="w-full rounded-sm bg-primary/75 transition-colors group-hover:bg-primary"
                                style={{ height: `${Math.max(point.count === 0 ? 3 : 8, (point.count / max) * 100)}%` }}
                            />
                        </div>
                    ))}
                </div>
            )}
            <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
                {labelled.map((point) => (
                    <span key={point.date} className="mono">
                        {point.date.slice(5)}
                    </span>
                ))}
            </div>
        </div>
    );
}

function Meter({ label, value, total, tone }: { label: string; value: number; total: number; tone: 'primary' | 'success' }) {
    const percent = total === 0 ? 0 : Math.round((value / total) * 100);
    return (
        <div>
            <div className="flex items-baseline justify-between text-[13px]">
                <span className="text-muted-foreground">{label}</span>
                <span className="mono tabular-nums text-foreground">
                    {formatNumber(value)} <span className="text-xs text-muted-foreground">({percent}%)</span>
                </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className={cn('h-full rounded-full', tone === 'primary' ? 'bg-primary' : 'bg-success')} style={{ width: `${percent}%` }} />
            </div>
        </div>
    );
}
