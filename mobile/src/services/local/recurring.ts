import {
    Db,
    RecurringOccurrenceDoc,
    RecurringRuleDoc,
    money,
    mutate,
    nextKey,
    paise,
    load,
} from './store';
import { ApiError, accountBalance, assertLargeAmountConfirmed, postLines } from './ledger';

const DAY = 24 * 60 * 60 * 1000;

interface Rrule {
    freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
    interval: number;
    byMonthDay: number | null;
    byDay: string[];
    count: number | null;
    until: Date | null;
}

export function parseRrule(text: string): Rrule {
    const parts = new Map<string, string>();
    for (const chunk of String(text ?? '').split(';')) {
        const [key, value] = chunk.split('=');
        if (key && value) parts.set(key.trim().toUpperCase(), value.trim().toUpperCase());
    }
    const freq = (parts.get('FREQ') ?? 'MONTHLY') as Rrule['freq'];
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) throw new ApiError(400, 'Unsupported repeat frequency');
    const interval = Math.max(1, Number(parts.get('INTERVAL') ?? 1) || 1);
    const byMonthDay = parts.has('BYMONTHDAY') ? Number(parts.get('BYMONTHDAY')) : null;
    const byDay = parts.has('BYDAY') ? parts.get('BYDAY')!.split(',').filter(Boolean) : [];
    const count = parts.has('COUNT') ? Number(parts.get('COUNT')) : null;
    const untilRaw = parts.get('UNTIL');
    const until = untilRaw ? new Date(`${untilRaw.slice(0, 4)}-${untilRaw.slice(4, 6)}-${untilRaw.slice(6, 8)}T23:59:59`) : null;
    return { freq, interval, byMonthDay, byDay, count, until };
}

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function isWeekend(date: Date) {
    const weekday = date.getDay();
    return weekday === 0 || weekday === 6;
}

/** Move a due date off Saturday/Sunday to the nearest business day. */
function applyWeekend(date: Date, policy: string) {
    if (policy !== 'PREV_BUSINESS' && policy !== 'NEXT_BUSINESS') return date;
    const step = policy === 'PREV_BUSINESS' ? -DAY : DAY;
    let cursor = date;
    let guard = 0;
    while (isWeekend(cursor) && guard < 7) {
        cursor = new Date(cursor.getTime() + step);
        guard += 1;
    }
    return cursor;
}

export function stepDate(from: Date, rule: Rrule, policy = 'SAME'): Date {
    const next = new Date(from.getTime());
    if (rule.freq === 'DAILY') {
        next.setDate(next.getDate() + rule.interval);
    } else if (rule.freq === 'WEEKLY') {
        if (rule.byDay.length > 0 && rule.byDay.length < 7) {
            const wanted = rule.byDay.map((day) => WEEKDAYS.indexOf(day)).filter((day) => day >= 0);
            let cursor = new Date(next.getTime());
            for (let index = 0; index < 14; index += 1) {
                cursor = new Date(cursor.getTime() + DAY);
                if (wanted.includes(cursor.getDay())) {
                    next.setTime(cursor.getTime());
                    break;
                }
            }
        } else {
            next.setDate(next.getDate() + 7 * rule.interval);
        }
    } else if (rule.freq === 'MONTHLY') {
        const targetDay = rule.byMonthDay ?? from.getDate();
        next.setDate(1);
        next.setMonth(next.getMonth() + rule.interval);
        const daysInMonth = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
        next.setDate(Math.min(targetDay, daysInMonth));
    } else {
        next.setFullYear(next.getFullYear() + rule.interval);
    }
    return applyWeekend(next, policy);
}

export function previewDates(rrule: string, startDate: string, endDate?: string | null, weekendPolicy = 'SAME', limit = 60) {
    const rule = parseRrule(rrule);
    const start = new Date(startDate);
    if (Number.isNaN(start.getTime())) throw new ApiError(400, 'Start date is invalid');
    const stop = endDate ? new Date(`${endDate}T23:59:59`) : new Date(new Date().getTime() + 365 * DAY);
    const cap = rule.count ? Math.min(rule.count, limit) : limit;
    const dates: string[] = [];
    let cursor = applyWeekend(start, weekendPolicy);
    let guard = 0;
    while (dates.length < cap && cursor <= stop && guard < 500) {
        dates.push(cursor.toISOString().slice(0, 10));
        cursor = stepDate(cursor, rule, weekendPolicy);
        guard += 1;
    }
    return dates;
}

