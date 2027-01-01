import * as SecureStore from '../../lib/secureStore';
import { detectDeviceTimeZone } from '../../lib/timezone';
import { budgetStatus, listGoals } from './budgets';
import { ensureNotification, listCards, listLoans, portfolioAnalytics } from './finance';
import {
    checkFinScript,
    isFinScript,
    runFinScript,
    type FinScriptAccount,
    type FinScriptBudget,
    type FinScriptCard,
    type FinScriptEnv,
    type FinScriptGoal,
    type FinScriptHolding,
    type FinScriptLoan,
    type FinScriptNetWorth,
    type FinScriptRecurring,
    type FinScriptTransaction,
} from './finscript';
import { ApiError, buildLedgerIndex, postLines } from './ledger';
import {
    load,
    mutate,
    nextKey,
    type AutomationDoc,
    type AutomationRunDoc,
    type Db,
} from './store';

export const MAX_POSTS_PER_RUN = 100;
export const MAX_LOGS_PER_RUN = 200;
export const MAX_STEPS_PER_RUN = 100_000;
export const MAX_SCRIPT_LENGTH = 20_000;
const MAX_RUNS_PER_AUTOMATION = 50;
const MAX_TOTAL_RUNS = 250;
const SECRET_KEY_PREFIX = 'fynd.local.automation.secret.';

export const AUTOMATION_EVENTS = [
    'transaction.created',
    'transaction.completed',
    'transaction.updated',
    'transaction.voided',
    'transaction.restored',
    'account.changed',
] as const;

export type AutomationEventName = (typeof AUTOMATION_EVENTS)[number];
const EVENT_SET = new Set<string>(AUTOMATION_EVENTS);
const TRIGGER_TYPES = new Set<AutomationDoc['triggerType']>(['MANUAL', 'SCHEDULE', 'EVENT', 'WEBHOOK']);

export interface PlannedPost {
    description: string;
    date: string;
    status?: 'DRAFT' | 'COMPLETED';
    lines: { account: string; amountPaise: number }[];
}

export interface LocalAutomationResult extends AutomationRunDoc {
    planned?: PlannedPost[];
}

