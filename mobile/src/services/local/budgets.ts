import {
    BudgetDoc,
    BudgetItemDoc,
    Db,
    GoalDoc,
    TransactionDoc,
    money,
    mutate,
    nextId,
    nextKey,
    paise,
    load,
} from './store';
import { ApiError, accountBalance, assertLargeAmountConfirmed, postTransfer } from './ledger';
import { createRecurringRule } from './recurring';
import { categoryLabel, findCategoryDef, slugify } from '../../lib/categories';
import { isLiquidAssetAccount } from '../../lib/finance';
import { computeLocalCardCycle, isCard } from './finance';

function normaliseKeys(keys: unknown): string[] {
    if (!Array.isArray(keys)) return [];
    return [...new Set(keys.map((k) => slugify(String(k ?? ''))).filter(Boolean))];
}

function pinnedIdsOf(item: Pick<BudgetItemDoc, 'accountId' | 'accountIds'>): number[] {
    const raw = [...(item.accountIds ?? []), ...(item.accountId ? [item.accountId] : [])];
    return [...new Set(raw.filter((id) => Number.isInteger(id) && id > 0))];
}

function resolveItemAccounts(
    data: Db,
    item: Pick<BudgetItemDoc, 'accountId' | 'accountIds' | 'categoryKeys'>,
): number[] {
    const resolved = new Set<number>(pinnedIdsOf(item));
    const keys = normaliseKeys(item.categoryKeys);
    if (keys.length > 0) {
        const keySet = new Set(keys);
        for (const account of data.accounts) {
            if (!account.subType || resolved.has(account.id)) continue;
            const rawKey = slugify(account.subType);
            const canonical = findCategoryDef(account.type, account.subType)?.key;
            if (keySet.has(rawKey) || (canonical && keySet.has(canonical))) {
                resolved.add(account.id);
            }
        }
    }
    return [...resolved];
}

export type Pace = 'ON_TRACK' | 'WATCH' | 'OVER';

const DAY = 24 * 60 * 60 * 1000;

export const BUDGET_TEMPLATES = [
    {
        id: '50-30-20',
        name: '50 / 30 / 20',
        description: 'Half to needs, a third to wants, a fifth saved.',
        type: 'PERCENT_INCOME' as const,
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
        type: 'ZERO_BASED' as const,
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
        type: 'ENVELOPE' as const,
        items: [
            { name: 'Groceries', percent: 15 },
            { name: 'Eating out', percent: 10 },
            { name: 'Shopping', percent: 10 },
            { name: 'Fuel', percent: 8 },
        ],
    },
];

function utcDayStart(value: Date | string): Date {
    const parsed = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        const now = new Date();
        return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    }
    return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
}

function localCalendarUtcDay(now = new Date()): Date {
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

export function periodBounds(budget: BudgetDoc, now = new Date()) {
    const day = localCalendarUtcDay(now);
    let start: Date;
    let endExclusive: Date;

    switch (budget.period) {
        case 'WEEKLY': {
            const offset = (day.getUTCDay() + 6) % 7;
            start = new Date(day.getTime() - offset * DAY);
            endExclusive = new Date(start.getTime() + 7 * DAY);
            break;
        }
        case 'QUARTERLY': {
            const qMonth = Math.floor(day.getUTCMonth() / 3) * 3;
            start = new Date(Date.UTC(day.getUTCFullYear(), qMonth, 1));
            endExclusive = new Date(Date.UTC(day.getUTCFullYear(), qMonth + 3, 1));
            break;
        }
        case 'YEARLY': {
            start = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
            endExclusive = new Date(Date.UTC(day.getUTCFullYear() + 1, 0, 1));
            break;
        }
        case 'CUSTOM': {
            start = utcDayStart(budget.startDate);
            const rawEnd = budget.endDate ? utcDayStart(budget.endDate) : new Date(start.getTime() + 30 * DAY);
            endExclusive = rawEnd.getTime() > start.getTime() ? rawEnd : new Date(start.getTime() + DAY);
            break;
        }
        case 'MONTHLY':
        default: {
            start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
            endExclusive = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1));
            break;
        }
    }

    return {
        start,
        end: new Date(endExclusive.getTime() - 1),
        endExclusive,
        previousStart: start,
    };
}

function txInRange(transaction: TransactionDoc, start: Date, endOrExclusive: Date, exclusive = false) {
    if (transaction.status !== 'COMPLETED') return false;
    const time = new Date(transaction.date).getTime();
    return exclusive
        ? time >= start.getTime() && time < endOrExclusive.getTime()
        : time >= start.getTime() && time <= endOrExclusive.getTime();
}

export function expenseFor(
    data: Db,
    range: { start: Date; end: Date; endExclusive?: Date },
    filter: { accountId?: number | null; accountIds?: number[]; tag?: string | null },
) {
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));
    const bound = range.endExclusive ?? range.end;
    const exclusive = Boolean(range.endExclusive);
    const idSet = filter.accountIds?.length
        ? new Set(filter.accountIds)
        : filter.accountId
          ? new Set([filter.accountId])
          : null;

    return data.splits.reduce((total, split) => {
        const transaction = txById.get(split.transactionId);
        const account = accountById.get(split.accountId);
        if (!transaction || !account) return total;
        if (idSet) {
            if (!idSet.has(account.id)) return total;
        } else if (account.type !== 'EXPENSE') {
            return total;
        }
        if (filter.tag && !(transaction.tags ?? []).includes(filter.tag)) return total;
        if (!txInRange(transaction, range.start, bound, exclusive)) return total;
        return total + (account.type !== 'EXPENSE' ? -split.amount : split.amount);
    }, 0);
}

