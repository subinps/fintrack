import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { zonedDateParts, zonedMidnight } from '../lib/dates';
import { serializeTransactions } from '../lib/serialize';
import { cashAccounts } from './reporting';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];

const toPaise = (paise: bigint | number): number => Math.round(Number(paise));

const safeZone = (zone?: string | null): string => {
    const candidate = (zone ?? '').trim() || 'Asia/Kolkata';
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: candidate });
        return candidate;
    } catch {
        return 'Asia/Kolkata';
    }
};

const getUserZone = async (userId: string): Promise<string> => {
    const row = await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    return safeZone(row?.timezone);
};

interface MonthBucketMeta {
    key: string;
    label: string;
    fullLabel: string;
    year: number;
    month: number;
}

const buildMonthBuckets = (months: number, zone: string, now = new Date()): MonthBucketMeta[] => {
    const parts = zonedDateParts(now, zone);
    const out: MonthBucketMeta[] = [];
    for (let i = months - 1; i >= 0; i -= 1) {
        const d = new Date(Date.UTC(parts.year, parts.month - 1 - i, 1));
        const y = d.getUTCFullYear();
        const m = d.getUTCMonth() + 1;
        out.push({
            key: `${y}-${String(m).padStart(2, '0')}`,
            label: `${SHORT_MONTHS[m - 1]} ${String(y).slice(-2)}`,
            fullLabel: `${FULL_MONTHS[m - 1]} ${y}`,
            year: y,
            month: m,
        });
    }
    return out;
};

const changePct = (current: number, previous: number): number => {
    if (previous === 0) return current > 0 ? 100 : 0;
    return ((current - previous) / Math.abs(previous)) * 100;
};

/**
 * Net category slices: refunds/reversals reduce their category, so the slices
 * sum exactly to the headline net spend. A net-negative category stays in the
 * list with a negative total and share instead of being clamped away.
 */
export function netCategorySlices(
    expenseMap: Map<string, { current: number; previous: number }>,
): { slices: CategorySlice[]; total: number } {
    const total = Array.from(expenseMap.values()).reduce((sum, e) => sum + e.current, 0);
    const slices: CategorySlice[] = Array.from(expenseMap.entries())
        .map(([name, e]) => ({
            name,
            total: e.current,
            previous: e.previous,
            change: changePct(e.current, e.previous),
            share: total !== 0 ? (e.current / total) * 100 : 0,
            colorIndex: 0,
        }))
        .filter((s) => s.total !== 0 || s.previous !== 0)
        .sort((a, b) => b.total - a.total)
        .map((s, idx) => ({ ...s, colorIndex: idx % 5 }));
    return { slices, total };
}

/**
 * Net bank cashflow from per-transaction liquid-leg nets: a transfer between
 * two liquid accounts nets to zero and counts on neither side.
 */
export function netBankCashflow(
    perTransactionNets: { monthKey: string; netPaise: number }[],
): Map<string, { inflow: number; outflow: number }> {
    const map = new Map<string, { inflow: number; outflow: number }>();
    for (const { monthKey, netPaise } of perTransactionNets) {
        if (netPaise === 0) continue;
        const bucket = map.get(monthKey) ?? { inflow: 0, outflow: 0 };
        if (netPaise > 0) bucket.inflow += netPaise;
        else bucket.outflow += -netPaise;
        map.set(monthKey, bucket);
    }
    return map;
}

export interface CashflowPoint {
    key: string;
    label: string;
    fullLabel: string;
    income: number;
    expense: number;
    net: number;
}

export interface CategorySlice {
    name: string;
    total: number;
    previous: number;
    change: number;
    share: number;
    colorIndex: number;
}

export interface RecurringPayment {
    id: string;
    merchant: string;
    category: string;
    amount: number;
    previousAmount: number;
    occurrences: number;
    lastDate: string;
    nextDate: string;
    cadence: 'monthly';
}