export const AUTOMATION_TEMPLATES = [
    {
        id: 'pay-yourself-first',
        name: 'Pay yourself first',
        description: 'Every Monday at 9am, moves a fixed amount into your second asset account.',
        triggerType: 'SCHEDULE' as const,
        triggerConfig: { cron: '0 9 * * 1' },
        variables: { amountPaise: 500000 },
        script: `#finScript
// Move a fixed amount from your largest asset account to the next one.
let liquid = []
for a in accounts
  if a.type == "ASSET" and (a.subType == "savings" or a.subType == "cash" or a.subType == "current" or a.subType == "Bank" or a.subType == "Cash" or a.subType == "Savings")
    liquid = liquid + [a.name]
  end
end
if len(liquid) < 2
  throw "Add another asset account to move money into"
end

let from = liquid[0]
let to = liquid[1]
if vars.from != null
  from = vars.from
end
if vars.to != null
  to = vars.to
end

let amount = number(vars.amountPaise)
if amount <= 0
  throw "Set vars.amountPaise to the amount to save"
end

post("Weekly savings transfer", [
  { account: from, amount: -amount },
  { account: to, amount: amount }
], { date: today() })
log("Moved " + formatINR(amount) + " from " + from + " to " + to)`,
    },
    {
        id: 'month-end-sweep',
        name: 'Month-end sweep',
        description: 'Ends every month by sweeping cash above your buffer into your second asset account.',
        triggerType: 'SCHEDULE' as const,
        triggerConfig: { cron: '0 18 28 * *' },
        variables: { keepPaise: 1000000 },
        script: `#finScript
// Sweep everything above vars.keepPaise out of your biggest asset account.
let liquid = []
for a in accounts
  if a.type == "ASSET" and (a.subType == "savings" or a.subType == "cash" or a.subType == "current" or a.subType == "Bank" or a.subType == "Cash" or a.subType == "Savings")
    liquid = liquid + [a.name]
  end
end
if len(liquid) < 2
  throw "Add another asset account to sweep into"
end

let from = liquid[0]
let to = liquid[1]
if vars.from != null
  from = vars.from
end
if vars.to != null
  to = vars.to
end

let keep = number(vars.keepPaise)
let spare = balance(from) - keep
if spare <= 0
  log("Nothing to sweep, balance " + text(balance(from)))
else
  post("Month-end sweep", [
    { account: from, amount: -spare },
    { account: to, amount: spare }
  ], { date: today() })
  log("Swept " + formatINR(spare) + " from " + from + " to " + to)
end`,
    },
    {
        id: 'budget-watch',
        name: 'Budget watch',
        description: 'After every transaction, logs any budget running over its pace.',
        triggerType: 'EVENT' as const,
        triggerConfig: { events: ['transaction.created', 'transaction.completed'] },
        variables: { logOverPercent: 80 },
        script: `#finScript
// Log every budget that has burned through vars.logOverPercent of its limit.
let threshold = number(vars.logOverPercent)
if threshold <= 0
  threshold = 80
end

let found = 0
for b in budgets
  if b.percentUsed >= threshold
    log(b.name + " is at " + text(b.percentUsed) + "% (" + b.pace + ")")
    found = found + 1
  end
end
if found == 0
  log("Everything is on pace")
end`,
    },
    {
        id: 'payday-split',
        name: 'Payday split',
        description: 'On the 1st, splits your salary across savings, investing and fun, and tells you what is left.',
        triggerType: 'SCHEDULE' as const,
        triggerConfig: { cron: '0 7 1 * *' },
        variables: { salaryPaise: 10000000, savingsPercent: 20, investPercent: 30, from: '', to: '' },
        script: `#finScript
// Split the salary three ways the moment it lands.
let from = text(vars.from)
let savings = text(vars.to)
if from == "" or savings == ""
  let liquid = []
  for a in accounts
    if a.type == "ASSET"
      liquid = liquid + [a.name]
    end
  end
  if len(liquid) < 2
    throw "Add two asset accounts, or set vars.from and vars.to"
  end
  from = liquid[0]
  savings = liquid[1]
end

let salary = number(vars.salaryPaise)
let toSavings = round(salary * number(vars.savingsPercent) / 100)
let toInvest = round(salary * number(vars.investPercent) / 100)
let left = salary - toSavings - toInvest

post("Payday split", [
  { account: from, amount: -toSavings },
  { account: savings, amount: toSavings }
], { date: today() })
post("Payday split", [
  { account: from, amount: -toInvest },
  { account: savings, amount: toInvest }
], { date: today() })
notify("Payday split done", formatINR(toSavings) + " saved, " + formatINR(toInvest) + " invested, " + formatINR(left) + " left to spend")`,
    },
    {
        id: 'goal-top-up',
        name: 'Goal top-up',
        description: 'Every Sunday, moves whatever your goal still needs this month into its linked account.',
        triggerType: 'SCHEDULE' as const,
        triggerConfig: { cron: '0 8 * * 0' },
        variables: { goal: '' },
        script: `#finScript
// Top up one goal by its required monthly amount.
let wanted = text(vars.goal)
let target = null
if wanted == ""
  if len(goals) > 0
    target = goals[0]
  end
else
  target = goal(wanted)
end

if target == null
  log("No goals yet - create one on the Goals page")
else
  if target.status == "COMPLETED"
    log(target.name + " is already complete")
  else
    if target.requiredMonthlyPaise == null
      log(target.name + " has no target date, so there is no monthly amount to move")
    else
      if target.account == null
        log(target.name + " needs a linked account - link one on the Goals page")
      else
        goalContribute(target.name, target.requiredMonthlyPaise)
        log("Topped up " + target.name + " with " + formatINR(target.requiredMonthlyPaise))
      end
    end
  end
end`,
    },
    {
        id: 'weekly-digest',
        name: 'Weekly spending digest',
        description: 'Every Sunday evening, reports where last week’s money went and pings you if any budget slipped.',
        triggerType: 'SCHEDULE' as const,
        triggerConfig: { cron: '0 19 * * 0' },
        variables: { top: 3 },
        script: `#finScript
// A short weekly summary you can read on your phone.
let week = spending(7)
let limit = number(vars.top)
if limit <= 0
  limit = 3
end

if len(week) == 0
  log("No spending recorded in the last 7 days")
else
  let lines = []
  for row in week
    lines = lines + [row.name + " " + formatINR(row.amountPaise) + " (" + text(row.share) + "%)"]
  end
  let total = sumBy(week, "amountPaise")
  notify("Last 7 days: " + formatINR(total), join(slice(lines, 0, limit), " · "))
end

for b in budgets
  if b.pace == "OVER" or b.pace == "HARD"
    notify("Budget over", b.name + " is at " + text(b.percentUsed) + "%, " + formatINR(b.remainingPaise) + " left")
  end
end`,
    },
    {
        id: 'card-due-watch',
        name: 'Card due watch',
        description: 'Each morning, warns you about card payments due in the next three days.',
        triggerType: 'SCHEDULE' as const,
        triggerConfig: { cron: '0 8 * * *' },
        variables: { days: 3 },
        script: `#finScript
// Nudge before a credit-card due date, not after it.
let soon = number(vars.days)
if soon <= 0
  soon = 3
end

let warned = 0
for card in cards
  let billDue = card.statementDuePaise
  if billDue == null
    billDue = card.outstandingPaise
  end
  if card.daysToDue != null and card.daysToDue <= soon and billDue > 0
    notify(card.name + " bill due " + text(card.nextDue), "Bill due " + formatINR(billDue) + ", minimum " + formatINR(card.minimumDuePaise))
    warned = warned + 1
  end
end
if warned == 0
  log("No card payments due in the next " + text(soon) + " days")
end`,
    },
    {
        id: 'round-up-goal',
        name: 'Round-up spare change to goal',
        description: 'When a payment posts from your bank account, rounds up to ₹50 and moves the change into a goal.',
        triggerType: 'EVENT' as const,
        triggerConfig: { events: ['transaction.created'] },
        variables: { account: 'Slice Savings Bank', goal: 'Emergency Fund', roundToRupees: 50 },
        script: `#finScript
// Triggers on transaction.created: reads event.transaction directly!
let bankAccount = "Slice Savings Bank"
let goalName = "Emergency Fund"
let roundToRupees = 50
if vars.account != null and vars.account != ""
  bankAccount = vars.account
end
if vars.goal != null and vars.goal != ""
  goalName = vars.goal
end
if vars.roundToRupees != null and number(vars.roundToRupees) > 0
  roundToRupees = number(vars.roundToRupees)
end

let tx = event.transaction
if tx == null
  log("Run without a triggering transaction (event.type = " + event.type + ")")
else
  let paidPaise = 0
  for line in tx.lines
    // Money leaving bankAccount is a negative credit split
    if lower(line.account) == lower(bankAccount) and line.amountPaise < 0
      paidPaise = paidPaise + (-line.amountPaise)
    end
  end

  if paidPaise <= 0
    log("Transaction #" + text(tx.id) + " did not spend from " + bankAccount)
  else
    let stepPaise = paise(roundToRupees)
    let rem = paidPaise % stepPaise
    if rem > 0
      let roundUpPaise = stepPaise - rem
      goalContribute(goalName, roundUpPaise, bankAccount)
      notify("Round-up saved", "Moved " + formatINR(roundUpPaise) + " from " + bankAccount + " to " + goalName)
      log("Spent " + formatINR(paidPaise) + " -> moving " + formatINR(roundUpPaise) + " to " + goalName)
    else
      log("Already an exact multiple of ₹" + text(roundToRupees))
    end
  end
end`,
    },
];

// ---------------------------------------------------------------------------
// Cron helpers (matching backend/src/services/automation.ts semantics)
// ---------------------------------------------------------------------------

function parseCronField(field: string, min: number, max: number): Set<number> | null {
    const trimmed = field.trim();
    if (trimmed === '*') return null;
    const values = new Set<number>();
    for (const part of trimmed.split(',')) {
        const [base, stepText] = part.split('/');
        const step = stepText === undefined ? 1 : Number(stepText);
        if (!Number.isInteger(step) || step <= 0) return new Set();
        let lo = min;
        let hi = max;
        if (base === '*') {
            lo = min;
            hi = max;
        } else if (/^\d+-\d+$/.test(base)) {
            const [a, b] = base.split('-').map(Number);
            lo = a;
            hi = b;
        } else if (/^\d+$/.test(base)) {
            lo = Number(base);
            hi = stepText === undefined ? lo : max;
        } else {
            return new Set();
        }
        if (lo < min || hi > max || lo > hi) return new Set();
        for (let value = lo; value <= hi; value += step) values.add(value);
    }
    return values;
}

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const cronFormatters = new Map<string, Intl.DateTimeFormat>();

