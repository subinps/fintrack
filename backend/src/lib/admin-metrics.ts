import type { Request, Response, NextFunction } from 'express';
import { prisma } from './prisma';
import { logger } from './logger';

/**
 * In-memory request metrics for the admin dashboard.
 *
 * Every request only touches a Map - no database write on the hot path. Once a
 * minute the buckets are flushed as rollup rows keyed by (minute, route pattern,
 * status class). Only aggregate data survives: no IPs, no path parameters, no
 * user ids, so the table cannot be used to reconstruct who did what.
 */

/** Upper bounds in milliseconds; the final bucket is "slower than the last". */
export const LATENCY_BUCKETS_MS = [5, 10, 25, 50, 100, 200, 500, 1000, 2000, 5000] as const;

interface Bucket {
    count: number;
    errorCount: number;
    totalMs: number;
    maxMs: number;
    histogram: number[];
}

const pending = new Map<string, Bucket>();
const MINUTE_MS = 60_000;

const bucketKey = (minuteStart: number, route: string, statusClass: string) => `${minuteStart}|${route}|${statusClass}`;

export function statusClassOf(statusCode: number): string {
    if (statusCode >= 500) return '5xx';
    if (statusCode >= 400) return '4xx';
    if (statusCode >= 300) return '3xx';
    if (statusCode >= 200) return '2xx';
    return '1xx';
}

/**
 * Express route pattern for a request, e.g. `/api/transactions/:id`. Falling
 * back to the raw path would put unbounded cardinality (and user ids) into the
 * rollup table, so unknown routes collapse into `unmatched`.
 */
export function routePatternOf(req: Request): string {
    const route = (req as Request & { route?: { path?: string } }).route;
    if (route?.path) {
        const base = req.baseUrl ?? '';
        const joined = `${base}${route.path}` || req.path;
        return joined.replace(/\/+$/, '') || '/';
    }
    return 'unmatched';
}

export function recordRequest(route: string, statusCode: number, durationMs: number, at: Date = new Date()): void {
    const minuteStart = Math.floor(at.getTime() / MINUTE_MS) * MINUTE_MS;
    const key = bucketKey(minuteStart, route, statusClassOf(statusCode));
    let bucket = pending.get(key);
    if (!bucket) {
        bucket = { count: 0, errorCount: 0, totalMs: 0, maxMs: 0, histogram: new Array(LATENCY_BUCKETS_MS.length + 1).fill(0) };
        pending.set(key, bucket);
    }
    bucket.count += 1;
    if (statusCode >= 500) bucket.errorCount += 1;
    const ms = Math.max(0, Math.round(durationMs));
    bucket.totalMs += ms;
    if (ms > bucket.maxMs) bucket.maxMs = ms;
    const index = LATENCY_BUCKETS_MS.findIndex((limit) => ms <= limit);
    bucket.histogram[index === -1 ? LATENCY_BUCKETS_MS.length : index] += 1;
}

/** Express middleware placed before the routes; called once the response is done. */
export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
        const durationMs = Number(process.hrtime.bigint() - started) / 1_000_000;
        try {
            recordRequest(routePatternOf(req), res.statusCode, durationMs);
        } catch (error) {
            logger.warn({ err: error }, 'request metric record failed');
        }
    });
    next();
}

function mergeHistogram(a: number[] | null | undefined, b: number[]): number[] {
    const length = Math.max(a?.length ?? 0, b.length);
    const out = new Array(length).fill(0);
    for (let i = 0; i < length; i += 1) out[i] = (a?.[i] ?? 0) + (b[i] ?? 0);
    return out;
}

/** Persist every pending bucket. Safe to call when nothing is pending. */
export async function flushMetrics(): Promise<number> {
    if (pending.size === 0) return 0;
    const entries = [...pending.entries()];
    pending.clear();
    let written = 0;
    for (const [key, bucket] of entries) {
        const [minuteStart, route, statusClass] = key.split('|');
        const bucketStart = new Date(Number(minuteStart));
        try {
            const existing = await prisma.requestMetricMinute.findUnique({
                where: { bucketStart_route_statusClass: { bucketStart, route, statusClass } },
                select: { id: true, histogram: true },
            });
            if (existing) {
                const histogram = mergeHistogram(existing.histogram as number[] | null, bucket.histogram);
                await prisma.requestMetricMinute.update({
                    where: { id: existing.id },
                    data: {
                        count: { increment: bucket.count },
                        errorCount: { increment: bucket.errorCount },
                        totalMs: { increment: bucket.totalMs },
                        maxMs: Math.max(bucket.maxMs, 0),
                        histogram,
                    },
                });
            } else {
                await prisma.requestMetricMinute.create({
                    data: {
                        bucketStart,
                        route,
                        statusClass,
                        count: bucket.count,
                        errorCount: bucket.errorCount,
                        totalMs: bucket.totalMs,
                        maxMs: bucket.maxMs,
                        histogram: bucket.histogram,
                    },
                });
            }
            written += 1;
        } catch (error) {
            logger.warn({ err: error, route, statusClass }, 'request metric flush failed');
        }
    }
    return written;
}

