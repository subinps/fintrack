import {
    Db,
    BudgetLineDoc,
    BudgetPlanDoc,
    PlanWarningDoc,
    PlanWeekDoc,
    money,
    mutate,
    nextKey,
    paise,
    load,
} from './store';
import { ApiError } from './ledger';
import { expenseFor, incomeFor } from './budgets';

const DAY = 24 * 60 * 60 * 1000;

function ensureCollections(data: Db) {
    if (!data.budgetPlans) data.budgetPlans = [];
    if (!data.budgetLines) data.budgetLines = [];
    if (!data.planWeeks) data.planWeeks = [];
    if (!data.planWarnings) data.planWarnings = [];
}

function monthKeyOf(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function planWindow(plan: BudgetPlanDoc, month?: string) {
    const base = month ? new Date(`${month}-01T00:00:00`) : new Date();
    if (plan.period === 'WEEKLY') {
        const now = new Date();
        const diffToMonday = (now.getDay() + 6) % 7;
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday);
        const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6, 23, 59, 59, 999);
        return { start, end, monthKey: monthKeyOf(start) };
    }
    if (plan.period === 'YEARLY') {
        const start = new Date(base.getFullYear(), 0, 1);
        const end = new Date(base.getFullYear(), 11, 31, 23, 59, 59, 999);
        return { start, end, monthKey: monthKeyOf(start) };
    }
    if (plan.period === 'CUSTOM' && plan.customStart && plan.customEnd) {
        const start = new Date(plan.customStart);
        const end = new Date(plan.customEnd);
        return { start, end, monthKey: monthKeyOf(start) };
    }
    const start = new Date(base.getFullYear(), base.getMonth(), 1);
    const end = new Date(base.getFullYear(), base.getMonth() + 1, 0, 23, 59, 59, 999);
    return { start, end, monthKey: monthKeyOf(start) };
}

function serialisePlanStatus(data: Db, plan: BudgetPlanDoc, month?: string) {
    ensureCollections(data);
    const { start, end, monthKey } = planWindow(plan, month);
    const daysLeft = Math.max(0, Math.ceil((end.getTime() - Date.now()) / DAY));
    const weekIncome = data.planWeeks!
        .filter((week) => week.planId === plan.id && week.monthKey === monthKey)
        .reduce((sum, week) => sum + money(week.incomePaise), 0);
    const ledgerIncome = incomeFor(data, { start, end });
    const income = weekIncome > 0 ? weekIncome : ledgerIncome;

    const allLines = data.budgetLines!
        .filter((line) => line.planId === plan.id)
        .slice()
        .sort((a, b) => a.order - b.order);

    const accountById = new Map(data.accounts.map((account) => [account.id, account]));

    const buildLine = (line: BudgetLineDoc, isChild: boolean): Record<string, unknown> => {
        const accountIds = line.accountIds ?? [];
        const accountNames = accountIds.map((id) => accountById.get(id)?.name).filter((n): n is string => Boolean(n));
        const baseTarget =
            plan.mode === 'FIXED'
                ? money(line.targetPaise)
                : plan.mode === 'PERCENT' && line.percent != null
                  ? Math.round((income * line.percent) / 100)
                  : line.percent != null
                    ? Math.round((income * line.percent) / 100)
                    : money(line.targetPaise);
        const effectiveTarget = baseTarget;
        const spent = accountIds.reduce((sum, id) => sum + expenseFor(data, { start, end }, { accountId: id }), 0);
        const remaining = effectiveTarget - spent;
        const percentUsed = effectiveTarget > 0 ? Math.round((spent / effectiveTarget) * 1000) / 10 : spent > 0 ? 100 : 0;
        const pace = percentUsed > 100 ? 'OVER' : percentUsed >= 80 ? 'WATCH' : 'ON_TRACK';
        const warningLevel = percentUsed >= 100 ? 'HARD' : percentUsed >= 80 ? 'WATCH' : percentUsed >= 50 ? 'SOFT' : 'NONE';
        const children = isChild
            ? []
            : allLines.filter((child) => child.parentId === line.id).map((child) => buildLine(child, true));
        return {
            id: line.id,
            parentId: line.parentId,
            accountIds,
            accountNames,
            label: line.label,
            percent: line.percent,
            targetPaise: paise(baseTarget),
            baseTargetPaise: paise(baseTarget),
            effectiveTargetPaise: paise(effectiveTarget),
            rollover: line.rollover,
            rolloverCarryPaise: '0',
            spentPaise: paise(spent),
            remainingPaise: paise(remaining),
            percentUsed,
            percentOfIncome: income > 0 ? Math.round((spent / income) * 1000) / 10 : null,
            pace,
            warningLevel,
            order: line.order,
            notes: line.notes,
            children,
        };
    };

    const roots = allLines.filter((line) => !line.parentId);
    const serializedRoots = roots.map((line) => buildLine(line, false));
    const totalTarget = serializedRoots.reduce((sum, line) => sum + money(line.effectiveTargetPaise as string), 0);
    const totalSpent = serializedRoots.reduce((sum, line) => sum + money(line.spentPaise as string), 0);
    const totalPercent = roots.reduce((sum, line) => sum + (line.percent ?? 0), 0);
    const warnings = data.planWarnings!.filter((w) => w.planId === plan.id && w.monthKey === monthKey);

    return {
        id: plan.id,
        name: plan.name,
        period: plan.period,
        mode: plan.mode,
        anchorMonth: plan.anchorMonth,
        rolloverDefault: plan.rolloverDefault,
        version: plan.version,
        monthKey,
        windowStart: start.toISOString(),
        windowEnd: end.toISOString(),
        daysLeft,
        incomePaise: paise(income),
        totalTargetPaise: paise(totalTarget),
        totalSpentPaise: paise(totalSpent),
        totalRemainingPaise: paise(totalTarget - totalSpent),
        percentOfIncomeUsed: income > 0 ? Math.round((totalSpent / income) * 1000) / 10 : 0,
        unallocatedPaise: paise(income - totalTarget),
        unallocatedPercent: Math.round((100 - totalPercent) * 100) / 100,
        totalPercent: Math.round(totalPercent * 100) / 100,
        warnings,
        lines: serializedRoots,
    };
}