function zonedCronParts(date: Date, timeZone: string): { minute: number; hour: number; dayOfMonth: number; month: number; dayOfWeek: number } {
    let tz = timeZone || 'UTC';
    let formatter = cronFormatters.get(tz);
    if (!formatter) {
        try {
            formatter = new Intl.DateTimeFormat('en-US', {
                timeZone: tz,
                hourCycle: 'h23',
                minute: '2-digit',
                hour: '2-digit',
                day: '2-digit',
                month: '2-digit',
                weekday: 'short',
            });
        } catch {
            tz = 'UTC';
            formatter = new Intl.DateTimeFormat('en-US', {
                timeZone: tz,
                hourCycle: 'h23',
                minute: '2-digit',
                hour: '2-digit',
                day: '2-digit',
                month: '2-digit',
                weekday: 'short',
            });
        }
        cronFormatters.set(tz, formatter);
    }
    const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
    return {
        minute: Number(parts.minute),
        hour: Number(parts.hour) % 24,
        dayOfMonth: Number(parts.day),
        month: Number(parts.month),
        dayOfWeek: WEEKDAY_INDEX[parts.weekday] ?? 0,
    };
}

function isValidCronField(field: string, min: number, max: number): boolean {
    const parsed = parseCronField(field, min, max);
    return parsed === null || parsed.size > 0;
}

export function isCronExpression(expression: string): boolean {
    const parts = expression.trim().split(/\s+/);
    if (parts.length !== 5) return false;
    if (!parts.every((part) => /^[\d*,\-/]+$/.test(part))) return false;
    const [minuteField, hourField, domField, monthField, dowField] = parts;
    return (
        isValidCronField(minuteField, 0, 59) &&
        isValidCronField(hourField, 0, 23) &&
        isValidCronField(domField, 1, 31) &&
        isValidCronField(monthField, 1, 12) &&
        isValidCronField(dowField, 0, 7)
    );
}

export function shouldRunCron(expression: string, date: Date, timeZone: string = 'UTC'): boolean {
    const parts = expression.trim().split(/\s+/);
    if (parts.length !== 5) return false;
    const [minuteField, hourField, domField, monthField, dowField] = parts;
    const minutes = parseCronField(minuteField, 0, 59);
    const hours = parseCronField(hourField, 0, 23);
    const dom = parseCronField(domField, 1, 31);
    const months = parseCronField(monthField, 1, 12);
    const dowRaw = parseCronField(dowField, 0, 7);
    const dow = dowRaw === null ? null : new Set([...dowRaw].map((value) => (value === 7 ? 0 : value)));
    if ([minutes, hours, dom, months, dow].some((set) => set !== null && set.size === 0)) return false;

    const zoned = zonedCronParts(date, timeZone);
    const inSet = (set: Set<number> | null, value: number) => set === null || set.has(value);
    if (!inSet(minutes, zoned.minute) || !inSet(hours, zoned.hour) || !inSet(months, zoned.month)) return false;
    const domMatch = inSet(dom, zoned.dayOfMonth);
    const dowMatch = inSet(dow, zoned.dayOfWeek);
    if (dom !== null && dow !== null) return domMatch || dowMatch;
    return domMatch && dowMatch;
}

/**
 * Checks whether a cron schedule has a due minute since `lastRunAt` (looking
 * back at most 24 hours so reopening an offline phone catches up cleanly
 * without flooding missed historical ticks).
 */
export function isScheduleDue(
    cron: string,
    lastRunAt: string | null,
    now = new Date(),
    timeZone = detectDeviceTimeZone(),
    initialAnchor?: string | null,
): boolean {
    const nowMinute = Math.floor(now.getTime() / 60_000) * 60_000;
    const lastMs = lastRunAt ? new Date(lastRunAt).getTime() : NaN;
    const lastMinute = Number.isFinite(lastMs) ? Math.floor(lastMs / 60_000) * 60_000 : NaN;
    if (Number.isFinite(lastMinute) && lastMinute >= nowMinute) return false;
    const anchorMs = initialAnchor ? new Date(initialAnchor).getTime() : NaN;
    const anchorMinute = Number.isFinite(anchorMs) ? Math.floor(anchorMs / 60_000) * 60_000 : NaN;
    const lookbackStart = Math.max(
        nowMinute - 24 * 60 * 60_000,
        Number.isFinite(lastMinute)
            ? lastMinute + 60_000
            : Number.isFinite(anchorMinute)
              ? anchorMinute
              : nowMinute,
    );
    for (let ts = nowMinute; ts >= lookbackStart; ts -= 60_000) {
        if (shouldRunCron(cron, new Date(ts), timeZone)) return true;
    }
    return false;
}

// ---------------------------------------------------------------------------
// Secret storage (kept in SecureStore, never plain JSON in local Db)
// ---------------------------------------------------------------------------

async function loadSecrets(automationId: string): Promise<Record<string, string>> {
    try {
        const raw = await SecureStore.getItemAsync(`${SECRET_KEY_PREFIX}${automationId}`);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        const clean: Record<string, string> = {};
        for (const [key, value] of Object.entries(parsed)) {
            if (typeof value === 'string') clean[key] = value;
        }
        return clean;
    } catch {
        return {};
    }
}

async function saveSecrets(automationId: string, secrets: Record<string, string>): Promise<string[]> {
    const entries = Object.entries(secrets).filter(([k, v]) => k.trim().length > 0 && typeof v === 'string');
    if (entries.length === 0) {
        await SecureStore.deleteItemAsync(`${SECRET_KEY_PREFIX}${automationId}`);
        return [];
    }
    const obj: Record<string, string> = {};
    for (const [k, v] of entries) obj[k.trim().slice(0, 80)] = v.slice(0, 400);
    await SecureStore.setItemAsync(`${SECRET_KEY_PREFIX}${automationId}`, JSON.stringify(obj));
    return Object.keys(obj);
}

async function deleteSecrets(automationId: string): Promise<void> {
    await SecureStore.deleteItemAsync(`${SECRET_KEY_PREFIX}${automationId}`).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Validation & serialization
// ---------------------------------------------------------------------------

function ensureCollections(data: Db): void {
    if (!data.automations) data.automations = [];
    if (!data.automationRuns) data.automationRuns = [];
}

function sanitizeVariables(raw: unknown): Record<string, string | number> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(raw)) {
        const cleanKey = key.trim().slice(0, 80);
        if (!cleanKey || cleanKey === '__proto__' || cleanKey === 'constructor' || cleanKey === 'prototype') continue;
        if (typeof value === 'number' && Number.isFinite(value)) out[cleanKey] = value;
        else if (typeof value === 'string') out[cleanKey] = value.slice(0, 200);
    }
    return out;
}

