import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { computeNetWorth, computeNetWorthAccounts, computeNetWorthTimeline, snapshotNetWorth } from '../services/networth';
import { enqueue, QUEUES } from '../lib/queue';

const router = createAsyncRouter();

// POST /api/networth/recompute - recompute now, persist today's snapshot, and re-queue.
router.post('/recompute', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const userId = req.user!.id;
        const { totals, snapshot } = (await snapshotNetWorth(userId)) ?? {};

        if (!totals || !snapshot) {
            return res.status(404).json({ error: 'User not found' });
        }

        await enqueue(QUEUES.networth, { userId }, { singletonKey: `networth:${userId}:manual` });

        res.json({
            assets: totals.assets,
            liabilities: totals.liabilities,
            netWorth: totals.netWorth,
            snapshot: {
                date: snapshot.date,
                createdAt: snapshot.createdAt,
            },
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/networth - current totals without writing a snapshot.
router.get('/', authenticateToken, async (req: AuthRequest, res) => {
    try {
        res.json(await computeNetWorth(req.user!.id));
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/networth/breakdown?date=YYYY-MM-DD - totals and every account balance at that date.
router.get('/breakdown', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const raw = typeof req.query.date === 'string' ? req.query.date : '';
        const date = raw ? new Date(`${raw}T23:59:59.999Z`) : undefined;
        if (raw && Number.isNaN(date!.getTime())) {
            return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
        }
        res.json(await computeNetWorthAccounts(req.user!.id, date));
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/networth/timeline?months=12 - month-end net worth rebuilt from the ledger.
router.get('/timeline', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = Number(req.query.months ?? 12);
        if (!Number.isFinite(parsed) || parsed < 1 || parsed > 24) {
            return res.status(400).json({ error: 'months must be between 1 and 24' });
        }
        res.json(await computeNetWorthTimeline(req.user!.id, parsed));
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

export default router;
