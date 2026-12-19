import { z } from 'zod';
import { RRule } from 'rrule';
import { prisma } from '../../lib/prisma';
import { dayKey, cashFlowForecast, nextDueAfter, processRecurringRule, suggestRecurring, todayInZone } from '../../services/recurring';
import { isDraftToken, isoDay, parseDate, type ToolContext } from '../lib';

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
}