export interface LiabilityCycleSummary {
    due: string;
    days: number;
    paidPaise: number;
    expectedPaise: number;
    lastPaidOn: string | null;
    lastPaidPaise: number;
}

export async function getLiabilityCycles(userId: string, now = new Date()): Promise<Record<string, LiabilityCycleSummary | null>> {
    const accounts = await prisma.account.findMany({
        where: { userId, type: 'LIABILITY' },
        select: { id: true, dueDate: true },
    });
    if (accounts.length === 0) return {};

    const ids = accounts.map((a) => a.id);
    const [balances, payRows] = await Promise.all([
        prisma.transactionSplit.groupBy({
            by: ['accountId'],
            where: {
                accountId: { in: ids },
                transaction: { userId, status: 'COMPLETED', deletedAt: null },
            },
            _sum: { amount: true },
        }),
        prisma.$queryRaw<{ accountId: number; txDate: Date; amount: bigint }[]>`
            SELECT s."accountId" AS "accountId", t."date" AS "txDate", SUM(s."amount")::bigint AS "amount"
            FROM "TransactionSplit" s
            JOIN "Transaction" t ON t."id" = s."transactionId"
            WHERE t."userId" = ${userId}
              AND t."status" = 'COMPLETED'
              AND t."deletedAt" IS NULL
              AND s."accountId" IN (${Prisma.join(ids)})
              AND s."amount" > 0
            GROUP BY s."accountId", t."date"
            ORDER BY t."date" ASC
        `,
    ]);

    // Signed: an overpaid liability has nothing outstanding.
    const balanceMap = new Map(balances.map((b) => {
        const value = Number(b._sum.amount ?? 0n);
        return [b.accountId, value < 0 ? -value : 0] as const;
    }));
    const paymentsByAccount = new Map<number, { time: number; amount: number }[]>();
    for (const row of payRows) {
        const list = paymentsByAccount.get(row.accountId) ?? [];
        const time = Date.UTC(row.txDate.getUTCFullYear(), row.txDate.getUTCMonth(), row.txDate.getUTCDate());
        list.push({ time, amount: Number(row.amount) });
        paymentsByAccount.set(row.accountId, list);
    }

    const DAY_MS = 86_400_000;
    const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const result: Record<string, LiabilityCycleSummary | null> = {};

    const monthOn = (anchor: Date, offset: number, dueDay: number): number => {
        const base = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + offset, 1));
        const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
        return Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), Math.min(dueDay, last));
    };

    for (const acc of accounts) {
        if (!acc.dueDate) {
            result[String(acc.id)] = null;
            continue;
        }
        const anchor = new Date(acc.dueDate);
        if (Number.isNaN(anchor.getTime())) {
            result[String(acc.id)] = null;
            continue;
        }
        const outstanding = balanceMap.get(acc.id) ?? 0;
        if (outstanding === 0) {
            result[String(acc.id)] = null;
            continue;
        }
        const payments = paymentsByAccount.get(acc.id) ?? [];
        // Precompute running prefix max for O(log N) expected-amount lookup across cycles.
        const prefixMax: number[] = [];
        let maxSoFar = 0;
        for (const p of payments) {
            if (p.amount > maxSoFar) maxSoFar = p.amount;
            prefixMax.push(maxSoFar);
        }

        const lowerBound = (target: number): number => {
            let lo = 0;
            let hi = payments.length;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (payments[mid].time < target) lo = mid + 1;
                else hi = mid;
            }
            return lo;
        };

        const dueDay = anchor.getUTCDate();
        let lastPaidOn: string | null = null;
        let lastPaidPaise = 0;
        let chosen: LiabilityCycleSummary | null = null;

        // Start near the current cycle: an anchor older than 24 months must not
        // strand the search in the past.
        const startIndex = Math.max(
            0,
            (new Date(todayStart).getUTCFullYear() - anchor.getUTCFullYear()) * 12 +
                (new Date(todayStart).getUTCMonth() - anchor.getUTCMonth()) -
                1,
        );
        for (let index = startIndex; index < startIndex + 24; index += 1) {
            const dueMs = monthOn(anchor, index, dueDay);
            const fromMs = dueMs - 14 * DAY_MS;
            const toMs = dueMs + 10 * DAY_MS;

            const idxBefore = lowerBound(fromMs);
            const expected = idxBefore > 0 ? prefixMax[idxBefore - 1] : outstanding;

            let paid = 0;
            let lastTime: number | null = null;
            for (let i = idxBefore; i < payments.length && payments[i].time <= toMs; i += 1) {
                paid += payments[i].amount;
                lastTime = payments[i].time;
            }

            const threshold = expected * 0.85;
            if (paid > 0 && (threshold === 0 || paid >= threshold)) {
                lastPaidOn = lastTime !== null ? new Date(lastTime).toISOString() : null;
                lastPaidPaise = paid;
                continue;
            }
            if (toMs < todayStart - 31 * DAY_MS && paid === 0) continue;

            chosen = {
                due: new Date(dueMs).toISOString(),
                days: Math.ceil((dueMs - todayStart) / DAY_MS),
                paidPaise: paid,
                expectedPaise: expected,
                lastPaidOn,
                lastPaidPaise,
            };
            break;
        }

        if (!chosen) {
            const dueMs = monthOn(anchor, startIndex + 24, dueDay);
            const idxNow = lowerBound(todayStart);
            const expected = idxNow > 0 ? prefixMax[idxNow - 1] : outstanding;
            chosen = {
                due: new Date(dueMs).toISOString(),
                days: Math.ceil((dueMs - todayStart) / DAY_MS),
                paidPaise: 0,
                expectedPaise: expected,
                lastPaidOn,
                lastPaidPaise,
            };
        }
        result[String(acc.id)] = chosen;
    }

    return result;
}

