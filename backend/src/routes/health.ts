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
    res.json({ status: 'ok' });
});

/**
 * Operational detail (queue depths, worker state, latency) is reconnaissance
 * for attackers, so public probes answer up/down only (L4). Detail requires
 * the HEALTH_DETAIL_SECRET header or an admin access token.
 */
function healthDetailAllowed(req: { headers: Record<string, unknown> }): boolean {
    const secret = process.env.HEALTH_DETAIL_SECRET;
    const presented = req.headers['x-health-secret'];
    if (secret && typeof presented === 'string' && presented.length === secret.length) {
        let diff = 0;
        for (let i = 0; i < secret.length; i += 1) diff |= secret.charCodeAt(i) ^ presented.charCodeAt(i);
        if (diff === 0) return true;
    }
    return false;
}

async function healthDetailAllowedFor(req: { headers: Record<string, unknown> }): Promise<boolean> {
    if (healthDetailAllowed(req)) return true;
    const auth = req.headers.authorization;
    if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return false;
    try {
        const { default: jwt } = await import('jsonwebtoken');
        const decoded = jwt.verify(auth.slice(7), process.env.JWT_SECRET!, { algorithms: ['HS256'] }) as {
            id?: string;
            type?: string;
            tv?: number;
        };
        if (decoded.type !== 'access' || !decoded.id) return false;
        const user = await prisma.user.findUnique({ where: { id: decoded.id }, select: { role: true, status: true, tokenVersion: true } });
        if (!user || user.role !== 'ADMIN' || user.status !== 'ACTIVE') return false;
        if (typeof decoded.tv === 'number' && decoded.tv !== user.tokenVersion) return false;
        return true;
    } catch {
        return false;
    }
}

/**
 * Readiness: the database must answer and the job queue must be up. The worker
 * check stays part of the combined `/` probe (in-process deployments) but does
 * not fail readiness in split deployments.
 */
router.get('/ready', async (req, res) => {
    let db: 'up' | 'down' = 'down';
    try {
        await prisma.$queryRaw`SELECT 1`;
        db = 'up';
    } catch {
        db = 'down';
    }

    const queueStarted = isQueueStarted();
    const ready = db === 'up' && queueStarted;
    if (!(await healthDetailAllowedFor(req))) {
        return res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'degraded' });
    }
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
router.get('/', async (req, res) => {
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
    if (!(await healthDetailAllowedFor(req))) {
        return res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded' });
    }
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
