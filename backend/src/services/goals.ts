import { type Goal, type GoalMember, type GoalMemberRole, type GoalMemberStatus } from '@prisma/client';
import { RRule } from 'rrule';
import { prisma } from '../lib/prisma';
import { LedgerError, postTransaction } from './ledger';
import { startOfUtcDay } from './recurring';
import { calendarDay, normalizeTimeZone } from '../lib/dates';
import { renderAuthEmail } from '../lib/email';
import { logger } from '../lib/logger';
import { resolveWebOrigin } from '../lib/request-origin';
import { queueEmail } from './email-queue';
import { createNotification } from './notifications';

export interface GoalMemberSummary {
    id: string;
    email: string;
    name: string | null;
    userId: string | null;
    role: GoalMemberRole;
    status: GoalMemberStatus;
    isMe: boolean;
    contributedPaise: bigint;
    sharePercent: number;
}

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
    isShared: boolean;
    isOwner: boolean;
    memberCount: number;
    members: GoalMemberSummary[];
}

export interface GoalInviteSummary {
    memberId: string;
    goalId: string;
    goalName: string;
    targetAmount: bigint;
    targetDate: Date | null;
    ownerName: string;
    ownerEmail: string;
    invitedAt: Date;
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
    sharedMeta?: { viewerId: string; members: GoalMemberSummary[]; linkedAccountId?: number | null },
): GoalProgress {
    const viewerId = sharedMeta?.viewerId ?? goal.userId;
    const isOwner = goal.userId === viewerId;
    const members = sharedMeta?.members ?? [];
    const activeMemberCount = members.filter((m) => m.status === 'ACTIVE').length;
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
        // pace-based BEHIND - saving slower than required is behind now,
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
        linkedAccountId: sharedMeta?.linkedAccountId !== undefined ? sharedMeta.linkedAccountId : (isOwner ? goal.linkedAccountId : null),
        linkedAccountName: accountName,
        recurringRuleId: isOwner ? goal.recurringRuleId : null,
        savedPaise: goal.savedPaise,
        progressPaise: progress,
        remainingPaise: remaining > 0n ? remaining : 0n,
        percentComplete: percent,
        monthsLeft,
        requiredMonthlyPaise: requiredMonthly,
        status,
        notes: goal.notes,
        createdAt: goal.createdAt,
        isShared: goal.isShared,
        isOwner,
        memberCount: goal.isShared ? Math.max(1, activeMemberCount) : 1,
        members,
    };
}

function buildMemberSummaries(
    viewerId: string,
    members: (GoalMember & { user?: { name: string } | null })[],
    contribByUser: Map<string, bigint>,
    totalProgress: bigint,
): GoalMemberSummary[] {
    return members.map((m) => {
        const contributed = m.userId ? (contribByUser.get(m.userId) ?? 0n) : 0n;
        const sharePercent = totalProgress > 0n ? Math.round((Number(contributed * 10000n / totalProgress)) / 100) : 0;
        return {
            id: m.id,
            email: m.email,
            name: m.user?.name ?? m.name ?? null,
            userId: m.userId,
            role: m.role,
            status: m.status,
            isMe: m.userId === viewerId,
            contributedPaise: contributed,
            sharePercent,
        };
    });
}

/** progress above the link-time baseline; legacy goals (no baseline) keep balance-as-progress. */
export function linkedProgress(balance: bigint, baseline: bigint | null | undefined): bigint {
    if (baseline == null) return balance;
    const progress = balance - baseline;
    return progress > 0n ? progress : 0n;
}

