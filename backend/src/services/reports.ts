import { prisma } from '../lib/prisma';
import { liquidSubTypes } from '../lib/categories';
import { rupeesToPaise } from '../lib/money';
import {
    balanceSheet as reportingBalanceSheet,
    profitAndLoss,
    trialBalance as reportingTrialBalance,
} from './reporting';
import { computeNetWorth } from './networth';

/**
 * MCP-facing report shapes (BigInt paise), implemented over the single
 * reporting core in `reporting.ts` plus the live net-worth valuation in
 * `networth.ts`, so MCP, the app UI and the headline net worth always agree.
 */

export interface DateRange {
    from: Date;
    /** Exclusive upper bound: the start of the day after the last included day */
    to: Date;
}

export interface ReportLine {
    accountId: number;
    name: string;
    type: string;
    subType: string | null;
    /** Natural balance: debit-positive for assets and expenses, credit-positive for the rest */
    amountPaise: bigint;
}

export function rangeForMonth(month: string): DateRange {
    const [year, monthIndex] = month.split('-').map(Number);
    const from = new Date(Date.UTC(year, (monthIndex ?? 1) - 1, 1));
    return { from, to: new Date(Date.UTC(year, monthIndex ?? 1, 1)) };
}

export function rangeForFinancialYear(startYear: number): DateRange {
    // Indian financial year: 1 April to 31 March
    return { from: new Date(Date.UTC(startYear, 3, 1)), to: new Date(Date.UTC(startYear + 1, 3, 1)) };
}

/**
 * Trial balance from raw signed splits (debit-positive): debits equal credits
 * on a healthy ledger. `amountPaise` is the raw signed balance, so its sign
 * gives the side directly.
 */
export async function trialBalance(userId: string, asOf: Date = new Date()): Promise<{ rows: ReportLine[]; totalDebitPaise: bigint; totalCreditPaise: bigint }> {
    const report = await reportingTrialBalance(userId, asOf);
    const rows: ReportLine[] = report.rows.map((row) => {
        const debit = rupeesToPaise(row.debit);
        const credit = rupeesToPaise(row.credit);
        return {
            accountId: row.accountId,
            name: row.name,
            type: row.type,
            subType: null,
            amountPaise: debit - credit,
        };
    });
    return { rows, totalDebitPaise: rupeesToPaise(report.totalDebit), totalCreditPaise: rupeesToPaise(report.totalCredit) };
}

export interface BalanceSheet {
    asOf: Date;
    assets: ReportLine[];
    liabilities: ReportLine[];
    equity: ReportLine[];
    totalAssetsPaise: bigint;
    totalLiabilitiesPaise: bigint;
    totalEquityPaise: bigint;
    netWorthPaise: bigint;
    retainedEarningsPaise: bigint;
}

export async function balanceSheet(userId: string, asOf: Date = new Date()): Promise<BalanceSheet> {
    const sheet = await reportingBalanceSheet(userId, asOf);
    const lines = (rows: typeof sheet.assets): ReportLine[] =>
        rows.map((row) => ({
            accountId: row.accountId,
            name: row.name,
            type: row.type,
            subType: row.subType,
            amountPaise: rupeesToPaise(row.amount),
        }));
    const totalAssets = rupeesToPaise(sheet.totalAssets);
    const totalLiabilities = rupeesToPaise(sheet.totalLiabilities);
    const retained = rupeesToPaise(sheet.retainedEarnings);
    return {
        asOf,
        assets: lines(sheet.assets),
        liabilities: lines(sheet.liabilities),
        equity: lines(sheet.equity),
        totalAssetsPaise: totalAssets,
        totalLiabilitiesPaise: totalLiabilities,
        totalEquityPaise: rupeesToPaise(sheet.totalEquity) + retained,
        netWorthPaise: totalAssets - totalLiabilities,
        retainedEarningsPaise: retained,
    };
}

export interface ProfitLoss {
    from: Date;
    to: Date;
    income: ReportLine[];
    expenses: ReportLine[];
    totalIncomePaise: bigint;
    totalExpensePaise: bigint;
    netPaise: bigint;
    /** Expense accounts that make up the bulk of spending, largest first */
    topExpenses: ReportLine[];
}

