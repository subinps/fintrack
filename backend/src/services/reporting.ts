import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { formatPaise, rupeesToPaise } from '../lib/money';
import { featureKeys, matchesAnyKey } from '../lib/categories';

/**
 * Phase 6: financial statements. Everything is derived from TransactionSplit,
 * so any transaction - manual, imported, recurring or automated - is included.
 */

export type AccountType = 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE' | 'EQUITY';

interface RawSplit {
    accountId: number;
    amount: bigint;
    accountType: AccountType;
    accountName: string;
    accountSubType: string | null;
}

const loadSplits = async (userId: string, from?: Date, to?: Date): Promise<RawSplit[]> => {
    const rows = await prisma.$queryRaw<{
        accountId: number;
        amount: bigint;
        accountType: string;
        accountName: string;
        accountSubType: string | null;
    }[]>`
        SELECT s."accountId" AS "accountId",
               COALESCE(SUM(s."amount"), 0)::bigint AS "amount",
               a."type"::text AS "accountType",
               a."name" AS "accountName",
               a."subType" AS "accountSubType"
        FROM "TransactionSplit" s
        JOIN "Transaction" t ON t."id" = s."transactionId"
        JOIN "Account" a ON a."id" = s."accountId"
        WHERE t."userId" = ${userId}
          AND t."status" = 'COMPLETED'
          AND t."deletedAt" IS NULL
          ${from ? Prisma.sql`AND t."date" >= ${from}` : Prisma.empty}
          ${to ? Prisma.sql`AND t."date" <= ${to}` : Prisma.empty}
        GROUP BY s."accountId", a."type", a."name", a."subType"
    `;
    return rows.map((row) => ({
        accountId: row.accountId,
        amount: row.amount,
        accountType: row.accountType as AccountType,
        accountName: row.accountName,
        accountSubType: row.accountSubType,
    }));
};

export interface StatementLine {
    accountId: number;
    name: string;
    type: AccountType;
    subType: string | null;
    amount: string;
    previous?: string;
    change?: string | null;
}

export interface StatementGroup {
    key: string;
    label: string;
    total: string;
    lines: StatementLine[];
}

const GROUP_LABELS: Record<string, string> = {
    bank: 'Bank accounts',
    cash: 'Cash in hand',
    wallet: 'Wallets',
    'credit-card': 'Credit cards',
    loan: 'Loans',
    investment: 'Investments',
    'mutual-fund': 'Mutual funds',
    stock: 'Stocks',
    etf: 'ETFs',
    bond: 'Bonds',
    crypto: 'Crypto',
    gold: 'Gold',
    fd: 'Fixed deposits',
    pf: 'Provident funds',
    'other-investment': 'Other investments',
    equity: 'Capital',
    category: 'Accounts',
};

export const groupLabel = (subType: string | null): string => {
    const key = (subType ?? '').trim().toLowerCase();
    if (GROUP_LABELS[key]) return GROUP_LABELS[key];
    if (!key) return 'Other';
    return key.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
};

/** Statement lines folded into one block per account kind, largest block first. */
export const groupLines = (lines: StatementLine[]): StatementGroup[] => {
    const map = new Map<string, StatementLine[]>();
    for (const line of lines) {
        const key = (line.subType ?? '').trim().toLowerCase() || 'other';
        map.set(key, [...(map.get(key) ?? []), line]);
    }
    return [...map.entries()]
        .map(([key, items]) => ({
            key,
            label: groupLabel(key),
            total: formatPaise(items.reduce((sum, line) => sum + rupeesToPaise(line.amount), 0n)),
            lines: items,
        }))
        .sort((a, b) => Math.abs(Number(b.total)) - Math.abs(Number(a.total)));
};

export interface ProfitAndLoss {
    from: string;
    to: string;
    income: StatementLine[];
    expenses: StatementLine[];
    incomeGroups: StatementGroup[];
    expenseGroups: StatementGroup[];
    totalIncome: string;
    totalExpenses: string;
    netProfit: string;
    marginPercent: number | null;
    prior: { totalIncome: string; totalExpenses: string; netProfit: string } | null;
}

const iso = (date: Date): string => date.toISOString().slice(0, 10);

const totalsByAccount = (splits: RawSplit[], type: AccountType): Map<number, { name: string; subType: string | null; amount: bigint }> => {
    const map = new Map<number, { name: string; subType: string | null; amount: bigint }>();
    for (const split of splits) {
        if (split.accountType !== type) continue;
        const current = map.get(split.accountId) ?? { name: split.accountName, subType: split.accountSubType, amount: 0n };
        current.amount += split.amount;
        map.set(split.accountId, current);
    }
    return map;
};

