import { type Goal } from '@prisma/client';
import { RRule } from 'rrule';
import { prisma } from '../lib/prisma';
import { LedgerError, postTransaction } from './ledger';
import { startOfUtcDay } from './recurring';
import { calendarDay, normalizeTimeZone } from '../lib/dates';

export interface GoalProgress {
    id: string;
    name: string;
    targetAmount: bigint;
    targetDate: Date | null;
    linkedAccountId: number | null;
    linkedAccountName: string | null;
    recurringRuleId: string | null;
    savedPaise: bigint;
    progressPaise: bigint;
    remainingPaise: bigint;
    percentComplete: number;
    monthsLeft: number | null;
    requiredMonthlyPaise: bigint | null;
    status: 'ON_TRACK' | 'BEHIND' | 'DONE';
    notes: string | null;
    createdAt: Date;
}

async function accountBalance(accountId: number): Promise<bigint> {
    const aggregate = await prisma.transactionSplit.aggregate({
        where: { accountId, transaction: { status: 'COMPLETED', deletedAt: null } },
        _sum: { amount: true },
    });
    return aggregate._sum.amount ?? 0n;
}

function buildGoalProgress(
    goal: Goal,
    now: Date,
    accountName: string | null,
    progress: bigint,
    pacePaise: bigint = 0n,
): GoalProgress {
    const target = goal.targetAmount;
    const remaining = target - progress;
    const percent = target > 0n ? Math.min(100, Number((progress * 10_000n) / target) / 100) : 0;
    const done = progress >= target && target > 0n;

    let monthsLeft: number | null = null;
    let requiredMonthly: bigint | null = null;
    let status: GoalProgress['status'] = done ? 'DONE' : 'ON_TRACK';

    if (goal.targetDate) {
        const msLeft = new Date(goal.targetDate).getTime() - now.getTime();
        monthsLeft = Math.max(0, Math.ceil(msLeft / (30 * 86_400_000)));
        if (monthsLeft === 0) {
            requiredMonthly = remaining > 0n ? remaining : 0n;
        } else {
            requiredMonthly = remaining > 0n ? (remaining + BigInt(monthsLeft) - 1n) / BigInt(monthsLeft) : 0n;
        }
        if (!done && monthsLeft === 0 && remaining > 0n) status = 'BEHIND';
        // M25: pace-based BEHIND — saving slower than required is behind now,
        // not only in the deadline month. Goals younger than a month have no pace yet.
        if (!done && monthsLeft > 0 && requiredMonthly != null && requiredMonthly > 0n) {
            const ageMonths = Math.floor((now.getTime() - new Date(goal.createdAt).getTime()) / (30 * 86_400_000));
            status = ageMonths >= 1 && pacePaise < requiredMonthly ? 'BEHIND' : 'ON_TRACK';
        }
    }

    return {
        id: goal.id,
        name: goal.name,
        targetAmount: target,
        targetDate: goal.targetDate,
        linkedAccountId: goal.linkedAccountId,
        linkedAccountName: accountName,
        recurringRuleId: goal.recurringRuleId,
        savedPaise: goal.savedPaise,
        progressPaise: progress,
        remainingPaise: remaining > 0n ? remaining : 0n,
        percentComplete: percent,
        monthsLeft,
        requiredMonthlyPaise: requiredMonthly,
        status,
        notes: goal.notes,
        createdAt: goal.createdAt,
    };
}

/** M25: progress above the link-time baseline; legacy goals (no baseline) keep balance-as-progress. */
export function linkedProgress(balance: bigint, baseline: bigint | null | undefined): bigint {
    if (baseline == null) return balance;
    const progress = balance - baseline;
    return progress > 0n ? progress : 0n;
}

