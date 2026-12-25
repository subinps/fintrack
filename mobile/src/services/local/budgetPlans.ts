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
import { expenseFor, incomeFor, netAccountMovement } from './budgets';
import { categoryLabel, findCategoryDef, slugify } from '../../lib/categories';

function normaliseCategoryKeys(keys: unknown): string[] {
    if (!Array.isArray(keys)) return [];
    return [...new Set(keys.map((k) => slugify(String(k ?? ''))).filter(Boolean))];
}

function accountMatchesCategoryKeys(
    account: { type: string; subType?: string | null },
    keys: ReadonlySet<string>,
): boolean {
    if (!account.subType || keys.size === 0) return false;
    const rawKey = slugify(account.subType);
    if (keys.has(rawKey)) return true;
    const canonical = findCategoryDef(account.type, account.subType)?.key;
    return canonical ? keys.has(canonical) : false;
}

function resolveLineAccountIds(
    line: { accountIds?: number[]; categoryKeys?: string[] },
    accountById: Map<number, { id: number; type: string; subType?: string | null }>,
): number[] {
    const resolved = new Set<number>();
    for (const id of line.accountIds ?? []) {
        if (accountById.has(id)) resolved.add(id);
    }
    const keys = normaliseCategoryKeys(line.categoryKeys);
    if (keys.length > 0) {
        const keySet = new Set(keys);
        for (const [id, account] of accountById) {
            if (!resolved.has(id) && accountMatchesCategoryKeys(account, keySet)) {
                resolved.add(id);
            }
        }
    }
    return [...resolved];
}

const DAY = 24 * 60 * 60 * 1000;
const SOFT_THRESHOLD = 50;
const WATCH_THRESHOLD = 80;
const HARD_THRESHOLD = 100;

function ensureCollections(data: Db) {
    if (!data.budgetPlans) data.budgetPlans = [];
    if (!data.budgetLines) data.budgetLines = [];
    if (!data.planWeeks) data.planWeeks = [];
    if (!data.planWarnings) data.planWarnings = [];
}

function monthKeyOf(date = new Date()) {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function utcDayFrom(value: Date | string): Date {
    const parsed = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        const now = new Date();
        return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    }
    return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
}

function monthsBack(year: number, month: number, back: number): { year: number; month: number } {
    const index = month - 1 - back;
    return { year: year + Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1 };
}

function planWindow(plan: BudgetPlanDoc, month?: string, now = new Date()) {
    const baseYear = month ? Number(month.slice(0, 4)) : now.getFullYear();
    const baseMonth = month ? Number(month.slice(5, 7)) - 1 : now.getMonth();
    const localDay = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));

    if (plan.period === 'WEEKLY') {
        const offset = (localDay.getUTCDay() + 6) % 7;
        const start = new Date(localDay.getTime() - offset * DAY);
        const endExclusive = new Date(start.getTime() + 7 * DAY);
        return { start, end: new Date(endExclusive.getTime() - 1), endExclusive, monthKey: monthKeyOf(start) };
    }
    if (plan.period === 'YEARLY') {
        const start = new Date(Date.UTC(baseYear, 0, 1));
        const endExclusive = new Date(Date.UTC(baseYear + 1, 0, 1));
        return { start, end: new Date(endExclusive.getTime() - 1), endExclusive, monthKey: monthKeyOf(start) };
    }
    if (plan.period === 'CUSTOM' && plan.customStart && plan.customEnd) {
        const start = utcDayFrom(plan.customStart);
        const rawEnd = utcDayFrom(plan.customEnd);
        const endExclusive = rawEnd.getTime() > start.getTime() ? rawEnd : new Date(start.getTime() + 30 * DAY);
        return { start, end: new Date(endExclusive.getTime() - 1), endExclusive, monthKey: monthKeyOf(start) };
    }
    const start = new Date(Date.UTC(baseYear, baseMonth, 1));
    const endExclusive = new Date(Date.UTC(baseYear, baseMonth + 1, 1));
    return { start, end: new Date(endExclusive.getTime() - 1), endExclusive, monthKey: monthKeyOf(start) };
}

