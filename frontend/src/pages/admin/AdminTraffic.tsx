import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { RefreshCw } from 'lucide-react';
import { adminApi, errorMessage } from '@/lib/adminApi';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, StatTile, formatDuration, formatNumber } from './ui';
import { cn } from '@/lib/utils';

const WINDOWS = [
    { hours: 1, label: '1 hour' },
    { hours: 24, label: '24 hours' },
    { hours: 168, label: '7 days' },
] as const;

export function AdminTraffic() {
    const queryClient = useQueryClient();
    const [hours, setHours] = useState<(typeof WINDOWS)[number]['hours']>(24);
    const [flushing, setFlushing] = useState(false);
    const traffic = useQuery({ queryKey: ['admin', 'traffic', hours], queryFn: () => adminApi.traffic(hours), refetchInterval: 60_000 });

    const data = traffic.data;

    const flushBuffer = async () => {
        setFlushing(true);
        try {
            const res = await adminApi.flushMetrics();
            toast.success(`Flushed ${formatNumber(res.flushed)} metric buckets`);
            void traffic.refetch();
            void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
        } catch (err) {
            toast.error(errorMessage(err, 'Could not flush traffic buffer'));
        } finally {
            setFlushing(false);
        }
    };

    return (
        <div className="space-y-5">
            <PageHeader
                eyebrow="Overview"
                title="API traffic"
                description="Per-minute rollups collected in memory and flushed once a minute. Route patterns only: no IPs, no user IDs, no path parameters."
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <Button variant="outline" className="h-10 rounded-xl text-xs" disabled={flushing} onClick={flushBuffer}>
                            <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', flushing && 'animate-spin')} aria-hidden />
                            Flush buffer{data?.pendingInMemory ? ` (${formatNumber(data.pendingInMemory)})` : ''}
                        </Button>
                        <div className="inline-flex rounded-xl border border-border/80 bg-card p-1" role="group" aria-label="Time window">
                            {WINDOWS.map((option) => (
                                <button
                                    key={option.hours}
                                    type="button"
                                    onClick={() => setHours(option.hours)}
                                    aria-pressed={hours === option.hours}
                                    className={cn(
                                        'min-h-8 rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                        hours === option.hours ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                                    )}
                                >
                                    {option.label}
                                </button>
                            ))}
                        </div>
                    </div>
                }
            />

            {traffic.isError ? <ErrorState message="Could not load traffic metrics." onRetry={() => traffic.refetch()} /> : null}

            {!data ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {Array.from({ length: 4 }).map((_, index) => (
                        <div key={index} className="panel h-[92px] animate-pulse bg-muted/30" />
                    ))}
                </div>
            ) : (
                <>
                    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Traffic totals">
                        <StatTile label="Requests" value={formatNumber(data.totals.requests)} hint={WINDOWS.find((option) => option.hours === hours)?.label} />
                        <StatTile
                            label="Error rate"
                            value={`${data.totals.errorRate}%`}
                            tone={data.totals.errorRate > 1 ? 'warn' : 'good'}
                            hint={`${formatNumber(data.totals.errors)} server errors (5xx)`}
                        />
                        <StatTile label="p95 latency" value={formatDuration(data.totals.p95)} hint={`p50 ${formatDuration(data.totals.p50)}`} />
                        <StatTile label="p99 latency" value={formatDuration(data.totals.p99)} hint="slowest 1% of requests" />
                    </section>

                    <section className="panel p-5" aria-labelledby="volume-heading">
                        <h2 id="volume-heading" className="text-sm font-medium text-foreground">Requests over time</h2>
                        {data.byMinute.length === 0 ? (
                            <p className="mt-3 text-sm text-muted-foreground">No traffic recorded in this window yet. Rollups land within a minute of the first request.</p>
                        ) : (
                            <VolumeChart points={data.byMinute} />
                        )}
                    </section>

                    <section className="panel overflow-hidden" aria-labelledby="routes-heading">
                        <h2 id="routes-heading" className="px-4 pt-4 text-sm font-medium text-foreground">Busiest routes</h2>
                        {data.byRoute.length === 0 ? (
                            <div className="p-4">
                                <EmptyState title="Nothing to rank" body="Once the API serves requests, the slowest and busiest routes appear here." />
                            </div>
                        ) : (
                            <table className="mt-2 w-full border-collapse text-sm">
                                <thead>
                                    <tr className="border-y border-border/60 text-left">
                                        <th scope="col" className="eyebrow px-4 py-2 font-normal text-muted-foreground">Route</th>
                                        <th scope="col" className="eyebrow whitespace-nowrap px-4 py-2 text-right font-normal text-muted-foreground">Requests</th>
                                        <th scope="col" className="eyebrow whitespace-nowrap px-4 py-2 text-right font-normal text-muted-foreground">5xx</th>
                                        <th scope="col" className="eyebrow whitespace-nowrap px-4 py-2 text-right font-normal text-muted-foreground">p95</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.byRoute.map((route) => (
                                        <tr key={route.route} className="border-b border-border/40 last:border-0">
                                            <td className="mono break-all px-4 py-2.5 text-xs text-foreground">{route.route}</td>
                                            <td className="mono px-4 py-2.5 text-right tabular-nums text-muted-foreground">{formatNumber(route.requests)}</td>
                                            <td className={cn('mono px-4 py-2.5 text-right tabular-nums', route.errors > 0 ? 'text-destructive' : 'text-muted-foreground')}>
                                                {formatNumber(route.errors)}
                                            </td>
                                            <td className="mono whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-muted-foreground">{formatDuration(route.p95)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </section>

                    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                        {data.byStatusClass.map((row) => (
                            <span key={row.statusClass} className="whitespace-nowrap rounded-full border border-border/60 px-2.5 py-1">
                                <span className="mono text-foreground">{row.statusClass}</span> · {formatNumber(row.requests)}
                            </span>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}

function VolumeChart({ points }: { points: Array<{ bucketStart: string; requests: number; errors: number }> }) {
    const max = Math.max(1, ...points.map((point) => point.requests));
    return (
        <div className="mt-4">
            <div className="flex h-36 items-end gap-[2px]" role="img" aria-label="Requests per minute">
                {points.map((point) => {
                    const height = Math.max(2, (point.requests / max) * 100);
                    return (
                        <div
                            key={point.bucketStart}
                            className="group relative flex-1"
                            style={{ height: '100%' }}
                            title={`${new Date(point.bucketStart).toLocaleTimeString()} · ${point.requests} requests`}
                        >
                            <div
                                className={cn('absolute bottom-0 w-full rounded-sm transition-colors', point.errors > 0 ? 'bg-destructive/70' : 'bg-primary/60 group-hover:bg-primary')}
                                style={{ height: `${height}%` }}
                            />
                        </div>
                    );
                })}
            </div>
            <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
                <span className="mono">{new Date(points[0].bucketStart).toLocaleString()}</span>
                <span className="mono">{new Date(points[points.length - 1].bucketStart).toLocaleString()}</span>
            </div>
        </div>
    );
}
