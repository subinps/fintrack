import { z } from 'zod';
import { RRule } from 'rrule';
import { prisma } from '../../lib/prisma';
import { dayKey, cashFlowForecast, nextDueAfter, parseSafeRRuleOptions, processRecurringRule, suggestRecurring, todayInZone } from '../../services/recurring';
import { assertMoneyOutAllowed, isDraftToken, isoDay, parseDate, type ToolContext } from '../lib';

const ruleRef = z.union([z.string().trim().min(1), z.number().int().positive()]).describe('Recurring rule id or name');

async function resolveRule(userId: string, ref: string | number) {
    const query = String(ref);
    const byId = await prisma.recurringRule.findFirst({ where: { id: query, userId, deletedAt: null } });
    if (byId) return byId;
    const rules = await prisma.recurringRule.findMany({ where: { userId, deletedAt: null }, orderBy: { name: 'asc' } });
    const matches = rules.filter((rule) => rule.name.toLowerCase().includes(query.toLowerCase()));
    if (!matches.length) throw new Error(`No recurring rule matches "${query}". List them with list_recurring.`);
    if (matches.length > 1) throw new Error(`"${query}" matches several rules: ${matches.map((rule) => rule.name).join(', ')}`);
    return matches[0];
}

const ruleView = (rule: any) => ({
    id: rule.id,
    name: rule.name,
    rrule: rule.rrule,
    mode: rule.mode,
    amountMode: rule.amountMode,
    isActive: rule.isActive,
    nextRunAt: dayKey(rule.nextRunAt),
    startDate: dayKey(rule.startDate),
    endDate: rule.endDate ? dayKey(rule.endDate) : null,
    catchUp: rule.catchUp,
    weekendPolicy: rule.weekendPolicy,
    remindDaysBefore: rule.remindDaysBefore,
    runs: rule.runsCount ?? null,
    maxRuns: rule.maxRuns,
});

