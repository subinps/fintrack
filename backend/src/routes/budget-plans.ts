import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { badRequest, paiseSchema, parseBody, readLimiter, writeLimiter } from '../lib/validation';
import { monthKeyOf } from '../services/budget-plans';
import { emitLedgerEvent } from '../lib/events';
import {
    computePlanStatus,
    evaluatePlanWarnings,
    flattenLines,
    planOverview,
    planWindow,
    referenceIncome,
    spendInWindow,
    type LineInput,
    type LineStatus,
    type PlanStatus,
} from '../services/budget-plans';

const router = Router();

router.use(authenticateToken);

const monthKeySchema = z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM');
const periodSchema = z.enum(['WEEKLY', 'MONTHLY', 'YEARLY', 'CUSTOM']);
const modeSchema = z.enum(['PERCENT', 'FIXED', 'HYBRID']);

const lineSchema: z.ZodType<LineInput> = z
    .object({
        id: z.string().uuid().optional(),
        parentId: z.string().uuid().nullable().optional(),
        accountIds: z.array(z.coerce.number().int().positive()).max(50).optional(),
        label: z.string().trim().min(1).max(80).nullable().optional(),
        percent: z.number().min(0).max(100).nullable().optional(),
        targetPaise: paiseSchema.nullable().optional(),
        rollover: z.boolean().optional(),
        rolloverCapPaise: paiseSchema.nullable().optional(),
        order: z.number().int().min(0).max(999).optional(),
        notes: z.string().trim().max(500).nullable().optional(),
    })
    .refine((line) => (line.accountIds?.length ?? 0) > 0 || Boolean(line.label), { message: 'A line needs an account or a label' });

const linePatchSchema = z
    .object({
        accountIds: z.array(z.coerce.number().int().positive()).max(50).optional(),
        label: z.string().trim().min(1).max(80).nullable().optional(),
        percent: z.number().min(0).max(100).nullable().optional(),
        targetPaise: paiseSchema.nullable().optional(),
        rollover: z.boolean().optional(),
        rolloverCapPaise: paiseSchema.nullable().optional(),
        order: z.number().int().min(0).max(999).optional(),
        notes: z.string().trim().max(500).nullable().optional(),
    })
    .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });

const createPlanSchema = z.object({
    name: z.string().trim().min(1).max(80).default('Monthly plan'),
    period: periodSchema.default('MONTHLY'),
    mode: modeSchema.default('PERCENT'),
    rolloverDefault: z.boolean().default(false),
    anchorMonth: monthKeySchema,
    customStart: z.coerce.date().nullish(),
    customEnd: z.coerce.date().nullish(),
});

const updatePlanSchema = z
    .object({
        name: z.string().trim().min(1).max(80).optional(),
        period: periodSchema.optional(),
        mode: modeSchema.optional(),
        rolloverDefault: z.boolean().optional(),
        anchorMonth: monthKeySchema.optional(),
        customStart: z.coerce.date().nullish(),
        customEnd: z.coerce.date().nullish(),
        version: z.number().int().positive(),
    })
    .refine((value) => Object.keys(value).length > 1, { message: 'Nothing to update' })
    .refine((value) => value.period !== 'CUSTOM' || Boolean(value.customEnd), { message: 'A custom plan needs an end date', path: ['customEnd'] });

const bulkLinesSchema = z.object({
    version: z.number().int().positive(),
    lines: z.array(lineSchema).max(100),
});

const weeklySchema = z.object({
    weeks: z
        .array(
            z.object({
                weekIndex: z.number().int().min(1).max(6),
                weekStart: z.coerce.date(),
                incomePaise: paiseSchema,
            })
        )
        .max(6),
});

const webhookCreateSchema = z.object({
    url: z.string().url().refine((url) => url.startsWith('https://'), { message: 'Webhook URLs must be https' }),
    events: z.array(z.enum(['budget.threshold'])).max(4).default(['budget.threshold']),
});

const webhookUpdateSchema = z.object({
    url: z.string().url().refine((url) => url.startsWith('https://'), { message: 'Webhook URLs must be https' }).optional(),
    events: z.array(z.enum(['budget.threshold'])).max(4).optional(),
    enabled: z.boolean().optional(),
});

