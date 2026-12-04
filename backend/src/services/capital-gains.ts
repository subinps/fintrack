import { prisma } from '../lib/prisma';
import { formatPaise, rupeesToPaise } from '../lib/money';

/** Lot-wise capital gains from investment sale legs, matched FIFO against the buy lots. */

export interface GainLeg {
    transactionId: number;
    date: Date;
    amount: bigint;
    units: number | null;
}

export interface GainLot {
    transactionId: number;
    accountId: number;
    accountName: string;
    saleDate: string;
    buyDate: string | null;
    units: number;
    proceeds: string;
    cost: string;
    gain: string;
    holdingDays: number;
    term: 'STCG' | 'LTCG';
}

export interface CapitalGainsStatement {
    from: string;
    to: string;
    sales: GainLot[];
    totals: {
        proceeds: string;
        cost: string;
        gain: string;
        shortTerm: string;
        longTerm: string;
    };
    skippedLegs: number;
    note: string;
}

export const LONG_TERM_DAYS = 365;

export const holdingTerm = (buyDate: Date | null, saleDate: Date): 'STCG' | 'LTCG' => {
    if (!buyDate) return 'STCG';
    const days = Math.floor((saleDate.getTime() - buyDate.getTime()) / (24 * 3600 * 1000));
    return days > LONG_TERM_DAYS ? 'LTCG' : 'STCG';
};

interface MatchedLot {
    accountId: number;
    accountName: string;
    transactionId: number;
    saleDate: Date;
    buyDate: Date | null;
    units: number;
    proceedsPaise: bigint;
    costPaise: bigint;
}

/**
 * FIFO over one account's legs, oldest first. A buy leg is units > 0 with cash
 * leaving (negative amount); a sell leg is units < 0 with proceeds arriving.
 * Legs without units carry no lot information and are reported as skipped.
 */
export function fifoCapitalGains(
    accountId: number,
    accountName: string,
    legs: GainLeg[],
): { lots: MatchedLot[]; skippedLegs: number } {
    const lots: MatchedLot[] = [];
    let skipped = 0;
    const open: { date: Date; units: number; costPaise: bigint; transactionId: number }[] = [];

    for (const leg of legs) {
        const unitsDelta = leg.units ?? 0;
        if (unitsDelta > 0) {
            const cost = leg.amount < 0n ? -leg.amount : leg.amount;
            open.push({ date: leg.date, units: unitsDelta, costPaise: cost, transactionId: leg.transactionId });
            continue;
        }
        if (unitsDelta >= 0) {
            skipped += 1;
            continue;
        }

        const soldTotal = -unitsDelta;
        const proceedsTotal = leg.amount > 0n ? leg.amount : -leg.amount;
        const availableUnits = open.reduce((sum, lot) => sum + lot.units, 0);
        if (availableUnits <= 0) {
            // Units sold that never had a buy leg (opening balance without cost):
            // reported with a zero basis so the proceeds still show up.
            lots.push({
                accountId,
                accountName,
                transactionId: leg.transactionId,
                saleDate: leg.date,
                buyDate: null,
                units: soldTotal,
                proceedsPaise: proceedsTotal,
                costPaise: 0n,
            });
            continue;
        }

        let proceedsLeft = proceedsTotal;
        let remaining = soldTotal;
        let matchedOnThisSale = 0;
        for (const lot of open) {
            if (remaining <= 0) break;
            if (lot.units <= 0) continue;
            const sold = Math.min(lot.units, remaining);
            const proceedsPaise = BigInt(Math.round(Number(proceedsTotal) * (sold / soldTotal)));
            const costPaise = BigInt(Math.round(Number(lot.costPaise) * (sold / lot.units)));
            lots.push({
                accountId,
                accountName,
                transactionId: leg.transactionId,
                saleDate: leg.date,
                buyDate: lot.date,
                units: sold,
                proceedsPaise,
                costPaise,
            });
            proceedsLeft -= proceedsPaise;
            const oldUnits = lot.units;
            const oldCost = lot.costPaise;
            lot.units = oldUnits - sold;
            lot.costPaise = BigInt(Math.round(Number(oldCost) * (lot.units / oldUnits)));
            remaining -= sold;
            matchedOnThisSale += 1;
        }
        if (matchedOnThisSale > 0 && proceedsLeft !== 0n) {
            // Rounding remainder lands on the last matched lot.
            lots[lots.length - 1].proceedsPaise += proceedsLeft;
        }
        for (let i = open.length - 1; i >= 0; i -= 1) {
            if (open[i].units <= 0) open.splice(i, 1);
        }
    }
    return { lots, skippedLegs: skipped };
}

