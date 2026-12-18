import { prisma } from '../lib/prisma';
import { zonedDayStart, zonedMonthKey } from '../lib/dates';
import { canonicalSubType, featureKeys } from '../lib/categories';
import { unitsFromLegs } from './investments';

const INVESTMENT_SUBTYPES = featureKeys('Investments');

export interface NetWorthTotals {
    /** All values are integer paise. */
    assets: number;
    liabilities: number;
    netWorth: number;
}

/**
 * Signed bucketing: a liability with a debit (positive) balance is overpaid —
 * money owed *to* the user — so it counts as an asset, and an asset with a
 * credit (negative) balance counts as a liability. Never absolute values.
 */
export const netWorthTotalsFromBalances = (accounts: { id: number; type: string }[], balances: Map<number, number>): NetWorthTotals => {
    let assets = 0;
    let liabilities = 0;

    for (const account of accounts) {
        const value = balances.get(account.id) ?? 0;
        if (account.type === 'ASSET') {
            if (value >= 0) assets += value;
            else liabilities += -value;
        } else if (account.type === 'LIABILITY') {
            if (value < 0) liabilities += -value;
            else assets += value;
        }
    }

    return {
        assets: Math.round(assets),
        liabilities: Math.round(liabilities),
        netWorth: Math.round(assets - liabilities),
    };
};

const totalsFor = netWorthTotalsFromBalances;

/**
 * Single source of truth for net worth. Only COMPLETED, non-voided splits count.
 * With `asOf`, the ledger is read up to that instant and investments are valued at
 * balance (cost basis), because no historical market prices are stored.
 */
export interface NetWorthAccountRow {
    id: number;
    name: string;
    type: string;
    subType: string | null;
    balance: number;
}

export interface NetWorthBreakdown extends NetWorthTotals {
    accounts: NetWorthAccountRow[];
}

/**
 * Every account with its balance at `asOf` (or today), plus the totals built from
 * those same balances, so a drill-in always adds up to the headline on screen.
 * Investments are valued at today's price only for the live view; a past date uses
 * cost basis because no historical prices are stored.
 */
export async function computeNetWorthAccounts(userId: string, asOf?: Date): Promise<NetWorthBreakdown> {
    const [accounts, balanceRows] = await Promise.all([
        prisma.account.findMany({
            where: { userId },
            select: { id: true, name: true, type: true, subType: true, symbol: true, units: true, lastMarketPrice: true },
        }),
        prisma.transactionSplit.groupBy({
            by: ['accountId'],
            where: {
                account: { userId },
                transaction: {
                    status: 'COMPLETED',
                    deletedAt: null,
                    ...(asOf ? { date: { lte: asOf } } : {}),
                },
            },
            _sum: { amount: true },
        }),
    ]);

    const balances = new Map<number, number>(balanceRows.map((row: { accountId: number; _sum: { amount: bigint | null } }) => [row.accountId, Number(row._sum.amount ?? BigInt(0))] as [number, number]));

    if (!asOf) {
        const symbols = [...new Set(accounts.map((account) => account.symbol?.toUpperCase()).filter(Boolean))] as string[];
        const prices = symbols.length
            ? await prisma.marketPrice.findMany({ where: { symbol: { in: symbols } } })
            : [];
        const priceMap = new Map<string, number>(prices.map((price: { symbol: string; price: unknown }) => [price.symbol.toUpperCase(), Number(price.price)] as [string, number]));

        // H8: units come from ledger legs via the shared helper, subtypes canonicalised.
        const investmentAccounts = accounts.filter(
            (account: { type: string; subType: string | null; symbol: string | null; units: number | null }) =>
                account.type === 'ASSET' &&
                (INVESTMENT_SUBTYPES.includes(canonicalSubType('ASSET', account.subType) ?? '') || account.symbol || account.units != null),
        );
        const unitLegs = investmentAccounts.length
            ? await prisma.transactionSplit.findMany({
                  where: { accountId: { in: investmentAccounts.map((a: { id: number }) => a.id) }, transaction: { status: 'COMPLETED', deletedAt: null } },
                  select: { accountId: true, units: true, transaction: { select: { description: true } } },
                  orderBy: [{ transaction: { date: 'asc' } }, { id: 'asc' }],
              })
            : [];
        const legsByAccount = new Map<number, { units: unknown; description: string }[]>();
        for (const leg of unitLegs) {
            const bucket = legsByAccount.get(leg.accountId) ?? [];
            bucket.push({ units: leg.units, description: leg.transaction.description });
            legsByAccount.set(leg.accountId, bucket);
        }

        for (const account of investmentAccounts) {
            const units = unitsFromLegs(legsByAccount.get(account.id) ?? [], account.units);
            if (!units) continue;
            const symbol = account.symbol?.toUpperCase();
            const price = symbol ? priceMap.get(symbol) : undefined;
            if (price !== undefined) {
                balances.set(account.id, price * units * 100);
            } else if (account.lastMarketPrice) {
                balances.set(account.id, Number(account.lastMarketPrice) * units * 100);
            }
        }
    }

    const totals = totalsFor(accounts, balances);
    return {
        ...totals,
        accounts: accounts
            .map((account) => ({
                id: account.id,
                name: account.name,
                type: account.type,
                subType: account.subType ?? null,
                balance: Math.round(balances.get(account.id) ?? 0),
            }))
            .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)),
    };
}