function serialiseLine(line: LineStatus): Record<string, unknown> {
    return {
        ...line,
        targetPaise: line.targetPaise.toString(),
        baseTargetPaise: line.baseTargetPaise.toString(),
        effectiveTargetPaise: line.effectiveTargetPaise.toString(),
        rolloverCarryPaise: line.rolloverCarryPaise.toString(),
        spentPaise: line.spentPaise.toString(),
        remainingPaise: line.remainingPaise.toString(),
        children: line.children.map(serialiseLine),
    };
}

export function serialisePlanStatus(status: PlanStatus): Record<string, unknown> {
    return {
        ...status,
        windowStart: status.windowStart.toISOString(),
        windowEnd: status.windowEnd.toISOString(),
        incomePaise: status.incomePaise.toString(),
        totalTargetPaise: status.totalTargetPaise.toString(),
        totalSpentPaise: status.totalSpentPaise.toString(),
        totalRemainingPaise: status.totalRemainingPaise.toString(),
        unallocatedPaise: status.unallocatedPaise.toString(),
        lines: status.lines.map(serialiseLine),
    };
}

async function findPlan(userId: string, id: string) {
    const plan = await prisma.budgetPlan.findUnique({ where: { id }, include: { lines: true, warnings: true } });
    if (!plan || plan.userId !== userId || plan.deletedAt) return null;
    return plan;
}

function assertVersion(current: number, supplied: number, res: Response): boolean {
    if (current === supplied) return true;
    res.status(409).json({ error: 'This plan changed elsewhere. Reload and try again.', code: 'VERSION_CONFLICT' });
    return false;
}

/**
 * Every account type may carry a budget line: an expense line tracks spend, an asset or
 * investment line tracks what is paid in, a liability line tracks repayments. Only ownership
 * is enforced here, so the picker can offer income and equity ledgers too.
 */
async function assertAccountsOwned(userId: string, lines: LineInput[] | undefined): Promise<boolean> {
    const ids = [...new Set((lines ?? []).flatMap((line) => line.accountIds ?? []))];
    if (ids.length === 0) return true;
    const owned = await prisma.account.findMany({ where: { id: { in: ids }, userId }, select: { id: true } });
    return owned.length === ids.length;
}

/** Reject cycles and parents that are not lines of this plan; returns a normalised tree or null. */
function normaliseTree(lines: LineInput[], existingIds: Set<string>): { id?: string; parentId: string | null; line: LineInput }[] | null {
    const nodes = lines.map((line) => ({ id: line.id, parentId: line.parentId ?? null, line }));
    const byId = new Map(nodes.filter((node) => node.id).map((node) => [node.id as string, node]));
    for (const node of nodes) {
        if (node.parentId && !byId.has(node.parentId) && !existingIds.has(node.parentId)) return null;
    }
    const depthOf = (node: (typeof nodes)[number], seen: Set<string>): number => {
        if (!node.parentId) return 1;
        if (seen.has(node.id ?? '')) return -1;
        seen.add(node.id ?? '');
        const parent = byId.get(node.parentId);
        if (!parent) return 1;
        const depth = depthOf(parent, seen);
        return depth < 0 ? -1 : depth + 1;
    };
    for (const node of nodes) {
        if (depthOf(node, new Set()) < 0 || depthOf(node, new Set()) > 3) return null;
    }
    return nodes.map((node, index) => ({ ...node, line: { ...node.line, order: node.line.order ?? index } }));
}

router.get('/', readLimiter, async (req: AuthRequest, res) => {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : undefined;
    const statuses = await planOverview(req.user!.id, month);
    res.json({ plans: statuses.map(serialisePlanStatus) });
});

// Static paths must be registered before the /:id routes, or '/legacy/summary'
// is read as plan id "legacy" and answers PLAN_NOT_FOUND.

router.get('/billing/overview', readLimiter, async (req: AuthRequest, res) => {
    const statuses = await planOverview(req.user!.id);
    const status = statuses[0] ?? null;
    res.json({ billing: status ? serialisePlanStatus(status) : null });
});