export function pendingMetricCount(): number {
    return pending.size;
}

/** Test hook: drop unflushed buckets. */
export function resetPendingMetrics(): void {
    pending.clear();
}

export function percentileFromHistogram(histogram: number[] | null | undefined, percentile: number): number | null {
    if (!histogram || histogram.length === 0) return null;
    const total = histogram.reduce((sum, value) => sum + value, 0);
    if (total === 0) return null;
    const target = Math.ceil((percentile / 100) * total);
    let seen = 0;
    for (let i = 0; i < histogram.length; i += 1) {
        seen += histogram[i];
        if (seen >= target) {
            return i < LATENCY_BUCKETS_MS.length ? LATENCY_BUCKETS_MS[i] : LATENCY_BUCKETS_MS[LATENCY_BUCKETS_MS.length - 1];
        }
    }
    return LATENCY_BUCKETS_MS[LATENCY_BUCKETS_MS.length - 1];
}

function sumHistograms(histograms: Array<number[] | null>): number[] {
    const out = new Array(LATENCY_BUCKETS_MS.length + 1).fill(0);
    for (const histogram of histograms) {
        if (!histogram) continue;
        for (let i = 0; i < out.length; i += 1) out[i] += histogram[i] ?? 0;
    }
    return out;
}

export interface TrafficSummary {
    from: string;
    to: string;
    totals: { requests: number; errors: number; errorRate: number; p50: number | null; p95: number | null; p99: number | null };
    byMinute: Array<{ bucketStart: string; requests: number; errors: number }>;
    byStatusClass: Array<{ statusClass: string; requests: number }>;
    byRoute: Array<{ route: string; requests: number; errors: number; p95: number | null }>;
}

export async function getTrafficSummary(from: Date, to: Date, routeLimit = 25): Promise<TrafficSummary> {
    const rows = await prisma.requestMetricMinute.findMany({
        where: { bucketStart: { gte: from, lte: to } },
        select: { bucketStart: true, route: true, statusClass: true, count: true, errorCount: true, histogram: true },
        orderBy: { bucketStart: 'asc' },
    });

    const byMinute = new Map<number, { requests: number; errors: number }>();
    const byStatus = new Map<string, number>();
    const byRoute = new Map<string, { requests: number; errors: number; histograms: Array<number[] | null> }>();
    const allHistograms: Array<number[] | null> = [];
    let requests = 0;
    let errors = 0;

    for (const row of rows) {
        const histogram = (row.histogram as number[] | null) ?? null;
        requests += row.count;
        errors += row.errorCount;
        allHistograms.push(histogram);
        const minuteKey = row.bucketStart.getTime();
        const minute = byMinute.get(minuteKey) ?? { requests: 0, errors: 0 };
        minute.requests += row.count;
        minute.errors += row.errorCount;
        byMinute.set(minuteKey, minute);
        byStatus.set(row.statusClass, (byStatus.get(row.statusClass) ?? 0) + row.count);
        const route = byRoute.get(row.route) ?? { requests: 0, errors: 0, histograms: [] };
        route.requests += row.count;
        route.errors += row.errorCount;
        route.histograms.push(histogram);
        byRoute.set(row.route, route);
    }

    const merged = sumHistograms(allHistograms);
    return {
        from: from.toISOString(),
        to: to.toISOString(),
        totals: {
            requests,
            errors,
            errorRate: requests === 0 ? 0 : Number(((errors / requests) * 100).toFixed(2)),
            p50: percentileFromHistogram(merged, 50),
            p95: percentileFromHistogram(merged, 95),
            p99: percentileFromHistogram(merged, 99),
        },
        byMinute: [...byMinute.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([minute, value]) => ({ bucketStart: new Date(minute).toISOString(), ...value })),
        byStatusClass: [...byStatus.entries()]
            .map(([statusClass, count]) => ({ statusClass, requests: count }))
            .sort((a, b) => a.statusClass.localeCompare(b.statusClass)),
        byRoute: [...byRoute.entries()]
            .map(([route, value]) => ({
                route,
                requests: value.requests,
                errors: value.errors,
                p95: percentileFromHistogram(sumHistograms(value.histograms), 95),
            }))
            .sort((a, b) => b.requests - a.requests)
            .slice(0, routeLimit),
    };
}

export async function pruneMetrics(retentionDays: number, now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
    const result = await prisma.requestMetricMinute.deleteMany({ where: { bucketStart: { lt: cutoff } } });
    return result.count;
}
