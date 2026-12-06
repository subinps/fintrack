import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { badRequest, parseBody, readLimiter, writeLimiter } from '../lib/validation';
import {
    decryptSecrets,
    encryptSecrets,
    isCronExpression,
    runAutomation,
    runAutomationSweep,
    rehearseFinScript,
    MAX_POSTS_PER_RUN,
    MAX_STEPS_PER_RUN,
    MAX_LOGS_PER_RUN,
} from '../services/automation';
import { isFinScript, checkFinScript } from '../services/finscript';
import { logger } from '../lib/logger';

const router = Router();

const triggerTypeSchema = z.enum(['MANUAL', 'SCHEDULE', 'EVENT', 'WEBHOOK']);
const eventSchema = z.enum([
    'transaction.created',
    'transaction.updated',
    'transaction.voided',
    'transaction.restored',
    'transaction.completed',
    'account.changed',
]);

const scriptSchema = z.string().trim().min(1, 'A script cannot be empty').max(20_000, 'Scripts are limited to 20,000 characters');
const MAX_SCRIPT_LENGTH = 20_000;
const variablesSchema = z.record(z.string(), z.union([z.string().max(200), z.number()])).default({});
const secretsSchema = z.record(z.string(), z.string().max(400)).default({});
const triggerConfigSchema = z.record(z.string(), z.unknown()).default({});

const automationFields = {
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(500).nullish(),
    triggerType: triggerTypeSchema.default('MANUAL'),
    triggerConfig: triggerConfigSchema,
    script: scriptSchema,
    variables: variablesSchema,
    secrets: secretsSchema,
    isActive: z.boolean().default(false),
};

function validateTrigger(
    triggerType: string,
    triggerConfig: Record<string, unknown>
): { ok: true } | { ok: false; error: string; field: string } {
    if (triggerType === 'SCHEDULE') {
        const cron = typeof triggerConfig.cron === 'string' ? triggerConfig.cron.trim() : '';
        if (!cron || !isCronExpression(cron)) {
            return { ok: false, error: 'A schedule needs a 5-field cron expression, for example 0 9 * * 1', field: 'triggerConfig.cron' };
        }
    }
    if (triggerType === 'EVENT') {
        const events = Array.isArray(triggerConfig.events) ? triggerConfig.events : [];
        if (!events.length || !events.every((event) => eventSchema.safeParse(event).success)) {
            return { ok: false, error: 'Pick at least one ledger event to listen to', field: 'triggerConfig.events' };
        }
    }
    return { ok: true };
}

const createSchema = z.object(automationFields);
const updateSchema = z
    .object({
        name: automationFields.name.optional(),
        description: automationFields.description,
        triggerType: triggerTypeSchema.optional(),
        triggerConfig: z.record(z.string(), z.unknown()).optional(),
        script: scriptSchema.optional(),
        variables: variablesSchema.optional(),
        secrets: secretsSchema.optional(),
        isActive: z.boolean().optional(),
    })
    .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });

const runSchema = z.object({ dryRun: z.boolean().optional() }).default({});

const json = (value: Record<string, unknown> | Record<string, string | number>): Prisma.InputJsonValue =>
    value as Prisma.InputJsonValue;

type AutomationRow = {
    id: string;
    name: string;
    description: string | null;
    triggerType: string;
    triggerConfig: unknown;
    script: string;
    variables: unknown;
    encryptedSecrets: string | null;
    secretsIv: string | null;
    isActive: boolean;
    failCount: number;
    lastRunAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
};

const serialise = (row: AutomationRow, lastRun?: { status: string; createdAt: Date } | null) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    triggerType: row.triggerType,
    triggerConfig: row.triggerConfig ?? {},
    script: row.script,
    variables: row.variables ?? {},
    secretKeys: Object.keys(decryptSecrets(row.encryptedSecrets, row.secretsIv)),
    isActive: row.isActive,
    failCount: row.failCount,
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
    lastRunStatus: lastRun?.status ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
});

