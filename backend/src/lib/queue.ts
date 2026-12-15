import { PgBoss, type SendOptions } from 'pg-boss';
import { logger } from './logger';

export const QUEUES = {
    networth: 'networth-snapshot',
    prices: 'prices-refresh',
    recurring: 'recurring-runs',
    budget: 'budget-checks',
    automation: 'automation-sweep',
    email: 'email-delivery',
    maintenance: 'data-retention',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export const RETRY_LIMIT = 3;

const envPositiveInt = (name: string, fallback: number, min = 1): number => {
    const parsed = Number.parseInt(process.env[name] ?? '', 10);
    return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
};

/**
 * Low-storage queue defaults so high-frequency cron sweeps (1m automations, 5m recurring)
 * purge completed job rows quickly instead of letting the `pgboss` schema bloat.
 */
export function queuePolicyFor(name: QueueName) {
    const deleteAfterSeconds = envPositiveInt(
        'PGBOSS_DELETE_AFTER_SECONDS',
        name === QUEUES.email ? 86_400 : 1800,
        60
    );
    const retentionSeconds = envPositiveInt('PGBOSS_RETENTION_SECONDS', 259_200, 300);

    return {
        retryLimit: RETRY_LIMIT,
        retryDelay: 30,
        retryBackoff: true,
        expireInSeconds: 15 * 60,
        deleteAfterSeconds,
        retentionSeconds,
    };
}

let boss: PgBoss | null = null;

export async function startQueue(): Promise<PgBoss> {
    if (boss) return boss;

    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
        throw new Error('DATABASE_URL is required to start the job queue');
    }

    const poolMax = envPositiveInt('PGBOSS_POOL_MAX', 2);
    const superviseIntervalSeconds = envPositiveInt('PGBOSS_SUPERVISE_INTERVAL_SECONDS', 300, 30);
    const maintenanceIntervalSeconds = envPositiveInt('PGBOSS_MAINTENANCE_INTERVAL_SECONDS', 3600, 60);

    const instance = new PgBoss({
        connectionString,
        schema: 'pgboss',
        max: poolMax,
        superviseIntervalSeconds,
        maintenanceIntervalSeconds,
        warningRetentionDays: 1,
    });

    instance.on('error', (error) => {
        logger.error({ err: error }, 'pg-boss error');
    });

    await instance.start();

    for (const name of Object.values(QUEUES)) {
        const policy = queuePolicyFor(name);
        await instance.createQueue(name, policy);
        await instance.updateQueue(name, policy).catch(() => undefined);
    }

    boss = instance;
    logger.info('job queue started');
    return instance;
}

export function isQueueStarted(): boolean {
    return boss !== null;
}

export function getQueue(): PgBoss {
    if (!boss) {
        throw new Error('Job queue has not been started');
    }
    return boss;
}

export async function enqueue(name: QueueName, data: object = {}, options?: SendOptions): Promise<string | null> {
    if (!boss) {
        logger.warn({ queue: name }, 'job dropped: queue not started');
        return null;
    }
    try {
        return await boss.send(name, data, options);
    } catch (error) {
        logger.error({ err: error, queue: name }, 'failed to enqueue job');
        return null;
    }
}

export async function stopQueue(): Promise<void> {
    if (!boss) return;
    const instance = boss;
    boss = null;
    await instance.stop({ graceful: true });
    logger.info('job queue stopped');
}

export interface QueueHealth {
    running: boolean;
    queued: number;
    active: number;
    failed: number;
    /** How long the oldest ready job has been waiting, in seconds. Null when the queue is off. */
    lagSeconds: number | null;
}

export interface QueueChannelDetail {
    name: QueueName;
    queued: number;
    active: number;
    failed: number;
    total: number;
    lagSeconds: number | null;
}

/**
 * Snapshot of the job queues for the admin overview. Read-only, and it never
 * throws: a console that cannot read the queue should say "unknown", not 500.
 */
export async function queueHealth(): Promise<QueueHealth> {
    if (!boss) return { running: false, queued: 0, active: 0, failed: 0, lagSeconds: null };

    try {
        const snapshots = await Promise.all(Object.values(QUEUES).map((name) => boss!.getQueueStats(name)));
        let queued = 0;
        let active = 0;
        let failed = 0;
        let lagSeconds: number | null = null;

        for (const stats of snapshots.flat()) {
            queued += stats.queuedCount;
            active += stats.activeCount;
            failed += stats.failedCount;
            if (stats.readyOldestSeconds !== null) {
                lagSeconds = Math.max(lagSeconds ?? 0, stats.readyOldestSeconds);
            }
        }

        return { running: true, queued, active, failed, lagSeconds };
    } catch (error) {
        logger.warn({ err: error }, 'failed to read queue health');
        return { running: true, queued: 0, active: 0, failed: 0, lagSeconds: null };
    }
}

export async function queueDetails(): Promise<{ running: boolean; queues: QueueChannelDetail[] }> {
    const names = Object.values(QUEUES);
    if (!boss) {
        return {
            running: false,
            queues: names.map((name) => ({ name, queued: 0, active: 0, failed: 0, total: 0, lagSeconds: null })),
        };
    }

    try {
        const results = await Promise.all(
            names.map(async (name): Promise<QueueChannelDetail> => {
                const stats = await boss!.getQueueStats(name);
                const list = Array.isArray(stats) ? stats : [stats];
                let queued = 0;
                let active = 0;
                let failed = 0;
                let total = 0;
                let lagSeconds: number | null = null;
                for (const item of list) {
                    if (!item) continue;
                    queued += item.queuedCount ?? 0;
                    active += item.activeCount ?? 0;
                    failed += item.failedCount ?? 0;
                    total += item.totalCount ?? 0;
                    if (item.readyOldestSeconds !== null && item.readyOldestSeconds !== undefined) {
                        lagSeconds = Math.max(lagSeconds ?? 0, item.readyOldestSeconds);
                    }
                }
                return { name, queued, active, failed, total, lagSeconds };
            })
        );
        return { running: true, queues: results };
    } catch (error) {
        logger.warn({ err: error }, 'failed to read per-queue details');
        return {
            running: true,
            queues: names.map((name) => ({ name, queued: 0, active: 0, failed: 0, total: 0, lagSeconds: null })),
        };
    }
}