// --- Legacy read-only shim for the shipped mobile build ---

router.get('/legacy/summary', readLimiter, async (req: AuthRequest, res) => {
    const statuses = await planOverview(req.user!.id);
    const status = statuses[0];
    if (!status) return res.json({ summary: null });
    const lines = flattenLines(status.lines);
    res.json({
        summary: {
            month: status.monthKey,
            incomePaise: status.incomePaise.toString(),
            totalLimitPaise: status.totalTargetPaise.toString(),
            totalSpentPaise: status.totalSpentPaise.toString(),
            totalRemainingPaise: status.totalRemainingPaise.toString(),
            unallocatedPaise: status.unallocatedPaise.toString(),
        },
        lineCount: lines.length,
    });
});

router.post('/', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(createPlanSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    const data = parsed.data;
    if (data.period === 'CUSTOM' && !data.customEnd) return badRequest(res, 'A custom plan needs an end date', 'VALIDATION_ERROR');
    const plan = await prisma.budgetPlan.create({
        data: {
            userId: req.user!.id,
            name: data.name,
            period: data.period,
            mode: data.mode,
            rolloverDefault: data.rolloverDefault,
            anchorMonth: data.anchorMonth,
            customStart: data.customStart ?? null,
            customEnd: data.customEnd ?? null,
        },
    });
    emitLedgerEvent({ type: 'budget.changed', userId: req.user!.id, budgetId: plan.id });
    res.status(201).json({ plan });
});

router.get('/categories', readLimiter, async (req: AuthRequest, res) => {
    const zone = (await prisma.user.findUnique({ where: { id: req.user!.id }, select: { timezone: true } }))?.timezone ?? 'Asia/Kolkata';
    const window = planWindow('MONTHLY', new Date(), zone);
    const accounts = await prisma.account.findMany({
        where: { userId: req.user!.id, type: 'EXPENSE' },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
    });
    const spendEntries = await Promise.all(accounts.map((account) => spendInWindow(account.id, window)));
    const planLines = await prisma.budgetLine.findMany({
        where: { plan: { userId: req.user!.id, deletedAt: null } },
        select: { accountIds: true },
    });
    const budgeted = new Set(planLines.flatMap((line) => line.accountIds ?? []));
    res.json({
        month: monthKeyOf(window.start),
        categories: accounts.map((account, index) => ({
            accountId: account.id,
            name: account.name,
            spentPaise: spendEntries[index].toString(),
            budgeted: budgeted.has(account.id),
        })),
    });
});

router.get('/:id', readLimiter, async (req: AuthRequest, res) => {
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    const status = await computePlanStatus(req.user!.id, plan);
    res.json({ plan: serialisePlanStatus(status) });
});

router.patch('/:id', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(updatePlanSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    if (!assertVersion(plan.version, parsed.data.version, res)) return;
    const data = parsed.data;
    if (data.period === 'CUSTOM' && !data.customEnd && plan.customEnd == null) {
        return badRequest(res, 'A custom plan needs an end date', 'VALIDATION_ERROR');
    }
    const updated = await prisma.budgetPlan.update({
        where: { id: plan.id },
        data: {
            name: data.name,
            period: data.period,
            mode: data.mode,
            rolloverDefault: data.rolloverDefault,
            anchorMonth: data.anchorMonth,
            customStart: data.customStart,
            customEnd: data.customEnd,
            version: { increment: 1 },
        },
    });
    emitLedgerEvent({ type: 'budget.changed', userId: req.user!.id, budgetId: plan.id });
    res.json({ plan: updated });
});

router.delete('/:id', writeLimiter, async (req: AuthRequest, res) => {
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    await prisma.budgetPlan.update({ where: { id: plan.id }, data: { deletedAt: new Date() } });
    emitLedgerEvent({ type: 'budget.changed', userId: req.user!.id, budgetId: plan.id });
    res.json({ ok: true });
});