function nextAfter(rule: RecurringRuleDoc, from: Date): Date {
    const parsed = parseRrule(rule.rrule);
    let cursor = new Date(from.getTime());
    let guard = 0;
    while (cursor.getTime() <= from.getTime() && guard < 400) {
        cursor = stepDate(cursor, parsed, rule.weekendPolicy);
        guard += 1;
    }
    return cursor;
}

function amountFor(data: Db, rule: RecurringRuleDoc): number {
    if (rule.amountMode === 'FORMULA' && rule.formula?.kind === 'PERCENT_OF_BALANCE') {
        const accountId = Number(rule.formula.accountId ?? 0);
        const percent = Number(rule.formula.percent ?? 0);
        return Math.abs(Math.round((accountBalance(data, accountId) * percent) / 100));
    }
    return Math.abs(rule.template.lines.reduce((sum, line) => sum + Math.abs(money(line.amountPaise)), 0) / 2);
}

function validateRuleDirection(data: Db, lines: { accountId: number; amountPaise: string }[]) {
    const withTypes = lines.map((line) => ({
        amount: money(line.amountPaise),
        type: data.accounts.find((account) => account.id === Number(line.accountId))?.type,
    }));
    const expenseLines = withTypes.filter((line) => line.type === 'EXPENSE');
    const incomeLines = withTypes.filter((line) => line.type === 'INCOME');
    const assetLines = withTypes.filter((line) => line.type === 'ASSET');

    if (expenseLines.length > 0 && incomeLines.length === 0) {
        const expenseNet = expenseLines.reduce((sum, line) => sum + line.amount, 0);
        const assetNet = assetLines.reduce((sum, line) => sum + line.amount, 0);
        if (expenseNet < 0 && assetNet > 0) {
            throw new ApiError(
                400,
                'This expense rule would add money to your account. Put the expense category under Money in and the payment account under Money out.',
                'INVALID_DIRECTION',
            );
        }
    }

    if (incomeLines.length > 0 && expenseLines.length === 0) {
        const incomeNet = incomeLines.reduce((sum, line) => sum + line.amount, 0);
        const assetNet = assetLines.reduce((sum, line) => sum + line.amount, 0);
        if (incomeNet > 0 && assetNet < 0) {
            throw new ApiError(
                400,
                'This income rule would remove money from your account. Put the receiving account under Money in and the income source under Money out.',
                'INVALID_DIRECTION',
            );
        }
    }
}

function postRule(data: Db, rule: RecurringRuleDoc, overrideAmount?: number, confirmLargeAmount = true) {
    validateRuleDirection(data, rule.template.lines);
    const lines = rule.template.lines.map((line) => ({ accountId: line.accountId, amount: money(line.amountPaise) }));
    if (overrideAmount && overrideAmount > 0 && lines.length >= 2) {
        const baseAbs = Math.max(1, Math.abs(lines[0].amount));
        for (const line of lines) {
            const sign = line.amount >= 0 ? 1 : -1;
            line.amount = sign * Math.round((Math.abs(line.amount) / baseAbs) * overrideAmount);
        }
    }
    const total = lines.reduce((sum, line) => sum + line.amount, 0);
    if (total !== 0) {
        const first = lines[0];
        const rest = lines.slice(1);
        const restTotal = rest.reduce((sum, line) => sum + line.amount, 0);
        if (first) first.amount = -restTotal;
    }
    // Scheduled occurrences inherit the confirmation captured when the
    // template was created; a manual run with a typed override amount
    // is a fresh human decision and must confirm large amounts itself.
    return postLines(
        data,
        { description: rule.template.description || rule.name, date: rule.nextRunAt, source: 'RECURRING', sourceId: rule.id },
        lines,
        { confirmLargeAmount },
    );
}