/** Net debit movement on an account (`COMPLETED` txns), matching backend `budget-plans.spendInWindow`. */
export function netAccountMovement(
    data: Db,
    range: { start: Date; end: Date; endExclusive?: Date },
    accountId: number,
) {
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const bound = range.endExclusive ?? range.end;
    const exclusive = Boolean(range.endExclusive);
    return data.splits.reduce((total, split) => {
        if (split.accountId !== accountId) return total;
        const transaction = txById.get(split.transactionId);
        if (!transaction || !txInRange(transaction, range.start, bound, exclusive)) return total;
        return total + split.amount;
    }, 0);
}

export function incomeFor(data: Db, range: { start: Date; end: Date; endExclusive?: Date }) {
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));
    const bound = range.endExclusive ?? range.end;
    const exclusive = Boolean(range.endExclusive);
    return data.splits.reduce((total, split) => {
        const transaction = txById.get(split.transactionId);
        const account = accountById.get(split.accountId);
        if (!transaction || !account || account.type !== 'INCOME') return total;
        if (!txInRange(transaction, range.start, bound, exclusive)) return total;
        return total - split.amount;
    }, 0);
}

function itemLimit(_data: Db, item: BudgetItemDoc, budget: BudgetDoc, income: number) {
    if (budget.type === 'PERCENT_INCOME' && item.percent !== null && item.percent !== undefined) {
        return Math.round((income * item.percent) / 100);
    }
    return money(item.amountPaise);
}

function upcomingFor(data: Db, item: BudgetItemDoc, range: { start: Date; end: Date; endExclusive?: Date }) {
    let total = 0;
    const bound = range.endExclusive?.getTime() ?? range.end.getTime();
    const idSet = new Set(resolveItemAccounts(data, item));
    if (idSet.size === 0) return 0;
    for (const occurrence of data.recurringOccurrences) {
        if (occurrence.status !== 'PENDING') continue;
        const due = new Date(occurrence.dueDate).getTime();
        if (due < range.start.getTime() || due > bound) continue;
        const rule = data.recurringRules.find((row) => row.id === occurrence.ruleId);
        if (!rule) continue;
        total += rule.template.lines
            .filter((line) => idSet.has(line.accountId))
            .reduce((sum, line) => sum + Math.abs(money(line.amountPaise)), 0);
    }
    return total;
}

function rolloverFor(data: Db, item: BudgetItemDoc, budget: BudgetDoc, bounds: { start: Date }, limit: number) {
    if (!budget.rollover || budget.period === 'CUSTOM') return 0;
    const cap = budget.rolloverCapPaise ? money(budget.rolloverCapPaise) : Infinity;
    const minStart = utcDayStart(budget.startDate).getTime();
    let cursorEnd = bounds.start;
    const priorWindows: { start: Date; endExclusive: Date; end: Date }[] = [];
    for (let guard = 0; guard < 24; guard += 1) {
        if (cursorEnd.getTime() <= minStart) break;
        const prev = periodBounds(budget, new Date(cursorEnd.getTime() - DAY));
        if (prev.start.getTime() >= cursorEnd.getTime()) break;
        priorWindows.push({ start: prev.start, endExclusive: cursorEnd, end: new Date(cursorEnd.getTime() - 1) });
        cursorEnd = prev.start;
    }
    const matchedIds = resolveItemAccounts(data, item);
    let total = 0;
    for (const win of priorWindows.reverse()) {
        const windowIncome = budget.type === 'PERCENT_INCOME' ? incomeFor(data, win) : 0;
        const windowLimit = itemLimit(data, item, budget, windowIncome);
        const spent = matchedIds.length > 0 || item.tag ? expenseFor(data, win, { accountIds: matchedIds, tag: item.tag }) : 0;
        total = Math.min(cap, Math.max(0, total + (windowLimit || limit) - spent));
    }
    return Math.min(total, cap);
}