export async function computeNetWorth(userId: string, asOf?: Date): Promise<NetWorthTotals> {
    const { assets, liabilities, netWorth } = await computeNetWorthAccounts(userId, asOf);
    return { assets, liabilities, netWorth };
}

/**
 * Snapshot for the calendar day that contains `at`, in the given timezone (upsert, so
 * repeated recomputes on the same day overwrite rather than duplicate).
 *
 * `live` values investments at today's market price instead of cost basis. Snapshots of
 * the present must pass it, or the last point of the trend disagrees with the headline
 * net worth on the same screen whenever an investment has moved.
 */
export async function snapshotNetWorthAsOf(
    userId: string,
    at: Date,
    timeZone: string,
    options: { live?: boolean } = {}
) {
    const date = zonedDayStart(at, timeZone);
    const totals = options.live ? await computeNetWorth(userId) : await computeNetWorth(userId, at);

    // Rows written before the day marker was floored can sit a few milliseconds off the
    // floored instant, so a plain unique upsert would insert a second row for the same
    // day. Fold every row of that day into one instead.
    const dayEnd = new Date(date.getTime() + 24 * 60 * 60 * 1000);
    const snapshot = await prisma.$transaction(async (tx) => {
        const existing = await tx.netWorthSnapshot.findMany({
            where: { userId, date: { gte: date, lt: dayEnd } },
            orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
            select: { id: true },
        });
        if (existing.length === 0) {
            return tx.netWorthSnapshot.create({ data: { userId, date, ...totals } });
        }
        const [keep, ...stale] = existing;
        if (stale.length > 0) {
            await tx.netWorthSnapshot.deleteMany({ where: { id: { in: stale.map((row) => row.id) } } });
        }
        return tx.netWorthSnapshot.update({ where: { id: keep.id }, data: { date, ...totals } });
    });

    return { snapshot, totals };
}

/** Snapshot for the user's local today, valued live. Returns null when the user is gone. */
export async function snapshotNetWorth(userId: string, at = new Date()) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    if (!user) return null;

    return snapshotNetWorthAsOf(userId, at, user.timezone, { live: true });
}

export interface NetWorthTimelinePoint {
    /** `YYYY-MM`, the calendar month as the user sees it. */
    month: string;
    label: string;
    assets: number;
    liabilities: number;
    netWorth: number;
}

