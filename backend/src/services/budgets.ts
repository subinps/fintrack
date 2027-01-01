import { Prisma, type Budget, type BudgetItem } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { createNotification } from './notifications';
import { dayKey, startOfUtcDay } from './recurring';
import { calendarDay } from '../lib/dates';
import { formatPaise } from '../lib/money';
import { featureKeys, matchesAnyKey, subTypeLabel } from '../lib/categories';
import { accountMatchesCategoryKeys, normaliseCategoryKeys, planOverview } from './budget-plans';
import { computeStatementCycle } from './loans';

/** Accounts every "safe to spend" figure treats as spendable cash. */
const LIQUID_KEYS = featureKeys('Liquid cash');

export type BudgetPeriod = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'CUSTOM';
export type BudgetType = 'FIXED' | 'PERCENT_INCOME' | 'ZERO_BASED' | 'ENVELOPE';

export interface PeriodWindow {
    start: Date;
    end: Date;
}

const MONTHS_IN_YEAR = 12;

/**
 * The window "now" falls in on the user's own calendar.
 *
 * Windows are built from UTC midnights because transaction dates are stored that way,
 * but the day "now" belongs to must be the user's: at 04:00 on the 1st in IST the UTC
 * clock still says the last day of the previous month, which showed last month's budget.
 */
export function windowForUser(
    period: BudgetPeriod,
    now: Date,
    timeZone: string,
    budget?: Pick<Budget, 'startDate' | 'endDate'>
): PeriodWindow {
    return windowContaining(period, calendarDay(now, timeZone), budget);
}

async function timeZoneOf(userId: string): Promise<string> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    return user?.timezone || 'Asia/Kolkata';
}

/** The day "now" belongs to on the owner's calendar, as the UTC midnight those windows use. */
async function userDay(userId: string, now: Date): Promise<Date> {
    return calendarDay(now, await timeZoneOf(userId));
}

function startOfWeek(date: Date): Date {
    const start = startOfUtcDay(date);
    const day = start.getUTCDay(); // 0 Sun .. 6 Sat
    const offset = (day + 6) % 7; // Monday = 0
    return new Date(start.getTime() - offset * 86_400_000);
}

function addMonths(date: Date, months: number): Date {
    const result = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
    return result;
}

function alignedMonthStart(date: Date): Date {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

/** The period that contains `date`, aligned to calendar boundaries (custom budgets use their own range). */
export function windowContaining(period: BudgetPeriod, date: Date, budget?: Pick<Budget, 'startDate' | 'endDate'>): PeriodWindow {
    const day = startOfUtcDay(date);
    switch (period) {
        case 'WEEKLY': {
            const start = startOfWeek(day);
            return { start, end: new Date(start.getTime() + 7 * 86_400_000) };
        }
        case 'MONTHLY': {
            const start = alignedMonthStart(day);
            return { start, end: addMonths(start, 1) };
        }
        case 'QUARTERLY': {
            const start = new Date(Date.UTC(day.getUTCFullYear(), Math.floor(day.getUTCMonth() / 3) * 3, 1));
            return { start, end: addMonths(start, 3) };
        }
        case 'YEARLY': {
            const start = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
            return { start, end: new Date(Date.UTC(day.getUTCFullYear() + 1, 0, 1)) };
        }
        case 'CUSTOM':
        default: {
            const start = budget ? startOfUtcDay(budget.startDate) : alignedMonthStart(day);
            // endDate is inclusive for the user; windows are [start, end) so add a day.
            const end = budget?.endDate ? new Date(startOfUtcDay(budget.endDate).getTime() + 86_400_000) : new Date(start.getTime() + 30 * 86_400_000);
            return { start, end: end.getTime() > start.getTime() ? end : new Date(start.getTime() + 86_400_000) };
        }
    }
}

/** Chronological windows of this budget before the one containing `date` (most recent first, capped). */
export function previousWindows(period: BudgetPeriod, date: Date, budget: Pick<Budget, 'startDate' | 'endDate'>, maxPeriods = 24): PeriodWindow[] {
    const windows: PeriodWindow[] = [];
    let cursor = windowContaining(period, date, budget).start;
    const notBefore = startOfUtcDay(budget.startDate);

    for (let guard = 0; guard < maxPeriods; guard += 1) {
        if (cursor.getTime() <= notBefore.getTime()) break;
        const previousEnd = cursor;
        const previous = windowContaining(period, new Date(cursor.getTime() - 86_400_000), budget);
        if (previous.start.getTime() >= previousEnd.getTime()) break;
        windows.push({ start: previous.start, end: previousEnd });
        cursor = previous.start;
    }

    return windows;
}

export function daysBetween(from: Date, to: Date): number {
    return Math.max(0, Math.ceil((startOfUtcDay(to).getTime() - startOfUtcDay(from).getTime()) / 86_400_000));
}

/**
 * Net movement on matched accounts or categories: positive means money spent.
 * Expense accounts debit with positive amounts; asset/liability outflows are credits (negative).
 */
async function spendInWindow(
    userId: string,
    matchedAccountIds: number[],
    accounts: Map<number, AccountInfo>,
    tag: string | null,
    window: PeriodWindow
): Promise<bigint> {
    if (matchedAccountIds.length === 0 && !tag) return 0n;

    const baseTxWhere: Prisma.TransactionWhereInput = {
        userId,
        status: 'COMPLETED',
        deletedAt: null,
        date: { gte: window.start, lt: window.end },
        ...(tag ? { tags: { has: tag } } : {}),
    };

    if (matchedAccountIds.length === 0) {
        const aggregate = await prisma.transactionSplit.aggregate({
            where: {
                transaction: baseTxWhere,
                account: { userId, type: 'EXPENSE' },
            },
            _sum: { amount: true },
        });
        return aggregate._sum.amount ?? 0n;
    }

    if (matchedAccountIds.length === 1) {
        const singleId = matchedAccountIds[0];
        const aggregate = await prisma.transactionSplit.aggregate({
            where: {
                transaction: baseTxWhere,
                accountId: singleId,
                account: { userId },
            },
            _sum: { amount: true },
        });
        const sum = aggregate._sum.amount ?? 0n;
        const type = accounts.get(singleId)?.type ?? null;
        return type && type !== 'EXPENSE' ? -sum : sum;
    }

    const grouped = await prisma.transactionSplit.groupBy({
        by: ['accountId'],
        where: {
            transaction: baseTxWhere,
            accountId: { in: matchedAccountIds },
            account: { userId },
        },
        _sum: { amount: true },
    });
    let total = 0n;
    for (const row of grouped) {
        const sum = row._sum.amount ?? 0n;
        const type = accounts.get(row.accountId)?.type ?? null;
        total += type && type !== 'EXPENSE' ? -sum : sum;
    }
    return total;
}

/** Income posted in the period, used by PERCENT_INCOME budgets and summaries. */
export async function incomeInWindow(userId: string, window: PeriodWindow): Promise<bigint> {
    const aggregate = await prisma.transactionSplit.aggregate({
        where: {
            account: { userId, type: 'INCOME' },
            transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: window.start, lt: window.end } },
        },
        _sum: { amount: true },
    });
    return -(aggregate._sum.amount ?? 0n);
}