function referenceIncomeForPlan(data: Db, plan: BudgetPlanDoc, window: { start: Date; end: Date; endExclusive: Date; monthKey: string }): number {
    const weekIncome = data.planWeeks!
        .filter((week) => week.planId === plan.id && week.monthKey === window.monthKey)
        .reduce((sum, week) => sum + money(week.incomePaise), 0);
    if (weekIncome > 0) return weekIncome;

    const current = incomeFor(data, window);
    const year = window.start.getUTCFullYear();
    const month = window.start.getUTCMonth() + 1;
    const prior: number[] = [];
    for (let back = 1; back <= 3; back += 1) {
        const prev = monthsBack(year, month, back);
        const start = new Date(Date.UTC(prev.year, prev.month - 1, 1));
        const endExclusive = new Date(Date.UTC(prev.year, prev.month, 1));
        prior.push(incomeFor(data, { start, end: new Date(endExclusive.getTime() - 1), endExclusive }));
    }
    prior.sort((a, b) => a - b);
    const median = prior[1] ?? 0;
    return Math.max(current, median);
}

function rolloverCarryForLine(
    data: Db,
    plan: BudgetPlanDoc,
    line: BudgetLineDoc,
    resolvedAccountIds: number[],
    now: Date,
    currentWindowStart: Date,
    baseTarget: number,
): number {
    if (!line.rollover || resolvedAccountIds.length === 0) return 0;
    const anchor = plan.anchorMonth || monthKeyOf(currentWindowStart);
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;
    const windows: { start: Date; end: Date; endExclusive: Date }[] = [];
    for (let back = 1; back <= 24; back += 1) {
        const prev = monthsBack(curYear, curMonth, back);
        const start = new Date(Date.UTC(prev.year, prev.month - 1, 1));
        if (monthKeyOf(start) < anchor) break;
        const endExclusive = new Date(Date.UTC(prev.year, prev.month, 1));
        windows.push({ start, end: new Date(endExclusive.getTime() - 1), endExclusive });
    }
    const cap = line.rolloverCapPaise ? money(line.rolloverCapPaise) : Infinity;
    let carry = 0;
    for (const win of windows.reverse()) {
        const spent = resolvedAccountIds.reduce((sum, id) => sum + netAccountMovement(data, win, id), 0);
        const winIncome = incomeFor(data, win);
        const target =
            plan.mode !== 'FIXED' && line.percent != null
                ? Math.round((winIncome * line.percent) / 100) || money(line.targetPaise)
                : baseTarget;
        carry = Math.min(cap, Math.max(0, carry + target - spent));
    }
    return carry;
}

function syncWarnings(
    data: Db,
    plan: BudgetPlanDoc,
    monthKey: string,
    lines: Record<string, unknown>[],
) {
    ensureCollections(data);
    const nowIso = new Date().toISOString();
    const walk = (nodes: Record<string, unknown>[]) => {
        for (const node of nodes) {
            const level = String(node.warningLevel ?? 'NONE');
            const lineId = String(node.id);
            const label = node.label
                ? String(node.label)
                : Array.isArray(node.categoryNames) && node.categoryNames.length > 0
                  ? (node.categoryNames as string[]).join(', ')
                  : Array.isArray(node.accountNames)
                    ? (node.accountNames as string[]).join(', ')
                    : null;
            if (level !== 'NONE') {
                const exists = data.planWarnings!.find(
                    (w) => w.planId === plan.id && w.lineId === lineId && w.monthKey === monthKey && w.level === level,
                );
                if (!exists) {
                    data.planWarnings!.push({
                        id: nextKey('pw'),
                        planId: plan.id,
                        lineId,
                        lineLabel: label,
                        level,
                        monthKey,
                        acknowledgedAt: null,
                        createdAt: nowIso,
                    });
                }
            }
            if (Array.isArray(node.children)) {
                walk(node.children as Record<string, unknown>[]);
            }
        }
    };
    walk(lines);
}