/** Materialise every run that is due, oldest first, honouring catch-up policy. */
export function runDueRules(data: Db, now = new Date()) {
    const posted: string[] = [];
    for (const rule of data.recurringRules) {
        if (!rule.isActive) continue;
        let due: Date;
        let guard = 0;
        while ((due = new Date(rule.nextRunAt)) <= now && guard < 120) {
            guard += 1;
            if (rule.endDate && due > new Date(`${rule.endDate}T23:59:59`)) {
                rule.isActive = false;
                break;
            }
            if (rule.maxRuns !== null && rule.runCount >= rule.maxRuns) {
                rule.isActive = false;
                break;
            }
            const occurrence: RecurringOccurrenceDoc = {
                id: nextKey('ro'),
                ruleId: rule.id,
                dueDate: due.toISOString(),
                status: 'PENDING',
                transactionId: null,
                amountPaise: paise(amountFor(data, rule)),
                note: null,
                error: null,
                postedAt: null,
            };
            if (rule.mode === 'AUTO_POST' && rule.catchUp !== 'LATEST') {
                const transaction = postRule(data, rule);
                occurrence.status = 'POSTED';
                occurrence.transactionId = transaction.id;
                occurrence.postedAt = new Date().toISOString();
                rule.runCount += 1;
                rule.lastRunAt = occurrence.postedAt;
                posted.push(rule.id);
            } else if (rule.mode === 'AUTO_POST' && rule.catchUp === 'LATEST') {
                // Hold only the most recent run; older ones are recorded as skipped.
                const pending = data.recurringOccurrences.filter((row) => row.ruleId === rule.id && row.status === 'PENDING');
                if (pending.length > 0) {
                    for (const row of pending) {
                        row.status = 'SKIPPED';
                        row.note = 'Superseded by a later run';
                    }
                }
            }
            data.recurringOccurrences.push(occurrence);
            rule.nextRunAt = stepDate(due, parseRrule(rule.rrule), rule.weekendPolicy).toISOString();
        }
    }
    return posted;
}

function upcomingMap(data: Db) {
    const map: Record<string, { dueDate: string; status: string }[]> = {};
    for (const occurrence of data.recurringOccurrences) {
        if (occurrence.status === 'SKIPPED') continue;
        (map[occurrence.ruleId] ??= []).push({ dueDate: occurrence.dueDate, status: occurrence.status });
    }
    for (const key of Object.keys(map)) {
        map[key] = map[key].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 5);
    }
    return map;
}

function serializeRule(rule: RecurringRuleDoc) {
    return { ...rule };
}

export async function listRecurring() {
    const data = await load();
    runDueRules(data);
    await mutate(() => undefined);
    return { data: data.recurringRules.map(serializeRule), upcoming: upcomingMap(data) };
}