const linesFrom = (map: Map<number, { name: string; subType: string | null; amount: bigint }>, type: AccountType): StatementLine[] =>
    [...map.entries()]
        .map(([accountId, value]) => ({
            accountId,
            name: value.name,
            type,
            subType: value.subType,
            amount: formatPaise(type === 'INCOME' ? -value.amount : value.amount),
        }))
        .sort((a, b) => Math.abs(Number(b.amount)) - Math.abs(Number(a.amount)));

export async function profitAndLoss(userId: string, from: Date, to: Date, compare = false): Promise<ProfitAndLoss> {
    const splits = await loadSplits(userId, from, to);
    const income = linesFrom(totalsByAccount(splits, 'INCOME'), 'INCOME');
    const expenses = linesFrom(totalsByAccount(splits, 'EXPENSE'), 'EXPENSE');
    const totalIncome = income.reduce((sum, line) => sum + rupeesToPaise(line.amount), 0n);
    const totalExpenses = expenses.reduce((sum, line) => sum + rupeesToPaise(line.amount), 0n);
    const net = totalIncome - totalExpenses;

    let prior: ProfitAndLoss['prior'] = null;
    if (compare) {
        const span = to.getTime() - from.getTime();
        const priorTo = new Date(from.getTime() - 1);
        const priorFrom = new Date(priorTo.getTime() - span);
        const priorSplits = await loadSplits(userId, priorFrom, priorTo);
        const priorIncome = linesFrom(totalsByAccount(priorSplits, 'INCOME'), 'INCOME').reduce((sum, line) => sum + rupeesToPaise(line.amount), 0n);
        const priorExpenses = linesFrom(totalsByAccount(priorSplits, 'EXPENSE'), 'EXPENSE').reduce((sum, line) => sum + rupeesToPaise(line.amount), 0n);
        prior = {
            totalIncome: formatPaise(priorIncome),
            totalExpenses: formatPaise(priorExpenses),
            netProfit: formatPaise(priorIncome - priorExpenses),
        };
    }

    return {
        from: iso(from),
        to: iso(to),
        income,
        expenses,
        incomeGroups: groupLines(income),
        expenseGroups: groupLines(expenses),
        totalIncome: formatPaise(totalIncome),
        totalExpenses: formatPaise(totalExpenses),
        netProfit: formatPaise(net),
        marginPercent: totalIncome === 0n ? null : Math.round(Number((net * 10000n) / totalIncome)) / 100,
        prior,
    };
}

export interface BalanceSheet {
    asOf: string;
    assets: StatementLine[];
    liabilities: StatementLine[];
    equity: StatementLine[];
    assetGroups: StatementGroup[];
    liabilityGroups: StatementGroup[];
    equityGroups: StatementGroup[];
    totalAssets: string;
    totalLiabilities: string;
    totalEquity: string;
    retainedEarnings: string;
    totalLiabilitiesAndEquity: string;
    balanced: boolean;
}

/** One account's raw signed balance (debit-positive), the input to the pure statement builders. */
export interface BalanceRow {
    accountId: number;
    name: string;
    type: AccountType;
    subType: string | null;
    amount: bigint;
}

export interface BalanceSheetCore {
    assets: BalanceRow[];
    liabilities: BalanceRow[];
    equity: BalanceRow[];
    /** Natural-sign paise: assets debit-positive, liabilities/equity credit-positive. */
    totalAssets: bigint;
    totalLiabilities: bigint;
    totalEquity: bigint;
    retainedEarnings: bigint;
    balanced: boolean;
}

/**
 * Signed balance-sheet core. Totals are signed sums, never absolute values: an
 * overpaid liability (debit balance - money owed *to* the user) is reclassified
 * as an asset, and an overdrawn asset (credit balance) as a liability, so the
 * sheet stays balanced and net worth moves the right way.
 */