export async function expenseInWindow(userId: string, window: PeriodWindow): Promise<bigint> {
    const aggregate = await prisma.transactionSplit.aggregate({
        where: {
            account: { userId, type: 'EXPENSE' },
            transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: window.start, lt: window.end } },
        },
        _sum: { amount: true },
    });
    return aggregate._sum.amount ?? 0n;
}

function baseLimit(item: Pick<BudgetItem, 'amountPaise' | 'percent'>, type: BudgetType, income: bigint): bigint {
    if (type === 'PERCENT_INCOME' && item.percent != null) {
        const scaled = BigInt(Math.round(item.percent * 10_000)); // percent * 1e4
        const num = income * scaled;
        const den = 1_000_000n;
        return num >= 0n ? (num + den / 2n) / den : num / den;
    }
    return item.amountPaise;
}

/** chronological rollover. Each month's limit is base + carry-in; carry-out clamps at 0 (cap at the end). */
export function rolloverCarry(base: bigint, priorSpendsOldestFirst: bigint[], cap: bigint | null): bigint {
    let carry = 0n;
    for (const spent of priorSpendsOldestFirst) {
        const remaining = base + carry - spent;
        carry = remaining > 0n ? remaining : 0n;
    }
    if (cap != null && carry > cap) carry = cap;
    return carry;
}

interface AccountInfo {
    type: string;
    name: string;
    subType: string | null;
    deletedAt: Date | null;
}

async function accountIndex(userId: string): Promise<Map<number, AccountInfo>> {
    const accounts = await prisma.account.findMany({
        where: { userId },
        select: { id: true, name: true, type: true, subType: true, deletedAt: true },
    });
    return new Map(
        accounts.map((account) => [
            account.id,
            { type: account.type, name: account.name, subType: account.subType, deletedAt: account.deletedAt },
        ]),
    );
}

function pinnedAccountIdsOf(item: Pick<BudgetItem, 'accountId' | 'accountIds'>): number[] {
    const raw = [...(item.accountIds ?? []), ...(item.accountId ? [item.accountId] : [])];
    return [...new Set(raw.filter((id) => Number.isInteger(id) && id > 0))];
}

function resolveItemAccountIds(
    item: Pick<BudgetItem, 'accountId' | 'accountIds' | 'categoryKeys'>,
    accounts: Map<number, AccountInfo>,
): number[] {
    const resolved = new Set<number>(pinnedAccountIdsOf(item));
    const keys = normaliseCategoryKeys(item.categoryKeys);
    if (keys.length > 0) {
        const keySet = new Set(keys);
        for (const [accountId, account] of accounts) {
            if (!resolved.has(accountId) && accountMatchesCategoryKeys(account, keySet)) {
                resolved.add(accountId);
            }
        }
    }
    return [...resolved];
}

interface TemplateLine {
    accountId: number;
    amountPaise: string;
}