const serialiseRun = (run: {
    id: string;
    trigger: string;
    status: string;
    logs: unknown;
    error: string | null;
    transactionIds: number[];
    durationMs: number;
    isDryRun: boolean;
    createdAt: Date;
}) => ({
    id: run.id,
    trigger: run.trigger,
    status: run.status,
    logs: Array.isArray(run.logs) ? (run.logs as string[]) : [],
    error: run.error,
    transactionIds: run.transactionIds,
    durationMs: run.durationMs,
    isDryRun: run.isDryRun,
    createdAt: run.createdAt.toISOString(),
});

async function nextVersion(automationId: string): Promise<number> {
    const latest = await prisma.automationVersion.findFirst({
        where: { automationId },
        orderBy: { version: 'desc' },
        select: { version: true },
    });
    return (latest?.version ?? 0) + 1;
}

const hashSecret = (secret: string) => crypto.createHash('sha256').update(secret).digest('hex');

// Webhook trigger: unauthenticated by design, keyed by the automation's own secret.
router.post('/hooks/:id', writeLimiter, async (req, res) => {
    const id = String(req.params.id);
    const key = String(req.header('x-automation-key') ?? '');
    if (!key) return res.status(401).json({ error: 'Missing x-automation-key header', code: 'UNAUTHORIZED' });

    const automation = await prisma.automation.findUnique({
        where: { id },
        select: { id: true, userId: true, triggerType: true, isActive: true, archivedAt: true, webhookSecretHash: true },
    });
    if (!automation || automation.archivedAt || automation.triggerType !== 'WEBHOOK') {
        return res.status(404).json({ error: 'Webhook not found', code: 'NOT_FOUND' });
    }
    const expected = automation.webhookSecretHash ?? '';
    const provided = hashSecret(key);
    if (!expected || expected.length !== provided.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided))) {
        return res.status(401).json({ error: 'Invalid automation key', code: 'UNAUTHORIZED' });
    }
    if (!automation.isActive) return res.status(409).json({ error: 'Automation is paused', code: 'AUTOMATION_PAUSED' });

    const result = await runAutomation({ automationId: automation.id, userId: automation.userId, trigger: 'WEBHOOK' });
    res.status(result.status === 'FAILED' ? 422 : 200).json({ data: result });
});

router.use(authenticateToken);

