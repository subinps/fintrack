import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { adminApi } from '@/lib/adminApi';
import { ErrorState, PageHeader, StatTile, EmptyState, formatNumber, formatBytes, formatRelative } from './ui';
import { cn } from '@/lib/utils';

const RANGES = [7, 30, 90] as const;

export function AdminDashboard() {
    const [days, setDays] = useState<(typeof RANGES)[number]>(30);
    const stats = useQuery({ queryKey: ['admin', 'dashboard', days], queryFn: () => adminApi.dashboard(days) });

    if (stats.isError) return <ErrorState message="The dashboard could not be loaded." onRetry={() => stats.refetch()} />;

    const data = stats.data;
    const signupTotal = (data?.signups.registeredByMethod.email ?? 0) + (data?.signups.registeredByMethod.google ?? 0);

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Overview"
                title="Service health at a glance"
                description="Who is on the deployment, how they sign in, and what changed recently. Numbers are live from the database."
                actions={
                    <div className="inline-flex rounded-md border border-border p-0.5" role="group" aria-label="Date range">
                        {RANGES.map((range) => (
                            <button
                                key={range}
                                type="button"
                                onClick={() => setDays(range)}
                                aria-pressed={days === range}
                                className={cn(
                                    'min-h-11 rounded px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                                    days === range ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                                )}
                            >
                                {range}d
                            </button>
                        ))}
                    </div>
                }
            />

            {!data ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {Array.from({ length: 6 }).map((_, index) => (
                        <div key={index} className="panel h-[92px] animate-pulse bg-muted/30" />
                    ))}
                </div>
            ) : (
                <>
                    <section aria-label="User counts" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        <StatTile
                            label="Total users"
                            value={formatNumber(data.users.total)}
                            hint={`${formatNumber(data.users.verified)} verified · ${formatNumber(data.users.suspended)} suspended`}
                        />
                        <StatTile label="Daily active" value={formatNumber(data.users.dau)} hint={`Weekly ${formatNumber(data.users.wau)} · monthly ${formatNumber(data.users.mau)}`} />
                        <StatTile label="Storage used" value={formatBytes(data.storage.totalBytes)} hint={`${formatNumber(data.storage.attachmentCount)} attachments`} />
                    </section>

                    <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
                        <section className="panel p-5" aria-labelledby="signups-heading">
                            <div className="flex items-baseline justify-between gap-3">
                                <div>
                                    <p className="eyebrow text-muted-foreground">Signups</p>
                                    <h2 id="signups-heading" className="mt-1 text-sm font-medium text-foreground">
                                        {formatNumber(data.signups.series.reduce((sum, point) => sum + point.count, 0))} new accounts in {data.range.days} days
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

                            <p className="eyebrow mt-6 text-muted-foreground">Devices by platform</p>
                            <ul className="mt-2 space-y-2">
                                {data.platforms.length === 0 ? (
                                    <li className="text-xs text-muted-foreground">No push devices registered yet.</li>
                                ) : (
                                    data.platforms.map((row) => (
                                        <li key={row.platform} className="flex items-center justify-between text-sm">
                                            <span className="capitalize text-muted-foreground">{row.platform}</span>
                                            <span className="mono tabular-nums text-foreground">{formatNumber(row.devices)}</span>
                                        </li>
                                    ))
                                )}
                            </ul>
                        </section>
                    </div>

                    <section className="panel p-5" aria-labelledby="activity-heading">
                        <div className="flex items-center justify-between gap-3">
                            <h2 id="activity-heading" className="text-sm font-medium text-foreground">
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
                            <ul className="mt-3 divide-y divide-border/60">
                                {data.recentActivity.map((entry) => (
                                    <li key={entry.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                                        <span className="flex min-w-0 items-center gap-2">
                                            <span className="mono rounded bg-muted/50 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                                                {entry.action}
                                            </span>
                                            <span className="truncate text-muted-foreground">{entry.actorEmail}</span>
                                        </span>
                                        <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(entry.createdAt)}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                </>
            )}
        </div>
    );
}

function SignupBars({ series }: { series: Array<{ date: string; count: number }> }) {
    const max = Math.max(1, ...series.map((point) => point.count));
    const labelled = series.filter((_, index) => index % Math.ceil(series.length / 6) === 0);
    return (
        <div className="mt-5">
            <div className="flex h-32 items-end gap-[3px]" role="img" aria-label={`Signups per day, highest day ${max}`}>
                {series.map((point) => (
                    <div key={point.date} className="group relative flex flex-1 flex-col items-center justify-end">
                        <span className="pointer-events-none absolute -top-6 hidden whitespace-nowrap rounded bg-popover px-1.5 py-0.5 text-[10px] text-popover-foreground shadow group-hover:block">
                            {point.count} · {point.date.slice(5)}
                        </span>
                        <div
                            className="w-full rounded-sm bg-primary/70 transition-colors group-hover:bg-primary"
                            style={{ height: `${Math.max(point.count === 0 ? 2 : 6, (point.count / max) * 100)}%` }}
                        />
                    </div>
                ))}
            </div>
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
            <div className="flex items-baseline justify-between text-sm">
                <span className="text-muted-foreground">{label}</span>
                <span className="mono tabular-nums text-foreground">
                    {formatNumber(value)} <span className="text-xs text-muted-foreground">({percent}%)</span>
                </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted/60">
                <div className={cn('h-full rounded-full', tone === 'primary' ? 'bg-primary' : 'bg-success')} style={{ width: `${percent}%` }} />
            </div>
        </div>
    );
}
