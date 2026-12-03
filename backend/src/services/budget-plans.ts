import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { calendarDay, utcDayStart, zonedDateParts, zonedDayStart, zonedMonthKey } from '../lib/dates';
import { dayKey } from './recurring';

export type PlanPeriod = 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'CUSTOM';
export type PlanMode = 'PERCENT' | 'FIXED' | 'HYBRID';

export const SOFT_THRESHOLD = 50;
export const WATCH_THRESHOLD = 80;
export const HARD_THRESHOLD = 100;

export interface PlanWindow {
    start: Date;
    end: Date;
}

export function monthKeyOf(date: Date): string {
    return date.toISOString().slice(0, 7);
}

/** Monday-start week in the user's timezone. */
/** Monday-start week of the user's calendar, as a date-only value. */
export function zonedWeekStart(date: Date, timeZone: string): Date {
    const { year, month, day } = zonedDateParts(date, timeZone);
    // Weekday of the user's calendar date, not of the shifted UTC instant.
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const offset = (weekday + 6) % 7;
    return new Date(Date.UTC(year, month - 1, day - offset));
}

/** Calendar window for the plan's period in the user's timezone. */
export function planWindow(
    period: PlanPeriod,
    now: Date,
    timeZone: string,
    plan?: { anchorMonth: string; customStart: Date | null; customEnd: Date | null }
): PlanWindow {
    const { year, month, day } = zonedDateParts(now, timeZone);
    switch (period) {
        case 'WEEKLY': {
            const start = zonedWeekStart(now, timeZone);
            return { start, end: new Date(start.getTime() + 7 * 86_400_000) };
        }
        case 'YEARLY': {
            const start = new Date(Date.UTC(year, 0, 1));
            return { start, end: new Date(Date.UTC(year + 1, 0, 1)) };
        }
        case 'CUSTOM': {
            const start = plan?.customStart ? utcDayStart(plan.customStart) : new Date(Date.UTC(year, month - 1, day));
            const end = plan?.customEnd ? utcDayStart(plan.customEnd) : new Date(start.getTime() + 30 * 86_400_000);
            return { start, end: end.getTime() > start.getTime() ? end : new Date(start.getTime() + 86_400_000) };
        }
        case 'MONTHLY':
        default: {
            const start = new Date(Date.UTC(year, month - 1, 1));
            return { start, end: new Date(Date.UTC(year, month, 1)) };
        }
    }
}

/** Windows for the months a line had rollover on, from the previous month back to the anchor. */
export function previousMonthWindows(now: Date, timeZone: string, anchorMonth: string, maxMonths = 36): PlanWindow[] {
    const { year, month } = zonedDateParts(now, timeZone);
    const windows: PlanWindow[] = [];
    let cursorYear = month === 1 ? year - 1 : year;
    let cursorMonth = month === 1 ? 12 : month - 1;
    for (let guard = 0; guard < maxMonths; guard += 1) {
        const start = new Date(Date.UTC(cursorYear, cursorMonth - 1, 1));
        const key = monthKeyOf(start);
        if (key < anchorMonth) break;
        windows.push({ start, end: new Date(Date.UTC(cursorYear, cursorMonth, 1)) });
        cursorYear = cursorMonth === 1 ? cursorYear - 1 : cursorYear;
        cursorMonth = cursorMonth === 1 ? 12 : cursorMonth - 1;
    }
    return windows;
}

export function daysBetween(from: Date, to: Date): number {
    return Math.max(0, Math.ceil((from.getTime() - to.getTime()) / -86_400_000));
}

/**
 * Net movement on one account in a window: debits count as spend, credits reduce it.
 * For an expense account that is money spent; for an asset or investment account it is
 * money paid in; for a liability it is the repayment. Income accounts sum negative.
 */
export async function spendInWindow(accountId: number, window: PlanWindow): Promise<bigint> {
    const aggregate = await prisma.transactionSplit.aggregate({
        where: {
            accountId,
            transaction: { status: 'COMPLETED', deletedAt: null, date: { gte: window.start, lt: window.end } },
        },
        _sum: { amount: true },
    });
    return aggregate._sum.amount ?? 0n;
}