/** Average monthly contribution pace over the months the goal has existed (max 6). */
export async function goalPacePaise(goal: Goal, now: Date = new Date()): Promise<bigint> {
    const ageMonths = Math.max(1, Math.min(6, Math.ceil((now.getTime() - new Date(goal.createdAt).getTime()) / (30 * 86_400_000))));
    const windowStart = new Date(now.getTime() - ageMonths * 30 * 86_400_000);
    if (goal.isShared) {
        const agg = await prisma.goalContribution.aggregate({
            where: { goalId: goal.id, date: { gte: windowStart } },
            _sum: { amountPaise: true },
        });
        const total = agg._sum.amountPaise ?? 0n;
        return total > 0n ? total / BigInt(ageMonths) : 0n;
    }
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

export async function goalProgress(goal: Goal, now: Date = new Date(), viewerId: string = goal.userId): Promise<GoalProgress> {
    const isOwner = goal.userId === viewerId;
    if (goal.isShared) {
        const [members, grouped] = await Promise.all([
            prisma.goalMember.findMany({
                where: { goalId: goal.id },
                include: { user: { select: { name: true } } },
                orderBy: [{ role: 'asc' }, { invitedAt: 'asc' }],
            }),
            prisma.goalContribution.groupBy({
                by: ['userId'],
                where: { goalId: goal.id },
                _sum: { amountPaise: true },
            }),
        ]);
        const contribByUser = new Map(grouped.map((g) => [g.userId, g._sum.amountPaise ?? 0n]));
        const total = grouped.reduce((sum, g) => sum + (g._sum.amountPaise ?? 0n), 0n);
        const myMember = members.find((m) => m.userId === viewerId);
        const viewerLinkedAccountId = isOwner ? goal.linkedAccountId : (myMember?.linkedAccountId ?? null);
        let accountName: string | null = null;
        if (viewerLinkedAccountId) {
            const acct = await prisma.account.findFirst({
                where: { id: viewerLinkedAccountId, userId: viewerId },
                select: { name: true },
            });
            accountName = acct?.name ?? null;
        }
        const summaries = buildMemberSummaries(viewerId, members, contribByUser, total);
        const pace = goal.targetDate ? await goalPacePaise(goal, now) : 0n;
        return buildGoalProgress(goal, now, accountName, total, pace, {
            viewerId,
            members: summaries,
            linkedAccountId: viewerLinkedAccountId,
        });
    }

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
    return buildGoalProgress(goal, now, accountName, progress, pace, { viewerId, members: [] });
}

export async function goalList(userId: string, now: Date = new Date()): Promise<GoalProgress[]> {
    const goals = await prisma.goal.findMany({
        where: {
            archivedAt: null,
            OR: [
                { userId },
                { members: { some: { userId, status: 'ACTIVE' } } },
            ],
        },
        orderBy: [{ targetDate: 'asc' }, { createdAt: 'asc' }],
    });
    const soloLinkedIds = [...new Set(
        goals
            .filter((g) => !g.isShared && g.userId === userId && g.linkedAccountId != null)
            .map((g) => g.linkedAccountId as number),
    )];

    const [accounts, balances] = soloLinkedIds.length > 0
        ? await Promise.all([
            prisma.account.findMany({
                where: { id: { in: soloLinkedIds }, userId },
                select: { id: true, name: true },
            }),
            prisma.transactionSplit.groupBy({
                by: ['accountId'],
                where: {
                    accountId: { in: soloLinkedIds },
                    account: { userId },
                    transaction: { userId, status: 'COMPLETED', deletedAt: null },
                },
                _sum: { amount: true },
            }),
        ])
        : [[], []];
    const nameMap = new Map(accounts.map((a) => [a.id, a.name]));
    const balanceMap = new Map(balances.map((b) => [b.accountId, b._sum.amount ?? 0n]));

    return Promise.all(goals.map(async (goal) => {
        if (goal.isShared) {
            return goalProgress(goal, now, userId);
        }
        const pace = goal.targetDate ? await goalPacePaise(goal, now) : 0n;
        if (goal.linkedAccountId && nameMap.has(goal.linkedAccountId)) {
            return buildGoalProgress(
                goal,
                now,
                nameMap.get(goal.linkedAccountId) ?? null,
                linkedProgress(balanceMap.get(goal.linkedAccountId) ?? 0n, goal.baselineBalancePaise),
                pace,
                { viewerId: userId, members: [] },
            );
        }
        return buildGoalProgress(goal, now, null, goal.savedPaise, pace, { viewerId: userId, members: [] });
    }));
}

export interface GoalHistoryEntry {
    date: string;
    amountPaise: bigint;
    /** ledger for a linked account, manual for a logged contribution, shared for a shared contribution */
    source: 'ledger' | 'manual' | 'shared';
    label: string;
    contributorName?: string | null;
    isMe?: boolean;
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
export async function goalDetail(goal: Goal, now: Date = new Date(), viewerId: string = goal.userId): Promise<GoalDetail> {
    const progress = await goalProgress(goal, now, viewerId);
    let history: GoalHistoryEntry[] = [];

    if (goal.isShared) {
        const rows = await prisma.goalContribution.findMany({
            where: { goalId: goal.id },
            include: { user: { select: { id: true, name: true, email: true } } },
            orderBy: { date: 'asc' },
        });
        history = rows.map((row) => ({
            date: row.date.toISOString().slice(0, 10),
            amountPaise: row.amountPaise,
            source: 'shared' as const,
            label: row.note?.trim() || `${row.user.name || row.user.email} contributed`,
            contributorName: row.user.name || row.user.email,
            isMe: row.userId === viewerId,
        }));
    } else if (goal.linkedAccountId) {
        const entries = await prisma.transaction.findMany({
            where: {
                userId: goal.userId,
                status: 'COMPLETED',
                deletedAt: null,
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
        history = [];
    }

    const tracked = history.reduce((sum, entry) => sum + entry.amountPaise, 0n);
    const untrackedPaise = !goal.isShared && !goal.linkedAccountId && progress.savedPaise > tracked ? progress.savedPaise - tracked : 0n;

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
    // Divide by the months the goal actually existed in the window, not always 6.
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
    return prisma.goal.findFirst({
        where: {
            id,
            archivedAt: null,
            OR: [
                { userId },
                { members: { some: { userId, status: 'ACTIVE' } } },
            ],
        },
    });
}

async function findOwnedGoal(userId: string, id: string) {
    const goal = await findGoal(userId, id);
    if (!goal) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');
    if (goal.userId !== userId) throw new LedgerError(403, 'NOT_GOAL_OWNER', 'Only the goal owner can make this change');
    return goal;
}

export interface GoalInput {
    name: string;
    targetAmountPaise: bigint;
    openingSavedPaise?: bigint | null;
    targetDate?: Date | null;
    linkedAccountId?: number | null;
    notes?: string | null;
}

async function assertLinkedAccount(userId: string, accountId: number | null | undefined) {
    if (!accountId) return;
    const account = await prisma.account.count({ where: { id: accountId, userId } });
    if (!account) throw new LedgerError(400, 'ACCOUNT_NOT_FOUND', 'That account does not belong to you');
}

/** two active goals must not both claim one account's whole balance. */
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
    const openingSaved = input.openingSavedPaise && input.openingSavedPaise > 0n ? input.openingSavedPaise : 0n;
    const baseline = input.linkedAccountId ? (await accountBalance(input.linkedAccountId)) - openingSaved : null;
    const goal = await prisma.goal.create({
        data: {
            userId,
            name: input.name,
            targetAmount: input.targetAmountPaise,
            targetDate: input.targetDate ? startOfUtcDay(input.targetDate) : null,
            linkedAccountId: input.linkedAccountId ?? null,
            baselineBalancePaise: baseline,
            baselineAt: baseline != null ? new Date() : null,
            savedPaise: input.linkedAccountId ? 0n : openingSaved,
            notes: input.notes ?? null,
        },
    });
    return goalProgress(goal);
}

export interface GoalPatch {
    name?: string;
    targetAmountPaise?: bigint;
    openingSavedPaise?: bigint | null;
    targetDate?: Date | null;
    linkedAccountId?: number | null;
    notes?: string | null;
}

export async function updateGoal(userId: string, id: string, patch: GoalPatch): Promise<GoalProgress> {
    const goal = await findOwnedGoal(userId, id);
    await assertLinkedAccount(userId, patch.linkedAccountId);
    await assertAccountNotShared(userId, patch.linkedAccountId, goal.id);
    const nextLinkedId = patch.linkedAccountId === undefined ? goal.linkedAccountId : patch.linkedAccountId;
    const relinking = patch.linkedAccountId !== undefined && patch.linkedAccountId !== goal.linkedAccountId;
    const hasOpeningUpdate = patch.openingSavedPaise !== undefined;
    const openingSaved = patch.openingSavedPaise && patch.openingSavedPaise > 0n ? patch.openingSavedPaise : 0n;
    const shouldRecomputeBaseline = (relinking || hasOpeningUpdate) && nextLinkedId != null;
    const baseline = shouldRecomputeBaseline
        ? (await accountBalance(nextLinkedId!)) - (hasOpeningUpdate ? openingSaved : 0n)
        : relinking
          ? null
          : undefined;
    const updated = await prisma.goal.update({
        where: { id: goal.id },
        data: {
            name: patch.name ?? undefined,
            targetAmount: patch.targetAmountPaise ?? undefined,
            targetDate: patch.targetDate === undefined ? undefined : patch.targetDate ? startOfUtcDay(patch.targetDate) : null,
            linkedAccountId: patch.linkedAccountId === undefined ? undefined : patch.linkedAccountId,
            ...(baseline !== undefined ? { baselineBalancePaise: baseline, baselineAt: baseline != null ? new Date() : null } : {}),
            ...(hasOpeningUpdate && !nextLinkedId ? { savedPaise: openingSaved } : {}),
            notes: patch.notes === undefined ? undefined : patch.notes,
        },
    });
    return goalProgress(updated);
}

export async function archiveGoal(userId: string, id: string): Promise<void> {
    const goal = await findOwnedGoal(userId, id);
    // archiving and rule deactivation succeed or fail together.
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
    note?: string | null;
    confirmLargeAmount?: boolean;
    confirmOverdraft?: boolean;
    idempotencyKey?: string | null;
}

/**
 * A contribution to a linked goal moves money with a real transfer; an unlinked goal only
 * keeps a running total (or a GoalContribution row when shared).
 */
export async function contributeToGoal(userId: string, id: string, input: GoalContributionInput): Promise<GoalProgress> {
    const goal = await findGoal(userId, id);
    if (!goal) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');

    const amount = input.amountPaise;
    if (amount <= 0n) throw new LedgerError(400, 'INVALID_AMOUNT', 'A contribution must be more than zero');

    const isOwner = goal.userId === userId;
    const myMember = goal.isShared
        ? await prisma.goalMember.findFirst({ where: { goalId: goal.id, userId, status: 'ACTIVE' } })
        : null;
    const linkedAccountId = isOwner ? goal.linkedAccountId : (myMember?.linkedAccountId ?? null);

    let postedTransactionId: number | null = null;
    if (linkedAccountId && input.fromAccountId) {
        if (input.fromAccountId === linkedAccountId) {
            throw new LedgerError(400, 'SAME_ACCOUNT', 'Choose a different account to contribute from');
        }
        try {
            const tx = await postTransaction({
                userId,
                description: `Goal · ${goal.name}`,
                date: input.date ?? undefined,
                source: 'GOAL',
                sourceId: goal.id,
                lines: [
                    { accountId: linkedAccountId, amount },
                    { accountId: input.fromAccountId, amount: -amount },
                ],
                confirmLargeAmount: input.confirmLargeAmount,
                confirmOverdraft: input.confirmOverdraft,
                idempotencyKey: input.idempotencyKey ?? null,
            });
            postedTransactionId = tx.id;
        } catch (error) {
            if (error instanceof LedgerError) throw error;
            const status = (error as { statusCode?: number }).statusCode ?? 400;
            throw new LedgerError(status, 'GOAL_CONTRIBUTION_FAILED', (error as Error).message);
        }
    } else if (!goal.isShared) {
        if (!goal.linkedAccountId) {
            if (input.date) {
                throw new LedgerError(
                    400,
                    'GOAL_NOT_LINKED',
                    'A dated contribution needs a linked savings account; link one, or contribute without a date to update the total',
                );
            }
            const updated = await prisma.goal.update({ where: { id: goal.id }, data: { savedPaise: { increment: amount } } });
            return goalProgress(updated, new Date(), userId);
        }
        if (!input.fromAccountId) throw new LedgerError(400, 'FROM_ACCOUNT_REQUIRED', 'Choose the account the money comes from');
    }

    if (goal.isShared) {
        await prisma.goalContribution.create({
            data: {
                goalId: goal.id,
                userId,
                amountPaise: amount,
                date: input.date ?? new Date(),
                note: input.note?.trim() || null,
                transactionId: postedTransactionId,
            },
        });

        // Notify other active members about the contribution (non-blocking).
        const [contributor, otherMembers] = await Promise.all([
            prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } }),
            prisma.goalMember.findMany({
                where: { goalId: goal.id, status: 'ACTIVE', userId: { not: null } },
                select: { userId: true },
            }),
        ]);
        const actorName = contributor?.name || contributor?.email || 'Someone';
        const rupees = (Number(amount) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
        const recipientIds = [...new Set(otherMembers.map((m) => m.userId).filter((uid): uid is string => Boolean(uid && uid !== userId)))];
        for (const recipientId of recipientIds) {
            void createNotification({
                userId: recipientId,
                type: 'goal_contribution',
                title: `${actorName} added to ${goal.name}`,
                body: `${actorName} contributed ₹${rupees} to your shared goal "${goal.name}".`,
                href: '/?tab=goals',
            }).catch(() => undefined);
        }
    }

    return goalProgress(goal, new Date(), userId);
}

// --- Shared goal membership ---

export async function inviteGoalMember(ownerId: string, goalId: string, rawEmail: string): Promise<GoalProgress> {
    const goal = await findOwnedGoal(ownerId, goalId);
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
        throw new LedgerError(400, 'INVALID_EMAIL', 'Enter a valid email address');
    }

    const owner = await prisma.user.findUnique({ where: { id: ownerId }, select: { id: true, name: true, email: true } });
    if (!owner) throw new LedgerError(404, 'USER_NOT_FOUND', 'Owner account not found');
    if (owner.email.toLowerCase() === email) {
        throw new LedgerError(400, 'SELF_INVITE', 'You are already the owner of this goal');
    }

    const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true } });

    // Compute opening progress to carry over when converting a solo goal to shared.
    let openingProgress = 0n;
    if (!goal.isShared) {
        openingProgress = goal.savedPaise;
        if (goal.linkedAccountId) {
            openingProgress = linkedProgress(await accountBalance(goal.linkedAccountId), goal.baselineBalancePaise);
        }
    }

    await prisma.$transaction(async (tx) => {
        if (!goal.isShared) {
            await tx.goal.update({ where: { id: goal.id }, data: { isShared: true } });
            await tx.goalMember.upsert({
                where: { goalId_email: { goalId: goal.id, email: owner.email.toLowerCase() } },
                update: { userId: owner.id, name: owner.name, role: 'OWNER', status: 'ACTIVE', linkedAccountId: goal.linkedAccountId },
                create: {
                    goalId: goal.id,
                    email: owner.email.toLowerCase(),
                    userId: owner.id,
                    name: owner.name,
                    role: 'OWNER',
                    status: 'ACTIVE',
                    linkedAccountId: goal.linkedAccountId,
                    respondedAt: new Date(),
                },
            });
            if (openingProgress > 0n) {
                const existingContribs = await tx.goalContribution.count({ where: { goalId: goal.id } });
                if (existingContribs === 0) {
                    await tx.goalContribution.create({
                        data: {
                            goalId: goal.id,
                            userId: owner.id,
                            amountPaise: openingProgress,
                            date: goal.createdAt,
                            note: 'Starting balance',
                        },
                    });
                }
            }
        }

        const existingMember = await tx.goalMember.findUnique({
            where: { goalId_email: { goalId: goal.id, email } },
        });
        if (existingMember && existingMember.status === 'ACTIVE') {
            throw new LedgerError(409, 'ALREADY_MEMBER', 'This person is already part of the goal');
        }
        if (existingMember) {
            await tx.goalMember.update({
                where: { id: existingMember.id },
                data: {
                    userId: existingUser?.id ?? existingMember.userId,
                    name: existingUser?.name ?? existingMember.name,
                    status: 'INVITED',
                    invitedAt: new Date(),
                    respondedAt: null,
                },
            });
        } else {
            await tx.goalMember.create({
                data: {
                    goalId: goal.id,
                    email,
                    userId: existingUser?.id ?? null,
                    name: existingUser?.name ?? null,
                    role: 'MEMBER',
                    status: 'INVITED',
                },
            });
        }
    });

    const webBase = resolveWebOrigin().replace(/\/+$/, '');
    const inviterName = owner.name || owner.email;
    if (existingUser) {
        void createNotification({
            userId: existingUser.id,
            type: 'goal_invite',
            title: `Shared goal invite: ${goal.name}`,
            body: `${inviterName} invited you to save together for "${goal.name}".`,
            href: '/?tab=goals',
            email: false,
        }).catch(() => undefined);

        try {
            const goalsUrl = `${webBase}/?tab=goals`;
            const html = renderAuthEmail({
                badge: 'Shared goal invite',
                tone: 'emerald',
                preheader: `${inviterName} invited you to save together for "${goal.name}" on fynd.money.`,
                title: `Save together for "${goal.name}"`,
                greeting: `Hi ${existingUser.name || 'there'},`,
                paragraphs: [
                    `${inviterName} invited you to join the shared goal "${goal.name}" on fynd.money.`,
                    'Once you accept, you can track progress together while keeping your own bank accounts and transactions completely private. You can choose whether to link one of your own savings accounts or log contributions manually.',
                ],
                buttonText: 'View & Accept Invite',
                buttonUrl: goalsUrl,
                securityNote: 'You received this email because a fynd.money member invited you to a shared goal.',
            });
            await queueEmail(email, `${inviterName} invited you to "${goal.name}" on fynd.money`, html);
        } catch (err) {
            logger.warn({ err, goalId: goal.id, email }, 'Failed to send shared goal invite email');
        }
    } else {
        try {
            const registerUrl = `${webBase}/login?mode=register&email=${encodeURIComponent(email)}`;
            const html = renderAuthEmail({
                badge: 'fynd.money invitation',
                tone: 'emerald',
                preheader: `${inviterName} invited you to join fynd.money and save together for "${goal.name}".`,
                title: `Join fynd.money for "${goal.name}"`,
                greeting: 'Hi there,',
                paragraphs: [
                    `${inviterName} invited you to save together for the shared goal "${goal.name}" on fynd.money.`,
                    'Create your free account with this email address to accept the invite and track your shared progress. Your own accounts and transactions stay completely private.',
                ],
                buttonText: 'Create Account & Join',
                buttonUrl: registerUrl,
                securityNote: 'You received this email because a fynd.money member invited you to a shared goal.',
            });
            await queueEmail(email, `${inviterName} invited you to save for "${goal.name}" on fynd.money`, html);
        } catch (err) {
            logger.warn({ err, goalId: goal.id, email }, 'Failed to send join fynd.money goal invite email');
        }
    }

    const fresh = await prisma.goal.findFirst({ where: { id: goal.id } });
    return goalProgress(fresh ?? goal, new Date(), ownerId);
}