function sanitizeSecrets(raw: unknown): Record<string, string> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw)) {
        const cleanKey = key.trim().slice(0, 80);
        if (!cleanKey || cleanKey === '__proto__' || cleanKey === 'constructor' || cleanKey === 'prototype') continue;
        if (typeof value === 'string') out[cleanKey] = value.slice(0, 400);
    }
    return out;
}

function validateTrigger(triggerType: AutomationDoc['triggerType'], triggerConfig: { cron?: string; events?: string[] }): void {
    if (triggerType === 'SCHEDULE') {
        const cron = typeof triggerConfig.cron === 'string' ? triggerConfig.cron.trim() : '';
        if (!cron || !isCronExpression(cron)) {
            throw new ApiError(400, 'A schedule needs a 5-field cron expression, for example 0 9 * * 1', 'INVALID_TRIGGER');
        }
    }
    if (triggerType === 'EVENT') {
        const events = Array.isArray(triggerConfig.events) ? triggerConfig.events : [];
        if (!events.length || !events.every((ev) => typeof ev === 'string' && EVENT_SET.has(ev))) {
            throw new ApiError(400, 'Pick at least one ledger event to listen to', 'INVALID_TRIGGER');
        }
    }
}

function validateScript(script: string): void {
    if (!script.trim()) {
        throw new ApiError(400, 'A script cannot be empty', 'INVALID_SCRIPT');
    }
    if (script.length > MAX_SCRIPT_LENGTH) {
        throw new ApiError(400, `Scripts are limited to ${MAX_SCRIPT_LENGTH} characters`, 'INVALID_SCRIPT');
    }
    if (!isFinScript(script)) {
        throw new ApiError(
            400,
            'Start the script with #finScript on the first line - finScript is the automation language.',
            'INVALID_SCRIPT',
        );
    }
    const check = checkFinScript(script);
    if (!check.ok) {
        throw new ApiError(400, check.error, 'INVALID_SCRIPT');
    }
}

// ---------------------------------------------------------------------------
// Snapshot builder for FinScriptEnv
// ---------------------------------------------------------------------------