export async function profitLoss(userId: string, range: DateRange): Promise<ProfitLoss> {
    const report = await profitAndLoss(userId, range.from, new Date(range.to.getTime() - 1));
    const lines = (rows: typeof report.income): ReportLine[] =>
        rows.map((row) => ({
            accountId: row.accountId,
            name: row.name,
            type: row.type,
            subType: row.subType,
            amountPaise: rupeesToPaise(row.amount),
        }));
    const income = lines(report.income);
    const expenses = lines(report.expenses);
    return {
        from: range.from,
        to: new Date(range.to.getTime() - 86_400_000),
        income,
        expenses,
        totalIncomePaise: rupeesToPaise(report.totalIncome),
        totalExpensePaise: rupeesToPaise(report.totalExpenses),
        netPaise: rupeesToPaise(report.netProfit),
        topExpenses: [...expenses].sort((a, b) => Number(b.amountPaise - a.amountPaise)).slice(0, 8),
    };
}

export interface CashFlow {
    from: Date;
    to: Date;
    inflowPaise: bigint;
    outflowPaise: bigint;
    netPaise: bigint;
    byMonth: { month: string; inflowPaise: bigint; outflowPaise: bigint }[];
}

/**
 * Cash flow counts net movement on liquid asset accounts per transaction, so a
 * transfer between two of the user's own liquid accounts nets to zero instead
 * of inflating both inflow and outflow.
 */
export async function cashFlow(userId: string, range: DateRange): Promise<CashFlow> {
    const accounts = await prisma.account.findMany({
        where: { userId, type: 'ASSET', subType: { in: liquidSubTypes() } },
        select: { id: true },
    });
    const ids = new Set(accounts.map((account) => account.id));

    const splits = await prisma.transactionSplit.findMany({
        where: {
            accountId: { in: [...ids] },
            transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: range.from, lt: range.to } },
        },
        select: { amount: true, transactionId: true, transaction: { select: { date: true } } },
    });

    const perTransaction = new Map<number, { date: Date; net: bigint }>();
    for (const split of splits) {
        const entry = perTransaction.get(split.transactionId) ?? { date: split.transaction.date, net: 0n };
        entry.net += split.amount;
        perTransaction.set(split.transactionId, entry);
    }

    let inflow = 0n;
    let outflow = 0n;
    const months = new Map<string, { inflowPaise: bigint; outflowPaise: bigint }>();
    for (const { date, net } of perTransaction.values()) {
        if (net === 0n) continue;
        const key = date.toISOString().slice(0, 7);
        const bucket = months.get(key) ?? { inflowPaise: 0n, outflowPaise: 0n };
        if (net > 0n) {
            inflow += net;
            bucket.inflowPaise += net;
        } else {
            outflow += -net;
            bucket.outflowPaise += -net;
        }
        months.set(key, bucket);
    }

    return {
        from: range.from,
        to: new Date(range.to.getTime() - 86_400_000),
        inflowPaise: inflow,
        outflowPaise: outflow,
        netPaise: inflow - outflow,
        byMonth: [...months.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([month, bucket]) => ({ month, ...bucket })),
    };
}

export async function spendingByCategory(userId: string, range: DateRange): Promise<ReportLine[]> {
    const report = await profitAndLoss(userId, range.from, new Date(range.to.getTime() - 1));
    return report.expenses
        .map((row) => ({
            accountId: row.accountId,
            name: row.name,
            type: row.type,
            subType: row.subType,
            amountPaise: rupeesToPaise(row.amount),
        }))
        .filter((row) => row.amountPaise !== 0n)
        .sort((a, b) => Number(b.amountPaise - a.amountPaise));
}

/**
 * Net worth from the same live valuation the app headline uses. A past `asOf`
 * uses cost basis, matching the app's timeline, because no historical market
 * prices are stored.
 */
export async function netWorthNow(userId: string, asOf: Date = new Date()): Promise<bigint> {
    const isLive = asOf.getTime() >= Date.now() - 86_400_000;
    const totals = isLive ? await computeNetWorth(userId) : await computeNetWorth(userId, asOf);
    return BigInt(totals.netWorth);
}