router.put('/:id/lines', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(bulkLinesSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    if (!assertVersion(plan.version, parsed.data.version, res)) return;
    if (!(await assertAccountsOwned(req.user!.id, parsed.data.lines))) {
        return badRequest(res, 'One of the accounts does not belong to you', 'ACCOUNT_NOT_FOUND');
    }
    const nodes = normaliseTree(parsed.data.lines, new Set(plan.lines.map((line) => line.id)));
    if (!nodes) return badRequest(res, 'Lines form a cycle or a parent is missing', 'VALIDATION_ERROR');
    // Only top-level lines claim a share of income; children live inside their parent's share.
    const percentTotal = parsed.data.lines
        .filter((line) => !line.parentId)
        .reduce((sum, line) => sum + (line.percent ?? 0), 0);
    if (plan.mode !== 'FIXED' && percentTotal > 100) {
        return badRequest(res, 'Percentages add up to more than 100%', 'VALIDATION_ERROR');
    }
    const idMap = new Map<string, string>();
    await prisma.$transaction(async (tx) => {
        await tx.budgetLine.deleteMany({ where: { planId: plan.id } });
        for (const node of nodes) {
            const parentId = node.parentId ? (idMap.get(node.parentId) ?? null) : null;
            const created = await tx.budgetLine.create({
                data: {
                    planId: plan.id,
                    parentId,
                    accountIds: [...new Set(node.line.accountIds ?? [])],
                    label: node.line.label ?? null,
                    percent: node.line.percent ?? null,
                    targetPaise: node.line.targetPaise != null ? BigInt(node.line.targetPaise) : 0n,
                    rollover: node.line.rollover ?? plan.rolloverDefault,
                    rolloverCapPaise: node.line.rolloverCapPaise != null ? BigInt(node.line.rolloverCapPaise) : null,
                    order: node.line.order ?? 0,
                    notes: node.line.notes ?? null,
                },
            });
            if (node.id) idMap.set(node.id, created.id);
        }
        await tx.budgetPlan.update({ where: { id: plan.id }, data: { version: { increment: 1 } } });
    });
    emitLedgerEvent({ type: 'budget.changed', userId: req.user!.id, budgetId: plan.id });
    const fresh = await findPlan(req.user!.id, plan.id);
    const status = fresh ? await computePlanStatus(req.user!.id, fresh) : null;
    res.json({ plan: status ? serialisePlanStatus(status) : null });
});

router.post('/:id/lines', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(lineSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    const line = parsed.data;
    if ((line.accountIds?.length ?? 0) > 0 && !(await assertAccountsOwned(req.user!.id, [line]))) {
        return badRequest(res, 'The account does not belong to you', 'ACCOUNT_NOT_FOUND');
    }
    if (line.parentId && !plan.lines.some((other) => other.id === line.parentId)) {
        return badRequest(res, 'The parent line does not exist', 'VALIDATION_ERROR');
    }
    const created = await prisma.budgetLine.create({
        data: {
            planId: plan.id,
            parentId: line.parentId ?? null,
            accountIds: [...new Set(line.accountIds ?? [])],
            label: line.label ?? null,
            percent: line.percent ?? null,
            targetPaise: line.targetPaise != null ? BigInt(line.targetPaise) : 0n,
            rollover: line.rollover ?? plan.rolloverDefault,
            rolloverCapPaise: line.rolloverCapPaise != null ? BigInt(line.rolloverCapPaise) : null,
            order: line.order ?? plan.lines.length,
            notes: line.notes ?? null,
        },
    });
    await prisma.budgetPlan.update({ where: { id: plan.id }, data: { version: { increment: 1 } } });
    emitLedgerEvent({ type: 'budget.changed', userId: req.user!.id, budgetId: plan.id });
    res.status(201).json({ line: created });
});