export function balanceSheetFromBalances(rows: BalanceRow[]): BalanceSheetCore {
    const assets: BalanceRow[] = [];
    const liabilities: BalanceRow[] = [];
    const equity: BalanceRow[] = [];
    let incomeTotal = 0n;
    let expenseTotal = 0n;
    for (const row of rows) {
        if (row.amount === 0n) continue;
        if (row.type === 'ASSET') {
            if (row.amount > 0n) assets.push(row);
            // Keep the raw signed amount: totals and presentation negate
            // liability rows themselves, so flipping here double-negates.
            else liabilities.push({ ...row, type: 'LIABILITY' });
        } else if (row.type === 'LIABILITY') {
            if (row.amount < 0n) liabilities.push(row);
            else assets.push({ ...row, type: 'ASSET', amount: row.amount });
        } else if (row.type === 'EQUITY') {
            equity.push(row);
        } else if (row.type === 'INCOME') {
            incomeTotal += -row.amount;
        } else if (row.type === 'EXPENSE') {
            expenseTotal += row.amount;
        }
    }
    const totalAssets = assets.reduce((total, row) => total + row.amount, 0n);
    const totalLiabilities = liabilities.reduce((total, row) => total + -row.amount, 0n);
    const totalEquity = equity.reduce((total, row) => total + -row.amount, 0n);
    const retainedEarnings = incomeTotal - expenseTotal;
    return {
        assets,
        liabilities,
        equity,
        totalAssets,
        totalLiabilities,
        totalEquity,
        retainedEarnings,
        balanced: totalAssets === totalLiabilities + totalEquity + retainedEarnings,
    };
}

export interface TrialBalanceCore {
    rows: { accountId: number; name: string; type: AccountType; debit: bigint; credit: bigint }[];
    totalDebit: bigint;
    totalCredit: bigint;
    balanced: boolean;
}