export async function getOverviewAnalytics(userId: string, monthsInput = 12) {
    const months = Math.min(Math.max(Math.trunc(monthsInput) || 12, 2), 24);
    const zone = await getUserZone(userId);
    const buckets = buildMonthBuckets(months, zone);
    const first = buckets[0];
    const cutoffStart = zonedMidnight(first.year, first.month, 1, zone);
    const currentKey = buckets[buckets.length - 1].key;
    const prevKey = buckets[buckets.length - 2].key;
    const recurringCutoff = new Date(Date.now() - 210 * 86_400_000);

    const [monthlyRows, categoryRows, recentExpenseSplits, recentTx, liabilityCycles] = await Promise.all([
        prisma.$queryRaw<{ monthKey: string; accountType: string; totalPaise: bigint }[]>`
            SELECT to_char((t."date" AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, 'YYYY-MM') AS "monthKey",
                   a."type" AS "accountType",
                   COALESCE(SUM(s."amount"), 0)::bigint AS "totalPaise"
            FROM "TransactionSplit" s
            JOIN "Transaction" t ON t."id" = s."transactionId"
            JOIN "Account" a ON a."id" = s."accountId"
            WHERE t."userId" = ${userId}
              AND t."status" = 'COMPLETED'
              AND t."deletedAt" IS NULL
              AND t."date" >= ${cutoffStart}
              AND a."type" IN ('INCOME', 'EXPENSE')
            GROUP BY "monthKey", a."type"
        `,
        prisma.$queryRaw<{ monthKey: string; accountName: string; accountType: string; totalPaise: bigint }[]>`
            SELECT to_char((t."date" AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, 'YYYY-MM') AS "monthKey",
                   a."name" AS "accountName",
                   a."type" AS "accountType",
                   COALESCE(SUM(s."amount"), 0)::bigint AS "totalPaise"
            FROM "TransactionSplit" s
            JOIN "Transaction" t ON t."id" = s."transactionId"
            JOIN "Account" a ON a."id" = s."accountId"
            WHERE t."userId" = ${userId}
              AND t."status" = 'COMPLETED'
              AND t."deletedAt" IS NULL
              AND to_char((t."date" AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, 'YYYY-MM') IN (${prevKey}, ${currentKey})
              AND a."type" IN ('INCOME', 'EXPENSE')
            GROUP BY "monthKey", a."id", a."name", a."type"
        `,
        prisma.transactionSplit.findMany({
            where: {
                amount: { gt: 0n },
                account: { type: 'EXPENSE' },
                transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: recurringCutoff } },
            },
            select: {
                amount: true,
                account: { select: { name: true } },
                transaction: { select: { id: true, date: true, description: true } },
            },
            // Newest first: the bounded window keeps recent splits, not the oldest.
            orderBy: { transaction: { date: 'desc' } },
            take: 2500,
        }),
        prisma.transaction.findMany({
            where: { userId, status: 'COMPLETED', deletedAt: null },
            include: {
                splits: {
                    include: { account: { select: { id: true, name: true, type: true, subType: true, symbol: true } } },
                },
                _count: { select: { attachments: true } },
            },
            orderBy: [{ date: 'desc' }, { id: 'desc' }],
            take: 6,
        }),
        getLiabilityCycles(userId),
    ]);

    const cashflowMap = new Map(
        buckets.map((b) => [b.key, { key: b.key, label: b.label, fullLabel: b.fullLabel, income: 0, expense: 0, net: 0 }]),
    );
    for (const row of monthlyRows) {
        const point = cashflowMap.get(row.monthKey);
        if (!point) continue;
        if (row.accountType === 'INCOME') point.income += toPaise(-row.totalPaise);
        else if (row.accountType === 'EXPENSE') point.expense += toPaise(row.totalPaise);
    }
    const cashflow: CashflowPoint[] = buckets.map((b) => {
        const p = cashflowMap.get(b.key)!;
        return { ...p, net: p.income - p.expense };
    });

    const incomeCategories: { name: string; value: number }[] = [];
    const expenseMap = new Map<string, { current: number; previous: number }>();
    for (const row of categoryRows) {
        if (row.accountType === 'INCOME' && row.monthKey === currentKey) {
            const val = toPaise(-row.totalPaise);
            if (val > 0) incomeCategories.push({ name: row.accountName, value: val });
        } else if (row.accountType === 'EXPENSE') {
            const entry = expenseMap.get(row.accountName) ?? { current: 0, previous: 0 };
            const amt = toPaise(row.totalPaise);
            if (row.monthKey === currentKey) entry.current += amt;
            else if (row.monthKey === prevKey) entry.previous += amt;
            expenseMap.set(row.accountName, entry);
        }
    }
    incomeCategories.sort((a, b) => b.value - a.value);

    const { slices, total: categoryTotal } = netCategorySlices(expenseMap);

    // Recurring expense detection over bounded 210-day window.
    const recurringGroups = new Map<string, { description: string; category: string; dates: Date[]; amounts: number[] }>();
    const txSeenSig = new Map<number, Set<string>>();
    for (const split of recentExpenseSplits) {
        const sig = split.transaction.description.toLowerCase().replace(/\d+/g, '').replace(/[^a-z ]+/g, '').trim();
        if (!sig) continue;
        let seen = txSeenSig.get(split.transaction.id);
        if (!seen) {
            seen = new Set();
            txSeenSig.set(split.transaction.id, seen);
        }
        if (seen.has(sig)) continue;
        seen.add(sig);

        const parts = zonedDateParts(split.transaction.date, zone);
        const dayDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
        const g = recurringGroups.get(sig) ?? {
            description: split.transaction.description,
            category: split.account.name ?? 'Expense',
            dates: [],
            amounts: [],
        };
        g.dates.push(dayDate);
        g.amounts.push(toPaise(split.amount));
        recurringGroups.set(sig, g);
    }

    const recurring: RecurringPayment[] = [];
    for (const [sig, g] of recurringGroups) {
        if (g.dates.length < 3) continue;
        const sortedDates = [...g.dates].sort((a, b) => a.getTime() - b.getTime());
        const gaps: number[] = [];
        for (let i = 1; i < sortedDates.length; i += 1) {
            gaps.push((sortedDates[i].getTime() - sortedDates[i - 1].getTime()) / 86_400_000);
        }
        const gapSpread = Math.max(...gaps) - Math.min(...gaps);
        const avgGap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
        if (avgGap < 24 || avgGap > 36 || gapSpread > 12) continue;
        const median = [...g.amounts].sort((a, b) => a - b)[Math.floor(g.amounts.length / 2)];
        const stable = median > 0 && g.amounts.every((a) => Math.abs(a - median) / median <= 0.15);
        if (!stable) continue;
        const last = sortedDates[sortedDates.length - 1];
        const next = new Date(last);
        const day = next.getUTCDate();
        next.setUTCDate(1);
        next.setUTCMonth(next.getUTCMonth() + 1);
        const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
        next.setUTCDate(Math.min(day, lastDay));
        recurring.push({
            id: sig,
            merchant: g.description,
            category: g.category,
            amount: median,
            previousAmount: g.amounts[g.amounts.length - 2] ?? median,
            occurrences: g.dates.length,
            lastDate: last.toISOString(),
            nextDate: next.toISOString(),
            cadence: 'monthly',
        });
    }
    recurring.sort((a, b) => b.amount - a.amount);

    return {
        cashflow,
        incomeCategories,
        categorySlices: { slices, total: categoryTotal },
        recurring,
        activity: serializeTransactions(recentTx),
        liabilityCycles,
    };
}

