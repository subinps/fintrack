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
import { ApiError, accountBalance, postTransfer } from './ledger';
import { createRecurringRule } from './recurring';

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

function addPeriod(start: Date, period: BudgetDoc['period']): Date {
    const next = new Date(start.getTime());
    if (period === 'WEEKLY') next.setDate(next.getDate() + 7);
    else if (period === 'MONTHLY') next.setMonth(next.getMonth() + 1);
    else if (period === 'QUARTERLY') next.setMonth(next.getMonth() + 3);
    else if (period === 'YEARLY') next.setFullYear(next.getFullYear() + 1);
    else next.setMonth(next.getMonth() + 1);
    return next;
}

export function periodBounds(budget: BudgetDoc, now = new Date()) {
    let start = new Date(budget.startDate);
    if (Number.isNaN(start.getTime())) start = new Date();
    if (budget.period === 'CUSTOM' || !budget.endDate) {
        if (budget.period !== 'CUSTOM') {
            let guard = 0;
            while (addPeriod(start, budget.period) <= now && guard < 600) {
                start = addPeriod(start, budget.period);
                guard += 1;
            }
            return { start, end: new Date(addPeriod(start, budget.period).getTime() - 1), previousStart: addPeriod(start, budget.period) };
        }
        const end = budget.endDate ? new Date(budget.endDate) : new Date(now);
        return { start, end, previousStart: start };
    }
    return { start, end: new Date(budget.endDate), previousStart: start };
}

function txInRange(transaction: TransactionDoc, start: Date, end: Date) {
    const time = new Date(transaction.date).getTime();
    return transaction.status !== 'VOIDED' && time >= start.getTime() && time <= end.getTime();
}

export function expenseFor(data: Db, range: { start: Date; end: Date }, filter: { accountId?: number | null; tag?: string | null }) {
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));
    return data.splits.reduce((total, split) => {
        const transaction = txById.get(split.transactionId);
        const account = accountById.get(split.accountId);
        if (!transaction || !account || account.type !== 'EXPENSE') return total;
        if (filter.accountId && account.id !== filter.accountId) return total;
        if (filter.tag && !(transaction.tags ?? []).includes(filter.tag)) return total;
        if (!txInRange(transaction, range.start, range.end)) return total;
        return total + split.amount;
    }, 0);
}

export function incomeFor(data: Db, range: { start: Date; end: Date }) {
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));
    return data.splits.reduce((total, split) => {
        const transaction = txById.get(split.transactionId);
        const account = accountById.get(split.accountId);
        if (!transaction || !account || account.type !== 'INCOME') return total;
        if (!txInRange(transaction, range.start, range.end)) return total;
        return total - split.amount;
    }, 0);
}

function itemLimit(data: Db, item: BudgetItemDoc, budget: BudgetDoc, income: number) {
    if (budget.type === 'PERCENT_INCOME' && item.percent !== null && item.percent !== undefined) {
        return Math.round((income * item.percent) / 100);
    }
    return money(item.amountPaise);
}

function upcomingFor(data: Db, item: BudgetItemDoc, range: { start: Date; end: Date }) {
    let total = 0;
    for (const occurrence of data.recurringOccurrences) {
        if (occurrence.status !== 'PENDING') continue;
        const due = new Date(occurrence.dueDate).getTime();
        if (due < range.start.getTime() || due > range.end.getTime()) continue;
        const rule = data.recurringRules.find((row) => row.id === occurrence.ruleId);
        if (!rule) continue;
        if (item.accountId && rule.template.lines.some((line) => line.accountId === item.accountId)) {
            total += rule.template.lines.filter((line) => line.accountId === item.accountId).reduce((sum, line) => sum + Math.abs(money(line.amountPaise)), 0);
        }
    }
    return total;
}