export interface NetWorthTimeline {
    points: NetWorthTimelinePoint[];
    /** True when at least one investment account is valued at market for the latest point. */
    liveValuation: boolean;
    /** First month the ledger has any completed split, `YYYY-MM`, or null for an empty ledger. */
    firstMonth: string | null;
}

const monthLabel = (month: string) => {
    const [year, monthNumber] = month.split('-').map(Number);
    return new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleDateString('en-IN', {
        month: 'short',
        timeZone: 'UTC',
    });
};

const shiftMonth = (month: string, delta: number) => {
    const [year, monthNumber] = month.split('-').map(Number);
    const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
};

/**
 * Month-end net worth rebuilt from the ledger, so the chart covers the whole window
 * the user picked instead of the handful of days snapshots happen to exist for.
 *
 * Every completed split up to a month's end counts; months before the first split are
 * not emitted (there is no history to show). The latest point is the live position,
 * which values investments at the last known market price, while earlier months use
 * cost basis because no historical prices are stored.
 */
export async function computeNetWorthTimeline(userId: string, months: number): Promise<NetWorthTimeline> {
    const window = Math.min(24, Math.max(1, Math.round(months)));
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    const timeZone = user?.timezone || 'UTC';
    const [accounts, splitRows] = await Promise.all([
        prisma.account.findMany({
            where: { userId },
            select: { id: true, type: true, subType: true, symbol: true, units: true, lastMarketPrice: true },
        }),
        prisma.transactionSplit.findMany({
            where: {
                account: { userId },
                transaction: { status: 'COMPLETED', deletedAt: null },
            },
            select: { accountId: true, amount: true, transaction: { select: { date: true } } },
            orderBy: { transaction: { date: 'asc' } },
        }),
    ]);

    const byMonth = new Map<string, Map<number, number>>();
    let firstMonth: string | null = null;
    for (const split of splitRows) {
        const key = zonedMonthKey(split.transaction.date, timeZone);
        if (!firstMonth || key < firstMonth) firstMonth = key;
        let bucket = byMonth.get(key);
        if (!bucket) {
            bucket = new Map();
            byMonth.set(key, bucket);
        }
        bucket.set(split.accountId, (bucket.get(split.accountId) ?? 0) + Number(split.amount));
    }

    const currentMonth = zonedMonthKey(new Date(), timeZone);
    const windowStart = shiftMonth(currentMonth, -(window - 1));

    // Every month in the window gets a point, carrying balances forward through months
    // with no activity, so the line has no gaps and the x-axis spans the whole period.
    const balances = new Map<number, number>();
    const firstWalked = firstMonth && firstMonth > windowStart ? firstMonth : windowStart;
    const points: NetWorthTimelinePoint[] = [];

    for (let month = firstWalked; month <= currentMonth; month = shiftMonth(month, 1)) {
        const bucket = byMonth.get(month);
        if (bucket) {
            for (const [accountId, amount] of bucket) {
                balances.set(accountId, (balances.get(accountId) ?? 0) + amount);
            }
        }
        const totals = totalsFor(accounts, new Map(balances));
        points.push({ month, label: monthLabel(month), ...totals });
    }

    // The live point replaces the current month's running balance with today's valuation,
    // otherwise the last point would disagree with the headline net worth on the same screen.
    const live = firstMonth ? await computeNetWorth(userId) : null;
    if (live) {
        const current = points.find((point) => point.month === currentMonth);
        if (current) {
            current.assets = live.assets;
            current.liabilities = live.liabilities;
            current.netWorth = live.netWorth;
        } else {
            // Today can sit in a month with no new splits; the chart still has to end "now".
            points.push({ month: currentMonth, label: monthLabel(currentMonth), ...live });
        }
    }

    const liveValuation = accounts.some(
        (account) =>
            account.type === 'ASSET' &&
            (INVESTMENT_SUBTYPES.includes(canonicalSubType('ASSET', account.subType) ?? '') || account.symbol || account.units != null)
    );

    return { points, liveValuation, firstMonth };
}