export async function createRecurringRule(body: Record<string, unknown>) {
    const name = String(body.name ?? '').trim();
    if (!name) throw new ApiError(400, 'Rule name is required');
    const template = body.template as RecurringRuleDoc['template'] | undefined;
    if (!template || !Array.isArray(template.lines) || template.lines.length < 2) throw new ApiError(400, 'A rule needs at least two lines');
    const rrule = String(body.rrule ?? 'FREQ=MONTHLY');
    parseRrule(rrule);
    const startDate = body.startDate ? String(body.startDate) : new Date().toISOString().slice(0, 10);
    return mutate((data) => {
        for (const line of template.lines) {
            if (!data.accounts.some((account) => account.id === Number(line.accountId))) throw new ApiError(400, 'Unknown account in rule');
        }
        validateRuleDirection(data, template.lines);
        // A mistyped template repeats monthly (H1 matrix): confirm large
        // amounts at creation, the human decision point for every occurrence.
        assertLargeAmountConfirmed(
            template.lines.map((line) => ({ amount: money(line.amountPaise) })),
            body.confirmLargeAmount === true,
        );
        const rule: RecurringRuleDoc = {
            id: nextKey('rule'),
            name,
            template: {
                description: String(template.description ?? name),
                lines: template.lines.map((line) => ({ accountId: Number(line.accountId), amountPaise: paise(line.amountPaise), units: line.units ?? null })),
            },
            rrule,
            timezone: String(body.timezone ?? 'Asia/Kolkata'),
            startDate,
            endDate: body.endDate ? String(body.endDate) : null,
            maxRuns: body.maxRuns === undefined || body.maxRuns === null || body.maxRuns === '' ? null : Number(body.maxRuns),
            mode: body.mode === 'CONFIRM' ? 'CONFIRM' : 'AUTO_POST',
            catchUp: body.catchUp === 'LATEST' || body.catchUp === 'SKIP' ? (body.catchUp as 'LATEST' | 'SKIP') : 'ALL',
            weekendPolicy: body.weekendPolicy === 'PREV_BUSINESS' || body.weekendPolicy === 'NEXT_BUSINESS' ? (body.weekendPolicy as RecurringRuleDoc['weekendPolicy']) : 'SAME',
            amountMode: body.amountMode === 'FORMULA' || body.amountMode === 'ASK' ? (body.amountMode as RecurringRuleDoc['amountMode']) : 'FIXED',
            formula: (body.formula as RecurringRuleDoc['formula']) ?? null,
            nextRunAt: applyWeekend(new Date(startDate), String(body.weekendPolicy ?? 'SAME')).toISOString(),
            isActive: true,
            remindDaysBefore: Number(body.remindDaysBefore ?? 0),
            runCount: 0,
            lastRunAt: null,
            createdAt: new Date().toISOString(),
        };
        data.recurringRules.push(rule);
        runDueRules(data);
        return serializeRule(rule);
    });
}

export async function getRecurringRule(id: string) {
    const data = await load();
    const rule = data.recurringRules.find((row) => row.id === id);
    if (!rule) throw new ApiError(404, 'Rule not found');
    return serializeRule(rule);
}

export async function updateRecurringOccurrence(occurrenceId: string, body: Record<string, unknown>) {
    return mutate((data) => {
        const occ = data.recurringOccurrences.find((row) => row.id === occurrenceId);
        if (!occ) throw new ApiError(404, 'Occurrence not found');
        const action = String(body.action ?? '').toLowerCase();
        if (action === 'skip' || body.status === 'SKIPPED') {
            occ.status = 'SKIPPED';
            occ.note = body.note ? String(body.note) : 'Skipped';
            return occ;
        }
        const rule = data.recurringRules.find((r) => r.id === occ.ruleId);
        if (!rule) throw new ApiError(404, 'Rule not found');
        if (occ.status === 'PENDING' && (action === 'post' || action === 'confirm' || body.status === 'POSTED')) {
            const tx = postRule(
                data,
                rule,
                body.amountPaise ? money(body.amountPaise as string) : undefined,
                // No override: the template's creation-time confirmation stands.
                // With a typed override, this tap is the decision point.
                body.amountPaise ? body.confirmLargeAmount === true : true,
            );
            occ.status = 'POSTED';
            occ.transactionId = tx.id;
            occ.postedAt = new Date().toISOString();
            rule.runCount += 1;
            rule.lastRunAt = occ.postedAt;
        }
        return occ;
    });
}