/** Income posted in a window (income accounts are credited, so sums are negative). */
export async function incomeInWindow(userId: string, window: PlanWindow): Promise<bigint> {
    const aggregate = await prisma.transactionSplit.aggregate({
        where: {
            account: { userId, type: 'INCOME' },
            transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: window.start, lt: window.end } },
        },
        _sum: { amount: true },
    });
    return -(aggregate._sum.amount ?? 0n);
}

export async function expenseInWindow(userId: string, window: PlanWindow): Promise<bigint> {
    const aggregate = await prisma.transactionSplit.aggregate({
        where: {
            account: { userId, type: 'EXPENSE' },
            transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: window.start, lt: window.end } },
        },
        _sum: { amount: true },
    });
    return aggregate._sum.amount ?? 0n;
}

export interface LineInput {
    id?: string;
    parentId?: string | null;
    /** Accounts grouped under this line; a line may span several ledgers of any type. */
    accountIds?: number[];
    label?: string | null;
    percent?: number | null;
    targetPaise?: string | number | bigint | null;
    rollover?: boolean;
    rolloverCapPaise?: string | number | bigint | null;
    order?: number;
    notes?: string | null;
}

export interface PlanInput {
    name?: string;
    period?: PlanPeriod;
    mode?: PlanMode;
    rolloverDefault?: boolean;
    anchorMonth?: string;
    customStart?: Date | null;
    customEnd?: Date | null;
}

export interface LineStatus {
    id: string;
    parentId: string | null;
    accountIds: number[];
    accountNames: string[];
    label: string | null;
    percent: number | null;
    /** Percent mode: the target recomputed from this month's income. */
    targetPaise: bigint;
    /** Fixed base before rollover is added. */
    baseTargetPaise: bigint;
    effectiveTargetPaise: bigint;
    rollover: boolean;
    rolloverCarryPaise: bigint;
    spentPaise: bigint;
    remainingPaise: bigint;
    percentUsed: number;
    percentOfIncome: number | null;
    pace: 'ON_TRACK' | 'WATCH' | 'OVER';
    warningLevel: 'NONE' | 'SOFT' | 'WATCH' | 'HARD';
    order: number;
    notes: string | null;
    children: LineStatus[];
}

export interface PlanStatus {
    id: string;
    name: string;
    period: PlanPeriod;
    mode: PlanMode;
    anchorMonth: string;
    rolloverDefault: boolean;
    version: number;
    monthKey: string;
    windowStart: Date;
    windowEnd: Date;
    daysLeft: number;
    incomePaise: bigint;
    totalTargetPaise: bigint;
    totalSpentPaise: bigint;
    totalRemainingPaise: bigint;
    percentOfIncomeUsed: number;
    unallocatedPaise: bigint;
    unallocatedPercent: number;
    totalPercent: number;
    warnings: PlanWarning[];
    lines: LineStatus[];
}

export interface PlanWarning {
    id: string;
    lineId: string | null;
    lineLabel: string | null;
    level: string;
    monthKey: string;
    acknowledgedAt: Date | null;
    createdAt: Date;
}

interface AccountInfo {
    name: string;
}

async function accountIndex(userId: string): Promise<Map<number, AccountInfo>> {
    const accounts = await prisma.account.findMany({ where: { userId }, select: { id: true, name: true } });
    return new Map(accounts.map((account) => [account.id, { name: account.name }]));
}

async function timeZoneOf(userId: string): Promise<string> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    return user?.timezone ?? 'Asia/Kolkata';
}

/** A line is named by its own label, or by the accounts it groups when it carries none. */
function labelOfLine(
    lines: Array<{ id: string; label: string | null; accountIds: number[] }>,
    accounts: Map<number, AccountInfo>,
    lineId: string,
): string | null {
    const line = lines.find((entry) => entry.id === lineId);
    if (!line) return null;
    if (line.label) return line.label;
    const names = line.accountIds.map((accountId) => accounts.get(accountId)?.name).filter((name): name is string => Boolean(name));
    return names.length > 0 ? names.join(', ') : null;
}

function paceFor(percentUsed: number, elapsedShare: number): 'ON_TRACK' | 'WATCH' | 'OVER' {
    if (percentUsed > HARD_THRESHOLD) return 'OVER';
    if (percentUsed > elapsedShare * HARD_THRESHOLD + 12) return 'WATCH';
    return 'ON_TRACK';
}