export async function listPlans(month?: string) {
    const data = await load();
    ensureCollections(data);
    return { plans: data.budgetPlans!.filter((p) => !p.deletedAt).map((plan) => serialisePlanStatus(data, plan, month)) };
}

export async function getPlan(id: string) {
    const data = await load();
    ensureCollections(data);
    const plan = data.budgetPlans!.find((p) => p.id === id && !p.deletedAt);
    if (!plan) throw new ApiError(404, 'Plan not found');
    return { plan: serialisePlanStatus(data, plan) };
}

export async function planCategories() {
    const data = await load();
    ensureCollections(data);
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    const activeIds = new Set(data.budgetPlans!.filter((p) => !p.deletedAt).map((p) => p.id));
    const budgeted = new Set(
        data.budgetLines!
            .filter((line) => activeIds.has(line.planId))
            .flatMap((line) => line.accountIds ?? []),
    );
    const categories = data.accounts
        .filter((account) => account.type === 'EXPENSE')
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((account) => ({
            accountId: account.id,
            name: account.name,
            spentPaise: paise(expenseFor(data, { start, end }, { accountId: account.id })),
            budgeted: budgeted.has(account.id),
        }));
    return { month: monthKeyOf(start), categories };
}

export async function createPlan(body: Record<string, unknown>) {
    return mutate((data) => {
        ensureCollections(data);
        const plan: BudgetPlanDoc = {
            id: nextKey('plan'),
            name: String(body.name ?? 'Monthly plan').trim() || 'Monthly plan',
            period: (['WEEKLY', 'MONTHLY', 'YEARLY', 'CUSTOM'].includes(String(body.period))
                ? String(body.period)
                : 'MONTHLY') as BudgetPlanDoc['period'],
            mode: (['PERCENT', 'FIXED', 'HYBRID'].includes(String(body.mode))
                ? String(body.mode)
                : 'PERCENT') as BudgetPlanDoc['mode'],
            anchorMonth: String(body.anchorMonth ?? monthKeyOf()),
            rolloverDefault: Boolean(body.rolloverDefault),
            version: 1,
            customStart: body.customStart ? String(body.customStart) : null,
            customEnd: body.customEnd ? String(body.customEnd) : null,
            deletedAt: null,
            createdAt: new Date().toISOString(),
        };
        data.budgetPlans!.push(plan);
        return { plan: serialisePlanStatus(data, plan) };
    });
}

export async function updatePlan(id: string, body: Record<string, unknown>) {
    return mutate((data) => {
        ensureCollections(data);
        const plan = data.budgetPlans!.find((p) => p.id === id && !p.deletedAt);
        if (!plan) throw new ApiError(404, 'Plan not found');
        if (body.name !== undefined) plan.name = String(body.name).trim() || plan.name;
        if (body.period !== undefined) plan.period = String(body.period) as BudgetPlanDoc['period'];
        if (body.mode !== undefined) plan.mode = String(body.mode) as BudgetPlanDoc['mode'];
        if (body.rolloverDefault !== undefined) plan.rolloverDefault = Boolean(body.rolloverDefault);
        if (body.anchorMonth !== undefined) plan.anchorMonth = String(body.anchorMonth);
        plan.version += 1;
        return { plan: serialisePlanStatus(data, plan) };
    });
}