export async function updateRecurringRule(id: string, body: Record<string, unknown>) {
    return mutate((data) => {
        const rule = data.recurringRules.find((row) => row.id === id);
        if (!rule) throw new ApiError(404, 'Rule not found');
        if (body.name !== undefined) rule.name = String(body.name).trim() || rule.name;
        if (body.template !== undefined) {
            const template = body.template as RecurringRuleDoc['template'];
            if (!Array.isArray(template?.lines) || template.lines.length < 2) throw new ApiError(400, 'A rule needs at least two lines');
            validateRuleDirection(data, template.lines);
            rule.template = template;
        }
        if (body.rrule !== undefined) {
            parseRrule(String(body.rrule));
            rule.rrule = String(body.rrule);
        }
        if (body.startDate !== undefined) rule.startDate = String(body.startDate);
        if (body.endDate !== undefined) rule.endDate = body.endDate ? String(body.endDate) : null;
        if (body.maxRuns !== undefined) rule.maxRuns = body.maxRuns === null || body.maxRuns === '' ? null : Number(body.maxRuns);
        if (body.mode !== undefined) rule.mode = body.mode === 'CONFIRM' ? 'CONFIRM' : 'AUTO_POST';
        if (body.catchUp !== undefined) rule.catchUp = body.catchUp as RecurringRuleDoc['catchUp'];
        if (body.weekendPolicy !== undefined) rule.weekendPolicy = body.weekendPolicy as RecurringRuleDoc['weekendPolicy'];
        if (body.amountMode !== undefined) rule.amountMode = body.amountMode as RecurringRuleDoc['amountMode'];
        if (body.formula !== undefined) rule.formula = body.formula as RecurringRuleDoc['formula'];
        if (body.remindDaysBefore !== undefined) rule.remindDaysBefore = Number(body.remindDaysBefore);
        return serializeRule(rule);
    });
}

export async function deleteRecurringRule(id: string) {
    return mutate((data) => {
        const before = data.recurringRules.length;
        data.recurringRules = data.recurringRules.filter((rule) => rule.id !== id);
        data.recurringOccurrences = data.recurringOccurrences.filter((occurrence) => occurrence.ruleId !== id);
        if (data.recurringRules.length === before) throw new ApiError(404, 'Rule not found');
        return { success: true };
    });
}

export async function recurringAction(id: string, action: string) {
    return mutate((data) => {
        const rule = data.recurringRules.find((row) => row.id === id);
        if (!rule) throw new ApiError(404, 'Rule not found');
        if (action === 'pause') {
            rule.isActive = false;
            return { success: true, isActive: false };
        }
        if (action === 'resume') {
            rule.isActive = true;
            if (new Date(rule.nextRunAt).getTime() < Date.now()) rule.nextRunAt = new Date().toISOString();
            runDueRules(data);
            return { success: true, isActive: true };
        }
        if (action === 'skip-next') {
            const next = data.recurringOccurrences
                .filter((occurrence) => occurrence.ruleId === id && occurrence.status === 'PENDING')
                .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
            if (next) {
                next.status = 'SKIPPED';
                next.note = 'Skipped';
            } else {
                data.recurringOccurrences.push({
                    id: nextKey('ro'),
                    ruleId: id,
                    dueDate: rule.nextRunAt,
                    status: 'SKIPPED',
                    transactionId: null,
                    amountPaise: paise(amountFor(data, rule)),
                    note: 'Skipped',
                    error: null,
                    postedAt: null,
                });
                rule.nextRunAt = stepDate(new Date(rule.nextRunAt), parseRrule(rule.rrule), rule.weekendPolicy).toISOString();
            }
            return { success: true };
        }
        if (action === 'run-now') {
            const postedDue = rule.nextRunAt;
            const transaction = postRule(data, rule);
            const nowIso = new Date().toISOString();
            data.recurringOccurrences.push({
                id: nextKey('ro'),
                ruleId: id,
                dueDate: postedDue,
                status: 'POSTED',
                transactionId: transaction.id,
                amountPaise: paise(amountFor(data, rule)),
                note: 'Run now',
                error: null,
                postedAt: nowIso,
            });
            rule.runCount += 1;
            rule.lastRunAt = nowIso;
            rule.nextRunAt = stepDate(new Date(postedDue), parseRrule(rule.rrule), rule.weekendPolicy).toISOString();
            return { success: true, transactionId: transaction.id, nextRunAt: rule.nextRunAt };
        }
        throw new ApiError(400, 'Unknown action');
    });
}