export async function listGoalInvites(userId: string): Promise<GoalInviteSummary[]> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    const email = user?.email.toLowerCase() ?? '';
    const rows = await prisma.goalMember.findMany({
        where: {
            status: 'INVITED',
            goal: { archivedAt: null },
            OR: [
                { userId },
                ...(email ? [{ email }] : []),
            ],
        },
        include: {
            goal: {
                include: { user: { select: { name: true, email: true } } },
            },
        },
        orderBy: { invitedAt: 'desc' },
    });
    return rows.map((row) => ({
        memberId: row.id,
        goalId: row.goalId,
        goalName: row.goal.name,
        targetAmount: row.goal.targetAmount,
        targetDate: row.goal.targetDate,
        ownerName: row.goal.user.name || row.goal.user.email,
        ownerEmail: row.goal.user.email,
        invitedAt: row.invitedAt,
    }));
}

export async function respondToGoalInvite(userId: string, memberId: string, accept: boolean): Promise<{ ok: true; goalId: string }> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true } });
    if (!user) throw new LedgerError(404, 'USER_NOT_FOUND', 'Account not found');
    const email = user.email.toLowerCase();

    const member = await prisma.goalMember.findFirst({
        where: {
            id: memberId,
            status: 'INVITED',
            goal: { archivedAt: null },
            OR: [{ userId }, { email }],
        },
        include: { goal: true },
    });
    if (!member) throw new LedgerError(404, 'INVITE_NOT_FOUND', 'Goal invite not found or already answered');

    await prisma.goalMember.update({
        where: { id: member.id },
        data: {
            userId: user.id,
            name: user.name,
            status: accept ? 'ACTIVE' : 'DECLINED',
            respondedAt: new Date(),
        },
    });

    void createNotification({
        userId: member.goal.userId,
        type: 'goal_invite_response',
        title: accept ? `${user.name || user.email} joined ${member.goal.name}` : `${user.name || user.email} declined ${member.goal.name}`,
        body: accept
            ? `${user.name || user.email} accepted your invite to the shared goal "${member.goal.name}".`
            : `${user.name || user.email} declined the invite to "${member.goal.name}".`,
        href: '/?tab=goals',
    }).catch(() => undefined);

    return { ok: true, goalId: member.goalId };
}