router.patch('/:id/lines/:lineId', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(linePatchSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    const line = plan.lines.find((entry) => entry.id === req.params.lineId);
    if (!line) return res.status(404).json({ error: 'Line not found', code: 'LINE_NOT_FOUND' });
    const data = parsed.data;
    const updated = await prisma.budgetLine.update({
        where: { id: line.id },
        data: {
            accountIds: data.accountIds ? [...new Set(data.accountIds)] : undefined,
            label: data.label ?? undefined,
            percent: data.percent ?? undefined,
            targetPaise: data.targetPaise != null ? BigInt(data.targetPaise) : undefined,
            rollover: data.rollover,
            rolloverCapPaise: data.rolloverCapPaise != null ? BigInt(data.rolloverCapPaise) : data.rolloverCapPaise === null ? null : undefined,
            order: data.order,
            notes: data.notes ?? undefined,
        },
    });
    await prisma.budgetPlan.update({ where: { id: plan.id }, data: { version: { increment: 1 } } });
    emitLedgerEvent({ type: 'budget.changed', userId: req.user!.id, budgetId: plan.id });
    res.json({ line: updated });
});

router.delete('/:id/lines/:lineId', writeLimiter, async (req: AuthRequest, res) => {
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    const line = plan.lines.find((entry) => entry.id === req.params.lineId);
    if (!line) return res.status(404).json({ error: 'Line not found', code: 'LINE_NOT_FOUND' });
    await prisma.budgetLine.delete({ where: { id: line.id } });
    await prisma.budgetPlan.update({ where: { id: plan.id }, data: { version: { increment: 1 } } });
    emitLedgerEvent({ type: 'budget.changed', userId: req.user!.id, budgetId: plan.id });
    res.json({ ok: true });
});

router.get('/:id/weekly', readLimiter, async (req: AuthRequest, res) => {
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : undefined;
    const zone = (await prisma.user.findUnique({ where: { id: req.user!.id }, select: { timezone: true } }))?.timezone ?? 'Asia/Kolkata';
    const currentMonth = monthKeyOf(planWindow('MONTHLY', new Date(), zone).start);
    const weeks = await prisma.budgetWeek.findMany({
        where: { planId: plan.id, monthKey: month ?? currentMonth },
        orderBy: { weekIndex: 'asc' },
    });
    res.json({
        weeks: weeks.map((week) => ({
            weekIndex: week.weekIndex,
            weekStart: week.weekStart.toISOString(),
            incomePaise: week.incomePaise.toString(),
        })),
    });
});

router.put('/:id/weekly/:monthKey', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(weeklySchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    const monthKey = req.params.monthKey;
    if (!/^\d{4}-\d{2}$/.test(monthKey)) return badRequest(res, 'Use a YYYY-MM month key', 'VALIDATION_ERROR');
    const indexes = parsed.data.weeks.map((week) => week.weekIndex);
    if (new Set(indexes).size !== indexes.length) return badRequest(res, 'Week numbers repeat', 'VALIDATION_ERROR');
    await prisma.$transaction([
        prisma.budgetWeek.deleteMany({ where: { planId: plan.id, monthKey } }),
        ...parsed.data.weeks.map((week) =>
            prisma.budgetWeek.create({
                data: { planId: plan.id, monthKey, weekIndex: week.weekIndex, weekStart: week.weekStart, incomePaise: BigInt(week.incomePaise) },
            })
        ),
    ]);
    emitLedgerEvent({ type: 'budget.changed', userId: req.user!.id, budgetId: plan.id });
    res.json({ ok: true });
});

router.get('/:id/summary', readLimiter, async (req: AuthRequest, res) => {
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    const status = await computePlanStatus(req.user!.id, plan);
    res.json({ summary: serialisePlanStatus(status) });
});

router.post('/:id/warnings/:warningId/acknowledge', writeLimiter, async (req: AuthRequest, res) => {
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    const warning = plan.warnings.find((entry) => entry.id === req.params.warningId);
    if (!warning) return res.status(404).json({ error: 'Warning not found', code: 'WARNING_NOT_FOUND' });
    await prisma.budgetWarning.update({ where: { id: warning.id }, data: { acknowledgedAt: new Date() } });
    res.json({ ok: true });
});

router.post('/:id/check-warnings', writeLimiter, async (req: AuthRequest, res) => {
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    const result = await evaluatePlanWarnings(req.user!.id);
    res.json(result);
});

// --- Webhooks ---