async function buildFinScriptEnvSnapshot(
    data: Db,
    options: {
        now: Date;
        vars: Record<string, string | number>;
        secrets: Record<string, string>;
        event: { type: string; transactionId?: number };
        onLog: (line: string) => void;
        onPost: (entry: { description: string; date?: string; status?: string; lines: { account: string; amountPaise: bigint }[] }) => void;
        onNotify: (entry: { title: string; message: string }) => void;
    },
): Promise<FinScriptEnv> {
    const idx = buildLedgerIndex(data);
    const accounts: FinScriptAccount[] = data.accounts
        .filter((a) => !a.isArchived && !a.hardDeletedAt)
        .map((a) => ({
            name: a.name,
            type: a.type,
            subType: a.subType ?? '',
            balancePaise: idx.balancesByAccountId.get(a.id) ?? 0,
        }));

    const transactions: FinScriptTransaction[] = [...data.transactions]
        .filter((tx) => tx.status !== 'VOIDED')
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id))
        .slice(0, 500)
        .map((tx) => ({
            id: tx.id,
            date: tx.date.slice(0, 10),
            description: tx.description,
            lines: (idx.splitsByTxId.get(tx.id) ?? []).map((split) => ({
                account: idx.accountById.get(split.accountId)?.name ?? `#${split.accountId}`,
                amountPaise: split.amount,
            })),
        }));

    const triggerTx =
        options.event.transactionId !== undefined
            ? (() => {
                  const found = data.transactions.find((t) => t.id === options.event.transactionId);
                  if (!found) return null;
                  return {
                      id: found.id,
                      date: found.date.slice(0, 10),
                      description: found.description,
                      lines: (idx.splitsByTxId.get(found.id) ?? []).map((split) => ({
                          account: idx.accountById.get(split.accountId)?.name ?? `#${split.accountId}`,
                          amountPaise: split.amount,
                      })),
                  };
              })()
            : null;

    const budgets: FinScriptBudget[] = data.budgets.map((b) => {
        const status = budgetStatus(data, b, options.now);
        return {
            name: status.name,
            period: status.period,
            percentUsed: status.percentUsed,
            pace: status.pace,
            spentPaise: Number(status.totalSpentPaise),
            limitPaise: Number(status.totalLimitPaise),
            remainingPaise: Number(status.totalRemainingPaise),
            daysLeft: status.daysLeft,
        };
    });

    const [rawGoals, rawLoans, rawCards, rawPortfolio] = await Promise.all([
        listGoals().catch(() => []),
        listLoans().catch(() => []),
        listCards().catch(() => []),
        portfolioAnalytics().catch(() => ({ holdings: [] as unknown[] })),
    ]);

    const safeGoals = Array.isArray(rawGoals) ? rawGoals : [];
    const safeLoans = Array.isArray(rawLoans) ? rawLoans : [];
    const safeCards = Array.isArray(rawCards) ? rawCards : [];

    const goals: FinScriptGoal[] = safeGoals.map((g) => ({
        name: g.name,
        targetPaise: Number(g.targetAmount),
        savedPaise: Number(g.savedPaise),
        remainingPaise: Number(g.remainingPaise),
        percentComplete: g.percentComplete,
        status: g.status === 'DONE' ? 'COMPLETED' : g.status,
        targetDate: g.targetDate,
        monthsLeft: g.monthsLeft,
        requiredMonthlyPaise: g.requiredMonthlyPaise === null ? null : Number(g.requiredMonthlyPaise),
        account: g.linkedAccountName,
    }));

    const rupeeToPaise = (raw: unknown): number => {
        const n = Number(raw ?? 0);
        return Number.isFinite(n) ? Math.round(n * 100) : 0;
    };

    const loans: FinScriptLoan[] = safeLoans.map((l) => {
        const row = l as Record<string, unknown>;
        return {
            name: String(row.name ?? ''),
            principalPaise: row.loanPrincipalPaise != null ? Number(row.loanPrincipalPaise) : row.principalPaise != null ? Number(row.principalPaise) : rupeeToPaise(row.principal),
            outstandingPaise: row.outstandingPaise != null ? Number(row.outstandingPaise) : row.outstanding != null ? rupeeToPaise(row.outstanding) : rupeeToPaise(row.balance),
            interestRate: Number(row.interestRate ?? 0),
            emiPaise: row.emiPaise != null ? Number(row.emiPaise) : rupeeToPaise(row.emi),
            monthsRemaining: Number(row.monthsRemaining ?? 0),
            nextDue: typeof row.nextDue === 'string' ? row.nextDue : typeof row.dueDate === 'string' ? row.dueDate : null,
            daysToDue: typeof row.daysToDue === 'number' ? row.daysToDue : null,
            progressPercent: Number(row.progressPercent ?? 0),
        };
    });

    const cards: FinScriptCard[] = safeCards.map((c) => {
        const row = c as Record<string, unknown>;
        return {
            name: String(row.name ?? ''),
            outstandingPaise: row.outstandingPaise != null ? Number(row.outstandingPaise) : row.outstanding != null ? rupeeToPaise(row.outstanding) : rupeeToPaise(row.balance),
            creditLimitPaise: row.creditLimitPaise != null ? Number(row.creditLimitPaise) : rupeeToPaise(row.creditLimit),
            availablePaise: row.availablePaise != null ? Number(row.availablePaise) : rupeeToPaise(row.available),
            utilisationPercent: Number(row.utilisationPercent ?? 0),
            minimumDuePaise: row.minimumDuePaise != null ? Number(row.minimumDuePaise) : rupeeToPaise(row.minimumDue),
            statementDate: typeof row.statementDate === 'string' ? row.statementDate : null,
            statementBalancePaise:
                row.statementBalancePaise != null
                    ? Number(row.statementBalancePaise)
                    : row.statementBalance != null
                      ? rupeeToPaise(row.statementBalance)
                      : null,
            statementDuePaise:
                row.statementDuePaise != null
                    ? Number(row.statementDuePaise)
                    : row.statementDue != null
                      ? rupeeToPaise(row.statementDue)
                      : row.outstandingPaise != null
                        ? Number(row.outstandingPaise)
                        : rupeeToPaise(row.outstanding),
            unbilledPaise:
                row.unbilledPaise != null ? Number(row.unbilledPaise) : row.unbilled != null ? rupeeToPaise(row.unbilled) : 0,
            nextDue: typeof row.nextDue === 'string' ? row.nextDue : typeof row.dueDate === 'string' ? row.dueDate : null,
            daysToDue: typeof row.daysToDue === 'number' ? row.daysToDue : null,
        };
    });

    const holdingsRaw = Array.isArray((rawPortfolio as { holdings?: unknown[] }).holdings)
        ? ((rawPortfolio as { holdings: Record<string, unknown>[] }).holdings)
        : [];
    const totalHoldingValue = holdingsRaw.reduce((sum, h) => {
        const vp = h.valuePaise != null ? Number(h.valuePaise) : h.currentValuePaise != null ? Number(h.currentValuePaise) : rupeeToPaise(h.marketValue);
        return sum + Math.max(0, vp);
    }, 0);
    const investments: FinScriptHolding[] = holdingsRaw.map((h) => {
        const investedPaise = h.investedPaise != null ? Number(h.investedPaise) : h.costBasisPaise != null ? Number(h.costBasisPaise) : rupeeToPaise(h.invested);
        const valuePaise = h.valuePaise != null ? Number(h.valuePaise) : h.currentValuePaise != null ? Number(h.currentValuePaise) : rupeeToPaise(h.marketValue);
        const gainPaise = h.gainPaise != null ? Number(h.gainPaise) : h.unrealised != null ? rupeeToPaise(h.unrealised) : valuePaise - investedPaise;
        return {
            name: String(h.name ?? ''),
            symbol: String(h.symbol ?? ''),
            units: Number(h.units ?? 0),
            investedPaise,
            valuePaise,
            gainPaise,
            gainPercent: investedPaise > 0 ? Math.round((gainPaise / investedPaise) * 1000) / 10 : 0,
            weightPercent: totalHoldingValue > 0 ? Math.round((Math.max(0, valuePaise) / totalHoldingValue) * 1000) / 10 : 0,
        };
    });

    const rruleFrequency = (raw: string): string => {
        const match = String(raw ?? '').match(/FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)/i);
        return match ? match[1].toUpperCase() : 'MONTHLY';
    };

    const recurring: FinScriptRecurring[] = (data.recurringRules ?? []).map((r) => {
        const lines = r.template?.lines ?? [];
        const assetDelta = lines.reduce((sum, l) => {
            const acc = idx.accountById.get(l.accountId);
            return acc?.type === 'ASSET' ? sum + Number(l.amountPaise) : sum;
        }, 0);
        const hasAsset = lines.some((l) => idx.accountById.get(l.accountId)?.type === 'ASSET');
        const hasNonAsset = lines.some((l) => idx.accountById.get(l.accountId)?.type !== 'ASSET');
        const amountPaise =
            hasAsset && hasNonAsset
                ? assetDelta
                : hasAsset
                  ? 0
                  : lines.filter((l) => Number(l.amountPaise) > 0).reduce((sum, l) => sum + Number(l.amountPaise), 0);
        const firstLine = lines[0];
        return {
            name: r.name,
            amountPaise: Number.isFinite(amountPaise) ? amountPaise : 0,
            frequency: rruleFrequency(r.rrule),
            nextDate: typeof r.nextRunAt === 'string' ? r.nextRunAt.slice(0, 10) : '',
            account: firstLine ? (idx.accountById.get(firstLine.accountId)?.name ?? null) : null,
            active: Boolean(r.isActive),
        };
    });

    const assetsPaise = accounts.filter((a) => a.type === 'ASSET').reduce((sum, a) => sum + a.balancePaise, 0);
    const liabilitiesPaise = accounts.filter((a) => a.type === 'LIABILITY').reduce((sum, a) => sum + -a.balancePaise, 0);
    const netWorth: FinScriptNetWorth = {
        assetsPaise,
        liabilitiesPaise,
        netWorthPaise: assetsPaise - liabilitiesPaise,
    };

    return {
        vars: { ...options.vars },
        secrets: { ...options.secrets },
        accounts,
        budgets,
        transactions,
        event: {
            type: options.event.type,
            transactionId: options.event.transactionId,
            transaction: triggerTx,
        },
        today: options.now.toISOString().slice(0, 10),
        goals,
        loans,
        cards,
        investments,
        recurring,
        netWorth,
        log: options.onLog,
        post: options.onPost,
        notify: options.onNotify,
    };
}

// ---------------------------------------------------------------------------
// Execution (with recursion guard so automation posts never re-trigger events)
// ---------------------------------------------------------------------------