export function budgetStatus(data: Db, budget: BudgetDoc, now = new Date()) {
    const bounds = periodBounds(budget, now);
    const totalMs = Math.max(1, bounds.end.getTime() - bounds.start.getTime());
    const elapsed = Math.min(1, Math.max(0, (now.getTime() - bounds.start.getTime()) / totalMs));
    const daysLeft = Math.max(0, Math.ceil((bounds.end.getTime() - now.getTime()) / DAY));
    const income = incomeFor(data, bounds);

    const topLevel = data.budgetItems.filter((item) => item.budgetId === budget.id && !item.parentId);
    const limitFor = (item: BudgetItemDoc) => (item.parentId ? itemLimit(data, item, budget, income) : itemLimit(data, item, budget, income));

    interface ItemStatus {
        id: string;
        name: string;
        accountId: number | null;
        accountName: string | null;
        accountIds: number[];
        accountNames: string[];
        categoryKeys: string[];
        categoryNames: string[];
        tag: string | null;
        amountPaise: string;
        percent: number | null;
        limitPaise: string;
        spentPaise: string;
        rolloverPaise: string;
        remainingPaise: string;
        percentUsed: number;
        dailyAllowancePaise: string;
        projectedSpendPaise: string;
        upcomingPaise: string;
        pace: Pace;
        alertAt: number[];
        parentId: string | null;
        children: ItemStatus[];
    }

    const seen = new Set<number>();
    const statusFor = (item: BudgetItemDoc, isChild: boolean): ItemStatus => {
        const limit = limitFor(item);
        const pinnedIds = pinnedIdsOf(item);
        const matchedIds = resolveItemAccounts(data, item);
        const categoryKeys = normaliseKeys(item.categoryKeys);
        const categoryNames = categoryKeys.map((k) => categoryLabel(k));
        const matchedNames = matchedIds
            .map((id) => data.accounts.find((a) => a.id === id)?.name)
            .filter((n): n is string => Boolean(n));
        const spent = matchedIds.length > 0 || item.tag ? expenseFor(data, bounds, { accountIds: matchedIds, tag: item.tag }) : 0;
        for (const id of matchedIds) seen.add(id);
        const rollover = rolloverFor(data, item, budget, bounds, limit);
        const remaining = limit + rollover - spent;
        const percentUsed = limit > 0 ? Math.round((spent / limit) * 1000) / 10 : spent > 0 ? 100 : 0;
        const projected = elapsed > 0.02 ? Math.round(spent / elapsed) : spent;
        const upcoming = upcomingFor(data, item, bounds);
        let pace: Pace = 'ON_TRACK';
        if (spent > limit + rollover) pace = 'OVER';
        else if (percentUsed >= 85 || (elapsed > 0.1 && spent > limit * elapsed * 1.25 && percentUsed >= 60)) pace = 'WATCH';
        return {
            id: item.id,
            name:
                item.name ||
                (categoryNames.length > 0 ? categoryNames.join(', ') : '') ||
                (matchedNames.length > 0 ? matchedNames.join(', ') : '') ||
                (item.tag ? `#${item.tag}` : 'Unnamed'),
            accountId: pinnedIds[0] ?? item.accountId ?? null,
            accountName: matchedNames.length > 0 ? matchedNames.join(', ') : null,
            accountIds: pinnedIds,
            accountNames: matchedNames,
            categoryKeys,
            categoryNames,
            tag: item.tag ?? null,
            amountPaise: paise(limit),
            percent: item.percent ?? null,
            limitPaise: paise(limit),
            spentPaise: paise(spent),
            rolloverPaise: paise(rollover),
            remainingPaise: paise(remaining),
            percentUsed,
            dailyAllowancePaise: paise(daysLeft > 0 ? Math.max(0, Math.floor(remaining / daysLeft)) : Math.max(0, remaining)),
            projectedSpendPaise: paise(projected),
            upcomingPaise: paise(upcoming),
            pace,
            alertAt: item.alertAt ?? [],
            parentId: item.parentId ?? null,
            children: isChild
                ? []
                : data.budgetItems
                      .filter((child) => child.parentId === item.id)
                      .map((child) => statusFor(child, true)),
        };
    };

    const items = topLevel.map((item) => statusFor(item, false));
    const totalLimit = items.reduce((sum, item) => sum + money(item.limitPaise), 0);
    // Count each matching transaction split at most once across all top-level buckets.
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));
    const countedSplitIds = new Set<number>();
    const bound = bounds.endExclusive ?? bounds.end;
    const exclusive = Boolean(bounds.endExclusive);
    for (const item of topLevel) {
        const matchedIds = resolveItemAccounts(data, item);
        if (matchedIds.length === 0 && !item.tag) continue;
        const idSet = matchedIds.length > 0 ? new Set(matchedIds) : null;
        for (const split of data.splits) {
            if (countedSplitIds.has(split.id)) continue;
            const transaction = txById.get(split.transactionId);
            const account = accountById.get(split.accountId);
            if (!transaction || !account) continue;
            if (idSet) {
                if (!idSet.has(account.id)) continue;
            } else if (account.type !== 'EXPENSE') {
                continue;
            }
            if (item.tag && !(transaction.tags ?? []).includes(item.tag)) continue;
            if (!txInRange(transaction, bounds.start, bound, exclusive)) continue;
            countedSplitIds.add(split.id);
        }
    }
    const totalSpent = data.splits.reduce((sum, split) => {
        if (!countedSplitIds.has(split.id)) return sum;
        const account = accountById.get(split.accountId);
        if (!account) return sum;
        return sum + (account.type !== 'EXPENSE' ? -split.amount : split.amount);
    }, 0);
    const totalRollover = items.reduce((sum, item) => sum + money(item.rolloverPaise), 0);
    const percentUsed = totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 1000) / 10 : 0;
    const projected = elapsed > 0.02 ? Math.round(totalSpent / elapsed) : totalSpent;
    let pace: Pace = 'ON_TRACK';
    if (totalSpent > totalLimit + totalRollover) pace = 'OVER';
    else if (percentUsed >= 85 || (elapsed > 0.1 && totalSpent > totalLimit * elapsed * 1.25 && percentUsed >= 60)) pace = 'WATCH';
    else if (items.some((item) => item.pace === 'OVER')) pace = 'OVER';
    else if (items.some((item) => item.pace === 'WATCH')) pace = 'WATCH';

    return {
        id: budget.id,
        name: budget.name,
        period: budget.period,
        type: budget.type,
        rollover: budget.rollover,
        rolloverCapPaise: budget.rolloverCapPaise ?? null,
        startDate: budget.startDate,
        endDate: budget.endDate ?? null,
        periodStart: bounds.start.toISOString(),
        periodEnd: bounds.end.toISOString(),
        daysLeft,
        totalLimitPaise: paise(totalLimit),
        totalSpentPaise: paise(totalSpent),
        totalRemainingPaise: paise(totalLimit + totalRollover - totalSpent),
        dailyAllowancePaise: paise(
            daysLeft > 0 ? Math.max(0, Math.floor((totalLimit + totalRollover - totalSpent) / daysLeft)) : Math.max(0, totalLimit + totalRollover - totalSpent),
        ),
        dailyAllowanceRule: 'floor',
        paceFormula: 'OVER when spent > limit; WATCH when 85%+ used or burning >25% faster than elapsed time (after 60% used).',
        percentUsed,
        rolloverPaise: paise(totalRollover),
        incomePaise: paise(income),
        unallocatedPaise: budget.type === 'ZERO_BASED' ? paise(income - totalLimit) : null,
        projectedOverspendPaise: paise(Math.max(0, projected - totalLimit)),
        pace,
        items,
    };
}

export async function listBudgets() {
    const data = await load();
    const now = new Date();
    const active = data.budgets.filter((budget) => !budget.endDate || new Date(budget.endDate) >= new Date(now.toISOString().slice(0, 10)));
    return active.map((budget) => budgetStatus(data, budget, now));
}