/** Average monthly contribution pace over the months the goal has existed (max 6). */
export async function goalPacePaise(goal: Goal, now: Date = new Date()): Promise<bigint> {
    const ageMonths = Math.max(1, Math.min(6, Math.ceil((now.getTime() - new Date(goal.createdAt).getTime()) / (30 * 86_400_000))));
    const windowStart = new Date(now.getTime() - ageMonths * 30 * 86_400_000);
    const entries = await prisma.transaction.findMany({
        where: {
            userId: goal.userId,
            status: 'COMPLETED',
            deletedAt: null,
            date: { gte: windowStart },
            OR: [{ sourceId: goal.id }, ...(goal.recurringRuleId ? [{ sourceId: goal.recurringRuleId }] : [])],
        },
        select: { splits: { where: goal.linkedAccountId ? { accountId: goal.linkedAccountId } : undefined, select: { amount: true } } },
    });
    const total = entries.reduce((sum, e) => sum + e.splits.reduce((s, sp) => s + (sp.amount > 0n ? sp.amount : 0n), 0n), 0n);
    return total > 0n ? total / BigInt(ageMonths) : 0n;
}

export async function goalProgress(goal: Goal, now: Date = new Date()): Promise<GoalProgress> {
    let progress = goal.savedPaise;
    let accountName: string | null = null;

    if (goal.linkedAccountId) {
        const account = await prisma.account.findFirst({
            where: { id: goal.linkedAccountId, userId: goal.userId },
            select: { name: true },
        });
        if (account) {
            accountName = account.name;
            progress = linkedProgress(await accountBalance(goal.linkedAccountId), goal.baselineBalancePaise);
        }
    }

    const pace = goal.targetDate ? await goalPacePaise(goal, now) : 0n;
    return buildGoalProgress(goal, now, accountName, progress, pace);
}

export async function goalList(userId: string, now: Date = new Date()): Promise<GoalProgress[]> {
    const goals = await prisma.goal.findMany({
        where: { userId, archivedAt: null },
        orderBy: [{ targetDate: 'asc' }, { createdAt: 'asc' }],
    });
    const linkedIds = [...new Set(goals.map((g) => g.linkedAccountId).filter((id): id is number => id != null))];
    if (linkedIds.length === 0) {
        return goals.map((goal) => buildGoalProgress(goal, now, null, goal.savedPaise));
    }

    const [accounts, balances] = await Promise.all([
        prisma.account.findMany({
            where: { id: { in: linkedIds }, userId },
            select: { id: true, name: true },
        }),
        prisma.transactionSplit.groupBy({
            by: ['accountId'],
            where: {
                accountId: { in: linkedIds },
                account: { userId },
                transaction: { userId, status: 'COMPLETED', deletedAt: null },
            },
            _sum: { amount: true },
        }),
    ]);
    const nameMap = new Map(accounts.map((a) => [a.id, a.name]));
    const balanceMap = new Map(balances.map((b) => [b.accountId, b._sum.amount ?? 0n]));

    const withPace = await Promise.all(goals.map(async (goal) => {
        const pace = goal.targetDate ? await goalPacePaise(goal, now) : 0n;
        if (goal.linkedAccountId && nameMap.has(goal.linkedAccountId)) {
            return buildGoalProgress(
                goal,
                now,
                nameMap.get(goal.linkedAccountId) ?? null,
                linkedProgress(balanceMap.get(goal.linkedAccountId) ?? 0n, goal.baselineBalancePaise),
                pace,
            );
        }
        return buildGoalProgress(goal, now, null, goal.savedPaise, pace);
    }));
    return withPace;
}

export interface GoalHistoryEntry {
    date: string;
    amountPaise: bigint;
    /** ledger for a linked account, manual for a logged contribution, opening for an untracked balance */
    source: 'ledger' | 'manual';
    label: string;
}

export interface GoalDetail extends GoalProgress {
    history: GoalHistoryEntry[];
    /** Cumulative saved at each month end, oldest first, ending with today. */
    series: { month: string; label: string; cumulativePaise: bigint }[];
    /** Saved before history was recorded (older goals with only a running total). */
    untrackedPaise: bigint;
    /** Average saved per month over the last six months of contribution history. */
    pacePaise: bigint;
    paceWindowMonths: number;
    /** Projected funding date if the current pace holds; null when there is no pace yet. */
    projectedDate: Date | null;
    /** Projected funding date minus the target date, in months: negative means ahead of plan. */
    planDeltaMonths: number | null;
}