let runningDepth = 0;

export function isRunningLocalAutomation(): boolean {
    return runningDepth > 0;
}

export async function rehearseLocalFinScript(
    script: string,
    options: { now?: Date; variables?: Record<string, string | number>; event?: { type?: string; transactionId?: number } } = {},
) {
    validateScript(script);
    const now = options.now ?? new Date();
    const data = await load();
    const planned: PlannedPost[] = [];
    const notifications: { title: string; message: string }[] = [];
    const env = await buildFinScriptEnvSnapshot(data, {
        now,
        vars: sanitizeVariables(options.variables),
        secrets: {},
        event: { type: options.event?.type ?? 'MANUAL', transactionId: options.event?.transactionId },
        onLog: () => undefined,
        onPost: (entry) => {
            if (planned.length >= MAX_POSTS_PER_RUN) return;
            planned.push({
                description: entry.description,
                date: entry.date ?? now.toISOString().slice(0, 10),
                status: entry.status === 'DRAFT' ? 'DRAFT' : 'COMPLETED',
                lines: entry.lines.map((line) => ({ account: line.account, amountPaise: Number(line.amountPaise) })),
            });
        },
        onNotify: (entry) => {
            if (notifications.length >= 20) return;
            notifications.push(entry);
        },
    });
    const result = runFinScript(script, env, { maxSteps: MAX_STEPS_PER_RUN, maxWallMs: 2_000 });
    return {
        logs: result.logs.slice(0, MAX_LOGS_PER_RUN),
        error: result.error,
        planned,
        notifications,
        dryRun: true as const,
    };
}

export async function runLocalAutomation(options: {
    automationId: string;
    trigger: string;
    dryRun?: boolean;
    event?: { type: string; transactionId?: number };
}): Promise<LocalAutomationResult> {
    const startMs = Date.now();
    const now = new Date();
    const dryRun = Boolean(options.dryRun);
    const snapshot = await load();
    ensureCollections(snapshot);
    const automation = snapshot.automations!.find((row) => row.id === options.automationId && !row.archivedAt);
    if (!automation) throw new ApiError(404, 'Automation not found', 'AUTOMATION_NOT_FOUND');

    const secrets = dryRun ? {} : await loadSecrets(automation.id);
    const planned: PlannedPost[] = [];
    const notifications: { title: string; message: string }[] = [];

    const env = await buildFinScriptEnvSnapshot(snapshot, {
        now,
        vars: automation.variables,
        secrets,
        event: options.event ?? { type: dryRun ? 'DRY_RUN' : options.trigger },
        onLog: () => undefined,
        onPost: (entry) => {
            if (planned.length >= MAX_POSTS_PER_RUN) return;
            planned.push({
                description: entry.description,
                date: entry.date ?? now.toISOString().slice(0, 10),
                status: entry.status === 'DRAFT' ? 'DRAFT' : 'COMPLETED',
                lines: entry.lines.map((line) => ({ account: line.account, amountPaise: Number(line.amountPaise) })),
            });
        },
        onNotify: (entry) => {
            if (notifications.length >= 20) return;
            notifications.push(entry);
        },
    });

    const exec = runFinScript(automation.script, env, { maxSteps: MAX_STEPS_PER_RUN, maxWallMs: 2_000 });
    const logs = exec.logs.slice(0, MAX_LOGS_PER_RUN);
    let runError = exec.error;
    let committedRun: AutomationRunDoc | null = null;
    const postedIds: number[] = [];

    const appendRunRecord = (
        data: Db,
        status: AutomationRunDoc['status'],
        errorText: string | null,
        txIds: number[],
        createdAt: string,
        durationMs: number,
    ): AutomationRunDoc => {
        ensureCollections(data);
        const run: AutomationRunDoc = {
            id: nextKey('autorun'),
            automationId: automation.id,
            trigger: dryRun ? 'DRY_RUN' : options.trigger,
            status,
            logs,
            error: errorText,
            transactionIds: txIds,
            durationMs,
            isDryRun: dryRun,
            createdAt,
        };
        data.automationRuns!.unshift(run);

        let perCount = 0;
        data.automationRuns = data.automationRuns!.filter((row) => {
            if (row.automationId === automation.id) {
                perCount += 1;
                return perCount <= MAX_RUNS_PER_AUTOMATION;
            }
            return true;
        });
        if (data.automationRuns.length > MAX_TOTAL_RUNS) {
            data.automationRuns.length = MAX_TOTAL_RUNS;
        }

        const live = data.automations!.find((row) => row.id === automation.id);
        if (live && !dryRun) {
            live.lastRunAt = createdAt;
            live.lastRunStatus = status;
            live.failCount = status === 'FAILED' ? live.failCount + 1 : 0;
            live.updatedAt = createdAt;
        }
        return run;
    };

    if (!dryRun && !runError) {
        runningDepth += 1;
        try {
            committedRun = await mutate((data) => {
                ensureCollections(data);
                // Enforce global pause switch inside the commit boundary itself.
                if (data.meta?.automationPaused === 'true') {
                    return appendRunRecord(data, 'SKIPPED', 'Automations are paused', [], now.toISOString(), Math.max(0, Date.now() - startMs));
                }
                const txIds: number[] = [];
                const resolvedPosts = planned.map((post) => {
                    const lines = post.lines.map((line) => {
                        const account = data.accounts.find(
                            (a) => !a.hardDeletedAt && a.name.toLowerCase() === line.account.trim().toLowerCase(),
                        );
                        if (!account) {
                            throw new Error(`Account "${line.account}" was not found`);
                        }
                        if (!Number.isSafeInteger(line.amountPaise)) {
                            throw new Error(`Invalid amount for "${line.account}"`);
                        }
                        return { accountId: account.id, amount: line.amountPaise };
                    });
                    if (lines.length < 2) {
                        throw new Error(`Post "${post.description}" needs at least 2 lines`);
                    }
                    const sum = lines.reduce((acc, l) => acc + l.amount, 0);
                    if (sum !== 0) {
                        throw new Error(`Post "${post.description}" is unbalanced (sum ${sum} paise)`);
                    }
                    return {
                        description: post.description.trim() || automation.name,
                        date: post.date || now.toISOString().slice(0, 10),
                        status: post.status === 'DRAFT' ? ('DRAFT' as const) : ('COMPLETED' as const),
                        lines,
                    };
                });

                for (const post of resolvedPosts) {
                    const tx = postLines(
                        data,
                        {
                            description: post.description,
                            date: post.date,
                            status: post.status,
                            source: 'AUTOMATION',
                            sourceId: automation.id,
                        },
                        post.lines,
                    );
                    txIds.push(tx.id);
                }

                for (const note of notifications) {
                    ensureNotification(data, {
                        type: 'AUTOMATION',
                        title: note.title.slice(0, 120),
                        body: note.message.slice(0, 500),
                        href: `/automations/${automation.id}`,
                    });
                }

                // Commit posts, notifications, run history, and checkpoint atomically.
                return appendRunRecord(data, 'OK', null, txIds, now.toISOString(), Math.max(0, Date.now() - startMs));
            });
            if (committedRun.status === 'OK') {
                postedIds.push(...committedRun.transactionIds);
            }
        } catch (error) {
            runError = error instanceof Error ? error.message : String(error);
            postedIds.length = 0;
        } finally {
            runningDepth = Math.max(0, runningDepth - 1);
            flushQueuedLedgerEvents();
        }
    }

    const durationMs = Math.max(0, Date.now() - startMs);
    const status: AutomationRunDoc['status'] = runError ? 'FAILED' : dryRun ? 'DRY_RUN' : 'OK';
    const createdAt = now.toISOString();

    const runRecord =
        committedRun ??
        (await mutate((data) => appendRunRecord(data, status, runError, postedIds, createdAt, durationMs)));

    return dryRun ? { ...runRecord, planned } : runRecord;
}