export async function getBudget(id: string) {
    const data = await load();
    const budget = data.budgets.find((row) => row.id === id);
    if (!budget) throw new ApiError(404, 'Budget not found');
    return budgetStatus(data, budget);
}

function validateBudgetBody(body: Record<string, unknown>) {
    const name = String(body.name ?? '').trim();
    if (!name) throw new ApiError(400, 'Budget name is required');
    const period = String(body.period ?? 'MONTHLY').toUpperCase() as BudgetDoc['period'];
    if (!['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY', 'CUSTOM'].includes(period)) throw new ApiError(400, 'Invalid budget period');
    const type = String(body.type ?? 'FIXED').toUpperCase() as BudgetDoc['type'];
    if (!['FIXED', 'PERCENT_INCOME', 'ZERO_BASED', 'ENVELOPE'].includes(type)) throw new ApiError(400, 'Invalid budget type');
    return { name, period, type };
}

function addItem(data: Db, budgetId: string, payload: Record<string, unknown>) {
    const rawIds = [
        ...(Array.isArray(payload.accountIds) ? payload.accountIds.map(Number) : []),
        ...(payload.accountId === undefined || payload.accountId === null || payload.accountId === '' ? [] : [Number(payload.accountId)]),
    ];
    const accountIds = [...new Set(rawIds.filter((id) => Number.isInteger(id) && id > 0))];
    for (const id of accountIds) {
        if (!data.accounts.some((row) => row.id === id)) throw new ApiError(400, 'Unknown account');
    }
    const categoryKeys = normaliseKeys(payload.categoryKeys);
    const firstLinked = accountIds[0] !== undefined ? data.accounts.find((row) => row.id === accountIds[0]) : null;
    const tag = payload.tag ? String(payload.tag).replace(/^#/, '').trim() : null;
    const rawName = String(payload.name ?? '').trim();
    const name =
        rawName ||
        (categoryKeys.length > 0 ? categoryKeys.map((k) => categoryLabel(k)).join(', ') : '') ||
        firstLinked?.name ||
        (tag ? `#${tag}` : '');
    if (!name) throw new ApiError(400, 'Give the item a name or link a category');
    const item: BudgetItemDoc = {
        id: nextKey('bi'),
        budgetId,
        name,
        accountId: accountIds[0] ?? null,
        accountIds,
        categoryKeys,
        tag: tag || null,
        amountPaise: payload.amountPaise === undefined || payload.amountPaise === null ? '0' : paise(payload.amountPaise as string),
        percent: payload.percent === undefined || payload.percent === null || payload.percent === '' ? null : Number(payload.percent),
        parentId: payload.parentId ? String(payload.parentId) : null,
        alertAt: Array.isArray(payload.alertAt) ? (payload.alertAt as number[]).map(Number).filter((value) => value > 0 && value <= 200) : [50, 80, 100],
        createdAt: new Date().toISOString(),
    };
    data.budgetItems.push(item);
    return item;
}

export async function createBudget(body: Record<string, unknown>) {
    const { name, period, type } = validateBudgetBody(body);
    return mutate((data) => {
        const budget: BudgetDoc = {
            id: nextKey('budget'),
            name,
            period,
            type,
            startDate: body.startDate ? String(body.startDate) : new Date().toISOString().slice(0, 10),
            endDate: body.endDate ? String(body.endDate) : null,
            rollover: Boolean(body.rollover),
            rolloverCapPaise: body.rolloverCapPaise === undefined || body.rolloverCapPaise === null ? null : paise(body.rolloverCapPaise as string),
            notes: body.notes ? String(body.notes) : null,
            createdAt: new Date().toISOString(),
        };
        data.budgets.push(budget);
        if (Array.isArray(body.items)) {
            for (const item of body.items as Record<string, unknown>[]) addItem(data, budget.id, item);
        }
        return budgetStatus(data, budget);
    });
}

export async function updateBudget(id: string, body: Record<string, unknown>) {
    return mutate((data) => {
        const budget = data.budgets.find((row) => row.id === id);
        if (!budget) throw new ApiError(404, 'Budget not found');
        if (body.name !== undefined) budget.name = String(body.name).trim() || budget.name;
        if (body.period !== undefined) budget.period = validateBudgetBody({ ...budget, ...body }).period;
        if (body.type !== undefined) budget.type = validateBudgetBody({ ...budget, ...body }).type;
        if (body.startDate !== undefined) budget.startDate = String(body.startDate);
        if (body.endDate !== undefined) budget.endDate = body.endDate ? String(body.endDate) : null;
        if (body.rollover !== undefined) budget.rollover = Boolean(body.rollover);
        if (body.rolloverCapPaise !== undefined) budget.rolloverCapPaise = body.rolloverCapPaise === null ? null : paise(body.rolloverCapPaise as string);
        if (body.notes !== undefined) budget.notes = body.notes ? String(body.notes) : null;
        return budgetStatus(data, budget);
    });
}

export async function deleteBudget(id: string) {
    return mutate((data) => {
        const before = data.budgets.length;
        data.budgets = data.budgets.filter((budget) => budget.id !== id);
        data.budgetItems = data.budgetItems.filter((item) => item.budgetId !== id);
        if (data.budgets.length === before) throw new ApiError(404, 'Budget not found');
        return { success: true };
    });
}

export async function addBudgetItem(budgetId: string, body: Record<string, unknown>) {
    return mutate((data) => {
        const budget = data.budgets.find((row) => row.id === budgetId);
        if (!budget) throw new ApiError(404, 'Budget not found');
        addItem(data, budgetId, body);
        return budgetStatus(data, budget);
    });
}

export async function updateBudgetItem(budgetId: string, itemId: string, body: Record<string, unknown>) {
    return mutate((data) => {
        const budget = data.budgets.find((row) => row.id === budgetId);
        const item = data.budgetItems.find((row) => row.id === itemId && row.budgetId === budgetId);
        if (!budget || !item) throw new ApiError(404, 'Budget item not found');
        if (body.name !== undefined) item.name = String(body.name).trim() || item.name;
        if (body.accountIds !== undefined || body.accountId !== undefined) {
            const rawIds = [
                ...(Array.isArray(body.accountIds) ? body.accountIds.map(Number) : []),
                ...(body.accountId === undefined || body.accountId === null || body.accountId === '' ? [] : [Number(body.accountId)]),
            ];
            const accountIds = [...new Set(rawIds.filter((id) => Number.isInteger(id) && id > 0))];
            item.accountIds = accountIds;
            item.accountId = accountIds[0] ?? null;
        }
        if (body.categoryKeys !== undefined) item.categoryKeys = normaliseKeys(body.categoryKeys);
        if (body.tag !== undefined) item.tag = body.tag ? String(body.tag).replace(/^#/, '') : null;
        if (body.amountPaise !== undefined && body.amountPaise !== null) item.amountPaise = paise(body.amountPaise as string);
        if (body.percent !== undefined) item.percent = body.percent === null || body.percent === '' ? null : Number(body.percent);
        if (body.parentId !== undefined) item.parentId = body.parentId ? String(body.parentId) : null;
        if (Array.isArray(body.alertAt)) item.alertAt = (body.alertAt as number[]).map(Number);
        return budgetStatus(data, budget);
    });
}

export async function deleteBudgetItem(budgetId: string, itemId: string) {
    return mutate((data) => {
        const budget = data.budgets.find((row) => row.id === budgetId);
        if (!budget) throw new ApiError(404, 'Budget not found');
        data.budgetItems = data.budgetItems.filter((item) => !(item.id === itemId && item.budgetId === budgetId) && item.parentId !== itemId);
        return budgetStatus(data, budget);
    });
}

export async function copyBudgetItems(targetId: string, body: Record<string, unknown>) {
    const fromId = String(body.fromBudgetId ?? '');
    return mutate((data) => {
        const target = data.budgets.find((row) => row.id === targetId);
        if (!target) throw new ApiError(404, 'Budget not found');
        if (!data.budgets.some((row) => row.id === fromId)) throw new ApiError(404, 'Source budget not found');
        for (const item of data.budgetItems.filter((row) => row.budgetId === fromId && !row.parentId)) {
            data.budgetItems.push({ ...item, id: nextKey('bi'), budgetId: targetId, parentId: null, createdAt: new Date().toISOString() });
        }
        return budgetStatus(data, target);
    });
}

export async function budgetFromTemplate(body: Record<string, unknown>) {
    const template = BUDGET_TEMPLATES.find((row) => row.id === String(body.templateId ?? ''));
    if (!template) throw new ApiError(404, 'Template not found');
    return createBudget({
        name: body.name ? String(body.name) : template.name,
        period: 'MONTHLY',
        type: template.type,
        startDate: body.startDate ? String(body.startDate) : new Date().toISOString().slice(0, 10),
        rollover: template.type === 'ENVELOPE',
        items: template.items.map((item) => ({ name: item.name, percent: item.percent, amountPaise: '0' })),
    });
}

export async function budgetSummary() {
    const data = await load();
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
    const monthEnd = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 1));
    const previousStart = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1));
    const previousEnd = monthStart;

    const income = incomeFor(data, { start: monthStart, end: monthEnd, endExclusive: monthEnd });
    const expense = expenseFor(data, { start: monthStart, end: monthEnd, endExclusive: monthEnd }, {});
    const previousExpense = expenseFor(data, { start: previousStart, end: previousEnd, endExclusive: previousEnd }, {});
    const savings = income - expense;

    const perAccount = new Map<number, number>();
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));
    for (const split of data.splits) {
        const transaction = txById.get(split.transactionId);
        const account = accountById.get(split.accountId);
        if (!transaction || !account || account.type !== 'EXPENSE') continue;
        if (!txInRange(transaction, monthStart, monthEnd, true)) continue;
        perAccount.set(account.id, (perAccount.get(account.id) ?? 0) + split.amount);
    }

    const budgeted = new Set<number>();
    for (const item of data.budgetItems) if (item.accountId) budgeted.add(item.accountId);
    const rows = [...perAccount.entries()]
        .filter(([, spent]) => spent > 0)
        .map(([accountId, spent]) => ({ accountId, name: accountById.get(accountId)?.name ?? 'Category', spentPaise: spent }))
        .sort((a, b) => b.spentPaise - a.spentPaise);

    return {
        month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
        incomePaise: paise(income),
        expensePaise: paise(expense),
        savingsPaise: paise(savings),
        savingsRate: income > 0 ? Math.round((savings / income) * 1000) / 10 : 0,
        previousExpensePaise: paise(previousExpense),
        expenseChangePercent: previousExpense > 0 ? Math.round(((expense - previousExpense) / previousExpense) * 1000) / 10 : null,
        topCategories: rows.slice(0, 5).map((row) => ({ name: row.name, accountId: row.accountId, spentPaise: paise(row.spentPaise) })),
        unbudgeted: rows.filter((row) => !budgeted.has(row.accountId)).slice(0, 10).map((row) => ({ name: row.name, accountId: row.accountId, spentPaise: paise(row.spentPaise) })),
    };
}

