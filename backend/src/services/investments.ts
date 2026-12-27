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
    fd: 'Fixed deposits',
    pf: 'Provident funds',
    'other-investment': 'Other',
};

export const investmentClassLabel = (subType: string | null | undefined) =>
    CLASS_LABELS[canonicalSubType('ASSET', subType) ?? 'other-investment'] || 'Other';

export interface UnitLeg { units: unknown; description?: string | null }

/**
 * single source of truth for units: derive from ledger legs, never from the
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
    /** Fully sold/closed: kept in totals and XIRR, flagged so UIs can list it separately. */
    closed: boolean;
    /** Date the market price was last updated (ISO day), or null when unknown. */
    priceAsOf: string | null;
    /** True when the price is older than STALE_PRICE_DAYS. */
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
    /** Fully-sold positions, also present in `holdings` with `closed: true` and counted in totals. */
    closedHoldings: Holding[];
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

/** XIRR day-count: 365-day years, matching Excel's XIRR. */
export const XIRR_YEAR_DAYS = 365;
/** A market price older than this many days is flagged stale. */
export const STALE_PRICE_DAYS = 7;

export const isPriceStale = (priceAsOf: Date | null, asOf: Date): boolean =>
    priceAsOf !== null && asOf.getTime() - priceAsOf.getTime() > STALE_PRICE_DAYS * 86_400_000;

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
            const years = (flow.date.getTime() - start.getTime()) / (XIRR_YEAR_DAYS * 24 * 3600 * 1000);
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

export interface HoldingLeg {
    date: Date;
    amount: bigint;
    units: number | null;
    /** Transaction description; used to spot the opening-balance leg (H8 fallback). */
    description?: string | null;
    /** True when the leg's transaction carries an INCOME counterpart (interest/dividend credited into the holding). */
    hasIncomeCounterpart?: boolean;
}

export interface HoldingComputation {
    units: number;
    invested: bigint;
    realised: bigint;
    marketPaise: bigint;
    firstBuy: Date | null;
    flows: Flow[];
    closed: boolean;
}

/**
 * Unit-kind holding (average cost). Units are derived from the legs themselves,
 * not the Account.units column. A fully-sold position keeps its realised result
 * and its cash flows; `closed` flags it instead of dropping it.
 */
export function computeUnitHolding(legs: HoldingLeg[], lastPriceRupees: number, asOf: Date, accountUnits?: number | null): HoldingComputation {
    // Effective unit deltas via the shared H8 derivation: a legacy opening leg
    // without units falls back to Account.units exactly once.
    const openingIdx = legs.findIndex((l) => (l.description ?? '').toLowerCase().includes('opening balance'));
    const allZero = legs.every((l) => (l.units ?? 0) === 0);
    const deltas = legs.map((leg, i) => {
        let delta = leg.units ?? 0;
        if (delta === 0 && accountUnits) {
            if (i === openingIdx) delta = Number(accountUnits);
            else if (openingIdx === -1 && allZero && leg.amount > 0n && legs.findIndex((l) => l.amount > 0n) === i) delta = Number(accountUnits);
        }
        return delta;
    });
    let units = 0;
    let invested = 0n;
    let realised = 0n;
    let firstBuy: Date | null = null;
    const flows: Flow[] = [];
    legs.forEach((leg, i) => {
        const unitsDelta = deltas[i];
        if (unitsDelta > 0) {
            units += unitsDelta;
            invested += leg.amount;
            if (!firstBuy) firstBuy = leg.date;
        } else if (unitsDelta < 0) {
            const averageCost = units > 0 ? Number(invested) / units : 0;
            realised += BigInt(Math.round(Number(-leg.amount) + unitsDelta * averageCost));
            units += unitsDelta;
            invested = BigInt(Math.round(Number(invested) + unitsDelta * averageCost));
        }
        flows.push({ date: leg.date, amount: -Number(leg.amount) / 100 });
    });
    if (Math.abs(units) < 1e-9) {
        units = 0;
        invested = 0n;
    }
    const marketPaise = decimalProductToPaise(String(units), String(lastPriceRupees));
    const closed = units === 0 && legs.length > 0;
    if (!closed && marketPaise !== 0n) flows.push({ date: asOf, amount: Number(marketPaise) / 100 });
    return { units, invested, realised, marketPaise, firstBuy, flows, closed };
}

/**
 * Balance-kind holding (FD, PPF, plot). Principal and income are tracked
 * separately: a leg whose transaction has an INCOME counterpart is interest
 * credited into the holding, not a contribution. `invested` is principal still
 * outstanding (floored at 0); `realised` is income actually received (paid out
 * on withdrawal) plus any withdrawal beyond principal plus accrued income.
 * Income legs are excluded from XIRR flows - the terminal market value already
 * carries the accrued interest.
 */
