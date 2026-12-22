import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import {
    acknowledgePlanWarning,
    computePlanStatus,
    createPlan,
    deletePlan,
    evaluatePlanWarnings,
    findPlan,
    findPlanByName,
    planOverview,
    replacePlanLines,
    serialisePlanStatus,
    updatePlan,
    type LineInput,
} from '../../services/budget-plans';
import { BUDGET_TEMPLATES } from '../../services/budgets';
import { accountFromRef, accountRef, moneyInput, monthInput, rupeesToPaise, type ToolContext } from '../lib';

const planRef = z.union([z.string().trim().min(1), z.number().int().positive()]).describe('Budget plan id or name');

const lineInput = z.object({
    account: accountRef.optional().describe('The ledger this line tracks'),
    accounts: z.array(accountRef).optional().describe('Several ledgers on one line'),
    categories: z.array(z.string().trim().min(1).max(60)).max(30).optional().describe('Category keys (e.g. food, groceries) tracked dynamically as accounts are added'),
    label: z.string().trim().min(1).max(60).optional().describe('Display name when no single account fits'),
    percent: z.number().min(0).max(100).optional().describe('Share of income, for PERCENT and HYBRID plans'),
    amount: moneyInput.optional().describe('Fixed limit in rupees, for FIXED and HYBRID plans'),
    rollover: z.boolean().optional().describe('Carry unspent money into the next window'),
    rollover_cap: moneyInput.optional().describe('Most that may carry over, in rupees'),
    parent: z.string().trim().min(1).optional().describe('Label or account of another line in this list, to nest under it'),
    notes: z.string().trim().max(200).optional(),
});

type LineArgs = z.infer<typeof lineInput>;

async function resolvePlan(userId: string, ref: string | number) {
    const plan = typeof ref === 'number' ? await findPlan(userId, String(ref)) : (await findPlan(userId, ref)) ?? (await findPlanByName(userId, ref));
    if (!plan) throw new Error(`No budget plan matches "${String(ref)}"`);
    return plan;
}

/**
 * Turns tool lines into service line inputs. Both passes share one key map so a child can
 * name its parent by label, account name or account id, and nesting is validated once by
 * the service.
 */
async function toLines(userId: string, lines: LineArgs[], existingIds: Set<string>): Promise<LineInput[]> {
    const keys = new Map<string, string>();
    const resolved = [] as { accountIds: number[]; categoryKeys: string[]; accountNames: string[]; args: LineArgs }[];

    for (const [index, args] of lines.entries()) {
        const refs = [...(args.account !== undefined ? [args.account] : []), ...(args.accounts ?? [])];
        const accounts = await Promise.all(refs.map((ref) => accountFromRef(userId, ref)));
        const accountIds = [...new Set(accounts.map((account) => account.id))];
        const categoryKeys = [...new Set((args.categories ?? []).map((c) => c.trim().toLowerCase()).filter(Boolean))];
        if (!accountIds.length && !categoryKeys.length && !args.label) throw new Error(`Line ${index + 1} needs an account, category, or label`);
        resolved.push({ accountIds, categoryKeys, accountNames: accounts.map((account) => account.name), args });
        keys.set(`#${index}`, `#${index}`);
        if (args.label) keys.set(args.label.toLowerCase(), `#${index}`);
        for (const account of accounts) {
            keys.set(String(account.id), `#${index}`);
            keys.set(account.name.toLowerCase(), `#${index}`);
        }
    }

    return resolved.map(({ accountIds, categoryKeys, args }, index) => {
        let parentId: string | null = null;
        if (args.parent) {
            const key = args.parent.toLowerCase();
            parentId = keys.get(key) ?? (existingIds.has(args.parent) ? args.parent : null);
            if (!parentId) throw new Error(`Parent "${args.parent}" is not a line in this request or this plan`);
        }
        return {
            id: `#${index}`,
            parentId,
            accountIds,
            categoryKeys,
            label: args.label ?? null,
            percent: args.percent ?? null,
            targetPaise: args.amount !== undefined ? rupeesToPaise(args.amount).toString() : null,
            rollover: args.rollover,
            rolloverCapPaise: args.rollover_cap !== undefined ? rupeesToPaise(args.rollover_cap).toString() : null,
            notes: args.notes ?? null,
            order: index,
        } satisfies LineInput;
    });
}

const planInput = {
    name: z.string().trim().min(1).max(80).optional().describe('Plan name, e.g. "Monthly plan"'),
    period: z.enum(['WEEKLY', 'MONTHLY', 'YEARLY', 'CUSTOM']).optional(),
    mode: z.enum(['PERCENT', 'FIXED', 'HYBRID']).optional().describe('PERCENT splits income, FIXED sets rupee limits'),
    anchor_month: monthInput.optional().describe('Month the plan window starts from'),
    custom_start: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    custom_end: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    rollover_default: z.boolean().optional(),
};