/** Trial balance from raw signed balances: debits equal credits on a healthy ledger. */
export function trialBalanceFromBalances(rows: BalanceRow[]): TrialBalanceCore {
    let debit = 0n;
    let credit = 0n;
    const out = rows
        .filter((row) => row.amount !== 0n)
        .map((row) => {
            if (row.amount > 0n) debit += row.amount;
            else credit += -row.amount;
            return {
                accountId: row.accountId,
                name: row.name,
                type: row.type,
                debit: row.amount > 0n ? row.amount : 0n,
                credit: row.amount < 0n ? -row.amount : 0n,
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    return { rows: out, totalDebit: debit, totalCredit: credit, balanced: debit === credit };
}

const balanceRowsFrom = (splits: RawSplit[]): BalanceRow[] => {
    const map = new Map<number, BalanceRow>();
    for (const split of splits) {
        const current = map.get(split.accountId) ?? {
            accountId: split.accountId,
            name: split.accountName,
            type: split.accountType,
            subType: split.accountSubType,
            amount: 0n,
        };
        current.amount += split.amount;
        map.set(split.accountId, current);
    }
    return [...map.values()];
};

const statementLines = (rows: BalanceRow[], naturalSign: 1n | -1n): StatementLine[] =>
    rows
        .map((row) => ({
            accountId: row.accountId,
            name: row.name,
            type: row.type,
            subType: row.subType,
            amount: formatPaise(row.amount * naturalSign),
        }))
        .sort((a, b) => Math.abs(Number(b.amount)) - Math.abs(Number(a.amount)));

export async function balanceSheet(userId: string, asOf: Date): Promise<BalanceSheet> {
    const start = new Date('1970-01-01T00:00:00Z');
    const splits = await loadSplits(userId, start, new Date(`${iso(asOf)}T23:59:59.999Z`));
    const core = balanceSheetFromBalances(balanceRowsFrom(splits));

    const assets = statementLines(core.assets, 1n);
    const liabilities = statementLines(core.liabilities, -1n);
    const equity = statementLines(core.equity, -1n);
    const totalLiabilitiesAndEquity = core.totalLiabilities + core.totalEquity + core.retainedEarnings;

    return {
        asOf: iso(asOf),
        assets,
        liabilities,
        equity,
        assetGroups: groupLines(assets),
        liabilityGroups: groupLines(liabilities),
        equityGroups: groupLines(equity),
        totalAssets: formatPaise(core.totalAssets),
        totalLiabilities: formatPaise(core.totalLiabilities),
        totalEquity: formatPaise(core.totalEquity),
        retainedEarnings: formatPaise(core.retainedEarnings),
        totalLiabilitiesAndEquity: formatPaise(totalLiabilitiesAndEquity),
        balanced: core.balanced,
    };
}

export interface CashFlowSection {
    inflow: string;
    outflow: string;
    net: string;
    items: { name: string; amount: string }[];
}

export interface CashFlow {
    from: string;
    to: string;
    opening: string;
    closing: string;
    net: string;
    operating: CashFlowSection;
    investing: CashFlowSection;
    financing: CashFlowSection;
}

const LIQUID_KEYS = featureKeys('Liquid cash');

/** Cash accounts: liquid assets. Anything with units (investments) is excluded. */
export async function cashAccounts(userId: string): Promise<number[]> {
    const accounts = await prisma.account.findMany({
        where: { userId, type: 'ASSET' },
        select: { id: true, subType: true, units: true, symbol: true },
    });
    return accounts
        .filter((account) => !account.units && !account.symbol)
        .filter((account) => !account.subType || matchesAnyKey('ASSET', account.subType, LIQUID_KEYS))
        .map((account) => account.id);
}

export async function cashFlow(userId: string, from: Date, to: Date): Promise<CashFlow> {
    const cashIds = await cashAccounts(userId);
    if (cashIds.length === 0) {
        const empty = { inflow: '0', outflow: '0', net: '0', items: [] };
        return { from: iso(from), to: iso(to), opening: '0', closing: '0', net: '0', operating: empty, investing: empty, financing: empty };
    }

    const [before, during] = await Promise.all([
        prisma.transactionSplit.findMany({
            where: { accountId: { in: cashIds }, transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { lt: from } } },
            select: { amount: true },
        }),
        prisma.transaction.findMany({
            where: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: from, lte: to } },
            select: {
                id: true,
                description: true,
                splits: { select: { accountId: true, amount: true, account: { select: { type: true, subType: true, name: true } } } },
            },
        }),
    ]);

    const opening = before.reduce((sum, split) => sum + split.amount, 0n);
    const sections: Record<'operating' | 'investing' | 'financing', Map<string, bigint>> = {
        operating: new Map(),
        investing: new Map(),
        financing: new Map(),
    };

    for (const transaction of during) {
        const cashLegs = transaction.splits.filter((split) => cashIds.includes(split.accountId));
        if (cashLegs.length === 0) continue;
        const cashAmount = cashLegs.reduce((sum, split) => sum + split.amount, 0n);
        if (cashAmount === 0n) continue;
        const counter = transaction.splits.filter((split) => !cashIds.includes(split.accountId));
        let bucket: 'operating' | 'investing' | 'financing' = 'operating';
        if (counter.length > 0 && counter.every((split) => split.account.type === 'ASSET')) bucket = 'investing';
        else if (counter.length > 0 && counter.every((split) => split.account.type === 'LIABILITY' || split.account.type === 'EQUITY')) bucket = 'financing';
        const label = counter[0]?.account.name ?? 'Uncategorised';
        sections[bucket].set(label, (sections[bucket].get(label) ?? 0n) + cashAmount);
    }

    const build = (map: Map<string, bigint>): CashFlowSection => {
        let inflow = 0n;
        let outflow = 0n;
        const items = [...map.entries()]
            .map(([name, amount]) => {
                if (amount >= 0n) inflow += amount;
                else outflow += -amount;
                return { name, amount: formatPaise(amount) };
            })
            .sort((a, b) => Math.abs(Number(b.amount)) - Math.abs(Number(a.amount)))
            .slice(0, 12);
        return { inflow: formatPaise(inflow), outflow: formatPaise(outflow), net: formatPaise(inflow - outflow), items };
    };

    const operating = build(sections.operating);
    const investing = build(sections.investing);
    const financing = build(sections.financing);
    const net = rupeesToPaise(operating.net) + rupeesToPaise(investing.net) + rupeesToPaise(financing.net);

    return {
        from: iso(from),
        to: iso(to),
        opening: formatPaise(opening),
        closing: formatPaise(opening + net),
        net: formatPaise(net),
        operating,
        investing,
        financing,
    };
}

export interface TrialBalance {
    asOf: string;
    rows: { accountId: number; name: string; type: AccountType; debit: string; credit: string }[];
    totalDebit: string;
    totalCredit: string;
    balanced: boolean;
}

export async function trialBalance(userId: string, asOf: Date): Promise<TrialBalance> {
    const splits = await loadSplits(userId, new Date('1970-01-01T00:00:00Z'), new Date(`${iso(asOf)}T23:59:59Z`));
    const core = trialBalanceFromBalances(balanceRowsFrom(splits));
    return {
        asOf: iso(asOf),
        rows: core.rows.map((row) => ({
            accountId: row.accountId,
            name: row.name,
            type: row.type,
            debit: formatPaise(row.debit),
            credit: formatPaise(row.credit),
        })),
        totalDebit: formatPaise(core.totalDebit),
        totalCredit: formatPaise(core.totalCredit),
        balanced: core.balanced,
    };
}