function rolloverFor(data: Db, item: BudgetItemDoc, budget: BudgetDoc, bounds: { start: Date }, limit: number) {
    if (!budget.rollover) return 0;
    const cap = budget.rolloverCapPaise ? money(budget.rolloverCapPaise) : Infinity;
    let cursor = new Date(budget.startDate);
    let total = 0;
    let guard = 0;
    while (addPeriod(cursor, budget.period) <= bounds.start && guard < 60) {
        const previousEnd = new Date(addPeriod(cursor, budget.period).getTime() - 1);
        const spent = expenseFor(data, { start: cursor, end: previousEnd }, { accountId: item.accountId, tag: item.tag });
        total += limit - spent;
        cursor = addPeriod(cursor, budget.period);
        guard += 1;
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
        const spent = item.accountId || item.tag ? expenseFor(data, bounds, { accountId: item.accountId, tag: item.tag }) : 0;
        seen.add(item.accountId ?? 0);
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
            name: item.name,
            accountId: item.accountId ?? null,
            accountName: item.accountId ? data.accounts.find((account) => account.id === item.accountId)?.name ?? null : null,
            tag: item.tag ?? null,
            amountPaise: paise(limit),
            percent: item.percent ?? null,
            limitPaise: paise(limit),
            spentPaise: paise(spent),
            rolloverPaise: paise(rollover),
            remainingPaise: paise(remaining),
            percentUsed,
            dailyAllowancePaise: paise(daysLeft > 0 ? Math.max(0, Math.round(remaining / daysLeft)) : Math.max(0, remaining)),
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
    const totalSpent = items.reduce((sum, item) => sum + money(item.spentPaise), 0);
    const totalRollover = items.reduce((sum, item) => sum + money(item.rolloverPaise), 0);
    const percentUsed = totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 1000) / 10 : 0;
    const projected = elapsed > 0.02 ? Math.round(totalSpent / elapsed) : totalSpent;
    let pace: Pace = 'ON_TRACK';
    if (totalSpent > totalLimit + totalRollover) pace = 'OVER';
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
    const name = String(payload.name ?? '').trim();
    if (!name) throw new ApiError(400, 'Give the item a name');
    const accountId = payload.accountId === undefined || payload.accountId === null || payload.accountId === '' ? null : Number(payload.accountId);
    if (accountId !== null) {
        const account = data.accounts.find((row) => row.id === accountId);
        if (!account) throw new ApiError(400, 'Unknown account');
        if (account.type !== 'EXPENSE' && account.type !== 'INCOME') throw new ApiError(400, 'Budget items track an expense or income category');
    }
    const item: BudgetItemDoc = {
        id: nextKey('bi'),
        budgetId,
        name,
        accountId,
        tag: payload.tag ? String(payload.tag).replace(/^#/, '') : null,
        amountPaise: payload.amountPaise === undefined || payload.amountPaise === null ? '0' : paise(payload.amountPaise as string),
        percent: payload.percent === undefined || payload.percent === null || payload.percent === '' ? null : Number(payload.percent),
        parentId: payload.parentId ? String(payload.parentId) : null,
        alertAt: Array.isArray(payload.alertAt) ? (payload.alertAt as number[]).map(Number).filter((value) => value > 0 && value <= 100) : [80, 100],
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
        if (body.accountId !== undefined) item.accountId = body.accountId === null || body.accountId === '' ? null : Number(body.accountId);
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
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    const previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previousEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

    const income = incomeFor(data, { start: monthStart, end: monthEnd });
    const expense = expenseFor(data, { start: monthStart, end: monthEnd }, {});
    const previousExpense = expenseFor(data, { start: previousStart, end: previousEnd }, {});
    const savings = income - expense;

    const perAccount = new Map<number, number>();
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));
    for (const split of data.splits) {
        const transaction = txById.get(split.transactionId);
        const account = accountById.get(split.accountId);
        if (!transaction || !account || account.type !== 'EXPENSE') continue;
        if (!txInRange(transaction, monthStart, monthEnd)) continue;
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
    const liquidTypes = ['bank', 'savings', 'current', 'wallet', 'cash', 'other'];
    const liquid = data.accounts
        .filter((account) => account.type === 'ASSET' && !account.isArchived && liquidTypes.includes((account.subType ?? '').toLowerCase()))
        .reduce((sum, account) => sum + accountBalance(data, account.id), 0);

    const reserved = data.budgets.reduce((sum, budget) => {
        const status = budgetStatus(data, budget);
        return sum + Math.max(0, money(status.totalRemainingPaise));
    }, 0);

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
            if (due !== null && due > horizon) return sum;
            return sum + (account.minimumDue ?? 0);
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
    const saved = (linked ? accountBalance(data, linked.id) : 0) + money(goal.manualSavedPaise);
    const target = money(goal.targetAmountPaise);
    const remaining = Math.max(0, target - saved);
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
        recurringRuleId: goal.recurringRuleId,
        savedPaise: paise(saved),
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

export async function createGoal(body: Record<string, unknown>) {
    const name = String(body.name ?? '').trim();
    if (!name) throw new ApiError(400, 'Goal name is required');
    const target = money(body.targetAmountPaise as string);
    if (target <= 0) throw new ApiError(400, 'Target must be more than zero');
    return mutate((data) => {
        const linkedAccountId = body.linkedAccountId === undefined || body.linkedAccountId === null ? null : Number(body.linkedAccountId);
        if (linkedAccountId !== null && !data.accounts.some((account) => account.id === linkedAccountId)) throw new ApiError(400, 'Unknown account');
        const goal: GoalDoc = {
            id: nextKey('goal'),
            name,
            targetAmountPaise: paise(target),
            targetDate: body.targetDate ? String(body.targetDate) : null,
            linkedAccountId,
            recurringRuleId: null,
            manualSavedPaise: '0',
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
    const amount = money(body.amountPaise as string);
    if (amount <= 0) throw new ApiError(400, 'Contribution must be more than zero');
    const fromAccountId = body.fromAccountId === undefined || body.fromAccountId === null ? null : Number(body.fromAccountId);
    const goal = await load().then((data) => data.goals.find((row) => row.id === id));
    if (!goal) throw new ApiError(404, 'Goal not found');
    if (fromAccountId !== null && goal.linkedAccountId) {
        await postTransfer(fromAccountId, goal.linkedAccountId, amount, `Saved towards ${goal.name}`);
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