export async function deletePlan(id: string) {
    return mutate((data) => {
        ensureCollections(data);
        const plan = data.budgetPlans!.find((p) => p.id === id && !p.deletedAt);
        if (!plan) throw new ApiError(404, 'Plan not found');
        plan.deletedAt = new Date().toISOString();
        return { ok: true };
    });
}

export async function savePlanLines(id: string, body: Record<string, unknown>) {
    return mutate((data) => {
        ensureCollections(data);
        const plan = data.budgetPlans!.find((p) => p.id === id && !p.deletedAt);
        if (!plan) throw new ApiError(404, 'Plan not found');
        const lines = Array.isArray(body.lines) ? (body.lines as Record<string, unknown>[]) : [];
        const percentTotal = lines
            .filter((line) => !line.parentId)
            .reduce((sum, line) => sum + Number(line.percent ?? 0), 0);
        if (plan.mode !== 'FIXED' && percentTotal > 100) {
            throw new ApiError(400, 'Percentages add up to more than 100%');
        }
        data.budgetLines = data.budgetLines!.filter((line) => line.planId !== plan.id);
        lines.forEach((raw, index) => {
            data.budgetLines!.push({
                id: raw.id ? String(raw.id) : nextKey('pl'),
                planId: plan.id,
                parentId: raw.parentId ? String(raw.parentId) : null,
                accountIds: Array.isArray(raw.accountIds) ? raw.accountIds.map(Number) : [],
                label: raw.label ? String(raw.label) : null,
                percent: raw.percent !== undefined && raw.percent !== null ? Number(raw.percent) : null,
                targetPaise: paise(raw.targetPaise as string),
                rollover: raw.rollover !== undefined ? Boolean(raw.rollover) : plan.rolloverDefault,
                rolloverCapPaise: raw.rolloverCapPaise ? paise(raw.rolloverCapPaise as string) : null,
                order: raw.order !== undefined ? Number(raw.order) : index,
                notes: raw.notes ? String(raw.notes) : null,
            });
        });
        plan.version += 1;
        return { plan: serialisePlanStatus(data, plan) };
    });
}

export async function listPlanWeeks(id: string, month?: string) {
    const data = await load();
    ensureCollections(data);
    const plan = data.budgetPlans!.find((p) => p.id === id && !p.deletedAt);
    if (!plan) throw new ApiError(404, 'Plan not found');
    const targetMonth = month ?? monthKeyOf();
    const weeks = data.planWeeks!
        .filter((week) => week.planId === id && week.monthKey === targetMonth)
        .sort((a, b) => a.weekIndex - b.weekIndex);
    return { weeks };
}

export async function savePlanWeeks(id: string, month: string, body: Record<string, unknown>) {
    return mutate((data) => {
        ensureCollections(data);
        const plan = data.budgetPlans!.find((p) => p.id === id && !p.deletedAt);
        if (!plan) throw new ApiError(404, 'Plan not found');
        const incoming = Array.isArray(body.weeks) ? (body.weeks as Record<string, unknown>[]) : [];
        data.planWeeks = data.planWeeks!.filter((week) => !(week.planId === id && week.monthKey === month));
        for (const row of incoming) {
            const entry: PlanWeekDoc = {
                id: nextKey('pw'),
                planId: id,
                monthKey: month,
                weekIndex: Number(row.weekIndex),
                weekStart: String(row.weekStart ?? `${month}-01`),
                incomePaise: paise(row.incomePaise as string),
            };
            data.planWeeks!.push(entry);
        }
        return { ok: true };
    });
}

export async function acknowledgeWarning(id: string, warningId: string) {
    return mutate((data) => {
        ensureCollections(data);
        const warning = data.planWarnings!.find((w) => w.id === warningId && w.planId === id);
        if (warning) warning.acknowledgedAt = new Date().toISOString();
        else {
            const entry: PlanWarningDoc = {
                id: warningId,
                planId: id,
                lineId: null,
                lineLabel: null,
                level: 'SOFT',
                monthKey: monthKeyOf(),
                acknowledgedAt: new Date().toISOString(),
                createdAt: new Date().toISOString(),
            };
            data.planWarnings!.push(entry);
        }
        return { ok: true };
    });
}
