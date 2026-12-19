import { prisma } from '../lib/prisma';
import { formatPaise, rupeesToPaise } from '../lib/money';
import { canonicalSubType } from '../lib/categories';

/** Lot-wise capital gains from investment sale legs, matched FIFO against the buy lots. */

export interface GainLeg {
    transactionId: number;
    date: Date;
    amount: bigint;
    units: number | null;
}

export type GainTaxClass = 'equity-111a' | 'equity-112a' | 'slab' | 'ltcg-112' | 'vda-115bbh';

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
    /** How the gain is taxed: §111A 20%, §112A 12.5% over ₹1.25L, slab, §112 12.5%, or VDA 30% (§115BBH). */
    taxClass: GainTaxClass;
    assetClass: AssetClass;
    warning?: string;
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
        /** §111A equity STCG (20%). */
        equityShortTerm: string;
        /** §112A equity LTCG (12.5% above the ₹1.25L yearly exemption). */
        equityLongTerm: string;
        /** Gains taxed at slab rates (debt-MF STCG, other short-term). */
        slabRate: string;
        /** Non-equity LTCG taxed at 12.5% under §112. */
        otherLongTerm: string;
        /** VDA gains taxed at a flat 30% under §115BBH. */
        vda: string;
    };
    skippedLegs: number;
    warnings: string[];
    note: string;
}

export type AssetClass = 'listed-equity' | 'equity-mf' | 'debt-mf' | 'listed-bond' | 'gold' | 'vda' | 'unlisted';

const DEBT_MF_NAME = /\b(debt|liquid|gilt|bond|money\s*market|overnight|arbitrage|income|dynamic\s*bond|corporate\s*bond|banking\s*(and|&)\s*psu|floater|low\s*duration|short\s*duration|medium\s*duration|long\s*duration|credit\s*risk|conservative\s*hybrid)\b/i;

/**
 * Asset class for holding-period and rate rules. Mutual funds default to equity
 * treatment unless the account name marks them as debt/liquid/gilt style funds.
 */
export function assetClassFor(subType: string | null | undefined, name: string): AssetClass {
    const key = canonicalSubType('ASSET', subType) ?? '';
    if (key === 'crypto') return 'vda';
    if (key === 'gold') return 'gold';
    if (key === 'stock' || key === 'etf') return 'listed-equity';
    if (key === 'bond') return 'listed-bond';
    if (key === 'mutual-fund') return DEBT_MF_NAME.test(name) ? 'debt-mf' : 'equity-mf';
    return 'unlisted';
}

/** Calendar months that must elapse before a sale counts as long-term. */
export function longTermMonths(assetClass: AssetClass, buyDate: Date | null): number {
    switch (assetClass) {
        case 'listed-equity':
        case 'equity-mf':
        case 'listed-bond':
            return 12;
        case 'debt-mf':
            // Specified debt funds bought on/after 1 Apr 2023 are deemed short-term
            // however long they are held; earlier lots use the 24-month rule.
            return buyDate && buyDate.getTime() >= Date.UTC(2023, 3, 1) ? Number.POSITIVE_INFINITY : 24;
        case 'vda':
            return Number.POSITIVE_INFINITY;
        case 'gold':
        case 'unlisted':
        default:
            return 24;
    }
}

const dateOnly = (date: Date): Date => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

/** `date` plus `months` calendar months, clamped to the target month's last day. */
export function addCalendarMonths(date: Date, months: number): Date {
    const base = dateOnly(date);
    const target = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + months, 1));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(base.getUTCDate(), lastDay)));
}

/** Whole calendar days between two dates (time-of-day ignored). */
export function calendarDaysBetween(from: Date, to: Date): number {
    return Math.round((dateOnly(to).getTime() - dateOnly(from).getTime()) / 86_400_000);
}

export const holdingTerm = (buyDate: Date | null, saleDate: Date, assetClass: AssetClass = 'listed-equity'): 'STCG' | 'LTCG' => {
    if (!buyDate) return 'STCG';
    const months = longTermMonths(assetClass, buyDate);
    if (!Number.isFinite(months)) return 'STCG';
    // Selling on the anniversary itself is long-term: the holding period has run.
    return dateOnly(saleDate).getTime() >= addCalendarMonths(buyDate, months).getTime() ? 'LTCG' : 'STCG';
};

export function taxClassFor(assetClass: AssetClass, term: 'STCG' | 'LTCG'): GainTaxClass {
    if (assetClass === 'vda') return 'vda-115bbh';
    if (assetClass === 'listed-equity' || assetClass === 'equity-mf') return term === 'STCG' ? 'equity-111a' : 'equity-112a';
    return term === 'STCG' ? 'slab' : 'ltcg-112';
}

/** A date-only upper bound means the whole day: sales later that day stay in the window. */
export function endOfDayInclusive(to: Date): Date {
    if (to.getUTCHours() === 0 && to.getUTCMinutes() === 0 && to.getUTCSeconds() === 0 && to.getUTCMilliseconds() === 0) {
        return new Date(to.getTime() + 86_399_999);
    }
    return to;
}

interface MatchedLot {
    accountId: number;
    accountName: string;
    transactionId: number;
    saleDate: Date;
    buyDate: Date | null;
    units: number;
    proceedsPaise: bigint;
    costPaise: bigint;
    warning?: string;
}

/**
 * FIFO over one account's legs, oldest first. A buy leg is units > 0 with cash
 * leaving (negative amount); a sell leg is units < 0 with proceeds arriving.
 * Legs without units carry no lot information and are reported as skipped.
 * Units sold beyond every open lot become an explicit zero-basis lot with a
 * warning, instead of vanishing or inflating the last matched lot.
 */