export async function safeToSpend(horizonDays = 30) {
    const data = await load();
    const liquid = data.accounts
        .filter((account) => !account.isArchived && isLiquidAssetAccount(account))
        .reduce((sum, account) => sum + accountBalance(data, account.id), 0);

    const reservedBudgets = data.budgets.reduce((sum, budget) => {
        const status = budgetStatus(data, budget);
        return sum + Math.max(0, money(status.totalRemainingPaise));
    }, 0);

    const day = localCalendarUtcDay();
    const planStart = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
    const planEnd = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1));
    const activePlans = (data.budgetPlans ?? []).filter((plan) => !plan.deletedAt);
    const reservedPlans = activePlans.reduce((sum, plan) => {
        const monthKey = `${planStart.getUTCFullYear()}-${String(planStart.getUTCMonth() + 1).padStart(2, '0')}`;
        const weekIncome = (data.planWeeks ?? [])
            .filter((week) => week.planId === plan.id && week.monthKey === monthKey)
            .reduce((acc, week) => acc + money(week.incomePaise), 0);
        const income = weekIncome > 0 ? weekIncome : incomeFor(data, { start: planStart, end: planEnd, endExclusive: planEnd });
        const rootLines = (data.budgetLines ?? []).filter((line) => line.planId === plan.id && !line.parentId);
        const target = rootLines.reduce((acc, line) => {
            if (plan.mode !== 'FIXED' && line.percent != null) {
                const pct = Math.round((income * line.percent) / 100);
                return acc + (pct > 0 ? pct : money(line.targetPaise));
            }
            return acc + money(line.targetPaise);
        }, 0);
        const spent = rootLines.reduce(
            (acc, line) =>
                acc +
                (line.accountIds ?? []).reduce(
                    (lineSum, id) => lineSum + netAccountMovement(data, { start: planStart, end: planEnd, endExclusive: planEnd }, id),
                    0,
                ),
            0,
        );
        return sum + Math.max(0, target - spent);
    }, 0);
    const reserved = reservedBudgets + reservedPlans;

    const now = Date.now();
    const horizon = now + horizonDays * DAY;
    const upcoming = data.recurringOccurrences
        .filter((occurrence) => occurrence.status === 'PENDING')
        .filter((occurrence) => {
            const due = new Date(occurrence.dueDate).getTime();
            return due >= now && due <= horizon;
        })
        .reduce((sum, occurrence) => {
            const rule = data.recurringRules.find((row) => row.id === occurrence.ruleId);
            if (!rule) return sum;
            const expenseLegs = rule.template.lines.filter((line) => {
                const account = data.accounts.find((row) => row.id === line.accountId);
                return account?.type === 'EXPENSE';
            });
            return sum + expenseLegs.reduce((legs, line) => legs + Math.abs(money(line.amountPaise)), 0);
        }, 0);

    const debtDues = data.accounts
        .filter((account) => account.type === 'LIABILITY' && !account.isArchived)
        .reduce((sum, account) => {
            const due = account.dueDate ? new Date(account.dueDate).getTime() : null;
            const pastDue = due !== null && due < now - DAY;
            const dueWithinHorizon = due !== null && due <= horizon;
            const hasDueDay = typeof account.dueDay === 'number' && account.dueDay >= 1 && account.dueDay <= 31;
            if (isCard(account) && account.statementDay) {
                if (!pastDue && !dueWithinHorizon && !hasDueDay) return sum;
                const cycle = computeLocalCardCycle(data, account);
                return sum + cycle.statementDuePaise;
            }
            if (due !== null && due > horizon) return sum;
            const owed = Math.max(0, -accountBalance(data, account.id));
            if (account.emiPaise && account.emiPaise > 0) return sum + Math.min(account.emiPaise, owed);
            if (account.minimumDue != null && account.minimumDue > 0) return sum + Math.min(account.minimumDue, owed);
            return sum + (isCard(account) && (pastDue || dueWithinHorizon) ? owed : 0);
        }, 0);

    return {
        liquidPaise: paise(liquid),
        reservedBudgetPaise: paise(reserved),
        upcomingBillsPaise: paise(upcoming),
        debtDuesPaise: paise(debtDues),
        safeToSpendPaise: paise(Math.round(liquid - reserved - upcoming - debtDues)),
        horizonDays,
    };
}