export async function recurringOccurrences(ruleId: string) {
    const data = await load();
    return data.recurringOccurrences
        .filter((occurrence) => occurrence.ruleId === ruleId)
        .sort((a, b) => b.dueDate.localeCompare(a.dueDate))
        .map((occurrence) => ({
            id: occurrence.id,
            dueDate: occurrence.dueDate,
            status: occurrence.status,
            transactionId: occurrence.transactionId,
            amountPaise: occurrence.amountPaise,
            note: occurrence.note,
            error: occurrence.error,
            postedAt: occurrence.postedAt,
        }));
}

export async function recurringForecast(days = 60) {
    const data = await load();
    const liquid = data.accounts
        .filter((account) => account.type === 'ASSET' && !account.isArchived && ['bank', 'savings', 'current', 'wallet', 'cash', 'other'].includes((account.subType ?? '').toLowerCase()))
        .reduce((sum, account) => sum + accountBalance(data, account.id), 0);

    const flows = new Map<string, { inflow: number; outflow: number }>();
    const addFlow = (date: string, amount: number) => {
        const entry = flows.get(date) ?? { inflow: 0, outflow: 0 };
        if (amount >= 0) entry.inflow += amount;
        else entry.outflow += -amount;
        flows.set(date, entry);
    };

    for (const occurrence of data.recurringOccurrences.filter((row) => row.status === 'PENDING')) {
        const rule = data.recurringRules.find((row) => row.id === occurrence.ruleId);
        if (!rule) continue;
        const key = occurrence.dueDate.slice(0, 10);
        for (const line of rule.template.lines) {
            const account = data.accounts.find((row) => row.id === line.accountId);
            if (account?.type === 'ASSET') addFlow(key, money(line.amountPaise));
        }
    }
    for (const rule of data.recurringRules.filter((row) => row.isActive)) {
        let cursor = new Date(rule.nextRunAt);
        const stop = Date.now() + days * DAY;
        let guard = 0;
        while (cursor.getTime() <= stop && guard < 60) {
            const key = cursor.toISOString().slice(0, 10);
            for (const line of rule.template.lines) {
                const account = data.accounts.find((row) => row.id === line.accountId);
                if (account?.type === 'ASSET') addFlow(key, money(line.amountPaise));
            }
            cursor = stepDate(cursor, parseRrule(rule.rrule), rule.weekendPolicy);
            guard += 1;
        }
    }

    const points = [];
    let balance = liquid;
    const today = new Date();
    for (let offset = 0; offset <= days; offset += 1) {
        const date = new Date(today.getTime() + offset * DAY).toISOString().slice(0, 10);
        const flow = flows.get(date) ?? { inflow: 0, outflow: 0 };
        balance += flow.inflow - flow.outflow;
        points.push({ date, balance: balance / 100, inflow: flow.inflow / 100, outflow: flow.outflow / 100 });
    }
    return points;
}

export async function recurringSuggestions() {
    const data = await load();
    const groups = new Map<string, { dates: Date[]; transactionId: number }>();
    for (const transaction of data.transactions) {
        if (transaction.status !== 'COMPLETED' || !transaction.description) continue;
        const key = transaction.description.trim().toLowerCase();
        if (key.length < 3) continue;
        const entry = groups.get(key) ?? { dates: [], transactionId: transaction.id };
        entry.dates.push(new Date(transaction.date));
        if (new Date(transaction.date) > new Date(data.transactions.find((row) => row.id === entry.transactionId)?.date ?? 0)) entry.transactionId = transaction.id;
        groups.set(key, entry);
    }

    const suggestions = [];
    for (const [key, entry] of groups) {
        if (entry.dates.length < 3) continue;
        const dates = entry.dates.sort((a, b) => a.getTime() - b.getTime());
        const gaps = dates.slice(1).map((date, index) => (date.getTime() - dates[index].getTime()) / DAY);
        const average = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
        const spread = Math.max(...gaps) - Math.min(...gaps);
        if (average < 5 || average > 45) continue;
        if (spread > average * 0.6) continue;
        const transaction = data.transactions.find((row) => row.id === entry.transactionId)!;
        const lines = data.splits.filter((split) => split.transactionId === transaction.id).map((split) => ({ accountId: split.accountId, amountPaise: paise(split.amount), units: null }));
        if (lines.length < 2) continue;
        const rrule = average <= 9 ? `FREQ=WEEKLY;INTERVAL=${Math.max(1, Math.round(average / 7))}` : `FREQ=MONTHLY;BYMONTHDAY=${dates[dates.length - 1].getDate()}`;
        suggestions.push({
            id: `sug_${key.replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`,
            description: transaction.description,
            lines,
            rrule,
            startDate: dates[dates.length - 1].toISOString().slice(0, 10),
            nextRunAt: stepDate(dates[dates.length - 1], parseRrule(rrule)).toISOString(),
            occurrences: dates.length,
            averageIntervalDays: Math.round(average * 10) / 10,
            confidence: Math.min(1, Math.round((1 - spread / Math.max(average * 2, 1)) * 100) / 100),
            recentDates: dates.slice(-4).map((date) => date.toISOString().slice(0, 10)),
        });
    }
    return suggestions.sort((a, b) => b.confidence - a.confidence).slice(0, 6);
}

