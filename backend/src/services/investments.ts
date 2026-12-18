import { prisma } from '../lib/prisma';
import { decimalProductToPaise, formatPaise, rupeesToPaise } from '../lib/money';
import { canonicalSubType, featureKeys, matchesAnyKey } from '../lib/categories';

/** Phase 7: investment analytics over the existing Account/TransactionSplit data. */

const INVESTMENT_KEYS = featureKeys('Investments');

const CLASS_LABELS: Record<string, string> = {
    stock: 'Stocks',
    'mutual-fund': 'Mutual funds',
    crypto: 'Crypto',
    bond: 'Bonds',
    etf: 'ETFs',
    gold: 'Gold',
    'other-investment': 'Other',
};

export const investmentClassLabel = (subType: string | null | undefined) =>
    CLASS_LABELS[canonicalSubType('ASSET', subType) ?? 'other-investment'] || 'Other';

export interface UnitLeg { units: unknown; description?: string | null }

/**
 * H8 single source of truth for units: derive from ledger legs, never from the
 * stale Account.units column. The opening-balance leg carries the opening units
 * (createAccount posts them); legacy opening legs without units fall back to
 * Account.units exactly once. Accounts with no unit legs at all fall back to
 * Account.units (pre-leg legacy rows).
 */
export function unitsFromLegs(legs: UnitLeg[], accountUnits?: number | null): number {
    const toNum = (v: unknown): number => (v === null || v === undefined ? 0 : Number(String(v)));
    const openingIdx = legs.findIndex((l) => (l.description ?? '').toLowerCase().includes('opening balance'));
    let total = 0;
    legs.forEach((leg, i) => {
        let u = toNum(leg.units);
        if (i === openingIdx && u === 0 && accountUnits) u = Number(accountUnits);
        total += u;
    });
    if (legs.length === 0) return Number(accountUnits ?? 0);
    if (openingIdx === -1 && legs.every((l) => toNum(l.units) === 0) && accountUnits) return Number(accountUnits);
    return Math.round(total * 1e6) / 1e6;
}