/**
 * Pending recurring bills in the rest of the period, totalled per account.
 * One query per budget instead of one per item (see BE-B3).
 */
async function upcomingByAccount(userId: string, window: PeriodWindow, now: Date): Promise<Map<number, bigint>> {
    const totals = new Map<number, bigint>();
    const from = now.getTime() > window.start.getTime() ? startOfUtcDay(now) : window.start;
    if (from.getTime() >= window.end.getTime()) return totals;

    const occurrences = await prisma.recurringOccurrence.findMany({
        where: {
            rule: { userId, isActive: true },
            status: 'PENDING',
            dueDate: { gte: from, lt: window.end },
        },
        include: { rule: { select: { template: true } } },
    });

    for (const occurrence of occurrences) {
        const edited = (occurrence as { lines?: TemplateLine[] | null }).lines;
        const template = occurrence.rule.template as unknown as { lines?: TemplateLine[] } | null;
        for (const line of edited ?? template?.lines ?? []) {
            const accountId = Number(line.accountId);
            const amount = BigInt(line.amountPaise);
            // budget items key on the EXPENSE account - the positive (debit) line.
            if (amount <= 0n) continue;
            totals.set(accountId, (totals.get(accountId) ?? 0n) + amount);
        }
    }
    return totals;
}

/** Run async work over a list with a fixed number of workers in flight. */
async function mapWithConcurrency<T, R>(values: T[], limit: number, fn: (value: T) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(values.length);
    let cursor = 0;
    const worker = async (): Promise<void> => {
        while (cursor < values.length) {
            const index = cursor;
            cursor += 1;
            results[index] = await fn(values[index]);
        }
    };
    const workers = Array.from({ length: Math.max(1, Math.min(limit, values.length)) }, worker);
    await Promise.all(workers);
    return results;
}

export interface ItemStatus {
    id: string;
    name: string;
    accountId: number | null;
    accountName: string | null;
    accountIds: number[];
    accountNames: string[];
    categoryKeys: string[];
    categoryNames: string[];
    tag: string | null;
    amountPaise: bigint;
    percent: number | null;
    limitPaise: bigint;
    spentPaise: bigint;
    rolloverPaise: bigint;
    remainingPaise: bigint;
    percentUsed: number;
    dailyAllowancePaise: bigint;
    projectedSpendPaise: bigint;
    upcomingPaise: bigint;
    pace: 'ON_TRACK' | 'WATCH' | 'OVER';
    alertAt: number[];
    parentId: string | null;
    children: ItemStatus[];
}

export interface BudgetStatus {
    id: string;
    name: string;
    period: BudgetPeriod;
    type: BudgetType;
    rollover: boolean;
    rolloverCapPaise: bigint | null;
    startDate: Date;
    endDate: Date | null;
    periodStart: Date;
    periodEnd: Date;
    daysLeft: number;
    totalLimitPaise: bigint;
    totalSpentPaise: bigint;
    totalRemainingPaise: bigint;
    percentUsed: number;
    rolloverPaise: bigint;
    incomePaise: bigint;
    unallocatedPaise: bigint | null;
    projectedOverspendPaise: bigint;
    pace: 'ON_TRACK' | 'WATCH' | 'OVER';
    items: ItemStatus[];
}

function paceFor(percentUsed: number, elapsedShare: number): 'ON_TRACK' | 'WATCH' | 'OVER' {
    if (percentUsed > 100) return 'OVER';
    if (percentUsed > elapsedShare * 100 + 12) return 'WATCH';
    return 'ON_TRACK';
}

