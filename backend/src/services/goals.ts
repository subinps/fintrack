import { type Goal } from '@prisma/client';
import { RRule } from 'rrule';
import { prisma } from '../lib/prisma';
import { LedgerError, postTransaction } from './ledger';
import { startOfUtcDay } from './recurring';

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
        if (!done && monthsLeft > 0 && requiredMonthly != null && requiredMonthly > 0n) {
            status = 'ON_TRACK';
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
            progress = await accountBalance(goal.linkedAccountId);
        }
    }

    return buildGoalProgress(goal, now, accountName, progress);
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

    return goals.map((goal) => {
        if (goal.linkedAccountId && nameMap.has(goal.linkedAccountId)) {
            return buildGoalProgress(
                goal,
                now,
                nameMap.get(goal.linkedAccountId) ?? null,
                balanceMap.get(goal.linkedAccountId) ?? 0n,
            );
        }
        return buildGoalProgress(goal, now, null, goal.savedPaise);
    });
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
                description: `Goal · ${goal.name}`,
                status: 'COMPLETED',
                deletedAt: null,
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
    const paceWindowMonths = recentMonths.size;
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

export async function createGoal(userId: string, input: GoalInput): Promise<GoalProgress> {
    await assertLinkedAccount(userId, input.linkedAccountId);
    const goal = await prisma.goal.create({
        data: {
            userId,
            name: input.name,
            targetAmount: input.targetAmountPaise,
            targetDate: input.targetDate ? startOfUtcDay(input.targetDate) : null,
            linkedAccountId: input.linkedAccountId ?? null,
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
    const updated = await prisma.goal.update({
        where: { id: goal.id },
        data: {
            name: patch.name ?? undefined,
            targetAmount: patch.targetAmountPaise ?? undefined,
            targetDate: patch.targetDate === undefined ? undefined : patch.targetDate ? startOfUtcDay(patch.targetDate) : null,
            linkedAccountId: patch.linkedAccountId === undefined ? undefined : patch.linkedAccountId,
            notes: patch.notes === undefined ? undefined : patch.notes,
        },
    });
    return goalProgress(updated);
}

export async function archiveGoal(userId: string, id: string): Promise<void> {
    const goal = await findGoal(userId, id);
    if (!goal) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');
    await prisma.goal.update({ where: { id: goal.id }, data: { archivedAt: new Date() } });
    if (goal.recurringRuleId) {
        await prisma.recurringRule.update({ where: { id: goal.recurringRuleId }, data: { isActive: false } }).catch(() => null);
    }
}

export interface GoalContributionInput {
    amountPaise: bigint;
    fromAccountId?: number | null;
    date?: Date | null;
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
            date: input.date ? startOfUtcDay(input.date) : startOfUtcDay(new Date()),
            source: 'GOAL',
            sourceId: goal.id,
            lines: [
                { accountId: goal.linkedAccountId, amount },
                { accountId: input.fromAccountId, amount: -amount },
            ],
        });
    } catch (error) {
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

    const rule = new RRule({ freq: RRule.MONTHLY, bymonthday: input.dayOfMonth, dtstart: startOfUtcDay(new Date()) });
    const nextRunAt = rule.after(new Date(), true) ?? startOfUtcDay(new Date());
    const template = {
        description: `Goal · ${goal.name}`,
        lines: [
            { accountId: goal.linkedAccountId, amountPaise: amount.toString() },
            { accountId: input.fromAccountId, amountPaise: (-amount).toString() },
        ],
    };

    const saved = goal.recurringRuleId
        ? await prisma.recurringRule.update({
            where: { id: goal.recurringRuleId },
            data: {
                name: `Goal · ${goal.name}`,
                template,
                rrule: `FREQ=MONTHLY;BYMONTHDAY=${input.dayOfMonth}`,
                nextRunAt,
                isActive: true,
                deletedAt: null,
            },
        })
        : await prisma.recurringRule.create({
            data: {
                userId,
                name: `Goal · ${goal.name}`,
                template,
                rrule: `FREQ=MONTHLY;BYMONTHDAY=${input.dayOfMonth}`,
                startDate: startOfUtcDay(new Date()),
                nextRunAt,
                mode: 'AUTO_POST',
            },
        });

    const updated = await prisma.goal.update({ where: { id: goal.id }, data: { recurringRuleId: saved.id } });
    return {
        goal: await goalProgress(updated),
        rule: { id: saved.id, nextRunAt: saved.nextRunAt, rrule: saved.rrule, isActive: saved.isActive },
    };
}

export async function cancelGoalContribution(userId: string, id: string): Promise<GoalProgress> {
    const goal = await findGoal(userId, id);
    if (!goal) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');
    if (goal.recurringRuleId) {
        await prisma.recurringRule.update({ where: { id: goal.recurringRuleId }, data: { isActive: false } }).catch(() => null);
    }
    const updated = await prisma.goal.update({ where: { id: goal.id }, data: { recurringRuleId: null } });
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