export function computeBalanceHolding(legs: HoldingLeg[], asOf: Date): HoldingComputation {
    let principal = 0n;
    let incomeAccrued = 0n;
    let realised = 0n;
    let firstBuy: Date | null = null;
    const flows: Flow[] = [];
    for (const leg of legs) {
        if (leg.amount > 0n) {
            if (leg.hasIncomeCounterpart) {
                incomeAccrued += leg.amount;
            } else {
                principal += leg.amount;
                if (!firstBuy) firstBuy = leg.date;
                flows.push({ date: leg.date, amount: -Number(leg.amount) / 100 });
            }
        } else if (leg.amount < 0n) {
            let out = -leg.amount;
            const incomePart = out < incomeAccrued ? out : incomeAccrued;
            incomeAccrued -= incomePart;
            realised += incomePart;
            out -= incomePart;
            const principalPart = out < principal ? out : principal;
            principal -= principalPart;
            out -= principalPart;
            if (out > 0n) realised += out;
            flows.push({ date: leg.date, amount: -Number(leg.amount) / 100 });
        }
    }
    const invested = principal > 0n ? principal : 0n;
    const marketPaise = legs.reduce((sum, leg) => sum + leg.amount, 0n);
    const closed = legs.length > 0 && marketPaise === 0n && invested === 0n;
    if (!closed && marketPaise !== 0n) flows.push({ date: asOf, amount: Number(marketPaise) / 100 });
    return { units: 0, invested, realised, marketPaise, firstBuy, flows, closed };
}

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
        where: { userId, type: 'ASSET', deletedAt: null },
        select: { id: true, name: true, symbol: true, subType: true, units: true, lastMarketPrice: true, lastMarketUpdate: true },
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
            closedHoldings: [],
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
        include: {
            transaction: {
                select: {
                    date: true,
                    description: true,
                    splits: { select: { accountId: true, account: { select: { type: true } } } },
                },
            },
        },
        orderBy: { transaction: { date: 'asc' } },
    });

    // single price source - MarketPrice first, account snapshot as fallback.
    const symbols = [...new Set(accounts.map((a) => a.symbol?.toUpperCase()).filter(Boolean))] as string[];
    const marketPrices = symbols.length ? await prisma.marketPrice.findMany({ where: { symbol: { in: symbols } } }) : [];
    const priceBySymbol = new Map<string, { symbol: string; price: unknown; lastUpdated: Date }>(
        marketPrices.map((mp: { symbol: string; price: unknown; lastUpdated: Date }) => [mp.symbol.toUpperCase(), mp] as [string, { symbol: string; price: unknown; lastUpdated: Date }]),
    );

    const holdings: Holding[] = [];
    let totalInvested = 0n;
    let totalValue = 0n;
    let totalRealised = 0n;
    const allFlows: Flow[] = [];

    for (const account of accounts) {
        const accountLegs = legs.filter((leg) => leg.accountId === account.id);
        const tracksUnits = account.units !== null || accountLegs.some((leg) => leg.units !== null);
        const subType = canonicalSubType('ASSET', account.subType) ?? 'other-investment';

        const holdingLegs: HoldingLeg[] = accountLegs.map((leg) => ({
            date: leg.transaction.date,
            amount: leg.amount,
            units: leg.units === null ? null : Number(leg.units),
            description: leg.transaction.description,
            hasIncomeCounterpart: leg.transaction.splits.some(
                (split: { accountId: number; account: { type: string } }) => split.accountId !== account.id && split.account.type === 'INCOME',
            ),
        }));

        let computed: HoldingComputation;
        let lastPrice = 0;
        const mp = account.symbol ? priceBySymbol.get(account.symbol.toUpperCase()) : undefined;
        if (tracksUnits) {
            // Price priority: MarketPrice (single source) → account snapshot → average cost.
            const provisional = computeUnitHolding(holdingLegs, 0, asOf, account.units);
            lastPrice = mp
                ? Number(mp.price)
                : account.lastMarketPrice
                    ? Number(account.lastMarketPrice)
                    : provisional.units > 0
                        ? Number(provisional.invested) / provisional.units / 100
                        : 0;
            computed = computeUnitHolding(holdingLegs, lastPrice, asOf, account.units);
            if (holdingLegs.length === 0) {
                const opening = Number(account.units ?? 0);
                if (opening > 0 && (mp || account.lastMarketPrice)) {
                    lastPrice = mp ? Number(mp.price) : Number(account.lastMarketPrice);
                    computed = {
                        units: opening,
                        invested: decimalProductToPaise(String(opening), String(lastPrice)),
                        realised: 0n,
                        marketPaise: decimalProductToPaise(String(opening), String(lastPrice)),
                        firstBuy: null,
                        flows: [],
                        closed: false,
                    };
                } else {
                    continue;
                }
            }
            if (computed.units === 0 && computed.invested === 0n && computed.realised === 0n && holdingLegs.length === 0) continue;
        } else {
            if (holdingLegs.length === 0) continue;
            computed = computeBalanceHolding(holdingLegs, asOf);
        }

        const { units, invested, realised, marketPaise, firstBuy, flows, closed } = computed;
        const unrealised = marketPaise - invested;
        const costPerUnit = tracksUnits && units > 0 ? Number(invested) / units / 100 : 0;
        const rate = xirr(flows);
        // Closed positions stay in the totals and in the portfolio XIRR flow set.
        allFlows.push(...flows);
        totalInvested += invested;
        totalValue += marketPaise;
        totalRealised += realised;

        const priceAsOf = tracksUnits ? (mp ? mp.lastUpdated : account.lastMarketUpdate) : null;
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
            closed,
            priceAsOf: priceAsOf ? priceAsOf.toISOString().slice(0, 10) : null,
            priceStale: isPriceStale(priceAsOf, asOf),
        });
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
        closedHoldings: ordered.filter((holding) => holding.closed),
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
