import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, Layers, Sparkles, UserPlus } from 'lucide-react';
import { adminApi } from '@/lib/adminApi';
import { BandCell, ErrorState, PageHeader, EmptyState, formatNumber, formatBytes, formatDuration, formatRelative } from './ui';
import { cn } from '@/lib/utils';

const RANGES = [7, 30, 90] as const;

export function AdminDashboard() {
    const [days, setDays] = useState<(typeof RANGES)[number]>(30);
    const stats = useQuery({ queryKey: ['admin', 'dashboard', days], queryFn: () => adminApi.dashboard(days) });

    if (stats.isError) return <ErrorState message="The dashboard could not be loaded." onRetry={() => stats.refetch()} />;

    const data = stats.data;
    const signupTotal = (data?.signups.registeredByMethod.email ?? 0) + (data?.signups.registeredByMethod.google ?? 0);

    return (
        <div className="space-y-4">
            <PageHeader
                eyebrow="fynd admin · overview"
                title="Run the whole thing in a minute a day."
                description="Signups, error rate, queue lag and AI tool calls for the last 24 hours, grouped by the job you are doing. Every privileged write lands in the audit trail."
                actions={
                    <div className="inline-flex rounded-[6px] border border-border bg-card p-0.5" role="group" aria-label="Date range">
                        {RANGES.map((range) => (
                            <button
                                key={range}
                                type="button"
                                onClick={() => setDays(range)}
                                aria-pressed={days === range}
                                className={cn(
                                    'min-h-9 min-w-11 rounded-[4px] px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                                    days === range ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                                )}
                            >
                                {range}d
                            </button>
                        ))}
                    </div>
                }
            />

            <section aria-label="Today" aria-labelledby="today-heading">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <h2 id="today-heading" className="text-[13px] font-semibold tracking-tight text-foreground">
                        Today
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
                                    : '—'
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
                            label="AI tool calls"
                            icon={<Sparkles className="h-3.5 w-3.5" aria-hidden />}
                            value={formatNumber(data.today.aiToolCalls)}
                            tone={data.today.aiToolFailures > 0 ? 'warn' : 'default'}
                            hint={
                                data.today.aiToolFailures > 0
                                    ? `${formatNumber(data.today.aiToolFailures)} failed or denied`
                                    : 'None failed or denied'
                            }
                        />
                    </div>
                )}
            </section>

            {data ? (
                <>
                    <div className="grid gap-3 lg:grid-cols-[1.65fr_1fr]">
                        <section className="panel p-4 sm:p-5" aria-labelledby="signups-heading">
                            <div className="flex items-baseline justify-between gap-3">
                                <div>
                                    <p className="eyebrow text-muted-foreground">New accounts</p>
                                    <h2 id="signups-heading" className="mt-1 text-[13px] font-medium text-foreground">
                                        <span className="font-mono tabular-nums">{formatNumber(data.signups.series.reduce((sum, point) => sum + point.count, 0))}</span> in the
                                        last {data.range.days} days
                                    </h2>
                                </div>
                                <span className="mono text-xs text-muted-foreground">{data.range.days}d</span>
                            </div>
                            <SignupBars series={data.signups.series} />
                        </section>

                        <section className="panel p-4 sm:p-5" aria-labelledby="methods-heading">
                            <p className="eyebrow text-muted-foreground">Registered by</p>
                            <h2 id="methods-heading" className="mt-1 text-[13px] font-medium text-foreground">
                                Sign-in method
                            </h2>
                            <div className="mt-4 space-y-3">
                                <Meter label="Email & password" value={data.signups.registeredByMethod.email} total={signupTotal} tone="primary" />
                                <Meter label="Google" value={data.signups.registeredByMethod.google} total={signupTotal} tone="success" />
                            </div>

                            <p className="eyebrow mt-5 text-muted-foreground">Devices by platform</p>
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

                    <section aria-label="Deployment totals" className="aw-band" data-cols="3">
                        <BandCell label="Accounts" value={formatNumber(data.users.total)} hint={`${formatNumber(data.users.verified)} verified · ${formatNumber(data.users.suspended)} suspended`} />
                        <BandCell label="Active" value={formatNumber(data.users.dau)} hint={`Weekly ${formatNumber(data.users.wau)} · monthly ${formatNumber(data.users.mau)}`} />
                        <BandCell label="Storage" value={formatBytes(data.storage.totalBytes)} hint={`${formatNumber(data.storage.attachmentCount)} attachments`} />
                    </section>

                    <section className="panel p-4 sm:p-5" aria-labelledby="activity-heading">
                        <div className="flex items-center justify-between gap-3">
                            <h2 id="activity-heading" className="text-[13px] font-medium text-foreground">
                                Recent admin activity
                            </h2>
                            <Link
                                to="/admin/audit-log"
                                className="inline-flex min-h-11 items-center gap-1 text-xs text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                            >
                                Open audit log
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                            </Link>
                        </div>
                        {data.recentActivity.length === 0 ? (
                            <div className="mt-3">
                                <EmptyState
                                    title="Nothing logged yet"
                                    body="Suspensions, role changes and settings updates appear here as soon as they happen."
                                />
                            </div>
                        ) : (
                            <ul className="mt-2 divide-y divide-border">
                                {data.recentActivity.map((entry) => (
                                    <li key={entry.id} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                                        <span className="flex min-w-0 items-center gap-2">
                                            <span className="mono rounded-[3px] bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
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
                </>
            ) : null}
        </div>
    );
}

/**
 * One word for the state of the deployment, derived from the same figures the
 * band shows. It is a summary, never a decoration: red only when a number is
 * actually red.
 */
function HealthMark({ today }: { today?: { errors: number; queue: { running: boolean; lagSeconds: number | null } } }) {
    if (!today) return null;

    const lagging = today.queue.running && (today.queue.lagSeconds ?? 0) >= 60;
    const failing = today.errors > 0 || lagging;

    return (
        <span className="aw-state" data-tone={failing ? 'bad' : 'ok'}>
            {failing ? 'Needs a look' : today.queue.running ? 'All clear' : 'Queue off'}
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
                <p className="flex h-32 items-center justify-center rounded-[6px] border border-dashed border-border text-xs text-muted-foreground">
                    No accounts were created in this window.
                </p>
            ) : (
                <div className="flex h-32 items-end gap-[3px]" role="img" aria-label={`New accounts per day, highest day ${max}`}>
                    {series.map((point) => (
                        <div key={point.date} className="group relative flex flex-1 flex-col items-center justify-end">
                            <span className="pointer-events-none absolute -top-6 hidden whitespace-nowrap rounded-[3px] bg-popover px-1.5 py-0.5 text-[10px] text-popover-foreground shadow group-hover:block">
                                {point.count} · {point.date.slice(5)}
                            </span>
                            <div
                                className="w-full rounded-[2px] bg-primary/70 transition-colors group-hover:bg-primary"
                                style={{ height: `${Math.max(point.count === 0 ? 2 : 6, (point.count / max) * 100)}%` }}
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
