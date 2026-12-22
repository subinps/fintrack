import { Router, type Request, type Response } from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { z } from 'zod';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { badRequest, paiseSchema, parseBody, readLimiter, writeLimiter } from '../lib/validation';
import { monthKeyOf } from '../services/budget-plans';
import { emitLedgerEvent } from '../lib/events';
import { LedgerError } from '../services/ledger';
import { safeExternalFetch, validateSafeExternalUrl } from '../lib/ssrf';
import { decryptSecretValue, encryptSecretValue } from '../services/automation';
import {
    accountMatchesCategoryKeys,
    assertAccountsOwned,
    computePlanStatus,
    createPlan,
    deletePlan,
    evaluatePlanWarnings,
    findPlan,
    flattenLines,
    normaliseCategoryKeys,
    normaliseTree,
    planOverview,
    planWindow,
    referenceIncome,
    replacePlanLines,
    serialisePlanStatus,
    spendInWindow,
    updatePlan,
    type LineInput,
    type LineStatus,
    type PlanStatus,
} from '../services/budget-plans';

const router = createAsyncRouter();

router.use(authenticateToken);

const monthKeySchema = z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM');
const periodSchema = z.enum(['WEEKLY', 'MONTHLY', 'YEARLY', 'CUSTOM']);
const modeSchema = z.enum(['PERCENT', 'FIXED', 'HYBRID']);

const lineSchema: z.ZodType<LineInput> = z
    .object({
        id: z.string().uuid().optional(),
        parentId: z.string().uuid().nullable().optional(),
        accountIds: z.array(z.coerce.number().int().positive()).max(50).optional(),
        categoryKeys: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
        label: z.string().trim().min(1).max(80).nullable().optional(),
        percent: z.number().min(0).max(100).nullable().optional(),
        targetPaise: paiseSchema.nullable().optional(),
        rollover: z.boolean().optional(),
        rolloverCapPaise: paiseSchema.nullable().optional(),
        order: z.number().int().min(0).max(999).optional(),
        notes: z.string().trim().max(500).nullable().optional(),
    })
    .refine(
        (line) =>
            (line.accountIds?.length ?? 0) > 0 ||
            normaliseCategoryKeys(line.categoryKeys).length > 0 ||
            Boolean(line.label),
        { message: 'A line needs an account, category, or label' },
    );