const monthKey = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;

/**
 * A goal plus its contribution history. Linked goals read the ledger transfer that really
 * moved the money; unlinked goals have no dated rows, so their running total is reported
 * as untracked (and seeds the chart) instead of being invented as history.
 */
export async function goalDetail(goal: Goal, now: Date = new Date()): Promise<GoalDetail> {
    const progress = await goalProgress(goal, now);
    let history: GoalHistoryEntry[] = [];

    if (goal.linkedAccountId) {
        const entries = await prisma.transaction.findMany({
            where: {
                userId: goal.userId,
                status: 'COMPLETED',
                deletedAt: null,
                // M25: history keys on sourceId (goal id / its recurring rule), so
                // renames keep history and same-name goals stay disjoint. The
                // description clause only catches pre-sourceId legacy rows.
                OR: [
                    { sourceId: goal.id },
                    ...(goal.recurringRuleId ? [{ sourceId: goal.recurringRuleId }] : []),
                    { sourceId: null, description: `Goal · ${goal.name}` },
                ],
            },
            select: { date: true, splits: { where: { accountId: goal.linkedAccountId }, select: { amount: true } } },
            orderBy: { date: 'asc' },
        });
        history = entries
            .map((entry) => ({
                date: entry.date.toISOString().slice(0, 10),
                amountPaise: entry.splits.reduce((sum, split) => sum + split.amount, 0n),
                source: 'ledger' as const,
                label: 'Transfer to goal',
            }))
            .filter((entry) => entry.amountPaise !== 0n);
    } else {
        // A goal without a linked account only keeps a running total: there are no dated
        // rows to read, so the balance is reported as untracked instead of invented.
        history = [];
    }

    const tracked = history.reduce((sum, entry) => sum + entry.amountPaise, 0n);
    const untrackedPaise = !goal.linkedAccountId && progress.savedPaise > tracked ? progress.savedPaise - tracked : 0n;

    // Month-end cumulative series, from the first recorded contribution to now.
    const byMonth = new Map<string, bigint>();
    for (const entry of history) {
        const key = entry.date.slice(0, 7);
        byMonth.set(key, (byMonth.get(key) ?? 0n) + entry.amountPaise);
    }
    // A running total saved before dated history starts the line at its real value.
    if (untrackedPaise > 0n) {
        const startMonth = monthKey(goal.createdAt);
        byMonth.set(startMonth, (byMonth.get(startMonth) ?? 0n) + untrackedPaise);
    }
    const currentMonth = monthKey(now);
    if (byMonth.size > 0 && !byMonth.has(currentMonth)) byMonth.set(currentMonth, 0n);
    const series: GoalDetail['series'] = [];
    let cumulative = 0n;
    for (const [month, delta] of [...byMonth.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
        cumulative += delta;
        series.push({
            month,
            label: new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' }),
            cumulativePaise: cumulative,
        });
    }

    // Pace: money added per month over the last six months of dated contributions.
    const recentMonths = new Set<string>();
    const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
    for (let index = 0; index < 6; index += 1) {
        recentMonths.add(monthKey(new Date(Date.UTC(windowStart.getUTCFullYear(), windowStart.getUTCMonth() + index, 1))));
    }
    const recentTotal = history
        .filter((entry) => recentMonths.has(entry.date.slice(0, 7)))
        .reduce((sum, entry) => sum + entry.amountPaise, 0n);
    // Divide by the months the goal actually existed in the window, not always 6 (M25).
    const ageMonths = Math.max(1, Math.min(6, Math.ceil((now.getTime() - new Date(goal.createdAt).getTime()) / (30 * 86_400_000))));
    const paceWindowMonths = ageMonths;
    const pacePaise = recentTotal > 0n ? recentTotal / BigInt(paceWindowMonths) : 0n;

    let projectedDate: Date | null = null;
    if (pacePaise > 0n && progress.remainingPaise > 0n) {
        const monthsNeeded = Number((progress.remainingPaise + pacePaise - 1n) / pacePaise);
        projectedDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthsNeeded, 1));
    }
    const planDeltaMonths = projectedDate && goal.targetDate
        ? (projectedDate.getUTCFullYear() - goal.targetDate.getUTCFullYear()) * 12 + (projectedDate.getUTCMonth() - goal.targetDate.getUTCMonth())
        : null;

    return { ...progress, history, series, untrackedPaise, pacePaise, paceWindowMonths, projectedDate, planDeltaMonths };
}