export function registerRecurringTools({ userId, token, read, write }: ToolContext) {
    write(
        'update_recurring',
        'Change a recurring rule: its name, repeat schedule, posting mode, reminder days or end date.',
        {
            rule: ruleRef,
            name: z.string().trim().min(1).max(120).optional(),
            rrule: z.string().trim().min(3).optional().describe('RFC 5545 rule, e.g. FREQ=MONTHLY;BYMONTHDAY=5'),
            mode: z.enum(['AUTO_POST', 'CONFIRM']).optional().describe('Post automatically or wait for confirmation'),
            amount_mode: z.enum(['FIXED', 'ASK', 'FORMULA']).optional(),
            catch_up: z.enum(['ALL', 'LATEST', 'SKIP']).optional().describe('What to do with runs missed while away'),
            weekend_policy: z.enum(['SAME', 'PREV_BUSINESS', 'NEXT_BUSINESS']).optional(),
            remind_days_before: z.number().int().min(0).max(60).optional(),
            end_date: isoDay.nullable().optional().describe('Last day it may run, or null for no end'),
        },
        async (input: any) => {
            const existing = await resolveRule(userId, input.rule);
            const rrule = (input.rrule ?? existing.rrule).replace(/^RRULE:/i, '');
            if (input.rrule) {
                try {
                    RRule.parseString(rrule);
                } catch {
                    throw new Error(`Could not understand the schedule "${input.rrule}". Use an RFC 5545 rule such as FREQ=MONTHLY;BYMONTHDAY=5`);
                }
            }
            const endDate = input.end_date === undefined ? existing.endDate : input.end_date ? parseDate(input.end_date) : null;
            const scheduleChanged =
                rrule !== existing.rrule || (endDate?.getTime() ?? null) !== (existing.endDate?.getTime() ?? null);
            const today = todayInZone(existing.timezone);
            const nextRunAt = scheduleChanged ? nextDueAfter({ ...existing, rrule, endDate }, today) ?? existing.nextRunAt : existing.nextRunAt;

            const amountMode: string | undefined = input.amount_mode ?? undefined;
            if (amountMode === 'ASK' && input.mode === 'AUTO_POST') {
                throw new Error('amount_mode ASK needs mode CONFIRM: the amount is asked for before posting');
            }
            const updated = await prisma.recurringRule.update({
                where: { id: existing.id },
                data: {
                    name: input.name ?? undefined,
                    rrule,
                    mode: amountMode === 'ASK' ? 'CONFIRM' : (input.mode ?? undefined),
                    amountMode,
                    catchUp: input.catch_up ?? undefined,
                    weekendPolicy: input.weekend_policy ?? undefined,
                    remindDaysBefore: input.remind_days_before ?? undefined,
                    endDate,
                    nextRunAt,
                },
            });
            return { ...ruleView(updated), _summary: `updated recurring rule ${updated.name}` };
        }
    );

    write('pause_recurring', 'Pause a recurring rule so it stops posting until resumed.', { rule: ruleRef }, async (input: any) => {
        const rule = await resolveRule(userId, input.rule);
        const updated = await prisma.recurringRule.update({ where: { id: rule.id }, data: { isActive: false } });
        return { ...ruleView(updated), _summary: `paused ${rule.name}` };
    });

    write('resume_recurring', 'Resume a paused recurring rule at its next due date.', { rule: ruleRef }, async (input: any) => {
        const rule = await resolveRule(userId, input.rule);
        if (isDraftToken(token) && rule.mode === 'AUTO_POST') {
            throw new Error('This token is draft-only: it cannot resume an AUTO_POST rule.');
        }
        const today = todayInZone(rule.timezone);
        const next = nextDueAfter(rule, today) ?? rule.nextRunAt;
        const updated = await prisma.recurringRule.update({ where: { id: rule.id }, data: { isActive: true, nextRunAt: next } });
        return { ...ruleView(updated), _summary: `resumed ${rule.name}` };
    });

    write(
        'delete_recurring',
        'Remove a recurring rule. Transactions it already posted stay.',
        { rule: ruleRef },
        async (input: any) => {
            const rule = await resolveRule(userId, input.rule);
            await prisma.recurringRule.update({ where: { id: rule.id }, data: { deletedAt: new Date(), isActive: false } });
            return { deleted: rule.name, _summary: `removed recurring rule ${rule.name}` };
        }
    );

    write(
        'run_recurring_now',
        'Post a recurring rule right now, as if its due date had arrived.',
        { rule: ruleRef },
        async (input: any) => {
            const rule = await resolveRule(userId, input.rule);
            const result = await processRecurringRule(rule.id, { now: new Date(Date.now() + 1000) });
            return { ...result, _summary: `ran ${rule.name}: ${result.posted} posted, ${result.pending} pending` };
        }
    );

    read(
        'recurring_forecast',
        'Projected cash balance day by day from upcoming recurring rules.',
        { days: z.number().int().min(7).max(180).optional().describe('Forecast window, default 30 days') },
        async (input: any) => cashFlowForecast(userId, input.days ?? 30)
    );

    read(
        'recurring_suggestions',
        'Subscriptions and bills the app noticed repeating in the ledger, ready to turn into rules.',
        {},
        async () => suggestRecurring(userId)
    );

    read(
        'list_recurring_occurrences',
        'Past and upcoming occurrences of one recurring rule with their status.',
        { rule: ruleRef, limit: z.number().int().min(1).max(200).optional() },
        async (input: any) => {
            const rule = await resolveRule(userId, input.rule);
            const rows = await prisma.recurringOccurrence.findMany({
                where: { ruleId: rule.id },
                orderBy: { dueDate: 'desc' },
                take: input.limit ?? 24,
            });
            return rows.map((row) => ({
                id: row.id,
                dueDate: dayKey(row.dueDate),
                status: row.status,
                amount: row.amountPaise?.toString() ?? null,
                postedAt: row.postedAt,
                note: row.note,
            }));
        }
    );

    write(
        'skip_next_recurring',
        'Skip the next scheduled occurrence of a recurring rule and advance it to the following date.',
        { rule: ruleRef },
        async (input: any) => {
            const rule = await resolveRule(userId, input.rule);
            const next = nextDueAfter(rule, rule.nextRunAt);
            const updated = await prisma.recurringRule.update({
                where: { id: rule.id },
                data: { nextRunAt: next ?? rule.nextRunAt, ...(next ? {} : { isActive: false }) },
            });
            return { ...ruleView(updated), _summary: `skipped next occurrence of ${rule.name}` };
        }
    );

    write(
        'create_recurring_from_transaction',
        'Turn an existing transaction into a recurring rule.',
        {
            transaction_id: z.number().int().positive(),
            name: z.string().trim().min(1).max(120).optional(),
            rrule: z.string().trim().min(3).describe('e.g. FREQ=MONTHLY;BYMONTHDAY=1'),
            mode: z.enum(['AUTO_POST', 'CONFIRM']).optional(),
        },
        async (input: any) => {
            const tx = await prisma.transaction.findFirst({
                where: { id: input.transaction_id, userId, deletedAt: null },
                include: { splits: true },
            });
            if (!tx) throw new Error(`Transaction ${input.transaction_id} not found`);
            assertMoneyOutAllowed(token, tx.splits.map((s) => ({ accountId: s.accountId, amount: s.amount })));
            const cleaned = input.rrule.replace(/^RRULE:/i, '');
            const ruleObj = parseSafeRRuleOptions(cleaned);
            if (!ruleObj) throw new Error('Repeat rule must use DAILY, WEEKLY, MONTHLY, or YEARLY frequency.');
            const rrule = new RRule(ruleObj);
            const start = new Date();
            const created = await prisma.recurringRule.create({
                data: {
                    userId,
                    name: input.name ?? tx.description,
                    rrule: cleaned,
                    startDate: start,
                    nextRunAt: rrule.after(start, true) ?? start,
                    mode: isDraftToken(token) ? 'CONFIRM' : (input.mode ?? 'CONFIRM'),
                    template: {
                        description: tx.description,
                        lines: tx.splits.map((s) => ({ accountId: s.accountId, amountPaise: s.amount.toString(), ...(s.units != null ? { units: s.units } : {}) })),
                    },
                },
            });
            return { ...ruleView(created), _summary: `created recurring rule ${created.name} from transaction ${tx.id}` };
        }
    );

    write(
        'update_recurring_occurrence',
        'Skip or add a note/override amount to a single recurring occurrence.',
        {
            occurrence_id: z.string().trim().min(1),
            status: z.enum(['PENDING', 'SKIPPED']).optional(),
            amount: z.string().trim().regex(/^\d+(\.\d{1,2})?$/).optional(),
            note: z.string().trim().max(200).nullable().optional(),
        },
        async (input: any) => {
            const occ = await prisma.recurringOccurrence.findFirst({
                where: { id: input.occurrence_id, rule: { userId } },
            });
            if (!occ) throw new Error('Recurring occurrence not found');
            const updated = await prisma.recurringOccurrence.update({
                where: { id: occ.id },
                data: {
                    ...(input.status ? { status: input.status } : {}),
                    ...(input.amount !== undefined ? { amountPaise: BigInt(Math.round(Number(input.amount) * 100)) } : {}),
                    ...(input.note !== undefined ? { note: input.note } : {}),
                },
            });
            return { id: updated.id, status: updated.status, note: updated.note, _summary: `updated occurrence ${updated.id}` };
        }
    );

    write(
        'retry_recurring_occurrence',
        'Retry posting a failed recurring occurrence.',
        { occurrence_id: z.string().trim().min(1) },
        async (input: any) => {
            const occ = await prisma.recurringOccurrence.findFirst({
                where: { id: input.occurrence_id, rule: { userId } },
            });
            if (!occ) throw new Error('Recurring occurrence not found');
            const result = await processRecurringRule(occ.ruleId, { now: new Date(occ.dueDate.getTime() + 1000) });
            return { ...result, _summary: `retried occurrence ${occ.id}` };
        }
    );
}