export async function computeBudgetStatus(
    userId: string,
    budget: Budget & { items: BudgetItem[] },
    now: Date = new Date(),
    accounts?: Map<number, AccountInfo>
): Promise<BudgetStatus> {
    const today = await userDay(userId, now);
    const window = windowContaining(budget.period as BudgetPeriod, today, budget);
    const type = budget.type as BudgetType;
    const [income, index] = await Promise.all([incomeInWindow(userId, window), accounts ?? accountIndex(userId)]);

    const totalDays = Math.max(1, daysBetween(window.start, window.end));
    const elapsedDays = Math.min(totalDays, Math.max(0, daysBetween(window.start, now)));
    const elapsedShare = totalDays === 0 ? 1 : elapsedDays / totalDays;
    const daysLeft = Math.max(0, totalDays - elapsedDays);

    const priorWindows = previousWindows(budget.period as BudgetPeriod, budget.startDate > today ? budget.startDate : today, budget);

    // BE-B3: every (matchedAccountIds, tag, window) combination is fetched once, concurrently,
    // instead of one sequential aggregate per item (and per prior window when rollover is on).
    const plan = budget.items.filter((item, index) => budget.items.findIndex((other) => other.id === item.id) === index);
    const resolvedByItemId = new Map<string, number[]>(
        plan.map((item) => [item.id, resolveItemAccountIds(item, index)]),
    );
    const targetKeyFor = (item: BudgetItem, target: PeriodWindow): string => {
        const ids = resolvedByItemId.get(item.id) ?? [];
        return `${ids.length ? [...ids].sort((a, b) => a - b).join(',') : 'expense'}|${item.tag ?? ''}|${target.start.getTime()}|${target.end.getTime()}`;
    };
    const spendTargets = new Map<string, { matchedAccountIds: number[]; tag: string | null; window: PeriodWindow }>();
    const windowsFor = (rolloverOn: boolean): PeriodWindow[] => (rolloverOn ? [window, ...priorWindows] : [window]);
    for (const item of plan) {
        const matchedAccountIds = resolvedByItemId.get(item.id) ?? [];
        for (const target of windowsFor(budget.rollover)) {
            const key = targetKeyFor(item, target);
            if (!spendTargets.has(key)) spendTargets.set(key, { matchedAccountIds, tag: item.tag, window: target });
        }
    }
    const spendEntries = [...spendTargets.entries()];
    const spendValues = await mapWithConcurrency(spendEntries, 6, ([, target]) =>
        spendInWindow(userId, target.matchedAccountIds, index, target.tag, target.window)
    );
    const spendByKey = new Map(spendEntries.map(([key], idx) => [key, spendValues[idx]]));
    const spentFor = (item: BudgetItem, target: PeriodWindow): bigint =>
        spendByKey.get(targetKeyFor(item, target)) ?? 0n;
    const upcomingTotals = await upcomingByAccount(userId, window, now);

    const seen = new Set<string>();
    const items: ItemStatus[] = [];

    for (const item of plan) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);

        const pinnedIds = pinnedAccountIdsOf(item);
        const matchedIds = resolvedByItemId.get(item.id) ?? pinnedIds;
        const categoryKeys = normaliseCategoryKeys(item.categoryKeys);
        const categoryNames = categoryKeys.map((key) => subTypeLabel(key));
        const matchedNames = matchedIds.map((id) => index.get(id)?.name).filter((name): name is string => Boolean(name));
        const primaryId = pinnedIds[0] ?? item.accountId ?? null;
        const primaryInfo = primaryId ? index.get(primaryId) : undefined;
        const base = baseLimit(item, type, income);
        const spent = spentFor(item, window);

        let rollover = 0n;
        if (budget.rollover) {
            const oldestFirst = [...priorWindows].reverse();
            rollover = rolloverCarry(base, oldestFirst.map((prior) => spentFor(item, prior)), budget.rolloverCapPaise);
        }

        const limit = base + rollover;
        const remaining = limit - spent;
        const percentUsed = limit > 0n ? Number((spent * 10_000n) / limit) / 100 : spent > 0n ? 100 : 0;
        const projected = elapsedDays > 0 ? (spent * BigInt(totalDays)) / BigInt(elapsedDays) : spent;
        const upcoming = matchedIds.reduce((sum, id) => sum + (upcomingTotals.get(id) ?? 0n), 0n);

        items.push({
            id: item.id,
            name:
                item.name ??
                (categoryNames.length > 0 ? categoryNames.join(', ') : null) ??
                (matchedNames.length > 0 ? matchedNames.join(', ') : null) ??
                item.tag ??
                'Unnamed category',
            accountId: primaryId,
            accountName: matchedNames.length > 0 ? matchedNames.join(', ') : primaryInfo?.name ?? null,
            accountIds: pinnedIds,
            accountNames: matchedNames,
            categoryKeys,
            categoryNames,
            tag: item.tag,
            amountPaise: item.amountPaise,
            percent: item.percent,
            limitPaise: limit,
            spentPaise: spent,
            rolloverPaise: rollover,
            remainingPaise: remaining,
            percentUsed,
            dailyAllowancePaise: daysLeft > 0 && remaining > 0n ? remaining / BigInt(daysLeft) : 0n,
            projectedSpendPaise: projected,
            upcomingPaise: upcoming,
            pace: paceFor(percentUsed, elapsedShare),
            alertAt: item.alertAt,
            parentId: item.parentId,
            children: [],
        });
    }

    // Nest children under their parents; orphaned items stay at the top level.
    const byId = new Map(items.map((item) => [item.id, item]));
    const roots: ItemStatus[] = [];
    for (const item of items) {
        const parent = item.parentId ? byId.get(item.parentId) : undefined;
        if (parent) parent.children.push(item);
        else roots.push(item);
    }
    const rollUp = (item: ItemStatus): ItemStatus => {
        item.children = item.children.map(rollUp);
        for (const child of item.children) {
            item.limitPaise += child.limitPaise;
            item.spentPaise += child.spentPaise;
            item.remainingPaise += child.remainingPaise;
            item.projectedSpendPaise += child.projectedSpendPaise;
            item.upcomingPaise += child.upcomingPaise;
            item.rolloverPaise += child.rolloverPaise;
        }
        item.percentUsed = item.limitPaise > 0n ? Number((item.spentPaise * 10_000n) / item.limitPaise) / 100 : item.spentPaise > 0n ? 100 : 0;
        item.dailyAllowancePaise = daysLeft > 0 && item.remainingPaise > 0n ? item.remainingPaise / BigInt(daysLeft) : 0n;
        item.pace = paceFor(item.percentUsed, elapsedShare);
        return item;
    };

    const nested = roots.map(rollUp);
    const totalLimit = nested.reduce((sum, item) => sum + item.limitPaise, 0n);
    const totalSpent = nested.reduce((sum, item) => sum + item.spentPaise, 0n);
    const totalRollover = nested.reduce((sum, item) => sum + item.rolloverPaise, 0n);
    const totalRemaining = totalLimit - totalSpent;
    const percentUsed = totalLimit > 0n ? Number((totalSpent * 10_000n) / totalLimit) / 100 : totalSpent > 0n ? 100 : 0;
    const projectedSpend = nested.reduce((sum, item) => sum + item.projectedSpendPaise, 0n);
    const projectedOverspend = projectedSpend > totalLimit ? projectedSpend - totalLimit : 0n;

    return {
        id: budget.id,
        name: budget.name,
        period: budget.period as BudgetPeriod,
        type,
        rollover: budget.rollover,
        rolloverCapPaise: budget.rolloverCapPaise,
        startDate: budget.startDate,
        endDate: budget.endDate,
        periodStart: window.start,
        periodEnd: window.end,
        daysLeft,
        totalLimitPaise: totalLimit,
        totalSpentPaise: totalSpent,
        totalRemainingPaise: totalRemaining,
        percentUsed,
        rolloverPaise: totalRollover,
        incomePaise: income,
        unallocatedPaise: type === 'ZERO_BASED' ? income - totalLimit : null,
        projectedOverspendPaise: projectedOverspend,
        pace: paceFor(percentUsed, elapsedShare),
        items: nested,
    };
}