const queuedLedgerEvents: Array<{ eventName: AutomationEventName; transactionId?: number }> = [];

function flushQueuedLedgerEvents(): void {
    if (runningDepth > 0 || queuedLedgerEvents.length === 0) return;
    const batch = queuedLedgerEvents.splice(0, queuedLedgerEvents.length);
    for (const item of batch) {
        void emitLocalAutomationEvent(item.eventName, item.transactionId);
    }
}

/**
 * Fires any active local EVENT automations subscribed to `eventName`.
 * Safe to invoke after ledger mutations; never throws and queues unrelated events while a run commits.
 */
export async function emitLocalAutomationEvent(
    eventName: AutomationEventName,
    transactionId?: number,
): Promise<void> {
    if (runningDepth > 0) {
        if (queuedLedgerEvents.length < 100) {
            queuedLedgerEvents.push({ eventName, transactionId });
        }
        return;
    }
    try {
        const data = await load();
        if (data.meta?.automationPaused === 'true') return;
        const matching = (data.automations ?? []).filter(
            (row) =>
                !row.archivedAt &&
                row.isActive &&
                row.triggerType === 'EVENT' &&
                Array.isArray(row.triggerConfig?.events) &&
                row.triggerConfig.events.includes(eventName),
        );
        for (const automation of matching) {
            await runLocalAutomation({
                automationId: automation.id,
                trigger: `EVENT:${eventName}`,
                event: { type: eventName, transactionId },
            }).catch(() => undefined);
        }
    } catch {
        // Automations must never break primary ledger writes.
    }
}

/**
 * Best-effort foreground sweep for local SCHEDULE automations.
 * Runs any active schedule whose cron matched at least once since its last run
 * (bounded to a 24-hour lookback window).
 */
let sweepPromise: Promise<{ checked: number; ran: number; failed: number }> | null = null;

export async function sweepDueLocalAutomations(now = new Date()): Promise<{ checked: number; ran: number; failed: number }> {
    if (sweepPromise) return sweepPromise;
    const task = (async () => {
        if (runningDepth > 0) return { checked: 0, ran: 0, failed: 0 };
        const data = await load();
        if (data.meta?.automationPaused === 'true') return { checked: 0, ran: 0, failed: 0 };
        const tz = detectDeviceTimeZone();
        const scheduled = (data.automations ?? []).filter(
            (row) => !row.archivedAt && row.isActive && row.triggerType === 'SCHEDULE' && Boolean(row.triggerConfig?.cron),
        );
        let ran = 0;
        let failed = 0;
        for (const automation of scheduled) {
            const cron = automation.triggerConfig.cron?.trim() ?? '';
            if (!cron || !isScheduleDue(cron, automation.lastRunAt, now, tz, automation.createdAt)) continue;
            const result = await runLocalAutomation({
                automationId: automation.id,
                trigger: 'SCHEDULE',
                event: { type: 'SCHEDULE' },
            });
            ran += 1;
            if (result.status === 'FAILED') failed += 1;
        }
        return { checked: scheduled.length, ran, failed };
    })();
    sweepPromise = task.finally(() => {
        sweepPromise = null;
    });
    return sweepPromise;
}

// ---------------------------------------------------------------------------
// Public REST-mirror API
// ---------------------------------------------------------------------------

export function listAutomationTemplates() {
    return AUTOMATION_TEMPLATES.map((template) => ({
        ...template,
        limits: { maxPosts: MAX_POSTS_PER_RUN, maxSteps: MAX_STEPS_PER_RUN, maxLogs: MAX_LOGS_PER_RUN },
    }));
}

export async function getAutomationSettings() {
    const data = await load();
    return { paused: data.meta?.automationPaused === 'true' };
}

export async function updateAutomationSettings(body: Record<string, unknown>) {
    if (typeof body.paused !== 'boolean') {
        throw new ApiError(400, 'paused must be a boolean', 'VALIDATION_ERROR');
    }
    const paused = body.paused;
    await mutate((data) => {
        data.meta.automationPaused = paused ? 'true' : 'false';
    });
    return { paused };
}

export async function listLocalAutomations() {
    const data = await load();
    ensureCollections(data);
    const automations = data
        .automations!.filter((row) => !row.archivedAt)
        .sort((a, b) => Number(b.isActive) - Number(a.isActive) || (a.updatedAt < b.updatedAt ? 1 : -1));
    return {
        paused: data.meta?.automationPaused === 'true',
        automations,
    };
}

export async function getLocalAutomation(id: string) {
    const data = await load();
    ensureCollections(data);
    const automation = data.automations!.find((row) => row.id === id && !row.archivedAt);
    if (!automation) throw new ApiError(404, 'Automation not found', 'AUTOMATION_NOT_FOUND');
    const runs = data.automationRuns!.filter((run) => run.automationId === id).slice(0, 20);
    return { automation, runs };
}

export async function getLocalAutomationRuns(id: string, limit = 25) {
    const data = await load();
    ensureCollections(data);
    const automation = data.automations!.find((row) => row.id === id);
    if (!automation) throw new ApiError(404, 'Automation not found', 'AUTOMATION_NOT_FOUND');
    const cap = Math.min(100, Math.max(1, Number(limit) || 25));
    return data.automationRuns!.filter((run) => run.automationId === id).slice(0, cap);
}

