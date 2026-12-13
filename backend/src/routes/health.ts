import { Router } from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { prisma } from '../lib/prisma';
import { isQueueStarted } from '../lib/queue';
import { isWorkerRunning, queueDepth } from '../jobs';

const router = createAsyncRouter();

/**
 * Liveness: the process is up. No dependency checks, so it stays green in split
 * deployments where the worker runs out of process (RUN_WORKER_INLINE=false).
 */
router.get('/live', (_req, res) => {
    res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()), timestamp: new Date().toISOString() });
});

/**
 * Readiness: the database must answer and the job queue must be up. The worker
 * check stays part of the combined `/` probe (in-process deployments) but does
 * not fail readiness in split deployments.
 */
router.get('/ready', async (_req, res) => {
    let db: 'up' | 'down' = 'down';
    try {
        await prisma.$queryRaw`SELECT 1`;
        db = 'up';
    } catch {
        db = 'down';
    }

    const queueStarted = isQueueStarted();
    const ready = db === 'up' && queueStarted;
    res.status(ready ? 200 : 503).json({
        status: ready ? 'ok' : 'degraded',
        db,
        queue: { started: queueStarted },
        timestamp: new Date().toISOString(),
    });
});

/**
 * Full probe: liveness + readiness + worker registration. Strict on purpose for
 * in-process deployments; use /live and /ready for split ones.
 */
router.get('/', async (_req, res) => {
    const startedAt = Date.now();

    let db: 'up' | 'down' = 'down';
    try {
        await prisma.$queryRaw`SELECT 1`;
        db = 'up';
    } catch {
        db = 'down';
    }

    const queueStarted = isQueueStarted();
    const workers = isWorkerRunning();
    const queues = queueStarted ? await queueDepth() : {};

    const healthy = db === 'up' && queueStarted && workers;
    res.status(healthy ? 200 : 503).json({
        status: healthy ? 'ok' : 'degraded',
        db,
        queue: { started: queueStarted, workers, queues },
        latencyMs: Date.now() - startedAt,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
    });
});

export default router;