export async function unitsForAccount(userId: string, accountId: number): Promise<number> {
    const account = await prisma.account.findFirst({ where: { id: accountId, userId }, select: { units: true } });
    if (!account) return 0;
    const legs = await prisma.transactionSplit.findMany({
        where: { accountId, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
        select: { units: true, transaction: { select: { description: true } } },
        orderBy: [{ transaction: { date: 'asc' } }, { id: 'asc' }],
    });
    return unitsFromLegs(legs.map((l: { units: unknown; transaction: { description: string } }) => ({ units: l.units, description: l.transaction.description })), account.units);
}

export interface Holding {
    accountId: number;
    name: string;
    symbol: string | null;
    /** stocks / mutual-fund / crypto / bond / etf / other-investment */
    subType: string;
    /** units when the account tracks a quantity, balance when it is valued as a whole */
    kind: 'units' | 'balance';
    units: number;
    averageCost: string;
    invested: string;
    lastPrice: string;
    marketValue: string;
    unrealised: string;
    unrealisedPercent: number | null;
    realised: string;
    weightPercent: number;
    firstBuy: string | null;
    xirrPercent: number | null;
    /** H8: single price source (MarketPrice) + staleness surfacing. */
    priceAsOf: string | null;
    priceStale: boolean;
}

export interface AllocationSlice {
    key: string;
    label: string;
    value: string;
    weightPercent: number;
    holdings: number;
}

export interface Concentration {
    topHolding: { name: string; weightPercent: number } | null;
    topThreePercent: number;
    /** Herfindahl–Hirschman index over holding weights, 0 (spread out) to 10000 (one holding). */
    hhi: number;
    level: 'low' | 'moderate' | 'high';
    flags: { name: string; weightPercent: number }[];
}

export interface InvestmentAnalytics {
    generatedAt: string;
    holdings: Holding[];
    totals: { invested: string; marketValue: string; unrealised: string; realised: string; xirrPercent: number | null; count: number };
    /** By holding, the shape the allocation donut has always used. */
    allocation: { name: string; value: string; weightPercent: number }[];
    /** By asset class, so mutual funds, crypto and bonds count too. */
    classes: AllocationSlice[];
    concentration: { name: string; weightPercent: number }[];
    risk: Concentration;
    empty: boolean;
}

interface Flow {
    date: Date;
    amount: number;
}

/** XIRR via bisection: robust, no derivative blow-ups on weird cash flow sets. */
export function xirr(flows: Flow[]): number | null {
    if (flows.length < 2) return null;
    const hasNegative = flows.some((flow) => flow.amount < 0);
    const hasPositive = flows.some((flow) => flow.amount > 0);
    if (!hasNegative || !hasPositive) return null;
    const start = flows.reduce((earliest, flow) => (flow.date < earliest ? flow.date : earliest), flows[0].date);
    const npv = (rate: number): number => {
        let total = 0;
        for (const flow of flows) {
            const years = (flow.date.getTime() - start.getTime()) / (365.25 * 24 * 3600 * 1000);
            total += flow.amount / Math.pow(1 + rate, years);
        }
        return total;
    };
    let low = -0.9999;
    let high = 10;
    let lowValue = npv(low);
    let highValue = npv(high);
    if (Number.isNaN(lowValue) || Number.isNaN(highValue) || lowValue * highValue > 0) {
        // Widen once before giving up.
        high = 100;
        highValue = npv(high);
        if (Number.isNaN(highValue) || lowValue * highValue > 0) return null;
    }
    for (let i = 0; i < 200; i += 1) {
        const mid = (low + high) / 2;
        const value = npv(mid);
        if (Math.abs(value) < 1e-7) return Math.round(mid * 10000) / 100;
        if (Number.isNaN(value)) return null;
        if (lowValue * value <= 0) {
            high = mid;
            highValue = value;
        } else {
            low = mid;
            lowValue = value;
        }
    }
    return Math.round(((low + high) / 2) * 10000) / 100;
}

const emptyConcentration: Concentration = { topHolding: null, topThreePercent: 0, hhi: 0, level: 'low', flags: [] };

/**
 * Portfolio analytics across every investment type, not only priced holdings.
 *
 * An account counts as an investment when its subtype is an investment class, when it has
 * a ticker, or when it tracks units. Accounts that track units are valued at the last market
 * price (falling back to average cost); accounts valued as a whole (an FD, a plot, a PPF)
 * use their ledger balance, so allocation and concentration cover the whole portfolio.
 */
export async function investmentAnalytics(userId: string, asOf = new Date()): Promise<InvestmentAnalytics> {
    // Every ASSET account is inspected once: rows created before the category keys
    // existed carry the display label ("Mutual Fund"), which a case-sensitive SQL
    // filter would miss, so the check below canonicalises in JavaScript.
    const assetAccounts = await prisma.account.findMany({
        where: { userId, type: 'ASSET' },
        select: { id: true, name: true, symbol: true, subType: true, units: true, lastMarketPrice: true },
        orderBy: { name: 'asc' },
    });
    const accounts = assetAccounts.filter(
        (account) =>
            matchesAnyKey('ASSET', account.subType, INVESTMENT_KEYS) ||
            (account.symbol !== null && account.symbol !== '') ||
            account.units !== null,
    );

    if (accounts.length === 0) {
        return {
            generatedAt: asOf.toISOString(),
            holdings: [],
            totals: { invested: '0', marketValue: '0', unrealised: '0', realised: '0', xirrPercent: null, count: 0 },
            allocation: [],
            classes: [],
            concentration: [],
            risk: emptyConcentration,
            empty: true,
        };
    }

    const legs = await prisma.transactionSplit.findMany({
        where: {
            accountId: { in: accounts.map((account) => account.id) },
            transaction: { userId, status: 'COMPLETED', deletedAt: null },
        },
        include: { transaction: { select: { date: true } } },
        orderBy: { transaction: { date: 'asc' } },
    });

    const symbols = [...new Set(accounts.map((a: { symbol: string | null }) => a.symbol?.toUpperCase()).filter(Boolean))] as string[];
    const marketPrices = symbols.length ? await prisma.marketPrice.findMany({ where: { symbol: { in: symbols } } }) : [];
    const priceBySymbol = new Map(marketPrices.map((mp: { symbol: string; price: unknown; lastUpdated: Date }) => [mp.symbol.toUpperCase(), mp]));

    const holdings: Holding[] = [];
    let totalInvested = 0n;
    let totalValue = 0n;
    let totalRealised = 0n;
    const allFlows: Flow[] = [];

    for (const account of accounts) {
        const accountLegs = legs.filter((leg) => leg.accountId === account.id);
        const tracksUnits = account.units !== null || accountLegs.some((leg) => leg.units !== null);
        const subType = canonicalSubType('ASSET', account.subType) ?? 'other-investment';

        let units = 0;
        let invested = 0n;
        let realised = 0n;
        let firstBuy: Date | null = null;
        const flows: Flow[] = [];

        if (tracksUnits) {
            // Asset splits are positive when money goes in (a debit to the holding),
            // so a buy adds to cost and a sale credits the account back.
            for (const leg of accountLegs) {
                const unitsDelta = Number(leg.units ?? 0);
                if (unitsDelta > 0) {
                    units += unitsDelta;
                    invested += leg.amount;
                    if (!firstBuy) firstBuy = leg.transaction.date;
                } else if (unitsDelta < 0) {
                    const averageCost = units > 0 ? Number(invested) / units : 0;
                    // Proceeds come back as a credit (negative amount) minus the cost of the units sold.
                    realised += BigInt(Math.round(Number(-leg.amount) + unitsDelta * averageCost));
                    units += unitsDelta;
                    invested = BigInt(Math.round(Number(invested) + unitsDelta * averageCost));
                }
                flows.push({ date: leg.transaction.date, amount: -Number(leg.amount) / 100 });
            }
            if (accountLegs.length === 0) {
                const opening = Number(account.units ?? 0);
                if (opening > 0 && account.lastMarketPrice) {
                    units = opening;
                    invested = BigInt(Math.round(opening * Number(account.lastMarketPrice) * 100));
                }
            }
            units = unitsFromLegs(accountLegs.map((l: { units: unknown }) => ({ units: l.units })), account.units);
            if (Math.abs(units) < 1e-9 && invested === 0n && realised === 0n) continue;
        } else {
            // A whole-value holding (FD, PPF, real estate): contributions are money in.
            let moneyIn = 0n;
            let moneyOut = 0n;
            for (const leg of accountLegs) {
                if (leg.amount > 0n) {
                    moneyIn += leg.amount;
                    if (!firstBuy) firstBuy = leg.transaction.date;
                } else {
                    moneyOut += -leg.amount;
                }
                flows.push({ date: leg.transaction.date, amount: -Number(leg.amount) / 100 });
            }
            invested = moneyIn - moneyOut;
            realised = moneyOut;
            if (accountLegs.length === 0) continue;
        }

        const mp = account.symbol ? priceBySymbol.get(account.symbol.toUpperCase()) : undefined;
        const priceAsOf = mp ? mp.lastUpdated : null;
        const lastPrice = tracksUnits
            ? mp
                ? Number(mp.price)
                : account.lastMarketPrice
                    ? Number(account.lastMarketPrice)
                    : units > 0
                        ? Number(invested) / units / 100
                        : 0
            : 0;
        const marketPaise = tracksUnits
            ? decimalProductToPaise(String(units), String(lastPrice))
            : accountLegs.reduce((sum, leg) => sum + leg.amount, 0n);
        const unrealised = marketPaise - invested;
        const costPerUnit = tracksUnits && units > 0 ? Number(invested) / units / 100 : 0;

        if (marketPaise !== 0n || invested !== 0n) {
            flows.push({ date: asOf, amount: Number(marketPaise) / 100 });
            const rate = xirr(flows);
            if (rate !== null) allFlows.push(...flows);

            totalInvested += invested;
            totalValue += marketPaise;
            totalRealised += realised;

            holdings.push({
                accountId: account.id,
                name: account.name,
                symbol: account.symbol,
                subType,
                kind: tracksUnits ? 'units' : 'balance',
                units: Math.round(units * 1e6) / 1e6,
                averageCost: costPerUnit.toFixed(2),
                invested: formatPaise(invested),
                lastPrice: lastPrice.toFixed(2),
                marketValue: formatPaise(marketPaise),
                unrealised: formatPaise(unrealised),
                unrealisedPercent: invested > 0n ? Math.round((Number(unrealised) / Number(invested)) * 10000) / 100 : null,
                realised: formatPaise(realised),
                weightPercent: 0,
                firstBuy: firstBuy ? firstBuy.toISOString().slice(0, 10) : null,
                xirrPercent: rate,
                priceAsOf: priceAsOf ? priceAsOf.toISOString() : null,
                priceStale: tracksUnits && (!priceAsOf || asOf.getTime() - priceAsOf.getTime() > 3 * 86_400_000),
            });
        }
    }

    for (const holding of holdings) {
        const value = rupeesToPaise(holding.marketValue);
        holding.weightPercent = totalValue > 0n ? Math.round((Number(value) / Number(totalValue)) * 10000) / 100 : 0;
    }

    const ordered = holdings.sort((a, b) => Number(b.marketValue) - Number(a.marketValue));
    const totalXirr = allFlows.length > 1 ? xirr(allFlows) : null;

    const byClass = new Map<string, { value: bigint; holdings: number }>();
    for (const holding of ordered) {
        const bucket = byClass.get(holding.subType) ?? { value: 0n, holdings: 0 };
        byClass.set(holding.subType, {
            value: bucket.value + rupeesToPaise(holding.marketValue),
            holdings: bucket.holdings + 1,
        });
    }
    const classes: AllocationSlice[] = [...byClass.entries()]
        .map(([key, bucket]) => ({
            key,
            label: investmentClassLabel(key),
            value: formatPaise(bucket.value),
            weightPercent: totalValue > 0n ? Math.round((Number(bucket.value) / Number(totalValue)) * 10000) / 100 : 0,
            holdings: bucket.holdings,
        }))
        .sort((a, b) => b.weightPercent - a.weightPercent);

    const topThreePercent = Math.round(ordered.slice(0, 3).reduce((sum, holding) => sum + holding.weightPercent, 0) * 100) / 100;
    const hhi = Math.round(ordered.reduce((sum, holding) => sum + holding.weightPercent ** 2, 0));
    const level: Concentration['level'] = topThreePercent <= 60 && hhi < 2500 ? 'low' : topThreePercent <= 80 && hhi < 5000 ? 'moderate' : 'high';
    const flags = ordered.filter((holding) => holding.weightPercent >= 25).map((holding) => ({ name: holding.name, weightPercent: holding.weightPercent }));

    return {
        generatedAt: asOf.toISOString(),
        holdings: ordered,
        totals: {
            invested: formatPaise(totalInvested),
            marketValue: formatPaise(totalValue),
            unrealised: formatPaise(totalValue - totalInvested),
            realised: formatPaise(totalRealised),
            xirrPercent: totalXirr,
            count: ordered.length,
        },
        allocation: ordered.map((holding) => ({ name: holding.name, value: holding.marketValue, weightPercent: holding.weightPercent })),
        classes,
        concentration: flags,
        risk: {
            topHolding: ordered[0] ? { name: ordered[0].name, weightPercent: ordered[0].weightPercent } : null,
            topThreePercent,
            hhi,
            level,
            flags,
        },
        empty: ordered.length === 0,
    };
}
