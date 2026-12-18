import { z } from 'zod';
import {
    archiveGoal,
    cancelGoalContribution,
    contributeToGoal,
    createGoal,
    findGoal,
    goalDetail,
    goalList,
    scheduleGoalContribution,
    serialiseGoal,
    serialiseGoalDetail,
    updateGoal,
} from '../../services/goals';
import { assertAccountWritable, isDraftToken, accountFromRef, accountRef, confirmLargeAmountInput, confirmOverdraftInput, idempotencyKeyInput, isoDay, moneyInput, parseDate, rupeesToPaise, type ToolContext } from '../lib';
import { postTransaction } from '../../services/ledger';
import { prisma } from '../../lib/prisma';

const goalRef = z.union([z.string().trim().min(1), z.number().int().positive()]).describe('Goal id or name');

async function resolveGoal(userId: string, ref: string | number) {
    const id = String(ref).trim();
    const byId = await findGoal(userId, id);
    if (byId) return byId;
    const goals = await goalList(userId);
    const matches = goals.filter((goal) => goal.name.toLowerCase().includes(id.toLowerCase()));
    if (!matches.length) throw new Error(`No goal matches "${id}". List them with list_goals.`);
    if (matches.length > 1) throw new Error(`"${id}" matches several goals: ${matches.map((goal) => goal.name).join(', ')}`);
    return findGoal(userId, matches[0].id);
}