export async function getIncomeExpenseAnalytics(userId: string, monthsInput = 0) {
    const months = Math.min(Math.max(Math.trunc(monthsInput) || 0, 0), 120);
    const zone = await getUserZone(userId);
    const chartMonths = months === 0 ? 12 : months;
    const windowBuckets = buildMonthBuckets(chartMonths, zone);
    const currentKey = windowBuckets[windowBuckets.length - 1].key;
    const prevKey = windowBuckets.length >= 2 ? windowBuckets[windowBuckets.length - 2].key : buildMonthBuckets(2, zone)[0].key;
    const windowCutoff =
        months > 0 ? zonedMidnight(windowBuckets[0].year, windowBuckets[0].month, 1, zone) : new Date(0);
    const chartCutoff = zonedMidnight(windowBuckets[0].year, windowBuckets[0].month, 1, zone);
    const twoMonthBuckets = buildMonthBuckets(2, zone);
    const momCutoff = zonedMidnight(twoMonthBuckets[0].year, twoMonthBuckets[0].month, 1, zone);

    const [monthlyRows, categoryAggRows, momRows, largestIncome, largestExpense, moverRows] = await Promise.all([
        prisma.$queryRaw<{ monthKey: string; accountType: string; totalPaise: bigint }[]>`
            SELECT to_char((t."date" AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, 'YYYY-MM') AS "monthKey",
                   a."type" AS "accountType",
                   COALESCE(SUM(s."amount"), 0)::bigint AS "totalPaise"
            FROM "TransactionSplit" s
            JOIN "Transaction" t ON t."id" = s."transactionId"
            JOIN "Account" a ON a."id" = s."accountId"
            WHERE t."userId" = ${userId}
              AND t."status" = 'COMPLETED'
              AND t."deletedAt" IS NULL
              AND t."date" >= ${chartCutoff}
              AND a."type" IN ('INCOME', 'EXPENSE')
            GROUP BY "monthKey", a."type"
        `,
        prisma.$queryRaw<{
            accountId: number;
            accountName: string;
            accountType: string;
            netPaise: bigint;
            posPaise: bigint;
            posCount: bigint;
            totalCount: bigint;
            lastDate: Date | null;
            monthsCount: bigint;
        }[]>`
            SELECT a."id" AS "accountId",
                   a."name" AS "accountName",
                   a."type" AS "accountType",
                   COALESCE(SUM(s."amount"), 0)::bigint AS "netPaise",
                   COALESCE(SUM(
                       CASE WHEN (a."type" = 'INCOME' AND s."amount" < 0) OR (a."type" = 'EXPENSE' AND s."amount" > 0)
                            THEN ABS(s."amount") ELSE 0 END
                   ), 0)::bigint AS "posPaise",
                   COUNT(*) FILTER (
                       WHERE (a."type" = 'INCOME' AND s."amount" < 0) OR (a."type" = 'EXPENSE' AND s."amount" > 0)
                   )::bigint AS "posCount",
                   COUNT(*)::bigint AS "totalCount",
                   MAX(t."date") AS "lastDate",
                   COUNT(DISTINCT to_char((t."date" AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, 'YYYY-MM')) FILTER (
                       WHERE (a."type" = 'INCOME' AND s."amount" < 0) OR (a."type" = 'EXPENSE' AND s."amount" > 0)
                   )::bigint AS "monthsCount"
            FROM "TransactionSplit" s
            JOIN "Transaction" t ON t."id" = s."transactionId"
            JOIN "Account" a ON a."id" = s."accountId"
            WHERE t."userId" = ${userId}
              AND t."status" = 'COMPLETED'
              AND t."deletedAt" IS NULL
              ${months > 0 ? Prisma.sql`AND t."date" >= ${windowCutoff}` : Prisma.empty}
              AND a."type" IN ('INCOME', 'EXPENSE')
            GROUP BY a."id", a."name", a."type"
        `,
        prisma.$queryRaw<{ monthKey: string; accountType: string; totalPaise: bigint }[]>`
            SELECT to_char((t."date" AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, 'YYYY-MM') AS "monthKey",
                   a."type" AS "accountType",
                   COALESCE(SUM(s."amount"), 0)::bigint AS "totalPaise"
            FROM "TransactionSplit" s
            JOIN "Transaction" t ON t."id" = s."transactionId"
            JOIN "Account" a ON a."id" = s."accountId"
            WHERE t."userId" = ${userId}
              AND t."status" = 'COMPLETED'
              AND t."deletedAt" IS NULL
              AND t."date" >= ${momCutoff}
              AND a."type" IN ('INCOME', 'EXPENSE')
            GROUP BY "monthKey", a."type"
        `,
        prisma.transactionSplit.findFirst({
            where: {
                amount: { lt: 0n },
                account: { type: 'INCOME' },
                transaction: {
                    userId,
                    status: 'COMPLETED',
                    deletedAt: null,
                    ...(months > 0 ? { date: { gte: windowCutoff } } : {}),
                },
            },
            orderBy: { amount: 'asc' },
            select: {
                id: true,
                amount: true,
                accountId: true,
                account: { select: { name: true } },
                transaction: { select: { id: true, date: true, description: true, tags: true } },
            },
        }),
        prisma.transactionSplit.findFirst({
            where: {
                amount: { gt: 0n },
                account: { type: 'EXPENSE' },
                transaction: {
                    userId,
                    status: 'COMPLETED',
                    deletedAt: null,
                    ...(months > 0 ? { date: { gte: windowCutoff } } : {}),
                },
            },
            orderBy: { amount: 'desc' },
            select: {
                id: true,
                amount: true,
                accountId: true,
                account: { select: { name: true } },
                transaction: { select: { id: true, date: true, description: true, tags: true } },
            },
        }),
        prisma.$queryRaw<{ monthKey: string; accountName: string; totalPaise: bigint }[]>`
            SELECT to_char((t."date" AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, 'YYYY-MM') AS "monthKey",
                   a."name" AS "accountName",
                   COALESCE(SUM(s."amount"), 0)::bigint AS "totalPaise"
            FROM "TransactionSplit" s
            JOIN "Transaction" t ON t."id" = s."transactionId"
            JOIN "Account" a ON a."id" = s."accountId"
            WHERE t."userId" = ${userId}
              AND t."status" = 'COMPLETED'
              AND t."deletedAt" IS NULL
              AND to_char((t."date" AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, 'YYYY-MM') IN (${twoMonthBuckets[0].key}, ${twoMonthBuckets[1].key})
              AND a."type" = 'EXPENSE'
            GROUP BY "monthKey", a."id", a."name"
        `,
    ]);

    const cfMap = new Map(windowBuckets.map((b) => [b.key, { key: b.key, label: b.label, fullLabel: b.fullLabel, income: 0, expense: 0, net: 0 }]));
    for (const row of monthlyRows) {
        const p = cfMap.get(row.monthKey);
        if (!p) continue;
        if (row.accountType === 'INCOME') p.income += toPaise(-row.totalPaise);
        else if (row.accountType === 'EXPENSE') p.expense += toPaise(row.totalPaise);
    }
    const cashflow: CashflowPoint[] = windowBuckets.map((b) => {
        const p = cfMap.get(b.key)!;
        return { ...p, net: p.income - p.expense };
    });

    const momTotals = {
        incomeCur: 0,
        incomePrev: 0,
        expenseCur: 0,
        expensePrev: 0,
    };
    const [momPrevKey, momCurKey] = [twoMonthBuckets[0].key, twoMonthBuckets[1].key];
    for (const row of momRows) {
        if (row.accountType === 'INCOME') {
            if (row.monthKey === momCurKey) momTotals.incomeCur += toPaise(-row.totalPaise);
            else if (row.monthKey === momPrevKey) momTotals.incomePrev += toPaise(-row.totalPaise);
        } else {
            if (row.monthKey === momCurKey) momTotals.expenseCur += toPaise(row.totalPaise);
            else if (row.monthKey === momPrevKey) momTotals.expensePrev += toPaise(row.totalPaise);
        }
    }

    const buildStats = (kind: 'income' | 'expense') => {
        const targetType = kind === 'income' ? 'INCOME' : 'EXPENSE';
        const filtered = categoryAggRows.filter((r) => r.accountType === targetType);
        // Net totals: reversals/refunds reduce the headline, matching the
        // monthly cashflow figures, instead of gross positive-only sums.
        const total = filtered.reduce((sum, r) => sum + (kind === 'income' ? toPaise(-r.netPaise) : toPaise(r.netPaise)), 0);
        const count = filtered.reduce((sum, r) => sum + Number(r.posCount), 0);
        const rawRows = filtered
            .map((r) => {
                const net = kind === 'income' ? toPaise(-r.netPaise) : toPaise(r.netPaise);
                const lastParts = r.lastDate ? zonedDateParts(r.lastDate, zone) : null;
                const lastDate = lastParts
                    ? `${lastParts.year}-${String(lastParts.month).padStart(2, '0')}-${String(lastParts.day).padStart(2, '0')}`
                    : '';
                return {
                    accountId: r.accountId,
                    name: r.accountName,
                    amount: net,
                    count: Number(r.totalCount),
                    lastDate,
                };
            })
            .sort((a, b) => b.amount - a.amount);

        const categories = rawRows.map((row, index) => ({
            ...row,
            share: total !== 0 ? (row.amount / total) * 100 : 0,
            colorIndex: index,
        }));

        const maxMonths = Math.max(
            months > 0 ? Math.min(months, Math.max(1, filtered.reduce((m, r) => Math.max(m, Number(r.monthsCount)), 0))) : Math.max(1, filtered.reduce((m, r) => Math.max(m, Number(r.monthsCount)), 0)),
            1,
        );
        const averagePerMonth = count > 0 ? Math.round(total / maxMonths) : 0;
        const largestRow = kind === 'income' ? largestIncome : largestExpense;
        const largest = largestRow
            ? (() => {
                  const lp = zonedDateParts(largestRow.transaction.date, zone);
                  const day = `${lp.year}-${String(lp.month).padStart(2, '0')}-${String(lp.day).padStart(2, '0')}`;
                  return {
                      id: `${largestRow.transaction.id}:${largestRow.id}`,
                      txId: largestRow.transaction.id,
                      date: largestRow.transaction.date.toISOString(),
                      day,
                      month: day.slice(0, 7),
                      description: largestRow.transaction.description,
                      category: largestRow.account.name,
                      categoryId: largestRow.accountId,
                      counterpart: '-',
                      amount: kind === 'income' ? toPaise(-largestRow.amount) : toPaise(largestRow.amount),
                      tags: largestRow.transaction.tags,
                  };
              })()
            : null;

        return {
            total,
            count,
            averagePerMonth,
            averageTicket: count > 0 ? Math.round(total / count) : 0,
            largest,
            topThreeShare: categories.slice(0, 3).reduce((sum, c) => sum + c.share, 0),
            monthOverMonthPct:
                kind === 'income'
                    ? changePct(momTotals.incomeCur, momTotals.incomePrev)
                    : changePct(momTotals.expenseCur, momTotals.expensePrev),
            categories,
        };
    };

    const moverMap = new Map<string, { current: number; previous: number }>();
    for (const row of moverRows) {
        const entry = moverMap.get(row.accountName) ?? { current: 0, previous: 0 };
        const amt = toPaise(row.totalPaise);
        if (row.monthKey === momCurKey) entry.current += amt;
        else if (row.monthKey === momPrevKey) entry.previous += amt;
        moverMap.set(row.accountName, entry);
    }
    const movers = Array.from(moverMap.entries())
        .map(([name, m]) => ({
            name,
            current: m.current,
            previous: m.previous,
            delta: m.current - m.previous,
            pct: m.previous === 0 ? (m.current > 0 ? 100 : 0) : ((m.current - m.previous) / m.previous) * 100,
        }))
        .filter((m) => m.current > 0 || m.previous > 0)
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
        .slice(0, 5);

    return {
        cashflow,
        income: buildStats('income'),
        expense: buildStats('expense'),
        movers,
    };
}