export async function findGoal(userId: string, id: string) {
    return prisma.goal.findFirst({ where: { id, userId, archivedAt: null } });
}

export interface GoalInput {
    name: string;
    targetAmountPaise: bigint;
    targetDate?: Date | null;
    linkedAccountId?: number | null;
    notes?: string | null;
}

async function assertLinkedAccount(userId: string, accountId: number | null | undefined) {
    if (!accountId) return;
    const account = await prisma.account.count({ where: { id: accountId, userId } });
    if (!account) throw new LedgerError(400, 'ACCOUNT_NOT_FOUND', 'That account does not belong to you');
}

/** M25: two active goals must not both claim one account's whole balance. */
async function assertAccountNotShared(userId: string, accountId: number | null | undefined, exceptGoalId?: string) {
    if (!accountId) return;
    const other = await prisma.goal.findFirst({
        where: { userId, linkedAccountId: accountId, archivedAt: null, ...(exceptGoalId ? { id: { not: exceptGoalId } } : {}) },
        select: { id: true, name: true },
    });
    if (other) throw new LedgerError(409, 'GOAL_ACCOUNT_SHARED', `Account is already linked to the active goal "${other.name}". Link a different account or archive that goal first.`);
}

export async function createGoal(userId: string, input: GoalInput): Promise<GoalProgress> {
    await assertLinkedAccount(userId, input.linkedAccountId);
    await assertAccountNotShared(userId, input.linkedAccountId);
    const baseline = input.linkedAccountId ? await accountBalance(input.linkedAccountId) : null;
    const goal = await prisma.goal.create({
        data: {
            userId,
            name: input.name,
            targetAmount: input.targetAmountPaise,
            targetDate: input.targetDate ? startOfUtcDay(input.targetDate) : null,
            linkedAccountId: input.linkedAccountId ?? null,
            baselineBalancePaise: baseline,
            baselineAt: baseline != null ? new Date() : null,
            notes: input.notes ?? null,
        },
    });
    return goalProgress(goal);
}

export interface GoalPatch {
    name?: string;
    targetAmountPaise?: bigint;
    targetDate?: Date | null;
    linkedAccountId?: number | null;
    notes?: string | null;
}

export async function updateGoal(userId: string, id: string, patch: GoalPatch): Promise<GoalProgress> {
    const goal = await findGoal(userId, id);
    if (!goal) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');
    await assertLinkedAccount(userId, patch.linkedAccountId);
    await assertAccountNotShared(userId, patch.linkedAccountId, goal.id);
    const relinking = patch.linkedAccountId !== undefined && patch.linkedAccountId !== goal.linkedAccountId;
    const baseline = relinking && patch.linkedAccountId ? await accountBalance(patch.linkedAccountId) : undefined;
    const updated = await prisma.goal.update({
        where: { id: goal.id },
        data: {
            name: patch.name ?? undefined,
            targetAmount: patch.targetAmountPaise ?? undefined,
            targetDate: patch.targetDate === undefined ? undefined : patch.targetDate ? startOfUtcDay(patch.targetDate) : null,
            linkedAccountId: patch.linkedAccountId === undefined ? undefined : patch.linkedAccountId,
            ...(relinking ? { baselineBalancePaise: baseline ?? null, baselineAt: baseline != null ? new Date() : null } : {}),
            notes: patch.notes === undefined ? undefined : patch.notes,
        },
    });
    return goalProgress(updated);
}

