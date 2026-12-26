import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { findCategoryDef, slug, subTypeLabel } from '../lib/categories';
import { calendarDay, utcDayStart, zonedDateParts, zonedDayStart, zonedMonthKey } from '../lib/dates';
import { emitLedgerEvent } from '../lib/events';
import { LedgerError } from './ledger';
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
            // customEnd is inclusive; windows are [start, end).
            const end = plan?.customEnd ? new Date(utcDayStart(plan.customEnd).getTime() + 86_400_000) : new Date(start.getTime() + 30 * 86_400_000);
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
/** Batch spend per account over one window in a single groupBy query. */
async function spendByAccountsInWindow(
    userId: string,
    accountIds: number[],
    window: PlanWindow,
): Promise<Map<number, bigint>> {
    if (accountIds.length === 0) return new Map();
    const rows = await prisma.transactionSplit.groupBy({
        by: ['accountId'],
        where: {
            accountId: { in: accountIds },
            account: { userId },
            transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: window.start, lt: window.end } },
        },
        _sum: { amount: true },
    });
    return new Map(rows.map((r) => [r.accountId, r._sum.amount ?? 0n]));
}

export async function spendInWindow(userId: string, accountId: number, window: PlanWindow): Promise<bigint> {
    const aggregate = await prisma.transactionSplit.aggregate({
        where: {
            accountId,
            account: { userId },
            transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: window.start, lt: window.end } },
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
    /** Canonical category keys (Account.subType) tracked dynamically. */
    categoryKeys?: string[];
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
    /** Explicitly pinned account IDs stored on the line. */
    accountIds: number[];
    /** Names of all accounts currently resolved for this line (pinned + dynamic category matches). */
    accountNames: string[];
    /** Canonical category keys tracked dynamically. */
    categoryKeys: string[];
    /** Display names for categoryKeys. */
    categoryNames: string[];
    /** Total number of active accounts currently matched by this line (pinned + dynamic). */
    matchedAccountCount: number;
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

export interface AccountInfo {
    name: string;
    type: string;
    subType: string | null;
    deletedAt: Date | null;
}

export const ALL_EXPENSES_CATEGORY_KEY = 'all-expenses';

export function normaliseCategoryKeys(keys: readonly string[] | null | undefined): string[] {
    if (!keys || keys.length === 0) return [];
    return [...new Set(keys.map((key) => slug(key)).filter(Boolean))];
}

export function accountMatchesCategoryKeys(
    account: Pick<AccountInfo, 'type' | 'subType' | 'deletedAt'>,
    keys: ReadonlySet<string>,
): boolean {
    if (account.deletedAt || keys.size === 0) return false;
    if (keys.has(ALL_EXPENSES_CATEGORY_KEY) && account.type === 'EXPENSE') return true;
    if (!account.subType) return false;
    const rawKey = slug(account.subType);
    if (keys.has(rawKey)) return true;
    const canonical = findCategoryDef(account.type, account.subType)?.key;
    return canonical ? keys.has(canonical) : false;
}

function resolveLineAccountIds(
    line: { accountIds?: number[]; categoryKeys?: string[] },
    accounts: Map<number, AccountInfo>,
): number[] {
    const resolved = new Set<number>();
    for (const accountId of line.accountIds ?? []) {
        if (accounts.has(accountId)) resolved.add(accountId);
    }
    const keys = normaliseCategoryKeys(line.categoryKeys);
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

async function accountIndex(userId: string): Promise<Map<number, AccountInfo>> {
    const accounts = await prisma.account.findMany({
        where: { userId },
        select: { id: true, name: true, type: true, subType: true, deletedAt: true },
    });
    return new Map(
        accounts.map((account) => [
            account.id,
            {
                name: account.name,
                type: account.type,
                subType: account.subType,
                deletedAt: account.deletedAt,
            },
        ]),
    );
}

async function timeZoneOf(userId: string): Promise<string> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    return user?.timezone ?? 'Asia/Kolkata';
}

/** A line is named by its own label, its tracked categories, or the accounts it groups. */
function labelOfLine(
    lines: Array<{ id: string; label: string | null; accountIds: number[]; categoryKeys?: string[] }>,
    accounts: Map<number, AccountInfo>,
    lineId: string,
): string | null {
    const line = lines.find((entry) => entry.id === lineId);
    if (!line) return null;
    if (line.label) return line.label;
    const keys = normaliseCategoryKeys(line.categoryKeys);
    if (keys.length > 0) {
        return keys.map((key) => subTypeLabel(key)).join(', ');
    }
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
export async function referenceIncome(userId: string, window: PlanWindow, _timeZone: string): Promise<bigint> {
    const year = window.start.getUTCFullYear();
    const month = window.start.getUTCMonth() + 1;
    const priorWindows = [1, 2, 3].map((back) => {
        const previous = monthsBack(year, month, back);
        return {
            start: new Date(Date.UTC(previous.year, previous.month - 1, 1)),
            end: new Date(Date.UTC(previous.year, previous.month, 1)),
        };
    });
    const [current, ...months] = await Promise.all([
        incomeInWindow(userId, window),
        ...priorWindows.map((w) => incomeInWindow(userId, w)),
    ]);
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

    const resolvedByLineId = new Map<string, number[]>();
    for (const line of plan.lines) {
        resolvedByLineId.set(line.id, resolveLineAccountIds(line, index));
    }

    const lineAccountIds = [...new Set([...resolvedByLineId.values()].flat())];
    const rolloverLines = plan.lines.filter((line) => line.rollover && (resolvedByLineId.get(line.id)?.length ?? 0) > 0);
    const rolloverAccountIds = [...new Set(rolloverLines.flatMap((line) => resolvedByLineId.get(line.id) ?? []))];
    const priorWindows = rolloverLines.length > 0 ? previousMonthWindows(now, zone, plan.anchorMonth) : [];

    const [spendByAccount, ...priorMaps] = await Promise.all([
        spendByAccountsInWindow(userId, lineAccountIds, window),
        ...priorWindows.map((pw) => spendByAccountsInWindow(userId, rolloverAccountIds, pw)),
    ]);

    const carryByLine = new Map<string, bigint>();
    if (rolloverLines.length > 0) {
        for (const line of rolloverLines) {
            let carry = 0n;
            const ids = resolvedByLineId.get(line.id) ?? [];
            const base = baseTarget(line, mode, income);
            // oldest month first; each month's limit includes carry-in.
            for (let wi = priorWindows.length - 1; wi >= 0; wi -= 1) {
                const winMap = priorMaps[wi];
                const spent = ids.reduce((sum, accountId) => sum + (winMap.get(accountId) ?? 0n), 0n);
                const remaining = base + carry - spent;
                carry = remaining > 0n ? remaining : 0n;
            }
            if (line.rolloverCapPaise != null && carry > line.rolloverCapPaise) carry = line.rolloverCapPaise;
            carryByLine.set(line.id, carry);
        }
    }

    const build = (line: Prisma.BudgetLineGetPayload<object>): LineStatus => {
        const children = plan.lines
            .filter((other) => other.parentId === line.id)
            .sort((a, b) => a.order - b.order)
            .map(build);
        const pinnedIds = (line.accountIds ?? []).filter((accountId) => index.has(accountId));
        const categoryKeys = normaliseCategoryKeys((line as { categoryKeys?: string[] }).categoryKeys);
        const resolvedIds = resolvedByLineId.get(line.id) ?? pinnedIds;
        const status: LineStatus = {
            id: line.id,
            parentId: line.parentId,
            accountIds: pinnedIds,
            accountNames: resolvedIds.map((accountId) => index.get(accountId)?.name ?? String(accountId)),
            categoryKeys,
            categoryNames: categoryKeys.map((key) => subTypeLabel(key)),
            matchedAccountCount: resolvedIds.length,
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

    // Two-pass post-order claiming prevents double-counting when lines overlap
    // (e.g. a dynamic category line alongside a line pinning one account in it):
    // explicit pinned accounts win first, then remaining dynamic category matches.
    const claimed = new Set<number>();
    const ownSpendByLineId = new Map<string, bigint>();
    const postOrder: LineStatus[] = [];
    const collectPostOrder = (line: LineStatus) => {
        for (const child of line.children) collectPostOrder(child);
        postOrder.push(line);
    };
    for (const root of roots) collectPostOrder(root);

    for (const line of postOrder) {
        let own = 0n;
        for (const accountId of line.accountIds) {
            if (claimed.has(accountId)) continue;
            claimed.add(accountId);
            own += spendByAccount.get(accountId) ?? 0n;
        }
        ownSpendByLineId.set(line.id, own);
    }
    for (const line of postOrder) {
        let extra = 0n;
        for (const accountId of resolvedByLineId.get(line.id) ?? []) {
            if (claimed.has(accountId)) continue;
            claimed.add(accountId);
            extra += spendByAccount.get(accountId) ?? 0n;
        }
        if (extra !== 0n) {
            ownSpendByLineId.set(line.id, (ownSpendByLineId.get(line.id) ?? 0n) + extra);
        }
    }

    const finalize = (line: LineStatus): LineStatus => {
        line.children = line.children.map((child) => finalize(child));
        const own = ownSpendByLineId.get(line.id) ?? 0n;
        const childSpend = line.children.reduce((sum, child) => sum + child.spentPaise, 0n);
        line.spentPaise = own + childSpend;
        line.effectiveTargetPaise = effectiveTargetOf(line);
        line.remainingPaise = line.effectiveTargetPaise + line.rolloverCarryPaise - line.spentPaise;
        const limitWithCarry = line.effectiveTargetPaise + line.rolloverCarryPaise;
        line.percentUsed = limitWithCarry > 0n ? Number((line.spentPaise * 10_000n) / limitWithCarry) / 100 : line.spentPaise > 0n ? HARD_THRESHOLD : 0;
        line.percentOfIncome = percentOfIncome(line.effectiveTargetPaise, income);
        line.pace = paceFor(line.percentUsed, elapsedShare);
        line.warningLevel = warningLevelFor(line.percentUsed);
        return line;
    };

    const nested = roots.map((root) => finalize(root));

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
        const candidates: { planId: string; lineId: string; monthKey: string; level: string }[] = [];
        const warnedParents = new Map<string, string>();
        const walk = (lines: LineStatus[], parentLevel: string | null) => {
            for (const line of lines) {
                const level = line.warningLevel;
                if (line.effectiveTargetPaise > 0n && level !== 'NONE' && level !== parentLevel) {
                    const existing = plan.warnings.find(
                        (warning) => warning.lineId === line.id && warning.monthKey === status.monthKey && warning.level === level
                    );
                    if (!existing) candidates.push({ planId: plan.id, lineId: line.id, monthKey: status.monthKey, level });
                }
                walk(line.children, level !== 'NONE' ? level : parentLevel);
            }
        };
        walk(status.lines, null);
        if (candidates.length === 0) continue;
        const before = await prisma.budgetWarning.findMany({
            where: { planId: plan.id, monthKey: status.monthKey },
            select: { lineId: true, level: true },
        });
        const beforeSet = new Set(before.map((w) => `${w.lineId}:${w.level}`));
        const result = await prisma.budgetWarning.createMany({ data: candidates, skipDuplicates: true });
        created += result.count;
        // Notify only rows this run actually inserted.
        notified += candidates.filter((c) => !beforeSet.has(`${c.lineId}:${c.level}`)).length > result.count
            ? result.count
            : candidates.filter((c) => !beforeSet.has(`${c.lineId}:${c.level}`)).length;
    }
    return { created, notified };
}

export function lineInputToData(planId: string, line: LineInput, order: number): Prisma.BudgetLineUncheckedCreateInput {
    return {
        planId,
        accountIds: [...new Set(line.accountIds ?? [])],
        categoryKeys: normaliseCategoryKeys(line.categoryKeys),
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
// --- Plan writes: one implementation shared by the HTTP routes and the MCP tools ---

function serialiseLine(line: LineStatus): Record<string, unknown> {
    return {
        ...line,
        targetPaise: line.targetPaise.toString(),
        baseTargetPaise: line.baseTargetPaise.toString(),
        effectiveTargetPaise: line.effectiveTargetPaise.toString(),
        rolloverCarryPaise: line.rolloverCarryPaise.toString(),
        spentPaise: line.spentPaise.toString(),
        remainingPaise: line.remainingPaise.toString(),
        children: line.children.map(serialiseLine),
    };
}

/** JSON-safe plan status with paise as decimal strings; the HTTP route and MCP both use it. */
export function serialisePlanStatus(status: PlanStatus): Record<string, unknown> {
    return {
        ...status,
        windowStart: status.windowStart.toISOString(),
        windowEnd: status.windowEnd.toISOString(),
        incomePaise: status.incomePaise.toString(),
        totalTargetPaise: status.totalTargetPaise.toString(),
        totalSpentPaise: status.totalSpentPaise.toString(),
        totalRemainingPaise: status.totalRemainingPaise.toString(),
        unallocatedPaise: status.unallocatedPaise.toString(),
        lines: status.lines.map(serialiseLine),
    };
}

export async function findPlan(userId: string, id: string) {
    const plan = await prisma.budgetPlan.findUnique({ where: { id }, include: { lines: true, warnings: true } });
    if (!plan || plan.userId !== userId || plan.deletedAt) return null;
    return plan;
}

export async function findPlanByName(userId: string, name: string) {
    return prisma.budgetPlan.findFirst({
        where: { userId, deletedAt: null, name: { equals: name, mode: 'insensitive' } },
        include: { lines: true, warnings: true },
        orderBy: { createdAt: 'asc' },
    });
}

export async function assertAccountsOwned(userId: string, lines: LineInput[]): Promise<boolean> {
    const ids = [...new Set(lines.flatMap((line) => line.accountIds ?? []))];
    if (!ids.length) return true;
    const owned = await prisma.account.findMany({ where: { userId, id: { in: ids } }, select: { id: true } });
    return owned.length === ids.length;
}

/** Reject cycles and parents that are not lines of this plan; returns a normalised tree or null. */
export function normaliseTree(lines: LineInput[], existingIds: Set<string>): { id?: string; parentId: string | null; line: LineInput }[] | null {
    const nodes = lines.map((line) => ({ id: line.id, parentId: line.parentId ?? null, line }));
    const byId = new Map(nodes.filter((node) => node.id).map((node) => [node.id as string, node]));
    for (const node of nodes) {
        if (node.parentId && !byId.has(node.parentId) && !existingIds.has(node.parentId)) return null;
    }
    const depthOf = (node: (typeof nodes)[number], seen: Set<string>): number => {
        if (!node.parentId) return 1;
        if (seen.has(node.id ?? '')) return -1;
        seen.add(node.id ?? '');
        const parent = byId.get(node.parentId);
        if (!parent) return 1;
        const depth = depthOf(parent, seen);
        return depth < 0 ? -1 : depth + 1;
    };
    for (const node of nodes) {
        if (depthOf(node, new Set()) < 0 || depthOf(node, new Set()) > 3) return null;
    }
    return nodes.map((node, index) => ({ ...node, line: { ...node.line, order: node.line.order ?? index } }));
}

export async function createPlan(userId: string, input: PlanInput) {
    if (input.period === 'CUSTOM' && !input.customEnd) {
        throw new LedgerError(400, 'VALIDATION_ERROR', 'A custom plan needs an end date');
    }
    const plan = await prisma.budgetPlan.create({
        data: {
            userId,
            name: input.name ?? 'Monthly plan',
            period: input.period ?? 'MONTHLY',
            mode: input.mode ?? 'PERCENT',
            rolloverDefault: input.rolloverDefault ?? false,
            anchorMonth: input.anchorMonth ?? monthKeyOf(new Date()),
            customStart: input.customStart ?? null,
            customEnd: input.customEnd ?? null,
        },
    });
    emitLedgerEvent({ type: 'budget.changed', userId, budgetId: plan.id });
    return plan;
}

export async function updatePlan(userId: string, id: string, patch: PlanInput & { version?: number }) {
    const plan = await findPlan(userId, id);
    if (!plan) throw new LedgerError(404, 'PLAN_NOT_FOUND', 'Plan not found');
    if (patch.version != null && patch.version !== plan.version) {
        throw new LedgerError(409, 'VERSION_CONFLICT', 'This plan changed elsewhere. Reload and try again.');
    }
    if (patch.period === 'CUSTOM' && !patch.customEnd && plan.customEnd == null) {
        throw new LedgerError(400, 'VALIDATION_ERROR', 'A custom plan needs an end date');
    }
    const updated = await prisma.$transaction(async (tx) => {
        const res = await tx.budgetPlan.updateMany({
            where: { id: plan.id, deletedAt: null, version: patch.version ?? plan.version },
            data: {
                name: patch.name,
                period: patch.period,
                mode: patch.mode,
                rolloverDefault: patch.rolloverDefault,
                anchorMonth: patch.anchorMonth,
                customStart: patch.customStart,
                customEnd: patch.customEnd,
                version: { increment: 1 },
            },
        });
        if (res.count !== 1) {
            throw new LedgerError(409, 'VERSION_CONFLICT', 'This plan changed elsewhere. Reload and try again.');
        }
        return tx.budgetPlan.findUniqueOrThrow({ where: { id: plan.id } });
    });
    emitLedgerEvent({ type: 'budget.changed', userId, budgetId: plan.id });
    return updated;
}

export async function deletePlan(userId: string, id: string) {
    const plan = await findPlan(userId, id);
    if (!plan) throw new LedgerError(404, 'PLAN_NOT_FOUND', 'Plan not found');
    await prisma.budgetPlan.update({ where: { id: plan.id }, data: { deletedAt: new Date() } });
    emitLedgerEvent({ type: 'budget.changed', userId, budgetId: plan.id });
}

/**
 * Replaces every line of a plan in one transaction. Percentages may only be claimed by
 * top-level lines; children live inside their parent's share.
 */
export async function replacePlanLines(userId: string, id: string, lines: LineInput[], version?: number): Promise<PlanStatus> {
    const plan = await findPlan(userId, id);
    if (!plan) throw new LedgerError(404, 'PLAN_NOT_FOUND', 'Plan not found');
    if (version != null && version !== plan.version) {
        throw new LedgerError(409, 'VERSION_CONFLICT', 'This plan changed elsewhere. Reload and try again.');
    }
    if (!(await assertAccountsOwned(userId, lines))) {
        throw new LedgerError(400, 'ACCOUNT_NOT_FOUND', 'One of the accounts does not belong to you');
    }
    const nodes = normaliseTree(lines, new Set(plan.lines.map((line) => line.id)));
    if (!nodes) throw new LedgerError(400, 'VALIDATION_ERROR', 'Lines form a cycle or a parent is missing');
    const percentTotal = lines.filter((line) => !line.parentId).reduce((sum, line) => sum + (line.percent ?? 0), 0);
    if (plan.mode !== 'FIXED' && percentTotal > 100) {
        throw new LedgerError(400, 'VALIDATION_ERROR', 'Percentages add up to more than 100%');
    }

    const existingIds = new Set(plan.lines.map((line) => line.id));
    const idMap = new Map<string, string>();
    const prepared = nodes.map((node) => {
        // preserve ids of surviving lines so warnings/acknowledgements survive edits.
        const id = node.id && existingIds.has(node.id) ? node.id : crypto.randomUUID();
        if (node.id) idMap.set(node.id, id);
        return { id, node };
    });
    const insertedIds = new Set<string>();
    const pending = prepared.map((entry) => ({
        id: entry.id,
        planId: plan.id,
        parentId: entry.node.parentId ? (idMap.get(entry.node.parentId) ?? null) : null,
        accountIds: [...new Set(entry.node.line.accountIds ?? [])],
        categoryKeys: normaliseCategoryKeys(entry.node.line.categoryKeys),
        label: entry.node.line.label ?? null,
        percent: entry.node.line.percent ?? null,
        targetPaise: entry.node.line.targetPaise != null ? BigInt(entry.node.line.targetPaise) : 0n,
        rollover: entry.node.line.rollover ?? plan.rolloverDefault,
        rolloverCapPaise: entry.node.line.rolloverCapPaise != null ? BigInt(entry.node.line.rolloverCapPaise) : null,
        order: entry.node.line.order ?? 0,
        notes: entry.node.line.notes ?? null,
    }));

    await prisma.$transaction(async (tx) => {
        const bumped = await tx.budgetPlan.updateMany({
            where: { id: plan.id, deletedAt: null, version: version ?? plan.version },
            data: { version: { increment: 1 } },
        });
        if (bumped.count !== 1) {
            throw new LedgerError(409, 'VERSION_CONFLICT', 'This plan changed elsewhere. Reload and try again.');
        }
        const keepIds = new Set(pending.map((row) => row.id));
        await tx.budgetLine.deleteMany({ where: { planId: plan.id, id: { notIn: [...keepIds] } } });
        // Upsert parents before children so preserved ids keep their warnings.
        let remaining = [...pending];
        while (remaining.length > 0) {
            const batch = remaining.filter((row) => row.parentId === null || keepIds.has(row.parentId) && insertedIds.has(row.parentId) || row.parentId === row.id);
            const ready = batch.length > 0 ? batch : remaining.slice(0, 1);
            for (const row of ready) {
                await tx.budgetLine.upsert({
                    where: { id: row.id },
                    create: row,
                    update: { parentId: row.parentId, accountIds: row.accountIds, categoryKeys: row.categoryKeys, label: row.label, percent: row.percent, targetPaise: row.targetPaise, rollover: row.rollover, rolloverCapPaise: row.rolloverCapPaise, order: row.order, notes: row.notes },
                });
                insertedIds.add(row.id);
            }
            remaining = remaining.filter((row) => !insertedIds.has(row.id));
            if (ready.length === 0) break;
        }
    });
    emitLedgerEvent({ type: 'budget.changed', userId, budgetId: plan.id });

    const fresh = await findPlan(userId, plan.id);
    return computePlanStatus(userId, fresh!);
}

export async function acknowledgePlanWarning(userId: string, planId: string, warningId: string) {
    const plan = await findPlan(userId, planId);
    if (!plan) throw new LedgerError(404, 'PLAN_NOT_FOUND', 'Plan not found');
    const warning = plan.warnings.find((entry) => entry.id === warningId);
    if (!warning) throw new LedgerError(404, 'WARNING_NOT_FOUND', 'Warning not found');
    await prisma.budgetWarning.update({ where: { id: warning.id }, data: { acknowledgedAt: new Date() } });
}