export async function getBankCashflow(userId: string, monthsInput = 6) {
    const months = Math.min(Math.max(Math.trunc(monthsInput) || 6, 1), 36);
    const zone = await getUserZone(userId);
    const buckets = buildMonthBuckets(months, zone);
    const cutoffStart = zonedMidnight(buckets[0].year, buckets[0].month, 1, zone);

    // Liquid accounts only (savings/current/wallet/cash, no unit-tracked
    // holdings), and each transaction contributes its net liquid movement, so
    // internal transfers between the user's own accounts net to zero.
    const liquidIds = await cashAccounts(userId);
    if (liquidIds.length === 0) {
        return buckets.map((b) => ({ key: b.key, label: SHORT_MONTHS[b.month - 1], inflow: 0, outflow: 0 }));
    }
    const rows = await prisma.$queryRaw<{ monthKey: string; netPaise: bigint }[]>`
        SELECT to_char((t."date" AT TIME ZONE 'UTC') AT TIME ZONE ${zone}, 'YYYY-MM') AS "monthKey",
               COALESCE(SUM(s."amount"), 0)::bigint AS "netPaise"
        FROM "TransactionSplit" s
        JOIN "Transaction" t ON t."id" = s."transactionId"
        WHERE t."userId" = ${userId}
          AND t."status" = 'COMPLETED'
          AND t."deletedAt" IS NULL
          AND t."date" >= ${cutoffStart}
          AND s."accountId" IN (${Prisma.join(liquidIds)})
        GROUP BY "monthKey", t."id", t."date"
    `;

    const map = netBankCashflow(rows.map((r) => ({ monthKey: r.monthKey, netPaise: toPaise(r.netPaise) })));
    return buckets.map((b) => {
        const hit = map.get(b.key);
        return {
            key: b.key,
            label: SHORT_MONTHS[b.month - 1],
            inflow: hit?.inflow ?? 0,
            outflow: hit?.outflow ?? 0,
        };
    });
}