function isPrivateHost(url: string): boolean {
    try {
        const host = new URL(url).hostname;
        return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1' || host === '[::1]' || host.endsWith('.local');
    } catch {
        return true;
    }
}

function sign(secret: string, timestamp: string, body: string): string {
    return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

async function deliverWebhook(endpoint: { id: string; url: string; secretHash: string }, event: string, payload: unknown): Promise<number> {
    const body = JSON.stringify({ event, payload });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const response = await fetch(endpoint.url, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'x-fintrack-event': event,
                'x-fintrack-event-id': `${endpoint.id}:${timestamp}`,
                'x-fintrack-timestamp': timestamp,
                'x-fintrack-signature': sign(endpoint.secretHash, timestamp, body),
            },
            body,
            signal: controller.signal,
        });
        await prisma.webhookEndpoint.update({
            where: { id: endpoint.id },
            data: { lastStatus: response.status, lastErrorAt: response.ok ? null : new Date() },
        });
        return response.status;
    } catch (error) {
        await prisma.webhookEndpoint.update({
            where: { id: endpoint.id },
            data: { lastStatus: 0, lastErrorAt: new Date() },
        });
        console.error('Webhook delivery failed', error instanceof Error ? error.message : error);
        return 0;
    } finally {
        clearTimeout(timer);
    }
}

router.get('/webhooks', readLimiter, async (req: AuthRequest, res) => {
    const endpoints = await prisma.webhookEndpoint.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        select: { id: true, url: true, events: true, enabled: true, lastStatus: true, lastErrorAt: true, createdAt: true },
    });
    res.json({ webhooks: endpoints });
});

router.post('/webhooks', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(webhookCreateSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    if (isPrivateHost(parsed.data.url)) return badRequest(res, 'Webhook URLs cannot point at private addresses', 'VALIDATION_ERROR');
    const secret = randomBytes(24).toString('hex');
    const existing = await prisma.webhookEndpoint.findUnique({
        where: { userId_url: { userId: req.user!.id, url: parsed.data.url } },
    });
    if (existing) return badRequest(res, 'This URL is already registered', 'VALIDATION_ERROR');
    const endpoint = await prisma.webhookEndpoint.create({
        data: { userId: req.user!.id, url: parsed.data.url, secretHash: secret, events: parsed.data.events },
    });
    // The secret is returned once; only its HMAC use lives on the server.
    res.status(201).json({ webhook: { id: endpoint.id, url: endpoint.url, events: endpoint.events, secret } });
});

router.patch('/webhooks/:id', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(webhookUpdateSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    const endpoint = await prisma.webhookEndpoint.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!endpoint) return res.status(404).json({ error: 'Webhook not found', code: 'WEBHOOK_NOT_FOUND' });
    if (parsed.data.url && isPrivateHost(parsed.data.url)) {
        return badRequest(res, 'Webhook URLs cannot point at private addresses', 'VALIDATION_ERROR');
    }
    const updated = await prisma.webhookEndpoint.update({
        where: { id: endpoint.id },
        data: { url: parsed.data.url, events: parsed.data.events, enabled: parsed.data.enabled },
        select: { id: true, url: true, events: true, enabled: true, lastStatus: true, lastErrorAt: true },
    });
    res.json({ webhook: updated });
});

router.delete('/webhooks/:id', writeLimiter, async (req: AuthRequest, res) => {
    const endpoint = await prisma.webhookEndpoint.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!endpoint) return res.status(404).json({ error: 'Webhook not found', code: 'WEBHOOK_NOT_FOUND' });
    await prisma.webhookEndpoint.delete({ where: { id: endpoint.id } });
    res.json({ ok: true });
});

router.post('/webhooks/:id/test', writeLimiter, async (req: AuthRequest, res) => {
    const endpoint = await prisma.webhookEndpoint.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!endpoint) return res.status(404).json({ error: 'Webhook not found', code: 'WEBHOOK_NOT_FOUND' });
    const status = await deliverWebhook(endpoint, 'budget.threshold', { test: true });
    res.json({ status });
});

// --- Billing overview (shared by Overview block and Budgets page) ---

export default router;