function warningLevelFor(percentUsed: number): LineStatus['warningLevel'] {
    if (percentUsed > HARD_THRESHOLD) return 'HARD';
    if (percentUsed >= WATCH_THRESHOLD) return 'WATCH';
    if (percentUsed >= SOFT_THRESHOLD) return 'SOFT';
    return 'NONE';
}

/** Effective target: own target, or sum of children when a parent has none. */
function effectiveTargetOf(line: LineStatus): bigint {
    if (line.targetPaise > 0n) return line.targetPaise;
    return line.children.reduce((sum, child) => sum + effectiveTargetOf(child), 0n);
}

/** Spend for a line excluding accounts already counted by an ancestor line. */
function ownSpend(line: LineStatus, spendByAccount: Map<number, bigint>, claimed: Set<number>): bigint {
    let total = 0n;
    for (const accountId of line.accountIds) {
        if (claimed.has(accountId)) continue;
        claimed.add(accountId);
        total += spendByAccount.get(accountId) ?? 0n;
    }
    for (const child of line.children) total += ownSpend(child, spendByAccount, claimed);
    return total;
}

/**
 * Percent lines follow the month's income; fixed lines are their stored target.
 * HYBRID: percent when set, else the fixed target.
 */
function baseTarget(line: { percent: number | null; targetPaise: bigint }, mode: PlanMode, income: bigint): bigint {
    if (mode !== 'FIXED' && line.percent != null) {
        return BigInt(Math.round((Number(income) * line.percent) / 100));
    }
    return line.targetPaise;
}

export function percentOfIncome(target: bigint, income: bigint): number | null {
    if (income <= 0n) return null;
    return Number((target * 10_000n) / income) / 100;
}

function monthsBack(year: number, month: number, back: number): { year: number; month: number } {
    const index = month - 1 - back;
    return { year: year + Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1 };
}

/** Median of the last three full months' income, floored at the current month's income. */
export async function referenceIncome(userId: string, window: PlanWindow, timeZone: string): Promise<bigint> {
    const current = await incomeInWindow(userId, window);
    const year = window.start.getUTCFullYear();
    const month = window.start.getUTCMonth() + 1;
    const months: bigint[] = [];
    for (let back = 1; back <= 3; back += 1) {
        const previous = monthsBack(year, month, back);
        const start = new Date(Date.UTC(previous.year, previous.month - 1, 1));
        const end = new Date(Date.UTC(previous.year, previous.month, 1));
        months.push(await incomeInWindow(userId, { start, end }));
    }
    months.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const median = months[1] ?? 0n;
    return current > median ? current : median;
}