export async function ruleFromTransaction(transactionId: number, body: Record<string, unknown>) {
    const data = await load();
    const transaction = data.transactions.find((row) => row.id === transactionId);
    if (!transaction) throw new ApiError(404, 'Transaction not found');
    const lines = data.splits.filter((split) => split.transactionId === transactionId).map((split) => ({ accountId: split.accountId, amountPaise: paise(split.amount), units: null }));
    if (lines.length < 2) throw new ApiError(400, 'That transaction cannot become a rule');
    return createRecurringRule({
        name: String(body.name ?? transaction.description),
        template: { description: transaction.description, lines },
        rrule: String(body.rrule ?? `FREQ=MONTHLY;BYMONTHDAY=${new Date(transaction.date).getDate()}`),
        startDate: body.startDate ? String(body.startDate) : new Date(transaction.date).toISOString().slice(0, 10),
        mode: body.mode === 'CONFIRM' ? 'CONFIRM' : 'AUTO_POST',
        remindDaysBefore: body.remindDaysBefore !== undefined ? Number(body.remindDaysBefore) : undefined,
    });
}

export async function previewRecurring(body: Record<string, unknown>) {
    const dates = previewDates(
        String(body.rrule ?? 'FREQ=MONTHLY'),
        String(body.startDate ?? new Date().toISOString().slice(0, 10)),
        body.endDate ? String(body.endDate) : null,
        String(body.weekendPolicy ?? 'SAME'),
    );
    return dates;
}

export async function estimateRecurring(body: Record<string, unknown>) {
    const data = await load();
    const formula = body.formula as Record<string, unknown> | undefined;
    const template = body.template as RecurringRuleDoc['template'] | undefined;
    const accountId = Number(formula?.accountId ?? 0);
    const bal = accountId ? accountBalance(data, accountId) : 0;
    const total =
        body.amountMode === 'FORMULA' && formula?.kind === 'PERCENT_OF_BALANCE'
            ? Math.abs(Math.round((bal * Number(formula.percent ?? 0)) / 100))
            : Math.abs(
                  Math.round(
                      ((template?.lines ?? []).reduce((s, l) => s + Math.abs(money(l.amountPaise)), 0)) / 2,
                  ),
              );
    const byId = new Map(data.accounts.map((a) => [a.id, a]));
    return {
        dueDate: String(body.startDate ?? new Date().toISOString().slice(0, 10)),
        days: 30,
        balancePaise: accountId ? paise(bal) : null,
        totalPaise: paise(total),
        requiresAmount: body.amountMode === 'ASK',
        lines: (template?.lines ?? []).map((line) => {
            const acc = byId.get(Number(line.accountId));
            const signed = money(line.amountPaise);
            return {
                accountId: Number(line.accountId),
                accountName: acc?.name ?? `Account ${line.accountId}`,
                accountType: acc?.type ?? null,
                side: signed >= 0 ? 'DEBIT' : 'CREDIT',
                amountPaise: paise(Math.abs(signed) || total),
            };
        }),
    };
}