export function registerBudgetTools({ userId, read, write }: ToolContext) {
    read(
        'list_budgets',
        'Every budget plan with its window, income, allocated, spent and remaining amounts.',
        { month: monthInput.optional().describe('Read the plan for this window instead of today') },
        async (input: any) => {
            const statuses = await planOverview(userId, input.month);
            return statuses.map(serialisePlanStatus);
        }
    );

    read(
        'get_budget',
        'One budget plan in full: each line with its limit, spend, remaining and pace.',
        { budget: planRef.optional().describe('Plan id or name; the first plan when omitted'), month: monthInput.optional() },
        async (input: any) => {
            if (!input.budget) {
                const statuses = await planOverview(userId, input.month);
                return statuses[0] ? serialisePlanStatus(statuses[0]) : { plans: [], message: 'No budget plan yet. Create one with create_budget.' };
            }
            const plan = typeof input.budget === 'number' ? await findPlan(userId, String(input.budget)) : (await findPlan(userId, input.budget)) ?? (await findPlanByName(userId, input.budget));
            if (!plan) throw new Error(`No budget plan matches "${String(input.budget)}"`);
            return serialisePlanStatus(await computePlanStatus(userId, plan));
        }
    );

    write(
        'create_budget',
        'Create a budget plan, optionally with its lines. Lines name accounts (or a label) and claim a percent of income or a rupee limit.',
        { ...planInput, lines: z.array(lineInput).max(60).optional() },
        async (input: any) => {
            const plan = await createPlan(userId, {
                name: input.name,
                period: input.period,
                mode: input.mode,
                rolloverDefault: input.rollover_default,
                anchorMonth: input.anchor_month,
                customStart: input.custom_start ? new Date(`${input.custom_start}T00:00:00.000Z`) : undefined,
                customEnd: input.custom_end ? new Date(`${input.custom_end}T00:00:00.000Z`) : undefined,
            });
            if (input.lines?.length) {
                const status = await replacePlanLines(userId, plan.id, await toLines(userId, input.lines, new Set()));
                return { ...serialisePlanStatus(status), _summary: `created budget ${plan.name}` };
            }
            const status = await computePlanStatus(userId, (await findPlan(userId, plan.id))!);
            return { ...serialisePlanStatus(status), _summary: `created budget ${plan.name}` };
        }
    );

    write(
        'update_budget',
        'Rename a budget plan or change its period, mode, anchor month or rollover default.',
        { budget: planRef, ...planInput, version: z.number().int().optional().describe('Current version, to refuse a stale write') },
        async (input: any) => {
            const plan = await resolvePlan(userId, input.budget);
            const updated = await updatePlan(userId, plan.id, {
                name: input.name,
                period: input.period,
                mode: input.mode,
                rolloverDefault: input.rollover_default,
                anchorMonth: input.anchor_month,
                customStart: input.custom_start ? new Date(`${input.custom_start}T00:00:00.000Z`) : undefined,
                customEnd: input.custom_end ? new Date(`${input.custom_end}T00:00:00.000Z`) : undefined,
                version: input.version,
            });
            return { id: updated.id, name: updated.name, period: updated.period, mode: updated.mode, version: updated.version, _summary: `updated budget ${updated.name}` };
        }
    );

    write(
        'set_budget_lines',
        'Replace every line of a budget plan in one go. Read get_budget first, then send the full list.',
        {
            budget: planRef,
            lines: z.array(lineInput).max(60),
            version: z.number().int().optional().describe('Current plan version, to refuse a stale write'),
        },
        async (input: any) => {
            const plan = await resolvePlan(userId, input.budget);
            const lines = await toLines(userId, input.lines ?? [], new Set(plan.lines.map((line) => line.id)));
            const status = await replacePlanLines(userId, plan.id, lines, input.version);
            return { ...serialisePlanStatus(status), _summary: `set ${input.lines.length} budget lines` };
        }
    );

    write(
        'set_budget_limit',
        'Change the limit of one budget line, by account or label, without resending the whole plan.',
        {
            budget: planRef,
            category: accountRef.describe('Account or label of the line to change'),
            percent: z.number().min(0).max(100).optional(),
            amount: moneyInput.optional().describe('New limit in rupees'),
            rollover: z.boolean().optional(),
        },
        async (input: any) => {
            if (input.percent === undefined && input.amount === undefined && input.rollover === undefined) {
                throw new Error('Pass percent, amount or rollover');
            }
            const plan = await resolvePlan(userId, input.budget);
            const match = await accountFromRef(userId, input.category).catch(() => null);
            const query = String(input.category).toLowerCase();
            const target = plan.lines.find((line) =>
                match ? line.accountIds.includes(match.id) : (line.label ?? '').toLowerCase() === query
            );
            if (!target) throw new Error(`No budget line matches "${String(input.category)}"`);

            const lines: LineInput[] = plan.lines.map((line) => ({
                id: line.id,
                parentId: line.parentId,
                accountIds: line.accountIds,
                categoryKeys: line.categoryKeys,
                label: line.label,
                percent: line.id === target.id && input.percent !== undefined ? input.percent : line.percent,
                targetPaise: line.id === target.id && input.amount !== undefined ? rupeesToPaise(input.amount).toString() : line.targetPaise.toString(),
                rollover: line.id === target.id && input.rollover !== undefined ? input.rollover : line.rollover,
                rolloverCapPaise: line.rolloverCapPaise?.toString() ?? null,
                notes: line.notes,
                order: line.order,
            }));
            const status = await replacePlanLines(userId, plan.id, lines);
            // Lines are re-created on save, so find the edited one by its account or label.
            const label = (target.label ?? '').toLowerCase();
            const changed = status.lines.find((line) =>
                match ? line.accountIds.includes(match.id) : (line.label ?? '').toLowerCase() === label
            );
            return {
                plan: status.name,
                line: changed ?? null,
                _summary: `limit updated for ${changed?.label ?? String(input.category)}`,
            };
        }
    );

    write(
        'delete_budget',
        'Archive a budget plan. Its history stays in the ledger.',
        { budget: planRef },
        async (input: any) => {
            const plan = await resolvePlan(userId, input.budget);
            await deletePlan(userId, plan.id);
            return { deleted: plan.name, _summary: `archived budget ${plan.name}` };
        }
    );

    read(
        'budget_alerts',
        'Unacknowledged warnings on budget plans (soft, watch and hard limits).',
        {},
        async () => {
            const warnings = await prisma.budgetWarning.findMany({
                where: { plan: { userId, deletedAt: null }, acknowledgedAt: null },
                include: { plan: { select: { name: true } }, line: { select: { label: true, accountIds: true } } },
                orderBy: { createdAt: 'desc' },
                take: 50,
            });
            return warnings.map((warning) => ({
                id: warning.id,
                plan: warning.plan.name,
                level: warning.level,
                month: warning.monthKey,
                line: warning.line?.label ?? null,
                accountIds: warning.line?.accountIds ?? [],
                createdAt: warning.createdAt,
            }));
        }
    );

    read(
        'list_budget_templates',
        'Starter budget allocation templates (e.g. 50/30/20).',
        {},
        async () => BUDGET_TEMPLATES
    );

    write(
        'check_budget_plan_warnings',
        'Evaluate budget plans right now and generate any new threshold warnings.',
        {},
        async () => {
            const result = await evaluatePlanWarnings(userId);
            return { ...result, _summary: `checked warnings: ${result.created} created` };
        }
    );

    write(
        'acknowledge_budget_warning',
        'Acknowledge/dismiss a budget plan warning.',
        {
            budget: planRef,
            warning_id: z.string().trim().min(1),
        },
        async (input: any) => {
            const plan = await resolvePlan(userId, input.budget);
            await acknowledgePlanWarning(userId, plan.id, input.warning_id);
            return { ok: true, warningId: input.warning_id, _summary: `acknowledged warning ${input.warning_id}` };
        }
    );

    read(
        'get_budget_weekly',
        'Read weekly income entries for a budget plan in a given month (YYYY-MM).',
        { budget: planRef, month: monthInput },
        async (input: any) => {
            const plan = await resolvePlan(userId, input.budget);
            const rows = await prisma.budgetWeek.findMany({
                where: { planId: plan.id, monthKey: input.month },
                orderBy: { weekIndex: 'asc' },
            });
            return rows.map((r) => ({
                weekIndex: r.weekIndex,
                weekStart: r.weekStart.toISOString().slice(0, 10),
                amountPaise: r.incomePaise.toString(),
            }));
        }
    );

    write(
        'set_budget_weekly',
        'Set weekly income entries for a budget plan in a given month (YYYY-MM).',
        {
            budget: planRef,
            month: monthInput,
            weeks: z
                .array(
                    z.object({
                        week_index: z.number().int().min(1).max(6),
                        week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
                        amount: moneyInput,
                    }),
                )
                .min(1)
                .max(6),
        },
        async (input: any) => {
            const plan = await resolvePlan(userId, input.budget);
            const [year, mon] = String(input.month).split('-').map(Number);
            const defaultWeekStart = (weekIndex: number) => {
                const day = Math.min(28, 1 + (weekIndex - 1) * 7);
                return new Date(Date.UTC(year, mon - 1, day));
            };
            await prisma.$transaction([
                prisma.budgetWeek.deleteMany({ where: { planId: plan.id, monthKey: input.month } }),
                ...input.weeks.map((w: any) =>
                    prisma.budgetWeek.create({
                        data: {
                            planId: plan.id,
                            monthKey: input.month,
                            weekIndex: w.week_index,
                            weekStart: w.week_start ? new Date(`${w.week_start}T00:00:00.000Z`) : defaultWeekStart(w.week_index),
                            incomePaise: rupeesToPaise(w.amount),
                        },
                    }),
                ),
            ]);
            return { plan: plan.name, month: input.month, weeksUpdated: input.weeks.length, _summary: `updated weekly income for ${plan.name} (${input.month})` };
        }
    );
}