/** All active budgets with live progress, for the budgets tab. */
export async function budgetOverview(userId: string, now: Date = new Date()): Promise<BudgetStatus[]> {
    const budgets = await prisma.budget.findMany({
        where: { userId, deletedAt: null },
        include: { items: true },
        orderBy: { createdAt: 'asc' },
    });
    const index = await accountIndex(userId);
    const today = calendarDay(now, await timeZoneOf(userId));
    const statuses: BudgetStatus[] = [];
    for (const budget of budgets) statuses.push(await computeBudgetStatus(userId, budget, today, index));
    return statuses;
}

interface ThresholdCopy {
    threshold: number;
    title: string;
    body: (name: string, spent: string, limit: string) => string;
}

const THRESHOLDS: ThresholdCopy[] = [
    { threshold: 50, title: 'Half of a budget is spent', body: (name, spent, limit) => `${name}: ${spent} of ${limit} used (50%).` },
    { threshold: 80, title: 'A budget is nearly used up', body: (name, spent, limit) => `${name}: ${spent} of ${limit} used (80%).` },
    { threshold: 100, title: 'A budget is at its limit', body: (name, spent, limit) => `${name}: ${spent} of ${limit} used. New spending is over budget.` },
    { threshold: 101, title: 'A budget is over', body: (name, spent, limit) => `${name}: ${spent} against a ${limit} budget.` },
];

/**
 * Fires threshold notifications once per item, period and threshold.
 * Called after every ledger change that can move spending, so alerts are near-real-time.
 */
export async function evaluateBudgetAlerts(userId: string, now: Date = new Date()): Promise<number> {
    const budgets = await prisma.budget.findMany({ where: { userId, deletedAt: null }, include: { items: true } });
    if (budgets.length === 0) return 0;

    const index = await accountIndex(userId);
    const statuses = await Promise.all(budgets.map((budget) => computeBudgetStatus(userId, budget, now, index)));

    const candidates: { itemId: string; itemName: string; periodStart: Date; threshold: number; spentPaise: bigint; limitPaise: bigint }[] = [];
    for (const status of statuses) {
        const flat: { item: ItemStatus; parentCrossed: Set<number> }[] = [];
        const walk = (items: ItemStatus[], parentCrossed: Set<number>) => items.forEach((item) => {
            flat.push({ item, parentCrossed });
            const own = new Set<number>();
            for (const threshold of item.alertAt ?? [50, 80, 100]) if (item.percentUsed >= threshold) own.add(threshold);
            if (item.spentPaise > item.limitPaise) own.add(101);
            walk(item.children, own);
        });
        walk(status.items, new Set());

        for (const { item, parentCrossed } of flat) {
            if (item.limitPaise <= 0n) continue;
            const crossed = new Set<number>();
            for (const threshold of item.alertAt ?? [50, 80, 100]) {
                if (item.percentUsed >= threshold) crossed.add(threshold);
            }
            if (item.spentPaise > item.limitPaise) crossed.add(101);
            // a parent that already alerted at this threshold covers its children.
            for (const threshold of [...crossed]) if (parentCrossed.has(threshold)) crossed.delete(threshold);
            for (const threshold of crossed) {
                candidates.push({
                    itemId: item.id,
                    itemName: item.name,
                    periodStart: status.periodStart,
                    threshold,
                    spentPaise: item.spentPaise,
                    limitPaise: item.limitPaise,
                });
            }
        }
    }

    if (candidates.length === 0) return 0;

    const existingLogs = await prisma.budgetAlertLog.findMany({
        where: {
            itemId: { in: [...new Set(candidates.map((c) => c.itemId))] },
            periodStart: { in: [...new Set(candidates.map((c) => c.periodStart))] },
        },
        select: { itemId: true, periodStart: true, threshold: true },
    });
    const logged = new Set(existingLogs.map((l) => `${l.itemId}:${l.periodStart.getTime()}:${l.threshold}`));
    const fresh = candidates.filter((c) => !logged.has(`${c.itemId}:${c.periodStart.getTime()}:${c.threshold}`));
    if (fresh.length === 0) return 0;

    // Claim each alert atomically; notify only rows this run actually inserted.
    const inserted: typeof fresh = [];
    for (const c of fresh) {
        try {
            await prisma.budgetAlertLog.create({ data: { itemId: c.itemId, periodStart: c.periodStart, threshold: c.threshold } });
            inserted.push(c);
        } catch (error) {
            const code = (error as { code?: string }).code;
            if (code !== 'P2002') throw error;
        }
    }
    if (inserted.length === 0) return 0;

    await Promise.all(
        inserted.map((c) => {
            const copy = THRESHOLDS.find((entry) => entry.threshold === c.threshold) ?? THRESHOLDS[THRESHOLDS.length - 1];
            return createNotification({
                userId,
                type: 'BUDGET',
                title: copy.title,
                body: copy.body(c.itemName, `₹${formatPaise(c.spentPaise)}`, `₹${formatPaise(c.limitPaise)}`),
                href: '/?tab=budgets',
            });
        }),
    );

    return inserted.length;
}