export async function computePlanStatus(
    userId: string,
    plan: Prisma.BudgetPlanGetPayload<{ include: { lines: true; warnings: true } }>,
    now: Date = new Date(),
    timeZone?: string,
    accounts?: Map<number, AccountInfo>
): Promise<PlanStatus> {
    const zone = timeZone ?? (await timeZoneOf(userId));
    const index = accounts ?? (await accountIndex(userId));
    const period = plan.period as PlanPeriod;
    const mode = plan.mode as PlanMode;
    const window = planWindow(period, now, zone, plan);
    const monthKey = monthKeyOf(window.start);

    const income = await referenceIncome(userId, window, zone);

    const totalDays = Math.max(1, Math.round((window.end.getTime() - window.start.getTime()) / 86_400_000));
    const elapsedDays = Math.min(totalDays, Math.max(0, Math.floor((calendarDay(now, zone).getTime() - window.start.getTime()) / 86_400_000)));
    const elapsedShare = elapsedDays / totalDays;
    const daysLeft = Math.max(0, totalDays - elapsedDays);

    const lineAccountIds = [...new Set(plan.lines.flatMap((line) => line.accountIds ?? []))];
    const currentSpendEntries = await Promise.all(lineAccountIds.map((accountId) => spendInWindow(accountId, window)));
    const spendByAccount = new Map(lineAccountIds.map((accountId, i) => [accountId, currentSpendEntries[i]]));

    const rolloverLines = plan.lines.filter((line) => line.rollover && (line.accountIds?.length ?? 0) > 0);
    const carryByLine = new Map<string, bigint>();
    if (rolloverLines.length > 0) {
        const priorWindows = previousMonthWindows(now, zone, plan.anchorMonth);
        const spentIn = async (accountIds: number[], target: PlanWindow): Promise<bigint> => {
            const amounts = await Promise.all(accountIds.map((accountId) => spendInWindow(accountId, target)));
            return amounts.reduce((sum, amount) => sum + amount, 0n);
        };
        const priorKeys = new Map<string, { accountIds: number[]; window: PlanWindow }>();
        for (const line of rolloverLines) {
            for (const prior of priorWindows) {
                priorKeys.set(`${line.id}|${prior.start.getTime()}`, { accountIds: line.accountIds ?? [], window: prior });
            }
        }
        const priorValues = await Promise.all([...priorKeys.values()].map((entry) => spentIn(entry.accountIds, entry.window)));
        const priorSpend = new Map([...priorKeys.keys()].map((key, i) => [key, priorValues[i]]));
        for (const line of rolloverLines) {
            let carry = 0n;
            for (const prior of priorWindows) {
                const base = baseTarget(line, mode, income);
                const spent = priorSpend.get(`${line.id}|${prior.start.getTime()}`) ?? 0n;
                const remaining = base - spent;
                carry = carry + remaining < 0n ? 0n : carry + remaining;
                if (line.rolloverCapPaise != null && carry > line.rolloverCapPaise) carry = line.rolloverCapPaise;
            }
            carryByLine.set(line.id, carry);
        }
    }

    const build = (line: Prisma.BudgetLineGetPayload<object>): LineStatus => {
        const children = plan.lines
            .filter((other) => other.parentId === line.id)
            .sort((a, b) => a.order - b.order)
            .map(build);
        const accountIds = (line.accountIds ?? []).filter((accountId) => index.has(accountId));
        const status: LineStatus = {
            id: line.id,
            parentId: line.parentId,
            accountIds,
            accountNames: accountIds.map((accountId) => index.get(accountId)?.name ?? String(accountId)),
            label: line.label,
            percent: line.percent,
            targetPaise: baseTarget(line, mode, income),
            baseTargetPaise: line.targetPaise,
            effectiveTargetPaise: 0n,
            rollover: line.rollover,
            rolloverCarryPaise: carryByLine.get(line.id) ?? 0n,
            spentPaise: 0n,
            remainingPaise: 0n,
            percentUsed: 0,
            percentOfIncome: null,
            pace: 'ON_TRACK',
            warningLevel: 'NONE',
            order: line.order,
            notes: line.notes,
            children,
        };
        return status;
    };

    const roots = plan.lines
        .filter((line) => !line.parentId || !plan.lines.some((other) => other.id === line.parentId))
        .sort((a, b) => a.order - b.order)
        .map(build);

    const finalize = (line: LineStatus, claimed: Set<number>): LineStatus => {
        line.children = line.children.map((child) => finalize(child, claimed));
        let own = 0n;
        for (const accountId of line.accountIds) {
            if (claimed.has(accountId)) continue;
            claimed.add(accountId);
            own += spendByAccount.get(accountId) ?? 0n;
        }
        const childSpend = line.children.reduce((sum, child) => sum + child.spentPaise, 0n);
        line.spentPaise = own + childSpend;
        line.effectiveTargetPaise = effectiveTargetOf(line);
        line.remainingPaise = line.effectiveTargetPaise + line.rolloverCarryPaise - line.spentPaise;
        line.percentUsed = line.effectiveTargetPaise > 0n ? Number((line.spentPaise * 10_000n) / line.effectiveTargetPaise) / 100 : line.spentPaise > 0n ? HARD_THRESHOLD : 0;
        line.percentOfIncome = percentOfIncome(line.effectiveTargetPaise, income);
        line.pace = paceFor(line.percentUsed, elapsedShare);
        line.warningLevel = warningLevelFor(line.percentUsed);
        return line;
    };

    const nested = roots.map((root) => finalize(root, new Set()));

    const totalTarget = nested.reduce((sum, line) => sum + line.effectiveTargetPaise, 0n);
    const totalSpent = nested.reduce((sum, line) => sum + line.spentPaise, 0n);
    const totalCarry = nested.reduce((sum, line) => sum + line.rolloverCarryPaise, 0n);
    const totalRemaining = totalTarget + totalCarry - totalSpent;
    const totalPercent = nested.reduce((sum, line) => sum + (line.percent ?? 0), 0);
    const unallocated = income - totalTarget;
    const warnings: PlanWarning[] = plan.warnings
        .filter((warning) => warning.monthKey === monthKey)
        .map((warning) => ({
            id: warning.id,
            lineId: warning.lineId,
            lineLabel: warning.lineId ? labelOfLine(plan.lines, index, warning.lineId) : null,
            level: warning.level,
            monthKey: warning.monthKey,
            acknowledgedAt: warning.acknowledgedAt,
            createdAt: warning.createdAt,
        }));

    return {
        id: plan.id,
        name: plan.name,
        period,
        mode,
        anchorMonth: plan.anchorMonth,
        rolloverDefault: plan.rolloverDefault,
        version: plan.version,
        monthKey,
        windowStart: window.start,
        windowEnd: window.end,
        daysLeft,
        incomePaise: income,
        totalTargetPaise: totalTarget,
        totalSpentPaise: totalSpent,
        totalRemainingPaise: totalRemaining,
        percentOfIncomeUsed: percentOfIncome(totalTarget, income) ?? 0,
        unallocatedPaise: unallocated,
        unallocatedPercent: percentOfIncome(unallocated > 0n ? unallocated : 0n, income) ?? 0,
        totalPercent,
        warnings,
        lines: nested,
    };
}