export function fifoCapitalGains(
    accountId: number,
    accountName: string,
    legs: GainLeg[],
): { lots: MatchedLot[]; skippedLegs: number; warnings: string[] } {
    const lots: MatchedLot[] = [];
    const warnings: string[] = [];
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
        if (remaining > 0) {
            // Oversell: units with no buy leg behind them (opening balance without
            // cost, or a data gap). Surface them at zero basis with a warning.
            const proceedsPaise = matchedOnThisSale > 0
                ? BigInt(Math.round(Number(proceedsTotal) * (remaining / soldTotal)))
                : proceedsTotal;
            const warning = `Sold ${Math.round(remaining * 1e6) / 1e6} unit(s) of ${accountName} on ${leg.date.toISOString().slice(0, 10)} with no matching buy lot; treated as zero cost basis.`;
            warnings.push(warning);
            lots.push({
                accountId,
                accountName,
                transactionId: leg.transactionId,
                saleDate: leg.date,
                buyDate: null,
                units: remaining,
                proceedsPaise,
                costPaise: 0n,
                warning,
            });
            proceedsLeft -= proceedsPaise;
        }
        if (proceedsLeft !== 0n && lots.length > 0) {
            // Rounding remainder lands on the last lot of this sale.
            lots[lots.length - 1].proceedsPaise += proceedsLeft;
        }
        for (let i = open.length - 1; i >= 0; i -= 1) {
            if (open[i].units <= 0) open.splice(i, 1);
        }
    }
    return { lots, skippedLegs: skipped, warnings };
}

export async function capitalGainsStatement(userId: string, from: Date, toInput: Date): Promise<CapitalGainsStatement> {
    const to = endOfDayInclusive(toInput);
    // Unit-tracking comes from the legs themselves, not the Account.units column:
    // accounts that only ever recorded units on splits still have lots to match.
    const unitLegAccounts = await prisma.transactionSplit.findMany({
        where: { units: { not: null }, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
        select: { accountId: true },
        distinct: ['accountId'],
    });
    const accounts = await prisma.account.findMany({
        where: {
            userId,
            type: 'ASSET',
            OR: [{ id: { in: unitLegAccounts.map((row: { accountId: number }) => row.accountId) } }, { units: { not: null } }],
        },
        select: { id: true, name: true, subType: true, units: true },
        orderBy: { name: 'asc' },
    });

    const sales: GainLot[] = [];
    const warnings: string[] = [];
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
                transaction: { select: { date: true, description: true } },
            },
            orderBy: { transaction: { date: 'asc' } },
        });

        for (const account of accounts) {
            const rawLegs = legs.filter((leg) => leg.accountId === account.id);
            // H8 opening fallback: a legacy opening-balance leg without units
            // carries Account.units, so its lot exists for FIFO matching.
            const openingIdx = rawLegs.findIndex((leg) => leg.transaction.description.toLowerCase().includes('opening balance'));
            const allZero = rawLegs.every((leg) => leg.units === null || Number(leg.units) === 0);
            const accountLegs: GainLeg[] = rawLegs.map((leg, i) => {
                let units = leg.units === null ? null : Number(leg.units);
                if ((units === null || units === 0) && account.units) {
                    if (i === openingIdx) units = Number(account.units);
                    else if (openingIdx === -1 && allZero && leg.amount > 0n && rawLegs.findIndex((l) => l.amount > 0n) === i) units = Number(account.units);
                }
                return {
                    transactionId: leg.transactionId,
                    date: leg.transaction.date,
                    amount: leg.amount,
                    units,
                };
            });
            if (accountLegs.length === 0) continue;
            const assetClass = assetClassFor(account.subType, account.name);
            const matched = fifoCapitalGains(account.id, account.name, accountLegs);
            skippedLegs += matched.skippedLegs;
            warnings.push(...matched.warnings);
            for (const lot of matched.lots.filter((lot) => lot.saleDate >= from && lot.saleDate <= to)) {
                const term = holdingTerm(lot.buyDate, lot.saleDate, assetClass);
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
                    holdingDays: lot.buyDate ? calendarDaysBetween(lot.buyDate, lot.saleDate) : 0,
                    term,
                    taxClass: taxClassFor(assetClass, term),
                    assetClass,
                    ...(lot.warning ? { warning: lot.warning } : {}),
                });
            }
        }
    }

    const sum = (rows: GainLot[], field: 'proceeds' | 'cost' | 'gain') =>
        rows.reduce((total, row) => total + rupeesToPaise(row[field]), 0n);
    const byClass = (taxClass: GainTaxClass) => sum(sales.filter((row) => row.taxClass === taxClass), 'gain');
    const stcg = sum(sales.filter((row) => row.term === 'STCG'), 'gain');
    const ltcg = sum(sales.filter((row) => row.term === 'LTCG'), 'gain');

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
            equityShortTerm: formatPaise(byClass('equity-111a')),
            equityLongTerm: formatPaise(byClass('equity-112a')),
            slabRate: formatPaise(byClass('slab')),
            otherLongTerm: formatPaise(byClass('ltcg-112')),
            vda: formatPaise(byClass('vda-115bbh')),
        },
        skippedLegs,
        warnings,
        note: 'FIFO lot-wise gains from investment sale legs. Holding periods use calendar dates: listed equity/equity funds and listed bonds turn long-term after 12 months, gold and unlisted assets after 24 months, debt funds bought from Apr 2023 stay short-term at slab rates, and VDA gains are taxed at a flat 30%.',
    };
}