export async function createLocalAutomation(body: Record<string, unknown>) {
    const name = String(body.name ?? '').trim().slice(0, 80);
    if (!name) throw new ApiError(400, 'Automation name is required', 'VALIDATION_ERROR');
    const description = body.description != null ? String(body.description).trim().slice(0, 500) || null : null;
    const rawTriggerType = String(body.triggerType ?? 'MANUAL').toUpperCase() as AutomationDoc['triggerType'];
    if (!TRIGGER_TYPES.has(rawTriggerType)) {
        throw new ApiError(400, 'Invalid trigger type', 'INVALID_TRIGGER');
    }
    const rawConfig = (body.triggerConfig && typeof body.triggerConfig === 'object' ? body.triggerConfig : {}) as Record<string, unknown>;
    const triggerConfig: { cron?: string; events?: string[] } = {};
    if (typeof rawConfig.cron === 'string') triggerConfig.cron = rawConfig.cron.trim();
    if (Array.isArray(rawConfig.events)) triggerConfig.events = rawConfig.events.filter((e): e is string => typeof e === 'string');
    validateTrigger(rawTriggerType, triggerConfig);

    const script = String(body.script ?? '').trim();
    validateScript(script);

    const variables = sanitizeVariables(body.variables);
    const secrets = sanitizeSecrets(body.secrets);
    const isActive = Boolean(body.isActive);
    const now = new Date().toISOString();

    const id = await mutate((data) => {
        ensureCollections(data);
        const newId = nextKey('auto');
        data.automations!.push({
            id: newId,
            name,
            description,
            triggerType: rawTriggerType,
            triggerConfig,
            script,
            variables,
            secretKeys: Object.keys(secrets),
            isActive,
            failCount: 0,
            lastRunAt: null,
            lastRunStatus: null,
            archivedAt: null,
            createdAt: now,
            updatedAt: now,
        });
        return newId;
    });

    if (Object.keys(secrets).length > 0) {
        let secretKeys: string[];
        try {
            secretKeys = await saveSecrets(id, secrets);
            await mutate((data) => {
                const row = data.automations?.find((item) => item.id === id);
                if (row) row.secretKeys = secretKeys;
            });
        } catch (error) {
            await deleteSecrets(id);
            await mutate((data) => {
                if (data.automations) {
                    data.automations = data.automations.filter((item) => item.id !== id);
                }
            }).catch(() => undefined);
            throw error;
        }
    }

    const created = await getLocalAutomation(id);
    return { ...created.automation, webhookSecret: null };
}

export async function updateLocalAutomation(id: string, body: Record<string, unknown>) {
    const hasChanges = Object.keys(body).length > 0;
    if (!hasChanges) throw new ApiError(400, 'Nothing to update', 'VALIDATION_ERROR');

    const snapshot = await load();
    ensureCollections(snapshot);
    const existing = snapshot.automations!.find((row) => row.id === id && !row.archivedAt);
    if (!existing) throw new ApiError(404, 'Automation not found', 'AUTOMATION_NOT_FOUND');

    const nextTriggerType =
        body.triggerType !== undefined
            ? (String(body.triggerType).toUpperCase() as AutomationDoc['triggerType'])
            : existing.triggerType;
    if (!TRIGGER_TYPES.has(nextTriggerType)) {
        throw new ApiError(400, 'Invalid trigger type', 'INVALID_TRIGGER');
    }
    const rawConfig =
        body.triggerConfig !== undefined && body.triggerConfig && typeof body.triggerConfig === 'object'
            ? (body.triggerConfig as Record<string, unknown>)
            : body.triggerType !== undefined
              ? {}
              : (existing.triggerConfig as Record<string, unknown>);
    const nextTriggerConfig: { cron?: string; events?: string[] } = {};
    if (typeof rawConfig.cron === 'string') nextTriggerConfig.cron = rawConfig.cron.trim();
    if (Array.isArray(rawConfig.events)) nextTriggerConfig.events = rawConfig.events.filter((e): e is string => typeof e === 'string');
    validateTrigger(nextTriggerType, nextTriggerConfig);

    if (body.script !== undefined) {
        validateScript(String(body.script).trim());
    }

    let nextName: string | undefined;
    if (body.name !== undefined) {
        nextName = String(body.name).trim().slice(0, 80);
        if (!nextName) throw new ApiError(400, 'Automation name is required', 'VALIDATION_ERROR');
    }

    const previousSecrets = body.secrets !== undefined ? await loadSecrets(id) : null;
    const secretKeys =
        body.secrets !== undefined ? await saveSecrets(id, sanitizeSecrets(body.secrets)) : existing.secretKeys;

    let updated: AutomationDoc;
    try {
        updated = await mutate((data) => {
            ensureCollections(data);
            const row = data.automations!.find((item) => item.id === id && !item.archivedAt);
            if (!row) throw new ApiError(404, 'Automation not found', 'AUTOMATION_NOT_FOUND');
            if (nextName !== undefined) row.name = nextName;
            if (body.description !== undefined) {
                row.description = body.description === null ? null : String(body.description).trim().slice(0, 500) || null;
            }
            if (body.triggerType !== undefined || body.triggerConfig !== undefined) {
                row.triggerType = nextTriggerType;
                row.triggerConfig = nextTriggerConfig;
            }
            if (body.script !== undefined) row.script = String(body.script).trim();
            if (body.variables !== undefined) row.variables = sanitizeVariables(body.variables);
            if (body.secrets !== undefined) row.secretKeys = secretKeys;
            if (body.isActive !== undefined) row.isActive = Boolean(body.isActive);
            row.updatedAt = new Date().toISOString();
            return row;
        });
    } catch (error) {
        if (previousSecrets !== null) {
            await saveSecrets(id, previousSecrets).catch(() => undefined);
        }
        throw error;
    }

    return updated;
}

export async function archiveLocalAutomation(id: string) {
    await mutate((data) => {
        ensureCollections(data);
        const row = data.automations!.find((item) => item.id === id && !item.archivedAt);
        if (!row) throw new ApiError(404, 'Automation not found', 'AUTOMATION_NOT_FOUND');
        row.isActive = false;
        row.archivedAt = new Date().toISOString();
        row.updatedAt = row.archivedAt;
        row.secretKeys = [];
    });
    await deleteSecrets(id);
    return { ok: true };
}