const linePatchSchema = z
    .object({
        accountIds: z.array(z.coerce.number().int().positive()).max(50).optional(),
        categoryKeys: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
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

const sendPlanError = (res: Response, error: unknown) => {
    if (error instanceof LedgerError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
    console.error('[budget-plans]', error);
    return res.status(500).json({ error: 'Could not save the plan' });
};

/**
 * Every account type may carry a budget line: an expense line tracks spend, an asset or
 * investment line tracks what is paid in, a liability line tracks repayments. Only ownership
 * is enforced here, so the picker can offer income and equity ledgers too.
 */
router.get('/', readLimiter, async (req: AuthRequest, res) => {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : undefined;
    const statuses = await planOverview(req.user!.id, month);
    res.json({ plans: statuses.map(serialisePlanStatus) });
});

router.get('/billing/overview', readLimiter, async (req: AuthRequest, res) => {
    const statuses = await planOverview(req.user!.id);
    const status = statuses[0] ?? null;
    res.json({ billing: status ? serialisePlanStatus(status) : null });
});

router.post('/', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(createPlanSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    try {
        const plan = await createPlan(req.user!.id, parsed.data);
        res.status(201).json({ plan });
    } catch (error) {
        sendPlanError(res, error);
    }
});

router.get('/categories', readLimiter, async (req: AuthRequest, res) => {
    const zone = (await prisma.user.findUnique({ where: { id: req.user!.id }, select: { timezone: true } }))?.timezone ?? 'Asia/Kolkata';
    const window = planWindow('MONTHLY', new Date(), zone);
    const accounts = await prisma.account.findMany({
        where: { userId: req.user!.id, type: 'EXPENSE', deletedAt: null },
        select: { id: true, name: true, type: true, subType: true, deletedAt: true },
        orderBy: { name: 'asc' },
    });
    const accountIds = accounts.map((a) => a.id);
    const spendByAccount = new Map<number, bigint>();
    if (accountIds.length > 0) {
        const grouped = await prisma.transactionSplit.groupBy({
            by: ['accountId'],
            where: {
                accountId: { in: accountIds },
                account: { userId: req.user!.id },
                transaction: { userId: req.user!.id, status: 'COMPLETED', deletedAt: null, date: { gte: window.start, lt: window.end } },
            },
            _sum: { amount: true },
        });
        for (const row of grouped) {
            spendByAccount.set(row.accountId, row._sum.amount ?? 0n);
        }
    }
    const planLines = await prisma.budgetLine.findMany({
        where: { plan: { userId: req.user!.id, deletedAt: null } },
        select: { accountIds: true, categoryKeys: true },
    });
    const budgetedAccountIds = new Set(planLines.flatMap((line) => line.accountIds ?? []));
    const budgetedCategoryKeys = new Set(planLines.flatMap((line) => normaliseCategoryKeys(line.categoryKeys)));
    res.json({
        month: monthKeyOf(window.start),
        categories: accounts.map((account) => ({
            accountId: account.id,
            name: account.name,
            spentPaise: (spendByAccount.get(account.id) ?? 0n).toString(),
            budgeted: budgetedAccountIds.has(account.id) || accountMatchesCategoryKeys(account, budgetedCategoryKeys),
        })),
    });
});

// --- Webhooks ---

function isDisallowedWebhookUrl(url: string): boolean {
    try {
        validateSafeExternalUrl(url, { allowLoopback: false, allowHttp: false });
        return false;
    } catch {
        return true;
    }
}

function sign(secret: string, timestamp: string, body: string): string {
    return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

async function deliverWebhook(endpoint: { id: string; url: string; secretEncrypted: string; secretIv?: string | null }, event: string, payload: unknown): Promise<number> {
    // The signing secret is stored AES-256-GCM encrypted (M8); legacy rows
    // with no iv hold plaintext and are re-encrypted on first delivery.
    let secret: string;
    try {
        secret = decryptSecretValue(endpoint.secretEncrypted, endpoint.secretIv ?? null, `webhook:${endpoint.id}`);
    } catch {
        await prisma.webhookEndpoint.update({
            where: { id: endpoint.id },
            data: { lastStatus: 0, lastErrorAt: new Date() },
        }).catch(() => undefined);
        return 0;
    }
    if (!endpoint.secretIv) {
        const upgraded = encryptSecretValue(secret, `webhook:${endpoint.id}`);
        await prisma.webhookEndpoint.update({
            where: { id: endpoint.id },
            data: { secretEncrypted: upgraded.encrypted, secretIv: upgraded.iv } as never,
        }).catch(() => undefined);
    }
    const body = JSON.stringify({ event, payload });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    try {
        const response = await safeExternalFetch(endpoint.url, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'x-fynd-event': event,
                'x-fynd-event-id': `${endpoint.id}:${timestamp}`,
                'x-fynd-timestamp': timestamp,
                'x-fynd-signature': sign(secret, timestamp, body),
            },
            body,
            timeoutMs: 5000,
            allowLoopback: false,
            allowHttp: false,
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
    if (isDisallowedWebhookUrl(parsed.data.url)) return badRequest(res, 'Webhook URLs must use https:// and cannot target private addresses', 'VALIDATION_ERROR');
    const secret = randomBytes(24).toString('hex');
    const existing = await prisma.webhookEndpoint.findUnique({
        where: { userId_url: { userId: req.user!.id, url: parsed.data.url } },
    });
    if (existing) return badRequest(res, 'This URL is already registered', 'VALIDATION_ERROR');
    const endpoint = await prisma.webhookEndpoint.create({
        data: {
            userId: req.user!.id,
            url: parsed.data.url,
            // Encrypted at rest (M8); the raw secret is returned once below.
            secretEncrypted: '',
            secretIv: null,
            events: parsed.data.events,
        } as never,
    });
    const encryptedSecret = encryptSecretValue(secret, `webhook:${endpoint.id}`);
    await prisma.webhookEndpoint.update({
        where: { id: endpoint.id },
        data: { secretEncrypted: encryptedSecret.encrypted, secretIv: encryptedSecret.iv } as never,
    });
    // The secret is returned once; only its HMAC use lives on the server.
    res.status(201).json({ webhook: { id: endpoint.id, url: endpoint.url, events: endpoint.events, secret } });
});

router.patch('/webhooks/:id', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(webhookUpdateSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    const endpoint = await prisma.webhookEndpoint.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!endpoint) return res.status(404).json({ error: 'Webhook not found', code: 'WEBHOOK_NOT_FOUND' });
    if (parsed.data.url && isDisallowedWebhookUrl(parsed.data.url)) {
        return badRequest(res, 'Webhook URLs must use https:// and cannot target private addresses', 'VALIDATION_ERROR');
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

router.get('/:id', readLimiter, async (req: AuthRequest, res) => {
    const plan = await findPlan(req.user!.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'Plan not found', code: 'PLAN_NOT_FOUND' });
    const status = await computePlanStatus(req.user!.id, plan);
    res.json({ plan: serialisePlanStatus(status) });
});

router.patch('/:id', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(updatePlanSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    try {
        const plan = await updatePlan(req.user!.id, req.params.id, parsed.data);
        res.json({ plan });
    } catch (error) {
        sendPlanError(res, error);
    }
});

router.delete('/:id', writeLimiter, async (req: AuthRequest, res) => {
    try {
        await deletePlan(req.user!.id, req.params.id);
        res.json({ ok: true });
    } catch (error) {
        sendPlanError(res, error);
    }
});

router.put('/:id/lines', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(bulkLinesSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    try {
        const status = await replacePlanLines(req.user!.id, req.params.id, parsed.data.lines, parsed.data.version);
        res.json({ plan: serialisePlanStatus(status) });
    } catch (error) {
        sendPlanError(res, error);
    }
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
            categoryKeys: normaliseCategoryKeys(line.categoryKeys),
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
    if ((data.accountIds?.length ?? 0) > 0 && !(await assertAccountsOwned(req.user!.id, [{ accountIds: data.accountIds }]))) {
        return badRequest(res, 'The account does not belong to you', 'ACCOUNT_NOT_FOUND');
    }
    const updated = await prisma.budgetLine.update({
        where: { id: line.id },
        data: {
            accountIds: data.accountIds ? [...new Set(data.accountIds)] : undefined,
            categoryKeys: data.categoryKeys ? normaliseCategoryKeys(data.categoryKeys) : undefined,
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

// --- Billing overview (shared by Overview block and Budgets page) ---

export default router;