export async function budgetAlerts() {
    const data = await load();
    const alerts: { id: string; itemId: string; itemName: string | null; budgetName: string; threshold: number; periodStart: string; createdAt: string }[] = [];
    for (const budget of data.budgets) {
        const status = budgetStatus(data, budget);
        for (const item of status.items) {
            for (const threshold of item.alertAt ?? []) {
                if (item.percentUsed >= threshold) {
                    alerts.push({
                        id: `${item.id}:${threshold}:${status.periodStart}`,
                        itemId: item.id,
                        itemName: item.name,
                        budgetName: status.name,
                        threshold,
                        periodStart: status.periodStart,
                        createdAt: status.periodStart,
                    });
                }
            }
        }
    }
    return alerts.sort((a, b) => b.threshold - a.threshold);
}

function goalStatus(data: Db, goal: GoalDoc) {
    const linked = goal.linkedAccountId ? data.accounts.find((account) => account.id === goal.linkedAccountId) : null;
    const linkedBalance = linked ? accountBalance(data, linked.id) : 0;
    const hasBaseline = linked !== null && goal.baselineBalancePaise !== undefined && goal.baselineBalancePaise !== null;
    const linkedProgress = linked
        ? hasBaseline
            ? Math.max(0, linkedBalance - money(goal.baselineBalancePaise!))
            : linkedBalance
        : 0;
    const saved = linkedProgress + money(goal.manualSavedPaise);
    const target = money(goal.targetAmountPaise);
    const remaining = Math.max(0, target - saved);
    const exceedsTarget = target > 0 && saved > target ? saved - target : 0;
    const monthsLeft = goal.targetDate ? Math.max(0, Math.ceil((new Date(goal.targetDate).getTime() - Date.now()) / (30 * DAY))) : null;
    const requiredMonthly = monthsLeft && monthsLeft > 0 ? Math.round(remaining / monthsLeft) : null;
    let status: 'ON_TRACK' | 'BEHIND' | 'DONE' = 'ON_TRACK';
    if (saved >= target && target > 0) status = 'DONE';
    else if (monthsLeft !== null && monthsLeft === 0 && remaining > 0) status = 'BEHIND';
    return {
        id: goal.id,
        name: goal.name,
        targetAmount: paise(target),
        targetDate: goal.targetDate,
        linkedAccountId: goal.linkedAccountId,
        linkedAccountName: linked?.name ?? null,
        linkedAccountBalancePaise: linked ? paise(linkedBalance) : null,
        trackingMode: linked ? ('LINKED' as const) : ('MANUAL' as const),
        recurringRuleId: goal.recurringRuleId,
        savedPaise: paise(saved),
        displaySavedPaise: paise(target > 0 ? Math.min(saved, target) : saved),
        exceedsTargetPaise: paise(exceedsTarget),
        progressPaise: paise(saved),
        remainingPaise: paise(remaining),
        percentComplete: target > 0 ? Math.min(100, Math.round((saved / target) * 1000) / 10) : 0,
        monthsLeft,
        requiredMonthlyPaise: requiredMonthly === null ? null : paise(requiredMonthly),
        status,
        notes: goal.notes,
        createdAt: goal.createdAt,
    };
}