export interface SafeToSpend {
    liquidPaise: bigint;
    reservedBudgetPaise: bigint;
    upcomingBillsPaise: bigint;
    debtDuesPaise: bigint;
    safeToSpendPaise: bigint;
    horizonDays: number;
}

export async function safeToSpend(userId: string, horizonDays = 30, now: Date = new Date()): Promise<SafeToSpend> {
    const [accounts, user] = await Promise.all([
        prisma.account.findMany({
            where: { userId, deletedAt: null },
            select: { id: true, type: true, subType: true, dueDate: true, emiPaise: true, dueDay: true, statementDay: true },
        }),
        prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }),
    ]);
    const zone = user?.timezone ?? 'Asia/Kolkata';
    const accountTypeById = new Map(accounts.map((a) => [a.id, a.type]));
    const liquidIds = accounts
        .filter((account) => account.type === 'ASSET' && matchesAnyKey('ASSET', account.subType, LIQUID_KEYS))
        .map((account) => account.id);
    const todayStart = startOfUtcDay(now);
    const horizonEnd = new Date(now.getTime() + horizonDays * 86_400_000);
    const liabilityAccounts = accounts.filter((account) => account.type === 'LIABILITY');
    const dueSoonIds = liabilityAccounts.map((account) => account.id);
    const statementCardIds = liabilityAccounts
        .filter((account) => matchesAnyKey('LIABILITY', account.subType, ['credit-card', 'overdraft']) && Boolean(account.statementDay))
        .map((account) => account.id);

    const [liquidAgg, budgets, plans, occurrences, upcomingRules, debtRows, cardSplits] = await Promise.all([
        liquidIds.length > 0
            ? prisma.transactionSplit.aggregate({
                  where: { accountId: { in: liquidIds }, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
                  _sum: { amount: true },
              })
            : Promise.resolve({ _sum: { amount: 0n } }),
        budgetOverview(userId, now),
        planOverview(userId, undefined, now).catch(() => []),
        prisma.recurringOccurrence.findMany({
            where: {
                rule: { userId, isActive: true, deletedAt: null },
                status: 'PENDING',
                dueDate: { gte: todayStart, lt: horizonEnd },
            },
            include: { rule: { select: { id: true, template: true } } },
        }),
        prisma.recurringRule.findMany({
            where: {
                userId,
                isActive: true,
                deletedAt: null,
                nextRunAt: { gte: todayStart, lt: horizonEnd },
            },
            select: { id: true, nextRunAt: true, template: true },
        }),
        dueSoonIds.length > 0
            ? prisma.transactionSplit.groupBy({
                  by: ['accountId'],
                  where: {
                      accountId: { in: dueSoonIds },
                      account: { userId },
                      transaction: { userId, status: 'COMPLETED', deletedAt: null },
                  },
                  _sum: { amount: true },
              })
            : Promise.resolve([]),
        statementCardIds.length > 0
            ? prisma.transactionSplit.findMany({
                  where: {
                      accountId: { in: statementCardIds },
                      account: { userId },
                      transaction: { userId, status: 'COMPLETED', deletedAt: null },
                  },
                  select: { accountId: true, amount: true, transaction: { select: { date: true } } },
              })
            : Promise.resolve([]),
    ]);

    const liquid = liquidAgg._sum.amount ?? 0n;

    // Reserve per expense account/tag/category across BOTH envelopes and active monthly plans,
    // taking the MAX on overlapping keys instead of double-counting the same budget.
    const reservedByKey = new Map<string, bigint>();
    const flatten = (items: ItemStatus[]): ItemStatus[] => items.flatMap((i) => [i, ...flatten(i.children)]);
    for (const budget of budgets) {
        for (const item of flatten(budget.items)) {
            if (item.remainingPaise <= 0n) continue;
            const key = item.accountId ? `acc:${item.accountId}` : item.tag ? `tag:${item.tag}` : `item:${item.id}`;
            const prev = reservedByKey.get(key) ?? 0n;
            if (item.remainingPaise > prev) reservedByKey.set(key, item.remainingPaise);
        }
    }
    for (const plan of plans) {
        for (const line of plan.lines) {
            if (line.parentId || line.remainingPaise <= 0n) continue;
            const key =
                line.accountIds.length === 1
                    ? `acc:${line.accountIds[0]}`
                    : `planLine:${line.id}`;
            const prev = reservedByKey.get(key) ?? 0n;
            if (line.remainingPaise > prev) reservedByKey.set(key, line.remainingPaise);
        }
    }
    const reserved = [...reservedByKey.values()].reduce((sum, v) => sum + v, 0n);

    // Upcoming bills: ONLY count positive debits to EXPENSE accounts (never INCOME or internal transfers).
    // Include both materialized PENDING occurrences and active rules whose nextRunAt falls in the window.
    const seenRuleDay = new Set<string>();
    const billsByAccount = new Map<number, bigint>();
    const addBillLines = (lines: TemplateLine[] | undefined) => {
        for (const line of lines ?? []) {
            const accId = Number(line.accountId);
            if (accountTypeById.get(accId) !== 'EXPENSE') continue;
            let amount = 0n;
            try {
                amount = BigInt(line.amountPaise);
            } catch {
                continue;
            }
            if (amount > 0n) billsByAccount.set(accId, (billsByAccount.get(accId) ?? 0n) + amount);
        }
    };
    for (const occurrence of occurrences) {
        seenRuleDay.add(`${occurrence.rule.id}:${dayKey(occurrence.dueDate)}`);
        const edited = (occurrence as { lines?: TemplateLine[] | null }).lines;
        const template = occurrence.rule.template as unknown as { lines?: TemplateLine[] } | null;
        addBillLines(edited ?? template?.lines);
    }
    for (const rule of upcomingRules) {
        const key = `${rule.id}:${dayKey(rule.nextRunAt)}`;
        if (seenRuleDay.has(key)) continue;
        seenRuleDay.add(key);
        const template = rule.template as unknown as { lines?: TemplateLine[] } | null;
        addBillLines(template?.lines);
    }
    let bills = 0n;
    for (const [accountId, bill] of billsByAccount) {
        const covered = reservedByKey.get(`acc:${accountId}`) ?? 0n;
        bills += bill > covered ? bill - covered : 0n;
    }

    // Amortising liabilities reserve the next EMI, never the full principal.
    // Credit cards with a statementDay reserve ONLY the unpaid generated bill
    // (balance till the previous statement date minus payments since), never
    // unbilled spends posted after generation date.
    const owedById = new Map(debtRows.map((row: { accountId: number; _sum: { amount: bigint | null } }) => [row.accountId, -(row._sum.amount ?? 0n)]));
    const cardSplitsById = new Map<number, { amount: bigint; date: Date }[]>();
    for (const split of cardSplits) {
        const list = cardSplitsById.get(split.accountId) ?? [];
        list.push({ amount: split.amount, date: split.transaction.date });
        cardSplitsById.set(split.accountId, list);
    }
    let debts = 0n;
    for (const account of liabilityAccounts) {
        const owed = owedById.get(account.id) ?? 0n;
        if (owed <= 0n) continue;
        const due = account.dueDate?.getTime();
        const pastDue = due !== undefined && due < startOfUtcDay(now).getTime();
        const dueWithinHorizon = due !== undefined && due < horizonEnd.getTime();
        const revolving = matchesAnyKey('LIABILITY', account.subType, ['credit-card', 'overdraft']);
        if (account.emiPaise && account.emiPaise > 0n) {
            if (pastDue || dueWithinHorizon || account.dueDay != null) debts += account.emiPaise < owed ? account.emiPaise : owed;
        } else if (revolving) {
            if (account.statementDay) {
                if (pastDue || dueWithinHorizon || account.dueDay != null) {
                    const cycle = computeStatementCycle(cardSplitsById.get(account.id) ?? [], account.statementDay, now, zone);
                    debts += cycle.statementDuePaise;
                }
            } else if (pastDue || dueWithinHorizon) {
                debts += owed;
            }
        } else if (pastDue) {
            debts += owed;
        }
    }
    return {
        liquidPaise: liquid,
        reservedBudgetPaise: reserved,
        upcomingBillsPaise: bills,
        debtDuesPaise: debts,
        safeToSpendPaise: liquid - reserved - bills - debts,
        horizonDays,
    };
}