export async function capitalGainsStatement(userId: string, from: Date, to: Date): Promise<CapitalGainsStatement> {
    const accounts = await prisma.account.findMany({
        where: { userId, type: 'ASSET', units: { not: null } },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
    });

    const sales: GainLot[] = [];
    let skippedLegs = 0;

    if (accounts.length > 0) {
        // FIFO must see the full history: a lot bought before the window can be
        // sold inside it, and its cost basis would be lost otherwise. Sales are
        // filtered to the window after matching.
        const legs = await prisma.transactionSplit.findMany({
            where: {
                accountId: { in: accounts.map((account) => account.id) },
                transaction: { userId, status: 'COMPLETED', deletedAt: null },
            },
            select: {
                accountId: true,
                transactionId: true,
                amount: true,
                units: true,
                transaction: { select: { date: true } },
            },
            orderBy: { transaction: { date: 'asc' } },
        });

        for (const account of accounts) {
            const accountLegs: GainLeg[] = legs
                .filter((leg) => leg.accountId === account.id)
                .map((leg) => ({
                    transactionId: leg.transactionId,
                    date: leg.transaction.date,
                    amount: leg.amount,
                    units: leg.units === null ? null : Number(leg.units),
                }));
            if (accountLegs.length === 0) continue;
            const matched = fifoCapitalGains(account.id, account.name, accountLegs);
            skippedLegs += matched.skippedLegs;
            for (const lot of matched.lots.filter((lot) => lot.saleDate >= from && lot.saleDate <= to)) {
                const days = lot.buyDate
                    ? Math.floor((lot.saleDate.getTime() - lot.buyDate.getTime()) / (24 * 3600 * 1000))
                    : 0;
                sales.push({
                    transactionId: lot.transactionId,
                    accountId: lot.accountId,
                    accountName: lot.accountName,
                    saleDate: lot.saleDate.toISOString().slice(0, 10),
                    buyDate: lot.buyDate ? lot.buyDate.toISOString().slice(0, 10) : null,
                    units: Math.round(lot.units * 1e6) / 1e6,
                    proceeds: formatPaise(lot.proceedsPaise),
                    cost: formatPaise(lot.costPaise),
                    gain: formatPaise(lot.proceedsPaise - lot.costPaise),
                    holdingDays: days,
                    term: holdingTerm(lot.buyDate, lot.saleDate),
                });
            }
        }
    }

    const sum = (rows: GainLot[], field: 'proceeds' | 'cost' | 'gain') =>
        rows.reduce((total, row) => total + rupeesToPaise(row[field]), 0n);
    const stcg = sum(
        sales.filter((row) => row.term === 'STCG'),
        'gain',
    );
    const ltcg = sum(
        sales.filter((row) => row.term === 'LTCG'),
        'gain',
    );

    return {
        from: from.toISOString().slice(0, 10),
        to: to.toISOString().slice(0, 10),
        sales,
        totals: {
            proceeds: formatPaise(sum(sales, 'proceeds')),
            cost: formatPaise(sum(sales, 'cost')),
            gain: formatPaise(stcg + ltcg),
            shortTerm: formatPaise(stcg),
            longTerm: formatPaise(ltcg),
        },
        skippedLegs,
        note: 'FIFO lot-wise gains from investment sale legs; holding periods over 365 days count as long-term.',
    };
}
