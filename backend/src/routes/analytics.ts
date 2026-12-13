import { Router } from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { zonedDateParts } from '../lib/dates';
import { snapshotNetWorth } from '../services/networth';
import {
    getBankCashflow,
    getIncomeExpenseAnalytics,
    getLiabilityCycles,
    getOverviewAnalytics,
} from '../services/dashboard-analytics';

const router = createAsyncRouter();

router.get('/net-worth-history', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const userId = req.user!.id;

        // Today's snapshot is recomputed and upserted, then the full series is returned.
        await snapshotNetWorth(userId);

        const history = await prisma.netWorthSnapshot.findMany({
            where: { userId },
            orderBy: { date: 'asc' },
        });

        const zone = (await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }))?.timezone ?? 'Asia/Kolkata';

        // Convert Decimal to Number for the JSON response. The snapshot date is a day
        // marker held as the user's local midnight, so send it back as a calendar day:
        // the raw instant reads as the previous day west of UTC and mislabels months.
        // Rows written before the day marker was floored can share a day, so the later
        // row of each day wins and the series stays one point per day.
        const byDay = new Map<string, { date: string; netWorth: number; assets: number; liabilities: number; at: number }>();
        for (const record of history) {
            const { year, month, day } = zonedDateParts(record.date, zone);
            const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const seen = byDay.get(key);
            if (seen && seen.at > record.date.getTime()) continue;
            byDay.set(key, {
                date: key,
                netWorth: Number(record.netWorth),
                assets: Number(record.assets),
                liabilities: Number(record.liabilities),
                at: record.date.getTime(),
            });
        }
        res.json([...byDay.values()].map(({ at: _at, ...point }) => point));
    } catch (error) {
        console.error('Error fetching net worth history:', error);
        res.status(500).json({ error: 'Failed to fetch net worth history' });
    }
});

router.get('/balance-history/:accountId', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const { accountId } = req.params;
        const { period = 'day' } = req.query; // 'day' or 'month'
        const userId = req.user!.id;

        // Verify account ownership
        const account = await prisma.account.findFirst({
            where: { id: parseInt(accountId), userId }
        });

        if (!account) {
            return res.status(404).json({ error: 'Account not found' });
        }

        const zone = (await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }))?.timezone ?? 'Asia/Kolkata';

        // Fetch all splits ordered by date. Only the amount and the date are used,
        // so the join stops at those two columns instead of the whole transaction.
        const splits = await prisma.transactionSplit.findMany({
            where: {
                accountId: parseInt(accountId),
                transaction: { status: 'COMPLETED' }
            },
            select: { amount: true, transaction: { select: { date: true } } },
            orderBy: { transaction: { date: 'asc' } }
        });

        let runningBalance = BigInt(0);
        const history = new Map<string, number>();

        // Calculate running balance and store based on period
        splits.forEach(split => {
            runningBalance += BigInt(split.amount);

            // Bucket by the user's own calendar: a UTC key files an evening transaction
            // under the previous day east of UTC.
            const { year, month, day } = zonedDateParts(new Date(split.transaction.date), zone);

            let key = '';
            if (period === 'month') {
                // YYYY-MM
                key = `${year}-${String(month).padStart(2, '0')}`;
            } else {
                // YYYY-MM-DD
                key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            }

            // Store/Overwrite balance for this key (so we get the closing balance of the period)
            history.set(key, Number(runningBalance));
        });

        // Convert to array
        const result = Array.from(history).map(([date, balance]) => ({ date, balance }));

        // If month view, we might want to ensure we have a point for every month since start?
        // For now, let's return the points where activity happened. 
        // Ideally, we should fill gaps, but let's see how it looks first.

        res.json(result);

    } catch (error) {
        console.error('Error fetching balance history:', error);
        res.status(500).json({ error: 'Failed to fetch balance history' });
    }
});

router.get('/overview', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const months = req.query.months !== undefined ? Number.parseInt(String(req.query.months), 10) : 12;
        res.json(await getOverviewAnalytics(req.user!.id, Number.isFinite(months) ? months : 12));
    } catch (error) {
        console.error('Error fetching overview analytics:', error);
        res.status(500).json({ error: 'Failed to fetch overview analytics' });
    }
});

router.get('/income-expense', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const months = req.query.months !== undefined ? Number.parseInt(String(req.query.months), 10) : 0;
        res.json(await getIncomeExpenseAnalytics(req.user!.id, Number.isFinite(months) ? months : 0));
    } catch (error) {
        console.error('Error fetching income-expense analytics:', error);
        res.status(500).json({ error: 'Failed to fetch income and expense analytics' });
    }
});

router.get('/bank-cashflow', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const months = req.query.months !== undefined ? Number.parseInt(String(req.query.months), 10) : 6;
        res.json(await getBankCashflow(req.user!.id, Number.isFinite(months) ? months : 6));
    } catch (error) {
        console.error('Error fetching bank cashflow analytics:', error);
        res.status(500).json({ error: 'Failed to fetch bank cashflow' });
    }
});

router.get('/liability-cycles', authenticateToken, async (req: AuthRequest, res) => {
    try {
        res.json(await getLiabilityCycles(req.user!.id));
    } catch (error) {
        console.error('Error fetching liability cycles:', error);
        res.status(500).json({ error: 'Failed to fetch liability cycles' });
    }
});

export default router;