export async function archiveGoal(userId: string, id: string): Promise<void> {
    const goal = await findGoal(userId, id);
    if (!goal) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');
    // M15: archiving and rule deactivation succeed or fail together.
    await prisma.$transaction(async (tx) => {
        await tx.goal.update({ where: { id: goal.id }, data: { archivedAt: new Date() } });
        if (goal.recurringRuleId) {
            await tx.recurringRule.update({ where: { id: goal.recurringRuleId }, data: { isActive: false } });
        }
    });
}

export interface GoalContributionInput {
    amountPaise: bigint;
    fromAccountId?: number | null;
    date?: Date | null;
    confirmLargeAmount?: boolean;
    confirmOverdraft?: boolean;
    idempotencyKey?: string | null;
}

/**
 * A contribution to a linked goal moves money with a real transfer; an unlinked goal only
 * keeps a running total, so it refuses a date it cannot record.
 */
export async function contributeToGoal(userId: string, id: string, input: GoalContributionInput): Promise<GoalProgress> {
    const goal = await findGoal(userId, id);
    if (!goal) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');

    const amount = input.amountPaise;
    if (amount <= 0n) throw new LedgerError(400, 'INVALID_AMOUNT', 'A contribution must be more than zero');

    if (!goal.linkedAccountId) {
        if (input.date) {
            throw new LedgerError(
                400,
                'GOAL_NOT_LINKED',
                'A dated contribution needs a linked savings account; link one, or contribute without a date to update the total'
            );
        }
        const updated = await prisma.goal.update({ where: { id: goal.id }, data: { savedPaise: { increment: amount } } });
        return goalProgress(updated);
    }

    if (!input.fromAccountId) throw new LedgerError(400, 'FROM_ACCOUNT_REQUIRED', 'Choose the account the money comes from');
    if (input.fromAccountId === goal.linkedAccountId) {
        throw new LedgerError(400, 'SAME_ACCOUNT', 'Choose a different account to contribute from');
    }

    try {
        await postTransaction({
            userId,
            description: `Goal · ${goal.name}`,
            date: input.date ?? undefined,
            source: 'GOAL',
            sourceId: goal.id,
            lines: [
                { accountId: goal.linkedAccountId, amount },
                { accountId: input.fromAccountId, amount: -amount },
            ],
            confirmLargeAmount: input.confirmLargeAmount,
            confirmOverdraft: input.confirmOverdraft,
            idempotencyKey: input.idempotencyKey ?? null,
        });
    } catch (error) {
        // Confirmation 409s keep their code/details so callers can re-ask and retry.
        if (error instanceof LedgerError) throw error;
        const status = (error as { statusCode?: number }).statusCode ?? 400;
        throw new LedgerError(status, 'GOAL_CONTRIBUTION_FAILED', (error as Error).message);
    }

    return goalProgress(goal);
}

export interface GoalScheduleInput {
    amountPaise: bigint;
    dayOfMonth: number;
    fromAccountId: number;
}

export interface GoalSchedule {
    goal: GoalProgress;
    rule: { id: string; nextRunAt: Date; rrule: string; isActive: boolean };
}