export interface MonthlySummary {
    month: string;
    incomePaise: bigint;
    expensePaise: bigint;
    savingsPaise: bigint;
    savingsRate: number;
    previousExpensePaise: bigint;
    expenseChangePercent: number | null;
    topCategories: { name: string; accountId: number; spentPaise: bigint }[];
    unbudgeted: { name: string; accountId: number; spentPaise: bigint }[];
}

export async function monthlySummary(userId: string, now: Date = new Date()): Promise<MonthlySummary> {
    const today = calendarDay(now, await timeZoneOf(userId));
    const current = windowContaining('MONTHLY', today);
    const previous = windowContaining('MONTHLY', new Date(current.start.getTime() - 86_400_000));

    const [income, expense, previousExpense] = await Promise.all([
        incomeInWindow(userId, current),
        expenseInWindow(userId, current),
        expenseInWindow(userId, previous),
    ]);

    const splits = await prisma.transactionSplit.groupBy({
        by: ['accountId'],
        where: {
            account: { userId, type: 'EXPENSE' },
            transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: current.start, lt: current.end } },
        },
        _sum: { amount: true },
        orderBy: { _sum: { amount: 'desc' } },
        take: 20,
    });

    const accounts = await prisma.account.findMany({
        where: { userId, id: { in: splits.map((split) => split.accountId) } },
        select: { id: true, name: true },
    });
    const names = new Map(accounts.map((account) => [account.id, account.name]));

    const budgets = await budgetOverview(userId, now);
    const budgetedAccounts = new Set<number>();
    const walk = (items: BudgetStatus['items']) => items.forEach((item) => {
        if (item.accountId) budgetedAccounts.add(item.accountId);
        walk(item.children);
    });
    budgets.forEach((budget) => walk(budget.items));

    const categories = splits
        .map((split) => ({ name: names.get(split.accountId) ?? 'Unknown', accountId: split.accountId, spentPaise: split._sum.amount ?? 0n }))
        .filter((entry) => entry.spentPaise > 0n);

    const savings = income - expense;
    return {
        month: dayKey(current.start).slice(0, 7),
        incomePaise: income,
        expensePaise: expense,
        savingsPaise: savings,
        savingsRate: income > 0n ? Number((savings * 10_000n) / income) / 100 : 0,
        previousExpensePaise: previousExpense,
        expenseChangePercent: previousExpense > 0n ? Number(((expense - previousExpense) * 10_000n) / previousExpense) / 100 : null,
        topCategories: categories.slice(0, 6),
        unbudgeted: categories.filter((entry) => !budgetedAccounts.has(entry.accountId)).slice(0, 8),
    };
}