function serialisePlanStatus(data: Db, plan: BudgetPlanDoc, month?: string, now = new Date()) {
    ensureCollections(data);
    const win = planWindow(plan, month, now);
    const totalDays = Math.max(1, Math.round((win.endExclusive.getTime() - win.start.getTime()) / DAY));
    const localDay = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const elapsedDays = Math.min(totalDays, Math.max(0, Math.floor((localDay.getTime() - win.start.getTime()) / DAY)));
    const elapsedShare = elapsedDays / totalDays;
    const daysLeft = Math.max(0, totalDays - elapsedDays);
    const income = referenceIncomeForPlan(data, plan, win);

    const allLines = data.budgetLines!
        .filter((line) => line.planId === plan.id)
        .slice()
        .sort((a, b) => a.order - b.order);

    const accountById = new Map(data.accounts.map((account) => [account.id, account]));
    const resolvedByLineId = new Map<string, number[]>();
    for (const line of allLines) {
        resolvedByLineId.set(line.id, resolveLineAccountIds(line, accountById));
    }

    // Two-pass post-order claiming: explicit pinned accounts claim first, then dynamic category matches.
    const claimed = new Set<number>();
    const ownSpendByLineId = new Map<string, number>();
    const postOrder: BudgetLineDoc[] = [];
    const roots = allLines.filter((line) => !line.parentId);
    for (const root of roots) {
        for (const child of allLines.filter((c) => c.parentId === root.id)) postOrder.push(child);
        postOrder.push(root);
    }
    for (const line of postOrder) {
        let own = 0;
        for (const id of line.accountIds ?? []) {
            if (!accountById.has(id) || claimed.has(id)) continue;
            claimed.add(id);
            own += netAccountMovement(data, win, id);
        }
        ownSpendByLineId.set(line.id, own);
    }
    for (const line of postOrder) {
        let extra = 0;
        for (const id of resolvedByLineId.get(line.id) ?? []) {
            if (claimed.has(id)) continue;
            claimed.add(id);
            extra += netAccountMovement(data, win, id);
        }
        if (extra !== 0) ownSpendByLineId.set(line.id, (ownSpendByLineId.get(line.id) ?? 0) + extra);
    }

    const buildLine = (line: BudgetLineDoc, isChild: boolean): Record<string, unknown> => {
        const pinnedIds = (line.accountIds ?? []).filter((id) => accountById.has(id));
        const categoryKeys = normaliseCategoryKeys(line.categoryKeys);
        const categoryNames = categoryKeys.map((key) => categoryLabel(key));
        const resolvedIds = resolvedByLineId.get(line.id) ?? pinnedIds;
        const accountNames = resolvedIds.map((id) => accountById.get(id)?.name).filter((n): n is string => Boolean(n));
        let baseTarget = money(line.targetPaise);
        if (plan.mode !== 'FIXED' && line.percent != null) {
            const fromPercent = Math.round((income * line.percent) / 100);
            baseTarget = fromPercent > 0 ? fromPercent : money(line.targetPaise);
        }

        const children = isChild
            ? []
            : allLines.filter((child) => child.parentId === line.id).map((child) => buildLine(child, true));

        const own = ownSpendByLineId.get(line.id) ?? 0;
        const childSpent = children.reduce((sum, child) => sum + money(child.spentPaise as string), 0);
        const spent = own + childSpent;

        const childEffective = children.reduce((sum, child) => sum + money(child.effectiveTargetPaise as string), 0);
        const effectiveTarget = baseTarget > 0 ? baseTarget : childEffective;
        const carry = rolloverCarryForLine(data, plan, line, resolvedIds, now, win.start, effectiveTarget);
        const limitWithCarry = effectiveTarget + carry;

        const remaining = limitWithCarry - spent;
        const percentUsed = limitWithCarry > 0 ? Math.round((spent / limitWithCarry) * 1000) / 10 : spent > 0 ? 100 : 0;
        const pace = percentUsed > HARD_THRESHOLD ? 'OVER' : percentUsed > elapsedShare * HARD_THRESHOLD + 12 ? 'WATCH' : 'ON_TRACK';
        const warningLevel =
            percentUsed > HARD_THRESHOLD ? 'HARD' : percentUsed >= WATCH_THRESHOLD ? 'WATCH' : percentUsed >= SOFT_THRESHOLD ? 'SOFT' : 'NONE';

        return {
            id: line.id,
            parentId: line.parentId,
            accountIds: pinnedIds,
            accountNames,
            categoryKeys,
            categoryNames,
            matchedAccountCount: resolvedIds.length,
            label: line.label,
            percent: line.percent,
            targetPaise: paise(baseTarget),
            baseTargetPaise: paise(baseTarget),
            effectiveTargetPaise: paise(effectiveTarget),
            rollover: line.rollover,
            rolloverCarryPaise: paise(carry),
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

    const serializedRoots = roots.map((line) => buildLine(line, false));
    const totalTarget = serializedRoots.reduce((sum, line) => sum + money(line.effectiveTargetPaise as string), 0);
    const totalSpent = serializedRoots.reduce((sum, line) => sum + money(line.spentPaise as string), 0);
    const totalCarry = serializedRoots.reduce((sum, line) => sum + money(line.rolloverCarryPaise as string), 0);
    const totalPercent = roots.reduce((sum, line) => sum + (line.percent ?? 0), 0);
    const warnings = data.planWarnings!.filter((w) => w.planId === plan.id && w.monthKey === win.monthKey);

    return {
        id: plan.id,
        name: plan.name,
        period: plan.period,
        mode: plan.mode,
        anchorMonth: plan.anchorMonth,
        rolloverDefault: plan.rolloverDefault,
        version: plan.version,
        monthKey: win.monthKey,
        windowStart: win.start.toISOString(),
        windowEnd: win.end.toISOString(),
        daysLeft,
        incomePaise: paise(income),
        totalTargetPaise: paise(totalTarget),
        totalSpentPaise: paise(totalSpent),
        totalRemainingPaise: paise(totalTarget + totalCarry - totalSpent),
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

export async function billingOverview() {
    const { plans } = await listPlans();
    return { billing: plans[0] ?? null };
}

export async function legacySummary() {
    const { plans } = await listPlans();
    const first = plans[0];
    if (!first) return { summary: null };
    return {
        summary: {
            month: first.monthKey,
            incomePaise: first.incomePaise,
            totalLimitPaise: first.totalTargetPaise,
            totalSpentPaise: first.totalSpentPaise,
            totalRemainingPaise: first.totalRemainingPaise,
            unallocatedPaise: first.unallocatedPaise,
        },
        lineCount: first.lines.length,
    };
}

export async function planCategories() {
    const data = await load();
    ensureCollections(data);
    const now = new Date();
    const start = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
    const endExclusive = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 1));
    const activeIds = new Set(data.budgetPlans!.filter((p) => !p.deletedAt).map((p) => p.id));
    const activeLines = data.budgetLines!.filter((line) => activeIds.has(line.planId));
    const budgetedAccountIds = new Set(activeLines.flatMap((line) => line.accountIds ?? []));
    const budgetedCategoryKeys = new Set(activeLines.flatMap((line) => normaliseCategoryKeys(line.categoryKeys)));
    const categories = data.accounts
        .filter((account) => account.type === 'EXPENSE')
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((account) => ({
            accountId: account.id,
            name: account.name,
            spentPaise: paise(expenseFor(data, { start, end: new Date(endExclusive.getTime() - 1), endExclusive }, { accountId: account.id })),
            budgeted: budgetedAccountIds.has(account.id) || accountMatchesCategoryKeys(account, budgetedCategoryKeys),
        }));
    return { month: monthKeyOf(start), categories };
}

export async function createPlan(body: Record<string, unknown>) {
    return mutate((data) => {
        ensureCollections(data);
        const now = new Date();
        const plan: BudgetPlanDoc = {
            id: nextKey('plan'),
            name: String(body.name ?? 'Monthly plan').trim() || 'Monthly plan',
            period: (['WEEKLY', 'MONTHLY', 'YEARLY', 'CUSTOM'].includes(String(body.period))
                ? String(body.period)
                : 'MONTHLY') as BudgetPlanDoc['period'],
            mode: (['PERCENT', 'FIXED', 'HYBRID'].includes(String(body.mode))
                ? String(body.mode)
                : 'PERCENT') as BudgetPlanDoc['mode'],
            anchorMonth: String(body.anchorMonth ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`),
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
        if (body.customStart !== undefined) plan.customStart = body.customStart ? String(body.customStart) : null;
        if (body.customEnd !== undefined) plan.customEnd = body.customEnd ? String(body.customEnd) : null;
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
                categoryKeys: normaliseCategoryKeys(raw.categoryKeys),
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
        const status = serialisePlanStatus(data, plan);
        syncWarnings(data, plan, status.monthKey, status.lines);
        return { plan: serialisePlanStatus(data, plan) };
    });
}

export async function addPlanLine(id: string, raw: Record<string, unknown>) {
    return mutate((data) => {
        ensureCollections(data);
        const plan = data.budgetPlans!.find((p) => p.id === id && !p.deletedAt);
        if (!plan) throw new ApiError(404, 'Plan not found');
        const existingCount = data.budgetLines!.filter((l) => l.planId === id).length;
        const line: BudgetLineDoc = {
            id: nextKey('pl'),
            planId: id,
            parentId: raw.parentId ? String(raw.parentId) : null,
            accountIds: Array.isArray(raw.accountIds) ? raw.accountIds.map(Number) : [],
            categoryKeys: normaliseCategoryKeys(raw.categoryKeys),
            label: raw.label ? String(raw.label) : null,
            percent: raw.percent !== undefined && raw.percent !== null ? Number(raw.percent) : null,
            targetPaise: paise(raw.targetPaise as string),
            rollover: raw.rollover !== undefined ? Boolean(raw.rollover) : plan.rolloverDefault,
            rolloverCapPaise: raw.rolloverCapPaise ? paise(raw.rolloverCapPaise as string) : null,
            order: raw.order !== undefined ? Number(raw.order) : existingCount,
            notes: raw.notes ? String(raw.notes) : null,
        };
        data.budgetLines!.push(line);
        plan.version += 1;
        return { line };
    });
}

export async function updatePlanLine(id: string, lineId: string, raw: Record<string, unknown>) {
    return mutate((data) => {
        ensureCollections(data);
        const plan = data.budgetPlans!.find((p) => p.id === id && !p.deletedAt);
        const line = data.budgetLines!.find((l) => l.id === lineId && l.planId === id);
        if (!plan || !line) throw new ApiError(404, 'Line not found');
        if (raw.accountIds !== undefined) line.accountIds = Array.isArray(raw.accountIds) ? raw.accountIds.map(Number) : [];
        if (raw.categoryKeys !== undefined) line.categoryKeys = normaliseCategoryKeys(raw.categoryKeys);
        if (raw.label !== undefined) line.label = raw.label ? String(raw.label) : null;
        if (raw.percent !== undefined) line.percent = raw.percent === null ? null : Number(raw.percent);
        if (raw.targetPaise !== undefined) line.targetPaise = paise(raw.targetPaise as string);
        if (raw.rollover !== undefined) line.rollover = Boolean(raw.rollover);
        if (raw.rolloverCapPaise !== undefined) line.rolloverCapPaise = raw.rolloverCapPaise ? paise(raw.rolloverCapPaise as string) : null;
        if (raw.order !== undefined) line.order = Number(raw.order);
        if (raw.notes !== undefined) line.notes = raw.notes ? String(raw.notes) : null;
        plan.version += 1;
        return { line };
    });
}

export async function deletePlanLine(id: string, lineId: string) {
    return mutate((data) => {
        ensureCollections(data);
        const plan = data.budgetPlans!.find((p) => p.id === id && !p.deletedAt);
        if (!plan) throw new ApiError(404, 'Plan not found');
        data.budgetLines = data.budgetLines!.filter((l) => !(l.planId === id && (l.id === lineId || l.parentId === lineId)));
        plan.version += 1;
        return { ok: true };
    });
}

export async function planSummary(id: string) {
    const { plan } = await getPlan(id);
    return { summary: plan };
}

export async function checkPlanWarnings(id: string) {
    return mutate((data) => {
        ensureCollections(data);
        const plan = data.budgetPlans!.find((p) => p.id === id && !p.deletedAt);
        if (!plan) throw new ApiError(404, 'Plan not found');
        const before = data.planWarnings!.length;
        const status = serialisePlanStatus(data, plan);
        syncWarnings(data, plan, status.monthKey, status.lines);
        return { created: data.planWarnings!.length - before };
    });
}

export async function listPlanWeeks(id: string, month?: string) {
    const data = await load();
    ensureCollections(data);
    const plan = data.budgetPlans!.find((p) => p.id === id && !p.deletedAt);
    if (!plan) throw new ApiError(404, 'Plan not found');
    const now = new Date();
    const targetMonth = month ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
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
            const now = new Date();
            const entry: PlanWarningDoc = {
                id: warningId,
                planId: id,
                lineId: null,
                lineLabel: null,
                level: 'SOFT',
                monthKey: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
                acknowledgedAt: new Date().toISOString(),
                createdAt: new Date().toISOString(),
            };
            data.planWarnings!.push(entry);
        }
        return { ok: true };
    });
}