/** Schedules a monthly transfer into a linked goal; re-scheduling replaces the existing rule. */
export async function scheduleGoalContribution(userId: string, id: string, input: GoalScheduleInput): Promise<GoalSchedule> {
    const goal = await findGoal(userId, id);
    if (!goal) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');
    if (!goal.linkedAccountId) throw new LedgerError(400, 'GOAL_NO_ACCOUNT', 'Link a savings account before scheduling contributions');

    const amount = input.amountPaise;
    if (amount <= 0n) throw new LedgerError(400, 'INVALID_AMOUNT', 'A contribution must be more than zero');
    if (input.fromAccountId === goal.linkedAccountId) {
        throw new LedgerError(400, 'SAME_ACCOUNT', 'Choose a different account to contribute from');
    }
    await assertLinkedAccount(userId, input.fromAccountId);

    // M47: a 31st anchor means month-end; BYMONTHDAY=-1 fires every month.
    const monthEnd = input.dayOfMonth >= 31;
    const rruleText = monthEnd ? 'FREQ=MONTHLY;BYMONTHDAY=-1' : `FREQ=MONTHLY;BYMONTHDAY=${input.dayOfMonth}`;
    const userRow = await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    const today = calendarDay(new Date(), normalizeTimeZone(userRow?.timezone));
    const rule = new RRule({ freq: RRule.MONTHLY, bymonthday: monthEnd ? -1 : input.dayOfMonth, dtstart: today });
    // Inclusive: a schedule created on its day runs today, not next month.
    const nextRunAt = rule.after(today, true) ?? today;
    const template = {
        description: `Goal · ${goal.name}`,
        lines: [
            { accountId: goal.linkedAccountId, amountPaise: amount.toString() },
            { accountId: input.fromAccountId, amountPaise: (-amount).toString() },
        ],
    };

    // M15: rule creation + goal link in one transaction, serialised on the goal
    // row so concurrent schedules cannot orphan an AUTO_POST rule.
    const { saved, updated } = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Goal" WHERE id = ${goal.id} AND "userId" = ${userId} FOR UPDATE`;
        const fresh = await tx.goal.findFirst({ where: { id: goal.id, userId } });
        if (!fresh) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');
        const ruleRow = fresh.recurringRuleId
            ? await tx.recurringRule.update({
                where: { id: fresh.recurringRuleId },
                data: {
                    name: `Goal · ${fresh.name}`,
                    template,
                    rrule: rruleText,
                    nextRunAt,
                    isActive: true,
                    deletedAt: null,
                },
            })
            : await tx.recurringRule.create({
                data: {
                    userId,
                    name: `Goal · ${fresh.name}`,
                    template,
                    rrule: rruleText,
                    startDate: today,
                    nextRunAt,
                    mode: 'AUTO_POST',
                },
            });
        const linked = await tx.goal.update({ where: { id: fresh.id }, data: { recurringRuleId: ruleRow.id } });
        return { saved: ruleRow, updated: linked };
    });
    return {
        goal: await goalProgress(updated),
        rule: { id: saved.id, nextRunAt: saved.nextRunAt, rrule: saved.rrule, isActive: saved.isActive },
    };
}

export async function cancelGoalContribution(userId: string, id: string): Promise<GoalProgress> {
    const goal = await findGoal(userId, id);
    if (!goal) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');
    const updated = await prisma.$transaction(async (tx) => {
        if (goal.recurringRuleId) {
            await tx.recurringRule.update({ where: { id: goal.recurringRuleId }, data: { isActive: false } });
        }
        return tx.goal.update({ where: { id: goal.id }, data: { recurringRuleId: null } });
    });
    return goalProgress(updated);
}

export const serialiseGoal = (goal: GoalProgress): Record<string, unknown> => ({
    ...goal,
    targetAmount: goal.targetAmount.toString(),
    savedPaise: goal.savedPaise.toString(),
    progressPaise: goal.progressPaise.toString(),
    remainingPaise: goal.remainingPaise.toString(),
    requiredMonthlyPaise: goal.requiredMonthlyPaise?.toString() ?? null,
    targetDate: goal.targetDate ? goal.targetDate.toISOString() : null,
    createdAt: goal.createdAt.toISOString(),
});

export const serialiseGoalDetail = (goal: GoalDetail): Record<string, unknown> => ({
    ...serialiseGoal(goal),
    untrackedPaise: goal.untrackedPaise.toString(),
    pacePaise: goal.pacePaise.toString(),
    paceWindowMonths: goal.paceWindowMonths,
    projectedDate: goal.projectedDate ? goal.projectedDate.toISOString() : null,
    planDeltaMonths: goal.planDeltaMonths,
    history: goal.history.map((entry) => ({ ...entry, amountPaise: entry.amountPaise.toString() })),
    series: goal.series.map((point) => ({ ...point, cumulativePaise: point.cumulativePaise.toString() })),
});