/** Starter scripts for the empty state; they only reference accounts by name. */
const TEMPLATES = [
    {
        id: 'pay-yourself-first',
        name: 'Pay yourself first',
        description: 'Every Monday at 9am, moves a fixed amount into your second asset account.',
        triggerType: 'SCHEDULE',
        triggerConfig: { cron: '0 9 * * 1' },
        variables: { amountPaise: 500000 },
        script: `#finScript
// Move a fixed amount from your largest asset account to the next one.
let liquid = []
for a in accounts
  if a.type == "ASSET" and (a.subType == "Bank" or a.subType == "Cash" or a.subType == "Savings")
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
        triggerType: 'SCHEDULE',
        triggerConfig: { cron: '0 18 28 * *' },
        variables: { keepPaise: 1000000 },
        script: `#finScript
// Sweep everything above vars.keepPaise out of your biggest asset account.
let liquid = []
for a in accounts
  if a.type == "ASSET" and (a.subType == "Bank" or a.subType == "Cash" or a.subType == "Savings")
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
        triggerType: 'EVENT',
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
        triggerType: 'SCHEDULE',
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
        triggerType: 'SCHEDULE',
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
  log("No goals yet — create one on the Goals page")
else
  if target.status == "COMPLETED"
    log(target.name + " is already complete")
  else
    if target.requiredMonthlyPaise == null
      log(target.name + " has no target date, so there is no monthly amount to move")
    else
      if target.account == null
        log(target.name + " needs a linked account — link one on the Goals page")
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
        triggerType: 'SCHEDULE',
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
  if b.pace == "HARD"
    notify("Budget over", b.name + " is at " + text(b.percentUsed) + "%, " + formatINR(b.remainingPaise) + " left")
  end
end`,
    },
    {
        id: 'card-due-watch',
        name: 'Card due watch',
        description: 'Each morning, warns you about card payments due in the next three days.',
        triggerType: 'SCHEDULE',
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
  if card.daysToDue != null and card.daysToDue <= soon
    notify(card.name + " is due " + text(card.nextDue), "Minimum " + formatINR(card.minimumDuePaise) + ", outstanding " + formatINR(card.outstandingPaise))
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
        triggerType: 'EVENT',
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

router.get('/templates', readLimiter, (_req, res) => {
    res.json({
        data: TEMPLATES.map((template) => ({
            ...template,
            limits: { maxPosts: MAX_POSTS_PER_RUN, maxSteps: MAX_STEPS_PER_RUN, maxLogs: MAX_LOGS_PER_RUN },
        })),
    });
});

/**
 * Dry-run a finScript snippet against the caller's real data without posting
 * anything. Powers the live sandbox on the finScript manual page.
 */
router.post('/finscript/eval', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(
        z.object({
            script: z.string().min(1).max(MAX_SCRIPT_LENGTH),
            variables: variablesSchema.optional(),
            event: z
                .object({
                    type: z.string().max(40).optional(),
                    transactionId: z.number().int().positive().optional(),
                })
                .optional(),
        }),
        req.body
    );
    if (!parsed.ok) return res.status(400).json(parsed.error);
    if (!isFinScript(parsed.data.script)) {
        return res.status(400).json({ error: 'Start the script with a #finScript line', code: 'NOT_FINSCRIPT' });
    }
    const check = checkFinScript(parsed.data.script);
    if (!check.ok) return res.status(400).json({ error: check.error, code: 'PARSE_ERROR' });

    const now = new Date();
    try {
        const result = await rehearseFinScript(req.user!.id, parsed.data.script, {
            now,
            variables: parsed.data.variables,
            event: parsed.data.event
                ? {
                      type: parsed.data.event.type ?? 'MANUAL',
                      transactionId: parsed.data.event.transactionId,
                  }
                : undefined,
        });
        res.json({
            data: {
                logs: result.logs,
                error: result.error,
                planned: result.planned,
                notifications: result.notifications,
                dryRun: true,
            },
        });
    } catch (error) {
        logger.warn({ error }, 'finscript eval failed');
        res.status(500).json({ error: 'Could not run the script', code: 'EVAL_FAILED' });
    }
});

router.get('/settings', readLimiter, async (req: AuthRequest, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { automationPaused: true } });
    res.json({ data: { paused: Boolean(user?.automationPaused) } });
});

router.patch('/settings', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(z.object({ paused: z.boolean() }), req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    await prisma.user.update({ where: { id: req.user!.id }, data: { automationPaused: parsed.data.paused } });
    res.json({ data: { paused: parsed.data.paused } });
});

router.get('/', readLimiter, async (req: AuthRequest, res) => {
    const [automations, user] = await Promise.all([
        prisma.automation.findMany({
            where: { userId: req.user!.id, archivedAt: null },
            orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
            include: { runs: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, createdAt: true } } },
        }),
        prisma.user.findUnique({ where: { id: req.user!.id }, select: { automationPaused: true } }),
    ]);
    res.json({
        data: {
            paused: Boolean(user?.automationPaused),
            automations: automations.map((row) => serialise(row, row.runs[0] ?? null)),
        },
    });
});

router.post('/', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(createSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    const triggerCheck = validateTrigger(parsed.data.triggerType, parsed.data.triggerConfig);
    if (!triggerCheck.ok) return badRequest(res, triggerCheck.error, 'INVALID_TRIGGER', { field: triggerCheck.field });

    if (!isFinScript(parsed.data.script)) {
        return badRequest(
            res,
            'Start the script with #finScript on the first line — finScript is the automation language.',
            'INVALID_SCRIPT',
            { field: 'script' }
        );
    }
    const check = checkFinScript(parsed.data.script);
    if (!check.ok) return badRequest(res, check.error, 'INVALID_SCRIPT', { field: 'script' });

    const secretSource = parsed.data.triggerType === 'WEBHOOK' ? crypto.randomBytes(24).toString('base64url') : null;
    const encrypted = Object.keys(parsed.data.secrets).length ? encryptSecrets(parsed.data.secrets) : null;

    const created = await prisma.automation.create({
        data: {
            userId: req.user!.id,
            name: parsed.data.name,
            description: parsed.data.description ?? null,
            triggerType: parsed.data.triggerType,
            triggerConfig: json(parsed.data.triggerConfig),
            script: parsed.data.script,
            variables: json(parsed.data.variables),
            encryptedSecrets: encrypted?.encryptedSecrets ?? null,
            secretsIv: encrypted?.secretsIv ?? null,
            isActive: parsed.data.isActive,
            webhookSecretHash: secretSource ? hashSecret(secretSource) : null,
            versions: {
                create: {
                    version: 1,
                    script: parsed.data.script,
                    variables: json(parsed.data.variables),
                    triggerConfig: json(parsed.data.triggerConfig),
                    createdBy: 'USER',
                },
            },
        },
    });

    res.status(201).json({ data: { ...serialise(created), webhookSecret: secretSource } });
});

router.get('/:id', readLimiter, async (req: AuthRequest, res) => {
    const automation = await prisma.automation.findFirst({
        where: { id: req.params.id, userId: req.user!.id },
        include: {
            versions: { orderBy: { version: 'desc' }, take: 20 },
            runs: { orderBy: { createdAt: 'desc' }, take: 20 },
        },
    });
    if (!automation || automation.archivedAt) {
        return res.status(404).json({ error: 'Automation not found', code: 'AUTOMATION_NOT_FOUND' });
    }
    res.json({
        data: {
            automation: serialise(automation, automation.runs[0] ?? null),
            versions: automation.versions.map((version) => ({
                id: version.id,
                version: version.version,
                script: version.script,
                variables: version.variables,
                triggerConfig: version.triggerConfig,
                createdBy: version.createdBy,
                createdAt: version.createdAt.toISOString(),
            })),
            runs: automation.runs.map(serialiseRun),
        },
    });
});

router.patch('/:id', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(updateSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    const existing = await prisma.automation.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!existing || existing.archivedAt) {
        return res.status(404).json({ error: 'Automation not found', code: 'AUTOMATION_NOT_FOUND' });
    }

    const triggerType = parsed.data.triggerType ?? existing.triggerType;
    const triggerConfig =
        parsed.data.triggerConfig ??
        (parsed.data.triggerType ? {} : ((existing.triggerConfig ?? {}) as Record<string, unknown>));
    const triggerCheck = validateTrigger(triggerType, triggerConfig);
    if (!triggerCheck.ok) return badRequest(res, triggerCheck.error, 'INVALID_TRIGGER', { field: triggerCheck.field });

    const script = parsed.data.script ?? existing.script;
    if (parsed.data.script !== undefined) {
        if (!isFinScript(parsed.data.script)) {
            return badRequest(
                res,
                'Start the script with #finScript on the first line — finScript is the automation language.',
                'INVALID_SCRIPT',
                { field: 'script' }
            );
        }
        const check = checkFinScript(parsed.data.script);
        if (!check.ok) return badRequest(res, check.error, 'INVALID_SCRIPT', { field: 'script' });
    }
    const variables = parsed.data.variables ?? ((existing.variables ?? {}) as Record<string, string | number>);
    const contentChanged =
        parsed.data.script !== undefined ||
        parsed.data.variables !== undefined ||
        parsed.data.triggerConfig !== undefined ||
        parsed.data.triggerType !== undefined;

    const encrypted = parsed.data.secrets !== undefined ? encryptSecrets(parsed.data.secrets) : null;

    const updated = await prisma.$transaction(async (tx) => {
        if (contentChanged) {
            const latest = await tx.automationVersion.findFirst({
                where: { automationId: existing.id },
                orderBy: { version: 'desc' },
                select: { version: true },
            });
            await tx.automationVersion.create({
                data: {
                    automationId: existing.id,
                    version: (latest?.version ?? 0) + 1,
                    script,
                    variables: json(variables),
                    triggerConfig: json(triggerConfig),
                    createdBy: 'USER',
                },
            });
        }
        return tx.automation.update({
            where: { id: existing.id },
            data: {
                ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
                ...(parsed.data.description !== undefined ? { description: parsed.data.description ?? null } : {}),
                ...(parsed.data.triggerType !== undefined ? { triggerType } : {}),
                ...(contentChanged ? { triggerConfig: json(triggerConfig), script, variables: json(variables) } : {}),
                ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
                ...(encrypted ? { encryptedSecrets: encrypted.encryptedSecrets, secretsIv: encrypted.secretsIv } : {}),
            },
        });
    });

    res.json({ data: serialise(updated) });
});

router.delete('/:id', writeLimiter, async (req: AuthRequest, res) => {
    const result = await prisma.automation.updateMany({
        where: { id: req.params.id, userId: req.user!.id, archivedAt: null },
        data: { isActive: false, archivedAt: new Date() },
    });
    if (!result.count) return res.status(404).json({ error: 'Automation not found', code: 'AUTOMATION_NOT_FOUND' });
    res.json({ data: { ok: true } });
});

router.post('/:id/run', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(runSchema, req.body ?? {});
    if (!parsed.ok) return res.status(400).json(parsed.error);

    const automation = await prisma.automation.findFirst({
        where: { id: req.params.id, userId: req.user!.id, archivedAt: null },
        select: { id: true },
    });
    if (!automation) return res.status(404).json({ error: 'Automation not found', code: 'AUTOMATION_NOT_FOUND' });

    const result = await runAutomation({
        automationId: automation.id,
        userId: req.user!.id,
        trigger: parsed.data.dryRun ? 'DRY_RUN' : 'MANUAL',
        dryRun: parsed.data.dryRun ?? false,
    });
    res.json({ data: result });
});

router.get('/:id/runs', readLimiter, async (req: AuthRequest, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25) || 25));
    const automation = await prisma.automation.findFirst({
        where: { id: req.params.id, userId: req.user!.id },
        select: { id: true },
    });
    if (!automation) return res.status(404).json({ error: 'Automation not found', code: 'AUTOMATION_NOT_FOUND' });

    const runs = await prisma.automationRun.findMany({
        where: { automationId: automation.id },
        orderBy: { createdAt: 'desc' },
        take: limit,
    });
    res.json({ data: runs.map(serialiseRun) });
});

router.post('/:id/versions/:versionId/restore', writeLimiter, async (req: AuthRequest, res) => {
    const automation = await prisma.automation.findFirst({
        where: { id: req.params.id, userId: req.user!.id, archivedAt: null },
        select: { id: true },
    });
    if (!automation) return res.status(404).json({ error: 'Automation not found', code: 'AUTOMATION_NOT_FOUND' });

    const version = await prisma.automationVersion.findFirst({
        where: { id: req.params.versionId, automationId: automation.id },
    });
    if (!version) return res.status(404).json({ error: 'Version not found', code: 'VERSION_NOT_FOUND' });

    const newVersion = await nextVersion(automation.id);
    const restored = await prisma.$transaction(async (tx) => {
        await tx.automationVersion.create({
            data: {
                automationId: automation.id,
                version: newVersion,
                script: version.script,
                variables: version.variables ?? {},
                triggerConfig: version.triggerConfig ?? {},
                createdBy: 'RESTORE',
            },
        });
        return tx.automation.update({
            where: { id: automation.id },
            data: { script: version.script, variables: version.variables ?? {}, triggerConfig: version.triggerConfig ?? {} },
        });
    });

    res.json({ data: serialise(restored), meta: { restoredFrom: version.version, newVersion } });
});

/** Run every due schedule now instead of waiting for the worker tick. */
router.post('/sweep', writeLimiter, async (_req, res) => {
    const result = await runAutomationSweep();
    res.json({ data: result });
});

export default router;