export async function removeGoalMember(ownerId: string, goalId: string, memberId: string): Promise<GoalProgress> {
    const goal = await findOwnedGoal(ownerId, goalId);
    const member = await prisma.goalMember.findFirst({ where: { id: memberId, goalId: goal.id } });
    if (!member) throw new LedgerError(404, 'MEMBER_NOT_FOUND', 'Member not found');
    if (member.role === 'OWNER') throw new LedgerError(400, 'CANNOT_REMOVE_OWNER', 'The goal owner cannot be removed');
    await prisma.goalMember.delete({ where: { id: member.id } });
    return goalProgress(goal, new Date(), ownerId);
}

export async function leaveSharedGoal(userId: string, goalId: string): Promise<{ ok: true }> {
    const goal = await findGoal(userId, goalId);
    if (!goal) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');
    if (goal.userId === userId) throw new LedgerError(400, 'OWNER_CANNOT_LEAVE', 'The owner cannot leave; archive the goal instead');
    await prisma.goalMember.deleteMany({ where: { goalId: goal.id, userId } });
    return { ok: true };
}

export async function updateMemberLinkedAccount(userId: string, goalId: string, linkedAccountId: number | null): Promise<GoalProgress> {
    const goal = await findGoal(userId, goalId);
    if (!goal) throw new LedgerError(404, 'GOAL_NOT_FOUND', 'Goal not found');
    await assertLinkedAccount(userId, linkedAccountId);
    if (goal.userId === userId) {
        return updateGoal(userId, goalId, { linkedAccountId });
    }
    const member = await prisma.goalMember.findFirst({ where: { goalId: goal.id, userId, status: 'ACTIVE' } });
    if (!member) throw new LedgerError(403, 'NOT_A_MEMBER', 'You are not a member of this goal');
    await prisma.goalMember.update({ where: { id: member.id }, data: { linkedAccountId } });
    return goalProgress(goal, new Date(), userId);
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

    // a 31st anchor means month-end; BYMONTHDAY=-1 fires every month.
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

    // rule creation + goal link in one transaction, serialised on the goal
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
    members: goal.members.map((m) => ({
        ...m,
        contributedPaise: m.contributedPaise.toString(),
    })),
});

export const serialiseGoalInvite = (invite: GoalInviteSummary): Record<string, unknown> => ({
    ...invite,
    targetAmount: invite.targetAmount.toString(),
    targetDate: invite.targetDate ? invite.targetDate.toISOString() : null,
    invitedAt: invite.invitedAt.toISOString(),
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
