import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { parsePositiveIntId } from '../lib/id';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { investmentAnalytics } from '../services/investments';

const router = createAsyncRouter();

router.get('/analytics', authenticateToken, async (req: AuthRequest, res) => {
    try {
        res.json(await investmentAnalytics(req.user!.id));
    } catch (error) {
        console.error('[investments]', error);
        res.status(500).json({ error: 'Could not build the portfolio analytics.' });
    }
});

const priceSchema = z.object({ price: z.number().positive().max(10_000_000) });

router.post('/:accountId/price', authenticateToken, async (req: AuthRequest, res) => {
    const parsed = priceSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Enter a price greater than zero.' });
    const accountId = parsePositiveIntId(req.params.accountId);
    if (accountId === null) return res.status(400).json({ error: 'Invalid account id' });
    const account = await prisma.account.findFirst({ where: { id: accountId, userId: req.user!.id }, select: { id: true } });
    if (!account) return res.status(404).json({ error: 'Holding not found.' });
    const updated = await prisma.account.update({
        where: { id: accountId },
        data: { lastMarketPrice: parsed.data.price, lastMarketUpdate: new Date() },
        select: { id: true, name: true, lastMarketPrice: true, lastMarketUpdate: true },
    });
    res.json(updated);
});

export default router;
