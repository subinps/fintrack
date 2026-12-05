import { type Goal } from '@prisma/client';
import { prisma } from '../lib/prisma';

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
            // Without a contribution schedule we cannot judge pace; only flag when the deadline passed.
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

export async function goalList(userId: string, now: Date = new Date()): Promise<GoalProgress[]> {
    const goals = await prisma.goal.findMany({
        where: { userId, archivedAt: null },
        orderBy: [{ targetDate: 'asc' }, { createdAt: 'asc' }],
    });
    const result: GoalProgress[] = [];
    for (const goal of goals) result.push(await goalProgress(goal, now));
    return result;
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