export async function listGoals() {
    const data = await load();
    return data.goals.map((goal) => goalStatus(data, goal));
}

export async function getGoal(id: string) {
    const data = await load();
    const goal = data.goals.find((row) => row.id === id);
    if (!goal) throw new ApiError(404, 'Goal not found');
    const progress = goalStatus(data, goal);
    const goalPrefixes = [`Goal · ${goal.name}`, `Saved towards ${goal.name}`];
    let history: { date: string; amountPaise: string; source: 'ledger' | 'manual' | 'opening'; label: string }[] = [];

    if (goal.linkedAccountId) {
        const txById = new Map(data.transactions.map((tx) => [tx.id, tx]));
        const byTx = new Map<number, { date: string; amount: number; description: string }>();
        for (const split of data.splits) {
            if (split.accountId !== goal.linkedAccountId) continue;
            const tx = txById.get(split.transactionId);
            if (!tx || tx.status !== 'COMPLETED') continue;
            if (!goalPrefixes.includes(tx.description) && (tx.source ?? '').toUpperCase() !== 'GOAL') continue;
            const existing = byTx.get(tx.id) ?? { date: tx.date, amount: 0, description: tx.description };
            existing.amount += split.amount;
            byTx.set(tx.id, existing);
        }
        history = [...byTx.values()]
            .filter((entry) => entry.amount !== 0)
            .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
            .map((entry) => ({
                date: entry.date.slice(0, 10),
                amountPaise: paise(entry.amount),
                source: 'ledger' as const,
                label: entry.amount < 0 ? 'Withdrawn from goal' : 'Transfer to goal',
            }));
    } else if (money(goal.manualSavedPaise) > 0) {
        history = [
            {
                date: (goal.createdAt ?? new Date().toISOString()).slice(0, 10),
                amountPaise: paise(money(goal.manualSavedPaise)),
                source: 'manual' as const,
                label: 'Manual tracking balance (no account moved)',
            },
        ];
    }

    const tracked = history.reduce((sum, entry) => sum + money(entry.amountPaise), 0);
    const savedNum = money(progress.savedPaise);
    const untracked = !goal.linkedAccountId && savedNum > tracked ? savedNum - tracked : 0;

    const byMonth = new Map<string, number>();
    for (const entry of history) {
        const key = entry.date.slice(0, 7);
        byMonth.set(key, (byMonth.get(key) ?? 0) + money(entry.amountPaise));
    }
    const now = new Date();
    const currentMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    if (byMonth.size > 0 && !byMonth.has(currentMonth)) byMonth.set(currentMonth, 0);
    const series: { month: string; label: string; cumulativePaise: string }[] = [];
    let cumulative = 0;
    for (const [month, delta] of [...byMonth.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
        cumulative += delta;
        series.push({
            month,
            label: new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' }),
            cumulativePaise: paise(cumulative),
        });
    }

    return {
        ...progress,
        history,
        series,
        untrackedPaise: paise(untracked),
    };
}

export async function checkBudgetAlerts(budgetId: string) {
    const data = await load();
    const budget = data.budgets.find((row) => row.id === budgetId);
    if (!budget) throw new ApiError(404, 'Budget not found');
    const status = budgetStatus(data, budget);
    let sent = 0;
    for (const item of status.items) {
        if (money(item.limitPaise) <= 0) continue;
        for (const threshold of item.alertAt ?? [50, 80, 100]) {
            if (item.percentUsed >= threshold) sent += 1;
        }
    }
    return { sent };
}

export async function createGoal(body: Record<string, unknown>) {
    const name = String(body.name ?? '').trim();
    if (!name) throw new ApiError(400, 'Goal name is required');
    const target = money(body.targetAmountPaise as string);
    if (target <= 0) throw new ApiError(400, 'Target must be more than zero');
    return mutate((data) => {
        const linkedAccountId = body.linkedAccountId === undefined || body.linkedAccountId === null ? null : Number(body.linkedAccountId);
        if (linkedAccountId !== null && !data.accounts.some((account) => account.id === linkedAccountId)) throw new ApiError(400, 'Unknown account');
        const openingRaw = body.openingSavedPaise !== undefined && body.openingSavedPaise !== null && body.openingSavedPaise !== '' ? money(body.openingSavedPaise as string) : 0;
        const openingSaved = openingRaw > 0 ? openingRaw : 0;
        const baselineBalancePaise =
            linkedAccountId !== null && openingSaved > 0
                ? paise(accountBalance(data, linkedAccountId) - openingSaved)
                : null;
        const goal: GoalDoc = {
            id: nextKey('goal'),
            name,
            targetAmountPaise: paise(target),
            targetDate: body.targetDate ? String(body.targetDate) : null,
            linkedAccountId,
            baselineBalancePaise,
            recurringRuleId: null,
            manualSavedPaise: linkedAccountId !== null ? '0' : paise(openingSaved),
            status: 'ACTIVE',
            notes: body.notes ? String(body.notes) : null,
            createdAt: new Date().toISOString(),
        };
        data.goals.push(goal);
        return goalStatus(data, goal);
    });
}

export async function updateGoal(id: string, body: Record<string, unknown>) {
    return mutate((data) => {
        const goal = data.goals.find((row) => row.id === id);
        if (!goal) throw new ApiError(404, 'Goal not found');
        if (body.name !== undefined) goal.name = String(body.name).trim() || goal.name;
        if (body.targetAmountPaise !== undefined) goal.targetAmountPaise = paise(body.targetAmountPaise as string);
        if (body.targetDate !== undefined) goal.targetDate = body.targetDate ? String(body.targetDate) : null;
        if (body.linkedAccountId !== undefined) goal.linkedAccountId = body.linkedAccountId === null ? null : Number(body.linkedAccountId);
        if (body.openingSavedPaise !== undefined) {
            const openingRaw = body.openingSavedPaise === null || body.openingSavedPaise === '' ? 0 : money(body.openingSavedPaise as string);
            const openingSaved = openingRaw > 0 ? openingRaw : 0;
            if (goal.linkedAccountId !== null) {
                goal.baselineBalancePaise = paise(accountBalance(data, goal.linkedAccountId) - openingSaved);
                goal.manualSavedPaise = '0';
            } else {
                goal.baselineBalancePaise = null;
                goal.manualSavedPaise = paise(openingSaved);
            }
        }
        if (body.notes !== undefined) goal.notes = body.notes ? String(body.notes) : null;
        return goalStatus(data, goal);
    });
}

export async function deleteGoal(id: string) {
    return mutate((data) => {
        const before = data.goals.length;
        data.goals = data.goals.filter((goal) => goal.id !== id);
        if (data.goals.length === before) throw new ApiError(404, 'Goal not found');
        return { success: true };
    });
}

export async function contributeToGoal(id: string, body: Record<string, unknown>) {
    const rawAmount = money(body.amountPaise as string);
    const isWithdraw = String(body.direction ?? '').toLowerCase() === 'withdraw' || rawAmount < 0;
    const amount = Math.abs(rawAmount);
    if (amount <= 0) throw new ApiError(400, isWithdraw ? 'Withdrawal must be more than zero' : 'Contribution must be more than zero');
    const fromAccountId = body.fromAccountId === undefined || body.fromAccountId === null ? null : Number(body.fromAccountId);
    const toAccountId = body.toAccountId === undefined || body.toAccountId === null ? fromAccountId : Number(body.toAccountId);
    const goal = await load().then((data) => data.goals.find((row) => row.id === id));
    if (!goal) throw new ApiError(404, 'Goal not found');
    assertLargeAmountConfirmed([{ amount }], body.confirmLargeAmount === true);
    if (isWithdraw) {
        if (toAccountId !== null && goal.linkedAccountId) {
            await postTransfer(goal.linkedAccountId, toAccountId, amount, `Withdrawn from ${goal.name}`, 'GOAL', goal.id, {
                confirmLargeAmount: body.confirmLargeAmount === true,
            });
        }
        return mutate((data) => {
            const row = data.goals.find((item) => item.id === id);
            if (!row) throw new ApiError(404, 'Goal not found');
            if (toAccountId === null || !row.linkedAccountId) {
                row.manualSavedPaise = paise(Math.max(0, money(row.manualSavedPaise) - amount));
            }
            return goalStatus(data, row);
        });
    }
    if (fromAccountId !== null && goal.linkedAccountId) {
        await postTransfer(fromAccountId, goal.linkedAccountId, amount, `Saved towards ${goal.name}`, 'GOAL', goal.id, {
            confirmLargeAmount: body.confirmLargeAmount === true,
        });
    }
    return mutate((data) => {
        const row = data.goals.find((item) => item.id === id);
        if (!row) throw new ApiError(404, 'Goal not found');
        if (fromAccountId === null || !row.linkedAccountId) row.manualSavedPaise = paise(money(row.manualSavedPaise) + amount);
        return goalStatus(data, row);
    });
}

export async function autoContributeToGoal(id: string, body: Record<string, unknown>) {
    const amount = money(body.amountPaise as string);
    const dayOfMonth = Math.min(28, Math.max(1, Number(body.dayOfMonth ?? 1)));
    const fromAccountId = Number(body.fromAccountId);
    if (amount <= 0) throw new ApiError(400, 'Contribution must be more than zero');
    const data = await load();
    const goal = data.goals.find((row) => row.id === id);
    if (!goal) throw new ApiError(404, 'Goal not found');
    if (!data.accounts.some((account) => account.id === fromAccountId)) throw new ApiError(400, 'Unknown account');
    const target = goal.linkedAccountId ?? fromAccountId;
    const rule = await createRecurringRule({
        confirmLargeAmount: body.confirmLargeAmount === true,
        name: `Goal: ${goal.name}`,
        rrule: `FREQ=MONTHLY;BYMONTHDAY=${dayOfMonth}`,
        startDate: new Date().toISOString().slice(0, 10),
        mode: 'AUTO_POST',
        amountMode: 'FIXED',
        template: {
            description: `Saved towards ${goal.name}`,
            lines: [
                { accountId: fromAccountId, amountPaise: paise(-amount) },
                { accountId: target, amountPaise: paise(amount) },
            ],
        },
    });
    return mutate((state) => {
        const row = state.goals.find((item) => item.id === id);
        if (row) row.recurringRuleId = rule.id;
        return row ? goalStatus(state, row) : null;
    });
}
