import { Router } from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { parsePositiveIntId } from '../lib/id';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { zonedDateParts } from '../lib/dates';
import { computeNetWorth, snapshotNetWorth } from '../services/networth';
import {
    getBankCashflow,
    getIncomeExpenseAnalytics,
    getLiabilityCycles,
    getOverviewAnalytics,
} from '../services/dashboard-analytics';

const router = createAsyncRouter();

const safeTimeZone = (zone?: string | null): string => {
    const candidate = (zone ?? '').trim() || 'Asia/Kolkata';
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: candidate });
        return candidate;
    } catch {
        return 'Asia/Kolkata';
    }
};

router.get('/net-worth-history', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const userId = req.user!.id;

        const userRow = await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
        const zone = safeTimeZone(userRow?.timezone);
        const todayParts = zonedDateParts(new Date(), zone);
        const todayKey = `${todayParts.year}-${String(todayParts.month).padStart(2, '0')}-${String(todayParts.day).padStart(2, '0')}`;

        // Aggregate daily deltas inside PostgreSQL so Node never loads every historical split row.
        const [history, liveTotals, netWorthAccounts, dailyDeltas] = await Promise.all([
            prisma.netWorthSnapshot.findMany({
                where: { userId },
                orderBy: { date: 'asc' },
            }),
            computeNetWorth(userId),
            prisma.account.findMany({
                where: { userId, type: { in: ['ASSET', 'LIABILITY'] } },
                select: { id: true, type: true },
            }),
            prisma.$queryRaw<Array<{ day: string; accountId: number; delta: bigint }>>`
                SELECT
                    TO_CHAR((t."date" AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, 'YYYY-MM-DD') AS day,
                    ts."accountId" AS "accountId",
                    SUM(ts."amount")::bigint AS delta
                FROM "TransactionSplit" ts
                INNER JOIN "Transaction" t ON t."id" = ts."transactionId"
                INNER JOIN "Account" a ON a."id" = ts."accountId"
                WHERE t."userId" = ${userId}
                  AND a."userId" = ${userId}
                  AND a."type" IN ('ASSET', 'LIABILITY')
                  AND t."status" = 'COMPLETED'
                  AND t."deletedAt" IS NULL
                GROUP BY 1, 2
                ORDER BY 1 ASC
            `,
        ]);

        // Rebuild daily net worth from aggregated deltas so short ranges / new users have day-by-day history
        // even before nightly snapshots accumulate.
        const splitsByDay = new Map<string, Map<number, number>>();
        for (const row of dailyDeltas) {
            if (!row.day || row.day > todayKey) continue;
            let bucket = splitsByDay.get(row.day);
            if (!bucket) {
                bucket = new Map();
                splitsByDay.set(row.day, bucket);
            }
            bucket.set(row.accountId, (bucket.get(row.accountId) ?? 0) + Number(row.delta));
        }

        const byDay = new Map<string, { date: string; netWorth: number; assets: number; liabilities: number; at: number }>();
        const runningBalances = new Map<number, number>();
        for (const key of [...splitsByDay.keys()].sort()) {
            const bucket = splitsByDay.get(key)!;
            for (const [accountId, amount] of bucket) {
                runningBalances.set(accountId, (runningBalances.get(accountId) ?? 0) + amount);
            }
            let assets = 0;
            let liabilities = 0;
            for (const account of netWorthAccounts) {
                const value = runningBalances.get(account.id) ?? 0;
                if (account.type === 'ASSET') assets += value;
                else if (account.type === 'LIABILITY') liabilities += -value;
            }
            assets = Math.round(assets);
            liabilities = Math.round(liabilities);
            byDay.set(key, {
                date: key,
                netWorth: Math.round(assets - liabilities),
                assets,
                liabilities,
                at: -1,
            });
        }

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

        byDay.set(todayKey, {
            date: todayKey,
            netWorth: liveTotals.netWorth,
            assets: liveTotals.assets,
            liabilities: liveTotals.liabilities,
            at: Date.now(),
        });

        const sorted = [...byDay.values()]
            .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
            .map(({ at: _at, ...point }) => point);
        res.json(sorted);
    } catch (error) {
        console.error('Error fetching net worth history:', error);
        res.status(500).json({ error: 'Failed to fetch net worth history' });
    }
});

router.post('/net-worth-history/snapshot', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const snapshot = await snapshotNetWorth(req.user!.id);
        res.status(201).json(snapshot);
    } catch (error) {
        console.error('Error creating net worth snapshot:', error);
        res.status(500).json({ error: 'Failed to snapshot net worth' });
    }
});

router.get('/balance-history/:accountId', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const accountId = parsePositiveIntId(req.params.accountId);
        if (accountId === null) {
            return res.status(400).json({ error: 'Invalid account id' });
        }
        const period = req.query.period === 'month' ? 'month' : 'day';
        const userId = req.user!.id;

        const [account, userRow] = await Promise.all([
            prisma.account.findFirst({
                where: { id: accountId, userId },
                select: { id: true },
            }),
            prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }),
        ]);

        if (!account) {
            return res.status(404).json({ error: 'Account not found' });
        }

        const zone = safeTimeZone(userRow?.timezone);
        const formatPattern = period === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD';
        const buckets = await prisma.$queryRaw<{ bucket: string; balance: bigint }[]>`
            SELECT period_key AS "bucket",
                   SUM(delta) OVER (ORDER BY period_key ASC)::bigint AS "balance"
            FROM (
                SELECT to_char((t."date" AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, ${formatPattern}) AS period_key,
                       COALESCE(SUM(s."amount"), 0)::bigint AS delta
                FROM "TransactionSplit" s
                JOIN "Transaction" t ON t."id" = s."transactionId"
                WHERE s."accountId" = ${accountId}
                  AND t."userId" = ${userId}
                  AND t."status" = 'COMPLETED'
                  AND t."deletedAt" IS NULL
                GROUP BY period_key
            ) grouped
            ORDER BY period_key ASC
        `;

        res.json(buckets.map((row: { bucket: string; balance: bigint }) => ({ date: row.bucket, balance: row.balance.toString(), balancePaise: row.balance.toString() })));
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