export interface BudgetTemplate {
    id: string;
    name: string;
    description: string;
    type: BudgetType;
    items: { name: string; percent: number }[];
}

/** Daily sweep: keeps alerts correct as periods roll over even when no transaction is posted. */
export async function evaluateAllBudgetAlerts(now: Date = new Date()): Promise<{ users: number; sent: number; failed: number }> {
    const rows = await prisma.budget.findMany({
        where: { deletedAt: null },
        select: { userId: true },
        distinct: ['userId'],
    });
    let sent = 0;
    let failed = 0;
    const CONCURRENCY = 5;
    await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, rows.length) }, async (_, workerIdx) => {
            for (let i = workerIdx; i < rows.length; i += CONCURRENCY) {
                const row = rows[i];
                // BE-B10: one user's bad data must not stop the sweep for everyone else.
                try {
                    sent += await evaluateBudgetAlerts(row.userId, now);
                } catch (error) {
                    failed += 1;
                    console.error('Budget alert sweep failed for one user', error instanceof Error ? error.message : error);
                }
            }
        }),
    );
    return { users: rows.length, sent, failed };
}

export const BUDGET_TEMPLATES: BudgetTemplate[] = [    {
        id: '50-30-20',
        name: '50 / 30 / 20',
        description: 'Half to needs, a third to wants, a fifth saved.',
        type: 'PERCENT_INCOME',
        items: [
            { name: 'Needs', percent: 50 },
            { name: 'Wants', percent: 30 },
            { name: 'Savings', percent: 20 },
        ],
    },
    {
        id: 'zero-based',
        name: 'Zero-based',
        description: 'Every rupee of income gets a job before the month starts.',
        type: 'ZERO_BASED',
        items: [
            { name: 'Housing', percent: 30 },
            { name: 'Food', percent: 15 },
            { name: 'Transport', percent: 10 },
            { name: 'Bills', percent: 10 },
            { name: 'Lifestyle', percent: 15 },
            { name: 'Savings', percent: 20 },
        ],
    },
    {
        id: 'envelope',
        name: 'Envelope',
        description: 'Cash-like envelopes that carry unspent money forward.',
        type: 'ENVELOPE',
        items: [
            { name: 'Groceries', percent: 15 },
            { name: 'Eating out', percent: 10 },
            { name: 'Shopping', percent: 10 },
            { name: 'Fuel', percent: 8 },
        ],
    },
];