export async function planOverview(userId: string, month?: string, now: Date = new Date()): Promise<PlanStatus[]> {
    const zone = await timeZoneOf(userId);
    // Noon UTC keeps the requested month stable in every timezone.
    const at = month ? new Date(`${month}-01T12:00:00Z`) : now;
    const plans = await prisma.budgetPlan.findMany({
        where: { userId, deletedAt: null, anchorMonth: { lte: month ?? zonedMonthKey(now, zone) } },
        include: { lines: true, warnings: true },
        orderBy: { createdAt: 'asc' },
    });
    const index = await accountIndex(userId);
    const statuses: PlanStatus[] = [];
    for (const plan of plans) statuses.push(await computePlanStatus(userId, plan, at, zone, index));
    return statuses;
}

export function flattenLines(lines: LineStatus[]): LineStatus[] {
    const flat: LineStatus[] = [];
    const walk = (items: LineStatus[]) => {
        for (const line of items) {
            flat.push(line);
            walk(line.children);
        }
    };
    walk(lines);
    return flat;
}

/**
 * Derived warnings for the current month, persisted idempotently. Existing
 * acknowledged warnings are not overwritten; a new month re-fires thresholds.
 */
export async function evaluatePlanWarnings(userId: string, now: Date = new Date()): Promise<{ created: number; notified: number }> {
    const plans = await prisma.budgetPlan.findMany({ where: { userId, deletedAt: null }, include: { lines: true, warnings: true } });
    let created = 0;
    let notified = 0;
    for (const plan of plans) {
        const status = await computePlanStatus(userId, plan, now);
        for (const line of flattenLines(status.lines)) {
            if (line.effectiveTargetPaise <= 0n) continue;
            const level = line.warningLevel;
            if (level === 'NONE') continue;
            const existing = plan.warnings.find(
                (warning) => warning.lineId === line.id && warning.monthKey === status.monthKey && warning.level === level
            );
            if (existing) continue;
            await prisma.budgetWarning.create({
                data: { planId: plan.id, lineId: line.id, monthKey: status.monthKey, level },
            });
            created += 1;
            notified += 1;
        }
    }
    return { created, notified };
}

export function lineInputToData(planId: string, line: LineInput, order: number): Prisma.BudgetLineUncheckedCreateInput {
    return {
        planId,
        accountIds: [...new Set(line.accountIds ?? [])],
        label: line.label ?? null,
        percent: line.percent ?? null,
        targetPaise: line.targetPaise != null ? BigInt(line.targetPaise) : 0n,
        rollover: line.rollover ?? false,
        rolloverCapPaise: line.rolloverCapPaise != null ? BigInt(line.rolloverCapPaise) : null,
        order: line.order ?? order,
        notes: line.notes ?? null,
    };
}

export { daysBetween as planDaysBetween };
export const planMonthKey = monthKeyOf;
export const dayKeyOf = dayKey;
export const zonedDayKey = (date: Date, timeZone: string) => dayKey(zonedDayStart(date, timeZone));
