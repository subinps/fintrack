import { prisma } from '../lib/prisma';
import { zonedDateParts } from '../lib/dates';
import { formatPaise, parseDecimalToPaise } from '../lib/money';
import { cashAccounts } from './reporting';
import { planOverview, flattenLines } from './budget-plans';

/** Phase 10: search, insight cards and the monthly digest. */

export interface Insight {
    id: string;
    tone: 'positive' | 'neutral' | 'warning';
    title: string;
    detail: string;
    action?: { label: string; tab: string };
    amount?: string;
}

/** Prose formatter: ₹2,22,803 with Indian digit grouping. */
const rupees = (paise: bigint): string => {
    const negative = paise < 0n;
    const value = Number(negative ? -paise : paise) / 100;
    return `${negative ? '-' : ''}₹${value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
};

const zoneFor = async (userId: string): Promise<string> =>
    (await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }))?.timezone ?? 'Asia/Kolkata';

/** Calendar months as date-only windows, matching how transactions store dates. */
const monthBounds = (offset = 0, timeZone = 'Asia/Kolkata') => {
    const { year, month } = zonedDateParts(new Date(), timeZone);
    const index = month - 1 + offset;
    const startYear = year + Math.floor(index / 12);
    const startMonth = ((index % 12) + 12) % 12 + 1;
    const endYear = startMonth === 12 ? startYear + 1 : startYear;
    const endMonth = startMonth === 12 ? 1 : startMonth + 1;
    return {
        from: new Date(Date.UTC(startYear, startMonth - 1, 1)),
        to: new Date(Date.UTC(endYear, endMonth - 1, 1) - 1),
    };
};

const sumByType = async (userId: string, type: 'INCOME' | 'EXPENSE', from: Date, to: Date): Promise<bigint> => {
    // BE-B5: let Postgres total the splits rather than streaming every row into memory.
    const agg = await prisma.transactionSplit.aggregate({
        where: { account: { userId, type }, transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: from, lte: to } } },
        _sum: { amount: true },
    });
    const total = agg._sum.amount ?? 0n;
    return type === 'INCOME' ? -total : total;
};

export async function insights(userId: string): Promise<{ insights: Insight[]; generatedAt: string }> {
    const zone = await zoneFor(userId);
    const current = monthBounds(0, zone);
    const previous = monthBounds(-1, zone);
    const threeAgo = monthBounds(-3, zone);

    // Month-on-month spending must compare like with like: the running month is
    // only partly over, so compare it against the same number of days last month
    // (day 2 of December against 1–2 December), not against a whole month.
    const { day: elapsedDay } = zonedDateParts(new Date(), zone);
    const previousComparableTo = new Date(previous.from.getTime() + elapsedDay * 86_400_000);
    const previousComparableEnd = previousComparableTo < previous.to ? previousComparableTo : previous.to;

    const [incomeNow, expenseNow, expensePrev, expenseThree, cashIds, runningRules] = await Promise.all([
        sumByType(userId, 'INCOME', current.from, current.to),
        sumByType(userId, 'EXPENSE', current.from, current.to),
        sumByType(userId, 'EXPENSE', previous.from, previousComparableEnd),
        sumByType(userId, 'EXPENSE', threeAgo.from, previous.to),
        cashAccounts(userId),
        prisma.recurringRule.findMany({
            where: { userId, isActive: true, deletedAt: null },
            select: { id: true, name: true, nextRunAt: true, template: true },
            orderBy: { nextRunAt: 'asc' },
        }),
    ]);

    const cards: Insight[] = [];

    if (incomeNow > 0n) {
        const savings = incomeNow - expenseNow;
        const rate = Math.round((Number(savings) / Number(incomeNow)) * 1000) / 10;
        cards.push({
            id: 'savings-rate',
            tone: rate >= 20 ? 'positive' : rate >= 0 ? 'neutral' : 'warning',
            title: `${rate}% saved this month`,
            detail: savings >= 0n
                ? `You kept ${rupees(savings)} of ${rupees(incomeNow)} income.`
                : `You spent ${rupees(-savings)} more than you earned.`,
            action: { label: 'Open reports', tab: 'reports' },
            amount: formatPaise(savings),
        });
    }

    if (expensePrev > 0n) {
        const delta = expenseNow - expensePrev;
        const percent = Math.round((Number(delta) / Number(expensePrev)) * 1000) / 10;
        cards.push({
            id: 'spend-mom',
            tone: delta > 0n ? 'warning' : 'positive',
            title: percent === 0 ? 'Spending is flat month on month' : `Spending ${percent > 0 ? 'up' : 'down'} ${Math.abs(percent)}% vs last month`,
            detail: `${rupees(expenseNow)} in the first ${elapsedDay} ${elapsedDay === 1 ? 'day' : 'days'} of this month against ${rupees(expensePrev)} in the same days last month.`,
            action: { label: 'See categories', tab: 'charts' },
            amount: formatPaise(delta),
        });
    }

    if (expenseThree > 0n) {
        const burn = expenseThree / 3n;
        const cashSplits = await prisma.transactionSplit.findMany({
            where: { accountId: { in: cashIds }, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
            select: { amount: true },
        });
        const cash = cashSplits.reduce((sum, split) => sum + split.amount, 0n);
        if (burn > 0n) {
            const runway = Math.round((Number(cash) / Number(burn)) * 10) / 10;
            cards.push({
                id: 'runway',
                tone: runway < 3 ? 'warning' : runway > 6 ? 'positive' : 'neutral',
                title: `${runway} months of runway`,
                detail: `Liquid cash ${rupees(cash)} covers an average monthly spend of ${rupees(burn)}.`,
                action: { label: 'Review budget', tab: 'budgets' },
            });
        }
    }

    const recurringMonthly = runningRules.length;
    if (recurringMonthly > 0) {
        const next = runningRules[0].nextRunAt.toISOString().slice(0, 10);
        cards.push({
            id: 'recurring',
            tone: 'neutral',
            title: `${recurringMonthly} recurring ${recurringMonthly === 1 ? 'entry' : 'entries'} running`,
            detail: `Next one is “${runningRules[0].name}” on ${next}.`,
            action: { label: 'Open recurring', tab: 'recurring' },
        });
    }

    const overPlans = await planOverview(userId, current.from.toISOString().slice(0, 7));
    for (const plan of overPlans) {
        for (const line of flattenLines(plan.lines)) {
            if (line.warningLevel === 'HARD' && line.effectiveTargetPaise > 0n) {
                cards.push({
                    id: `budget-${plan.id}-${line.id}`,
                    tone: 'warning',
                    title: `${line.label ?? (line.accountNames.join(', ') || plan.name)} is over budget`,
                    detail: `${rupees(line.spentPaise)} spent against ${rupees(line.effectiveTargetPaise)} planned in ${plan.name}.`,
                    action: { label: 'Adjust budget', tab: 'budgets' },
                    amount: formatPaise(line.spentPaise - line.effectiveTargetPaise),
                });
            }
        }
    }

    return { insights: cards.slice(0, 6), generatedAt: new Date().toISOString() };
}

export interface SearchResults {
    query: string;
    transactions: { id: number; date: string; description: string; amount: string; accountName: string | null; tags: string[] }[];
    accounts: { id: number; name: string; type: string; balance: string }[];
    totals: { transactions: number; accounts: number };
}

/** Literal, case-insensitive containment: % and _ in a query are text, not LIKE wildcards. */
export function literalContains(haystack: string, term: string): boolean {
    return haystack.toLowerCase().includes(term.toLowerCase());
}

export async function search(userId: string, query: string): Promise<SearchResults> {
    const term = query.trim();
    if (term.length < 2) return { query: term, transactions: [], accounts: [], totals: { transactions: 0, accounts: 0 } };

    const numericText = term.replace(/[^\d.]/g, '');
    let amountFilter: bigint | null = null;
    if (/^\d+(\.\d{1,2})?$/.test(numericText)) {
        try {
            const parsed = parseDecimalToPaise(numericText);
            amountFilter = parsed > 0n ? parsed : null;
        } catch {
            amountFilter = null;
        }
    }

    const [transactions, accounts] = await Promise.all([
        prisma.transaction.findMany({
            where: {
                userId,
                status: 'COMPLETED', deletedAt: null,
                OR: [
                    { description: { contains: term, mode: 'insensitive' } },
                    { tags: { has: term.toLowerCase() } },
                    ...(amountFilter !== null
                        ? [{ splits: { some: { amount: { in: [amountFilter, -amountFilter] } } } }]
                        : []),
                ],
            },
            include: { splits: { include: { account: { select: { name: true, type: true } } } } },
            orderBy: { date: 'desc' },
            take: 100,
        }),
        prisma.account.findMany({
            where: { userId, deletedAt: null, name: { contains: term, mode: 'insensitive' } },
            take: 32,
        }),
    ]);

    // `contains` compiles to LIKE, where % and _ in the query act as wildcards.
    // Re-check literally so "100%" finds "100%" and not everything.
    const literalTransactions = transactions
        .filter(
            (transaction) =>
                literalContains(transaction.description, term) ||
                transaction.tags.some((tag) => tag.toLowerCase() === term.toLowerCase()) ||
                (amountFilter !== null &&
                    transaction.splits.some((split) => split.amount === amountFilter || split.amount === -amountFilter))
        )
        .slice(0, 25);
    const literalAccounts = accounts.filter((account) => literalContains(account.name, term)).slice(0, 8);

    const balanceRows = await prisma.transactionSplit.groupBy({
        by: ['accountId'],
        where: { accountId: { in: literalAccounts.map((account) => account.id) }, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
        _sum: { amount: true },
    });
    const balances = new Map(balanceRows.map((row) => [row.accountId, row._sum.amount ?? 0n]));

    return {
        query: term,
        transactions: literalTransactions.map((transaction) => {
            const main = transaction.splits.find((split) => split.account.type !== 'INCOME' && split.account.type !== 'EXPENSE') ?? transaction.splits[0];
            return {
                id: transaction.id,
                date: transaction.date.toISOString().slice(0, 10),
                description: transaction.description,
                amount: formatPaise(main?.amount ?? 0n),
                accountName: main?.account.name ?? null,
                tags: transaction.tags,
            };
        }),
        accounts: literalAccounts.map((account) => ({
            id: account.id,
            name: account.name,
            type: account.type,
            balance: formatPaise(balances.get(account.id) ?? 0n),
        })),
        totals: { transactions: literalTransactions.length, accounts: literalAccounts.length },
    };
}

export async function digest(userId: string) {
    const zone = await zoneFor(userId);
    const { from, to } = monthBounds(0, zone);
    const { from: prevFrom, to: prevTo } = monthBounds(-1, zone);
    const [income, expense, prevExpense, topCategories] = await Promise.all([
        sumByType(userId, 'INCOME', from, to),
        sumByType(userId, 'EXPENSE', from, to),
        sumByType(userId, 'EXPENSE', prevFrom, prevTo),
        prisma.transactionSplit.groupBy({
            by: ['accountId'],
            where: { account: { userId, type: 'EXPENSE' }, transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: from, lte: to } } },
            _sum: { amount: true },
            orderBy: { _sum: { amount: 'desc' } },
            take: 5,
        }),
    ]);
    const names = await prisma.account.findMany({ where: { id: { in: topCategories.map((row) => row.accountId) } }, select: { id: true, name: true } });
    const nameById = new Map(names.map((account) => [account.id, account.name]));
    return {
        month: from.toISOString().slice(0, 7),
        income: formatPaise(income),
        expense: formatPaise(expense),
        net: formatPaise(income - expense),
        previousExpense: formatPaise(prevExpense),
        changePercent: prevExpense > 0n ? Math.round((Number(expense - prevExpense) / Number(prevExpense)) * 1000) / 10 : null,
        topCategories: topCategories.map((row) => ({ name: nameById.get(row.accountId) ?? 'Unknown', amount: formatPaise(row._sum.amount ?? 0n) })),
    };
}