export function registerGoalTools({ userId, token, read, write }: ToolContext) {
    read('list_goals', 'Every active goal with target, saved, progress, remaining and required monthly saving.', {}, async () => {
        const goals = await goalList(userId);
        return goals.map(serialiseGoal);
    });

    read(
        'get_goal',
        'One goal in full: progress, pace, projected completion, contribution history and a running-total series.',
        { goal: goalRef },
        async (input: any) => {
            const goal = await resolveGoal(userId, input.goal);
            if (!goal) throw new Error(`No goal matches "${String(input.goal)}"`);
            return serialiseGoalDetail(await goalDetail(goal));
        }
    );

    write(
        'create_goal',
        'Create a savings goal. Link a savings account to track it from real balances, or leave it unlinked for a manual total.',
        {
            name: z.string().trim().min(1).max(80),
            target_amount: moneyInput.describe('How much to save, in rupees'),
            target_date: isoDay.optional().describe('When to reach it'),
            account: accountRef.optional().describe('Savings account whose balance tracks the goal'),
            notes: z.string().trim().max(500).optional(),
        },
        async (input: any) => {
            const linked = input.account !== undefined ? await accountFromRef(userId, input.account, 'ASSET', { write: true }) : null;
            const goal = await createGoal(userId, {
                name: input.name,
                targetAmountPaise: rupeesToPaise(input.target_amount),
                targetDate: parseDate(input.target_date),
                linkedAccountId: linked?.id ?? null,
                notes: input.notes ?? null,
            });
            return { ...serialiseGoal(goal), _summary: `created goal ${goal.name}` };
        }
    );

    write(
        'update_goal',
        'Change a goal name, target amount, target date, linked account or notes.',
        {
            goal: goalRef,
            name: z.string().trim().min(1).max(80).optional(),
            target_amount: moneyInput.optional(),
            target_date: isoDay.nullable().optional().describe('New date, or null to clear it'),
            account: accountRef.nullable().optional().describe('Savings account to track, or null to unlink'),
            notes: z.string().trim().max(500).nullable().optional(),
        },
        async (input: any) => {
            const goal = await resolveGoal(userId, input.goal);
            if (!goal) throw new Error(`No goal matches "${String(input.goal)}"`);
            const linked = input.account === undefined || input.account === null ? input.account : (await accountFromRef(userId, input.account, 'ASSET', { write: true })).id;
            const updated = await updateGoal(userId, goal.id, {
                name: input.name,
                targetAmountPaise: input.target_amount !== undefined ? rupeesToPaise(input.target_amount) : undefined,
                targetDate: input.target_date === undefined ? undefined : input.target_date === null ? null : parseDate(input.target_date),
                linkedAccountId: linked,
                notes: input.notes,
            });
            return { ...serialiseGoal(updated), _summary: `updated goal ${updated.name}` };
        }
    );

    write(
        'delete_goal',
        'Archive a goal. Any scheduled contribution stops; the ledger keeps its history.',
        { goal: goalRef },
        async (input: any) => {
            const goal = await resolveGoal(userId, input.goal);
            if (!goal) throw new Error(`No goal matches "${String(input.goal)}"`);
            await archiveGoal(userId, goal.id);
            return { archived: goal.name, _summary: `archived goal ${goal.name}` };
        }
    );

    write(
        'contribute_to_goal',
        'Put money into a goal. A linked goal moves real money from an account; an unlinked goal updates its running total.',
        {
            goal: goalRef,
            amount: moneyInput,
            from_account: accountRef.optional().describe('Account the money comes from; required when the goal is linked'),
            date: isoDay.optional().describe('Posting date, allowed only for a linked goal'),
            idempotency_key: idempotencyKeyInput,
            confirm_large_amount: confirmLargeAmountInput,
            confirm_overdraft: confirmOverdraftInput,
        },
        async (input: any) => {
            const goal = await resolveGoal(userId, input.goal);
            if (!goal) throw new Error(`No goal matches "${String(input.goal)}"`);
            const from = input.from_account !== undefined ? await accountFromRef(userId, input.from_account, 'ASSET', { write: true }) : null;
            const amountPaise = rupeesToPaise(input.amount);
            if (from) assertAccountWritable(token, from.id, from.name);
            if (isDraftToken(token)) {
                // DRAFT tokens stage the contribution as a DRAFT transfer (C2);
                // an unlinked goal's running total has no draft equivalent.
                if (!goal.linkedAccountId) {
                    throw new Error('This token is draft-only: contributions to an unlinked goal change its total directly. Link an account, or use a DIRECT token.');
                }
                if (!from) throw new Error('Choose the account the money comes from');
                if (from.id === goal.linkedAccountId) throw new Error('Choose a different account to contribute from');
                const draft = await postTransaction({
                    userId,
                    description: `Goal \u00b7 ${goal.name}`,
                    date: input.date ?? undefined,
                    source: 'MCP',
                    sourceId: goal.id,
                    status: 'DRAFT',
                    lines: [
                        { accountId: goal.linkedAccountId, amount: amountPaise },
                        { accountId: from.id, amount: -amountPaise },
                    ],
                    confirmLargeAmount: input.confirm_large_amount === true,
                    idempotencyKey: input.idempotency_key ? `mcp:${input.idempotency_key}` : null,
                });
                return {
                    draftTransactionId: draft.id,
                    status: draft.status,
                    goal: goal.name,
                    note: 'Contribution saved as a draft; approve it in fynd.money to move the money.',
                    _summary: `drafted contribution to ${goal.name}`,
                };
            }

            const progress = await contributeToGoal(userId, goal.id, {
                amountPaise,
                fromAccountId: from?.id ?? null,
                date: parseDate(input.date),
                confirmLargeAmount: input.confirm_large_amount === true,
                confirmOverdraft: input.confirm_overdraft === true,
                idempotencyKey: input.idempotency_key ? `mcp:${input.idempotency_key}` : null,
            });
            return { ...serialiseGoal(progress), _summary: `contributed to ${goal.name}` };
        }
    );

    write(
        'schedule_goal_contribution',
        'Set up a monthly transfer into a linked goal, on a fixed day of the month.',
        {
            goal: goalRef,
            amount: moneyInput,
            day_of_month: z.number().int().min(1).max(28).describe('Day the transfer runs, 1 to 28'),
            from_account: accountRef.describe('Account the money comes from'),
        },
        async (input: any) => {
            const goal = await resolveGoal(userId, input.goal);
            if (!goal) throw new Error(`No goal matches "${String(input.goal)}"`);
            const from = await accountFromRef(userId, input.from_account, 'ASSET', { write: true });
            assertAccountWritable(token, from.id, from.name);
            const scheduled = await scheduleGoalContribution(userId, goal.id, {
                amountPaise: rupeesToPaise(input.amount),
                dayOfMonth: input.day_of_month,
                fromAccountId: from.id,
            });
            if (isDraftToken(token)) {
                // The goal scheduler mints AUTO_POST rules; a draft-only token
                // may only leave a CONFIRM rule behind (C2).
                await prisma.recurringRule.update({ where: { id: scheduled.rule.id }, data: { mode: 'CONFIRM' } });
            }
            return {
                goal: serialiseGoal(scheduled.goal),
                rule: { id: scheduled.rule.id, nextRunAt: scheduled.rule.nextRunAt, rrule: scheduled.rule.rrule, mode: isDraftToken(token) ? 'CONFIRM' : 'AUTO_POST' },
                _summary: `scheduled ${String(input.amount)} into ${goal.name}`,
            };
        }
    );

    write(
        'cancel_goal_contribution',
        'Stop the scheduled monthly contribution to a goal. Contributions already posted stay.',
        { goal: goalRef },
        async (input: any) => {
            const goal = await resolveGoal(userId, input.goal);
            if (!goal) throw new Error(`No goal matches "${String(input.goal)}"`);
            const updated = await cancelGoalContribution(userId, goal.id);
            return { ...serialiseGoal(updated), _summary: `stopped contributions to ${goal.name}` };
        }
    );
}
