import express from 'express';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { createAsyncRouter } from '../lib/async-handler';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { canonicalLabel, canonicalSubType, isSystemCategory } from '../lib/categories';
import { strictLimiter } from '../lib/validation';
import { assertBalanced, diffTransactionSnapshots, resolvePostDate, resolveUserTimeZone } from '../services/ledger';
import { resetUserFinancialData } from '../lib/reset-user-data';
import { USER_STEP_UP_HEADER, verifyBoundStepUpToken } from '../lib/stepup';
import multer from 'multer';

const router = createAsyncRouter();

const MAX_JSON_IMPORT_BYTES = 10 * 1024 * 1024;
const ALLOWED_JSON_MIMES = new Set(['application/json', 'text/json', 'application/octet-stream', 'text/plain']);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_JSON_IMPORT_BYTES, files: 1 },
    fileFilter: (_req, file, cb) => {
        const name = (file.originalname || '').toLowerCase();
        const isJsonExt = name.endsWith('.json');
        const mime = (file.mimetype || '').toLowerCase();
        if (mime === 'application/json' || mime === 'text/json' || (isJsonExt && ALLOWED_JSON_MIMES.has(mime))) {
            cb(null, true);
            return;
        }
        cb(new Error('Upload a valid .json backup file (max 10 MB).'));
    },
});

function handleJsonUpload(req: express.Request, res: express.Response, next: express.NextFunction) {
    upload.single('file')(req, res, (err: unknown) => {
        if (!err) {
            next();
            return;
        }
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({ error: 'Backup file exceeds 10 MB limit.' });
            return;
        }
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file upload.' });
    });
}

const VALID_ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'] as const;
const VALID_TRANSACTION_STATUSES = ['DRAFT', 'COMPLETED', 'VOIDED'] as const;

const dateLike = z.union([z.string(), z.date()]).refine((d) => !Number.isNaN(new Date(d).getTime()), 'Invalid date');
const optionalDate = dateLike.nullable().optional();

const bigIntAmountSchema = z.union([z.string(), z.number().int(), z.bigint()]).transform((val, ctx) => {
    try {
        if (typeof val === 'number' && !Number.isSafeInteger(val)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Amount must be an exact integer paise value' });
            return z.NEVER;
        }
        return BigInt(val);
    } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid amount' });
        return z.NEVER;
    }
});

// H11: the export writes every category type the catalog seeds, so import must accept all five.
const importCategorySchema = z.object({
    id: z.coerce.number().int().optional(),
    name: z.string().trim().min(1).max(120),
    key: z.string().trim().min(1).max(120).optional(),
    type: z.enum(VALID_ACCOUNT_TYPES),
    isSystem: z.boolean().optional(),
});

const importAccountSchema = z.object({
    id: z.coerce.number().int(),
    name: z.string().trim().min(1).max(120),
    type: z.enum(VALID_ACCOUNT_TYPES),
    subType: z.string().trim().max(80).nullable().optional(),
    interestRate: z.number().finite().nullable().optional(),
    dueDate: optionalDate,
    symbol: z.string().trim().max(40).nullable().optional(),
    units: z.number().finite().nullable().optional(),
    lastMarketPrice: z.union([z.string(), z.number()]).nullable().optional(),
    lastMarketUpdate: optionalDate,
    loanPrincipalPaise: bigIntAmountSchema.nullable().optional(),
    tenureMonths: z.number().int().nullable().optional(),
    emiPaise: bigIntAmountSchema.nullable().optional(),
    creditLimitPaise: bigIntAmountSchema.nullable().optional(),
    statementDay: z.number().int().nullable().optional(),
    dueDay: z.number().int().nullable().optional(),
    deletedAt: optionalDate,
    hardDeletedAt: optionalDate,
});

const importSplitSchema = z.object({
    accountId: z.coerce.number().int(),
    amount: bigIntAmountSchema,
    units: z.union([z.string(), z.number()]).nullable().optional(),
    reconciledAt: optionalDate,
    statementRunId: z.string().max(120).nullable().optional(),
});

const importTransactionSchema = z.object({
    id: z.coerce.number().int().optional(),
    description: z.string().trim().min(1).max(500),
    date: dateLike,
    status: z.enum(VALID_TRANSACTION_STATUSES).optional().default('COMPLETED'),
    source: z.string().trim().max(40).optional(),
    sourceId: z.string().max(200).nullable().optional(),
    tags: z.array(z.string().max(60)).max(50).optional(),
    idempotencyKey: z.string().max(300).nullable().optional(),
    deletedAt: optionalDate,
    voidReason: z.string().max(500).nullable().optional(),
    preVoidStatus: z.enum(VALID_TRANSACTION_STATUSES).nullable().optional(),
    voidedSplitLinks: z.unknown().nullable().optional(),
    splits: z.array(importSplitSchema).min(2).max(100),
});

const importGoalSchema = z.object({
    id: z.string().max(100).optional(),
    name: z.string().trim().min(1).max(120),
    targetAmount: bigIntAmountSchema,
    targetDate: optionalDate,
    linkedAccountId: z.coerce.number().int().nullable().optional(),
    recurringRuleId: z.string().max(100).nullable().optional(),
    baselineBalancePaise: bigIntAmountSchema.nullable().optional(),
    baselineAt: optionalDate,
    savedPaise: bigIntAmountSchema.optional(),
    notes: z.string().max(1000).nullable().optional(),
    archivedAt: optionalDate,
});

const importBudgetItemSchema = z.object({
    id: z.string().max(100).optional(),
    name: z.string().max(120).nullable().optional(),
    accountId: z.coerce.number().int().nullable().optional(),
    tag: z.string().max(60).nullable().optional(),
    amountPaise: bigIntAmountSchema.optional(),
    percent: z.number().finite().nullable().optional(),
    parentId: z.string().max(100).nullable().optional(),
    alertAt: z.array(z.number().int()).max(10).optional(),
});

const importBudgetSchema = z.object({
    id: z.string().max(100).optional(),
    name: z.string().trim().min(1).max(120),
    period: z.string().max(20).optional(),
    startDate: dateLike,
    endDate: optionalDate,
    rollover: z.boolean().optional(),
    rolloverCapPaise: bigIntAmountSchema.nullable().optional(),
    type: z.string().max(30).optional(),
    notes: z.string().max(1000).nullable().optional(),
    deletedAt: optionalDate,
    items: z.array(importBudgetItemSchema).max(500).optional(),
});

const importBudgetLineSchema = z.object({
    id: z.string().max(100).optional(),
    parentId: z.string().max(100).nullable().optional(),
    accountIds: z.array(z.coerce.number().int()).max(200).optional(),
    categoryKeys: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
    label: z.string().max(120).nullable().optional(),
    percent: z.number().finite().nullable().optional(),
    targetPaise: bigIntAmountSchema.optional(),
    rollover: z.boolean().optional(),
    rolloverCapPaise: bigIntAmountSchema.nullable().optional(),
    order: z.number().int().optional(),
    notes: z.string().max(1000).nullable().optional(),
});

const importBudgetPlanSchema = z.object({
    id: z.string().max(100).optional(),
    name: z.string().trim().min(1).max(120),
    period: z.string().max(20).optional(),
    mode: z.string().max(20).optional(),
    rolloverDefault: z.boolean().optional(),
    anchorMonth: z.string().regex(/^\d{4}-\d{2}$/),
    customStart: optionalDate,
    customEnd: optionalDate,
    deletedAt: optionalDate,
    lines: z.array(importBudgetLineSchema).max(500).optional(),
    weeks: z.array(z.object({
        monthKey: z.string().regex(/^\d{4}-\d{2}$/),
        weekIndex: z.number().int(),
        weekStart: dateLike,
        incomePaise: bigIntAmountSchema.optional(),
    })).max(500).optional(),
});

const importRecurringOccurrenceSchema = z.object({
    id: z.string().max(100).optional(),
    dueDate: dateLike,
    status: z.string().max(20).optional(),
    transactionId: z.coerce.number().int().nullable().optional(),
    amountPaise: bigIntAmountSchema.nullable().optional(),
    lines: z.unknown().nullable().optional(),
    retryCount: z.number().int().optional(),
    lastAttemptAt: optionalDate,
    note: z.string().max(500).nullable().optional(),
    error: z.string().max(1000).nullable().optional(),
    postedAt: optionalDate,
});

const importRecurringRuleSchema = z.object({
    id: z.string().max(100).optional(),
    name: z.string().trim().min(1).max(120),
    template: z.unknown(),
    rrule: z.string().min(1).max(500),
    timezone: z.string().max(60).optional(),
    startDate: dateLike,
    endDate: optionalDate,
    maxRuns: z.number().int().nullable().optional(),
    mode: z.string().max(20).optional(),
    catchUp: z.string().max(20).optional(),
    weekendPolicy: z.string().max(30).optional(),
    amountMode: z.string().max(20).optional(),
    formula: z.string().max(2000).nullable().optional(),
    allocation: z.unknown().nullable().optional(),
    nextRunAt: dateLike,
    confirmLargeAmount: z.boolean().optional(),
    isActive: z.boolean().optional(),
    remindDaysBefore: z.number().int().optional(),
    runCount: z.number().int().optional(),
    lastRunAt: optionalDate,
    deletedAt: optionalDate,
    occurrences: z.array(importRecurringOccurrenceSchema).max(5000).optional(),
});

const importSplitMemberSchema = z.object({
    id: z.string().max(100),
    name: z.string().trim().min(1).max(120),
    email: z.string().max(200).nullable().optional(),
    isMe: z.boolean().optional(),
    userId: z.string().max(100).nullable().optional(),
    status: z.enum(['ACTIVE', 'INVITED', 'DECLINED']).optional(),
    postAccountId: z.coerce.number().int().nullable().optional(),
    accountId: z.coerce.number().int().nullable().optional(),
    invitedAt: optionalDate,
    respondedAt: optionalDate,
});

const importSplitGroupSchema = z.object({
    id: z.string().max(100).optional(),
    name: z.string().trim().min(1).max(120),
    emoji: z.string().max(16).nullable().optional(),
    postingMode: z.enum(['AUTO', 'DRAFT', 'APPROVE']).optional(),
    crossNetEnabled: z.boolean().optional(),
    deletedAt: optionalDate,
    members: z.array(importSplitMemberSchema).max(200),
    expenses: z.array(z.object({
        id: z.string().max(100),
        entryType: z.string().max(20).optional(),
        description: z.string().trim().min(1).max(300),
        amountPaise: bigIntAmountSchema,
        date: dateLike,
        category: z.string().max(120).nullable().optional(),
        paidById: z.string().max(100),
        transactionId: z.coerce.number().int().nullable().optional(),
        accountId: z.coerce.number().int().nullable().optional(),
        categoryAccountId: z.coerce.number().int().nullable().optional(),
        status: z.string().max(20).optional(),
        clientRequestId: z.string().max(120).nullable().optional(),
        confirmLargeAmount: z.boolean().optional(),
        shares: z.array(z.object({
            id: z.string().max(100).optional(),
            memberId: z.string().max(100),
            amountPaise: bigIntAmountSchema,
            transactionId: z.coerce.number().int().nullable().optional(),
            shareForBooks: z.boolean().optional(),
        })).max(200),
        approvals: z.array(z.object({
            memberId: z.string().max(100),
            status: z.string().max(20).optional(),
            respondedAt: optionalDate,
        })).max(200).optional(),
    })).max(5000).optional(),
    settlements: z.array(z.object({
        id: z.string().max(100),
        fromId: z.string().max(100),
        toId: z.string().max(100),
        amountPaise: bigIntAmountSchema,
        date: dateLike,
        note: z.string().max(500).nullable().optional(),
        accountId: z.coerce.number().int().nullable().optional(),
        transactionId: z.coerce.number().int().nullable().optional(),
        counterAccountId: z.coerce.number().int().nullable().optional(),
        counterTransactionId: z.coerce.number().int().nullable().optional(),
    })).max(5000).optional(),
    adjustments: z.array(z.object({
        id: z.string().max(100),
        createdById: z.string().max(100).nullable().optional(),
        date: dateLike,
        note: z.string().max(1000),
        hopsJson: z.unknown().optional(),
        explanation: z.string().max(5000).optional(),
        legs: z.array(z.object({
            memberId: z.string().max(100),
            counterMemberId: z.string().max(100),
            deltaPaise: bigIntAmountSchema,
        })).max(500),
        entries: z.array(z.object({
            id: z.string().max(100).optional(),
            memberId: z.string().max(100),
            transactionId: z.coerce.number().int().nullable().optional(),
        })).max(500).optional(),
    })).max(1000).optional(),
    counterAccounts: z.array(z.object({
        memberId: z.string().max(100),
        accountId: z.coerce.number().int(),
    })).max(500).optional(),
});

const importAutomationSchema = z.object({
    id: z.string().max(100).optional(),
    name: z.string().trim().min(1).max(120),
    description: z.string().max(1000).nullable().optional(),
    triggerType: z.string().max(20).optional(),
    triggerConfig: z.unknown().optional(),
    script: z.string().max(100_000),
    variables: z.unknown().optional(),
    isActive: z.boolean().optional(),
    archivedAt: optionalDate,
});

const importBackupSchema = z.object({
    version: z.number().int().optional(),
    categories: z.array(importCategorySchema).max(1000).optional(),
    accounts: z.array(importAccountSchema).max(1000),
    transactions: z.array(importTransactionSchema).max(20_000),
    goals: z.array(importGoalSchema).max(1000).optional(),
    budgets: z.array(importBudgetSchema).max(1000).optional(),
    budgetPlans: z.array(importBudgetPlanSchema).max(100).optional(),
    recurringRules: z.array(importRecurringRuleSchema).max(1000).optional(),
    splitGroups: z.array(importSplitGroupSchema).max(200).optional(),
    automations: z.array(importAutomationSchema).max(500).optional(),
});

type BackupData = z.infer<typeof importBackupSchema>;

const stringifySafe = (value: unknown) =>
    JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v));

const toDate = (value: string | Date | null | undefined): Date | null =>
    value == null ? null : new Date(value);

/** Content fingerprint: stable across re-exports of the same ledger (H11 dedupe). */
function backupFingerprint(data: BackupData): string {
    const canonical = {
        accounts: [...data.accounts]
            .sort((a, b) => a.id - b.id)
            .map((a) => [a.id, a.name, a.type, a.subType ?? null]),
        transactions: data.transactions.map((t, index) => [
            t.id ?? index,
            new Date(t.date).toISOString().slice(0, 10),
            t.description,
            [...t.splits]
                .map((s) => [s.accountId, s.amount.toString()])
                .sort((x, y) => Number(x[0]) - Number(y[0]) || String(x[1]).localeCompare(String(y[1]))),
        ]),
    };
    return createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 32);
}

/** Remap accountIds inside recurring template/formula/allocation JSON payloads. */
function remapTemplateAccounts(template: unknown, accountIdMap: Map<number, number>): unknown {
    if (!template || typeof template !== 'object') return template;
    const copy = JSON.parse(JSON.stringify(template)) as { lines?: { accountId?: number }[] };
    if (Array.isArray(copy.lines)) {
        for (const line of copy.lines) {
            if (typeof line.accountId === 'number') line.accountId = accountIdMap.get(line.accountId) ?? line.accountId;
        }
    }
    return copy;
}

function remapFormulaAccounts(formula: string | null | undefined, accountIdMap: Map<number, number>): string | null {
    if (!formula) return null;
    try {
        const parsed = JSON.parse(formula) as { accountId?: number };
        if (typeof parsed.accountId === 'number') parsed.accountId = accountIdMap.get(parsed.accountId) ?? parsed.accountId;
        return JSON.stringify(parsed);
    } catch {
        return formula;
    }
}

function remapAllocationAccounts(allocation: unknown, accountIdMap: Map<number, number>): unknown {
    if (!allocation || typeof allocation !== 'object') return allocation ?? null;
    const copy = JSON.parse(JSON.stringify(allocation)) as { entries?: { accountId?: number }[] };
    if (Array.isArray(copy.entries)) {
        for (const entry of copy.entries) {
            if (typeof entry.accountId === 'number') entry.accountId = accountIdMap.get(entry.accountId) ?? entry.accountId;
        }
    }
    return copy;
}

function templateAccountIds(template: unknown): number[] {
    if (!template || typeof template !== 'object') return [];
    const lines = (template as { lines?: { accountId?: number }[] }).lines;
    if (!Array.isArray(lines)) return [];
    return lines.map((l) => l.accountId).filter((id): id is number => typeof id === 'number');
}

// Export User Data (streaming JSON in O(500) heap batches for transactions)
router.get('/export', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const userId = req.user!.id;

        const [accounts, categories, goals, budgets, budgetPlans, recurringRules, splitGroups, automations] = await Promise.all([
            prisma.account.findMany({ where: { userId } }),
            prisma.category.findMany({ where: { userId } }),
            prisma.goal.findMany({ where: { userId } }),
            prisma.budget.findMany({ where: { userId }, include: { items: true } }),
            prisma.budgetPlan.findMany({ where: { userId }, include: { lines: true, weeks: true } }),
            prisma.recurringRule.findMany({ where: { userId }, include: { occurrences: true } }),
            prisma.splitGroup.findMany({
                where: { userId },
                include: {
                    members: true,
                    expenses: { include: { shares: true, approvals: true } },
                    settlements: true,
                    adjustments: { include: { legs: true, entries: true } },
                    counterAccounts: { where: { userId } },
                },
            }),
            prisma.automation.findMany({
                where: { userId },
                select: {
                    id: true, name: true, description: true, triggerType: true, triggerConfig: true,
                    script: true, variables: true, isActive: true, archivedAt: true, createdAt: true, updatedAt: true,
                },
            }),
        ]);

        res.setHeader('Content-Disposition', `attachment; filename="fynd_money_backup_${new Date().toISOString().split('T')[0]}.json"`);
        res.setHeader('Content-Type', 'application/json');

        res.write(`{"version":2,"exportedAt":${JSON.stringify(new Date())},"accounts":${stringifySafe(accounts)},"categories":${stringifySafe(categories)},"transactions":[`);

        const CHUNK_SIZE = 500;
        let lastId = 0;
        let wroteFirst = false;

        while (!res.destroyed) {
            const batch = await prisma.transaction.findMany({
                where: { userId, id: { gt: lastId } },
                include: { splits: true },
                orderBy: { id: 'asc' },
                take: CHUNK_SIZE,
            });
            if (batch.length === 0) break;

            const parts: string[] = [];
            for (const tx of batch) {
                parts.push(`${wroteFirst ? ',' : ''}${stringifySafe(tx)}`);
                wroteFirst = true;
            }
            res.write(parts.join(''));
            lastId = batch[batch.length - 1].id;
            if (batch.length < CHUNK_SIZE) break;
        }

        res.end(`],"goals":${stringifySafe(goals)},"budgets":${stringifySafe(budgets)},"budgetPlans":${stringifySafe(budgetPlans)},"recurringRules":${stringifySafe(recurringRules)},"splitGroups":${stringifySafe(splitGroups)},"automations":${stringifySafe(automations)}}`);
    } catch (error) {
        console.error('Export error:', error);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to export data' });
        } else {
            res.end();
        }
    }
});

// Import User Data (JSON)
router.post('/import', authenticateToken, strictLimiter, handleJsonUpload, async (req: AuthRequest, res) => {
    try {
        const userId = req.user!.id;
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }
        const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
        if (mode === 'replace') {
            const header = req.headers[USER_STEP_UP_HEADER];
            const stepUpToken = Array.isArray(header) ? header[0] : header;
            const stepUpResult = await verifyBoundStepUpToken('user-stepup', stepUpToken, userId, {
                action: 'data.replace',
                targetId: '',
                singleUse: true,
            }).catch(() => ({ ok: false as const }));
            if (!stepUpResult.ok) {
                return res.status(403).json({
                    error: 'Confirm your identity again before replacing all account data.',
                    code: 'STEP_UP_REQUIRED',
                    stepUp: { action: 'data.replace', targetId: '' },
                });
            }
        }

        const fileContent = req.file.buffer.toString('utf-8');
        let raw: unknown;
        try {
            raw = JSON.parse(fileContent);
        } catch {
            return res.status(400).json({ error: 'Invalid JSON file' });
        }

        const parsed = importBackupSchema.safeParse(raw);
        if (!parsed.success) {
            return res.status(400).json({
                error: parsed.error.issues[0]?.message || 'Invalid backup format',
            });
        }
        const data = parsed.data;

        // H11: duplicate ids in the file would collapse in the remap maps — reject.
        const accountIds = data.accounts.map((a) => a.id);
        if (new Set(accountIds).size !== accountIds.length) {
            return res.status(400).json({ error: 'Backup contains duplicate account ids.' });
        }
        const txIds = data.transactions.map((t) => t.id).filter((id): id is number => id != null);
        if (new Set(txIds).size !== txIds.length) {
            return res.status(400).json({ error: 'Backup contains duplicate transaction ids.' });
        }

        const declaredAccountIds = new Set(accountIds);
        for (const txItem of data.transactions) {
            const sum = txItem.splits.reduce((acc, s) => acc + s.amount, 0n);
            if (sum !== 0n) {
                return res.status(400).json({
                    error: `Transaction "${txItem.description}" is not balanced (splits sum to ${sum.toString()}, must be 0).`,
                });
            }
            if (txItem.splits.every((s) => s.amount === 0n)) {
                return res.status(400).json({
                    error: `Transaction "${txItem.description}" has an all-zero split set.`,
                });
            }
            for (const split of txItem.splits) {
                if (!declaredAccountIds.has(split.accountId)) {
                    return res.status(400).json({
                        error: `Account ID ${split.accountId} referenced by transaction "${txItem.description}" is missing from accounts list.`,
                    });
                }
            }
        }
        for (const rule of data.recurringRules ?? []) {
            for (const accountId of templateAccountIds(rule.template)) {
                if (!declaredAccountIds.has(accountId)) {
                    return res.status(400).json({
                        error: `Recurring rule "${rule.name}" references missing account ID ${accountId}.`,
                    });
                }
            }
        }

        const fingerprint = backupFingerprint(data);
        const warnings: string[] = [];
        const counts = {
            accountsCreated: 0, accountsDeduped: 0,
            transactionsPosted: 0, transactionsDeduped: 0,
            goals: 0, budgets: 0, budgetPlans: 0, recurringRules: 0, splitGroups: 0, automations: 0,
        };

        const assertAcyclic = (nodes: ReadonlyArray<{ id?: string | null; parentId?: string | null }>, label: string): string | null => {
            const parentById = new Map<string, string>();
            for (const node of nodes) {
                if (node.id && node.parentId) parentById.set(node.id, node.parentId);
            }
            const state = new Map<string, 1 | 2>();
            for (const id of parentById.keys()) {
                let curr: string | undefined = id;
                const path: string[] = [];
                while (curr && state.get(curr) !== 2) {
                    if (state.get(curr) === 1) {
                        return `Backup contains a cyclic parentId reference in ${label}.`;
                    }
                    state.set(curr, 1);
                    path.push(curr);
                    curr = parentById.get(curr);
                }
                for (const visited of path) state.set(visited, 2);
            }
            return null;
        };
        for (const budget of data.budgets ?? []) {
            const cycleError = assertAcyclic(budget.items ?? [], 'budget items');
            if (cycleError) return res.status(400).json({ error: cycleError });
        }
        for (const plan of data.budgetPlans ?? []) {
            const cycleError = assertAcyclic(plan.lines ?? [], 'budget plan lines');
            if (cycleError) return res.status(400).json({ error: cycleError });
        }

        if (mode === 'replace') {
            await resetUserFinancialData(userId);
        }

        await prisma.$transaction(async (tx) => {
            const accountIdMap = new Map<number, number>();
            const txIdMap = new Map<number, number>();
            const goalIdMap = new Map<string, string>();
            const ruleIdMap = new Map<string, string>();
            const occurrenceIdMap = new Map<string, string>();

            // 1. Categories (all five types round-trip)
            for (const cat of data.categories ?? []) {
                const key = cat.key ?? canonicalSubType(cat.type, cat.name) ?? cat.name;
                const existing = await tx.category.findFirst({ where: { userId, key, type: cat.type } });
                if (!existing) {
                    await tx.category.create({
                        data: {
                            name: canonicalLabel(cat.type, cat.name) ?? cat.name,
                            key,
                            type: cat.type,
                            isSystem: cat.isSystem ?? isSystemCategory(cat.type, key),
                            userId,
                        },
                    });
                }
            }

            // 2. Accounts (merge dedupes by active name+type; archived state applied after postings)
            const existingAccounts = await tx.account.findMany({
                where: { userId, deletedAt: null },
                select: { id: true, name: true, type: true },
            });
            const existingByKey = new Map<string, number>(existingAccounts.map((a: { id: number; name: string; type: string }) => [`${a.name.toLowerCase()}|${a.type}`, a.id]));
            const archiveAfter: { newId: number; deletedAt: Date | null; hardDeletedAt: Date | null }[] = [];
            for (const acc of data.accounts) {
                const key = `${acc.name.toLowerCase()}|${acc.type}`;
                const dedupedId = mode === 'merge' ? existingByKey.get(key) : undefined;
                if (dedupedId) {
                    accountIdMap.set(acc.id, dedupedId);
                    counts.accountsDeduped += 1;
                    continue;
                }
                const created = await tx.account.create({
                    data: {
                        name: acc.name,
                        type: acc.type,
                        subType: acc.subType ? canonicalSubType(acc.type, acc.subType) : null,
                        interestRate: acc.interestRate ?? null,
                        dueDate: toDate(acc.dueDate),
                        symbol: acc.symbol ?? null,
                        units: acc.units ?? null,
                        lastMarketPrice: acc.lastMarketPrice ?? null,
                        lastMarketUpdate: toDate(acc.lastMarketUpdate),
                        loanPrincipalPaise: acc.loanPrincipalPaise ?? null,
                        tenureMonths: acc.tenureMonths ?? null,
                        emiPaise: acc.emiPaise ?? null,
                        creditLimitPaise: acc.creditLimitPaise ?? null,
                        statementDay: acc.statementDay ?? null,
                        dueDay: acc.dueDay ?? null,
                        userId,
                    },
                });
                accountIdMap.set(acc.id, created.id);
                existingByKey.set(key, created.id);
                counts.accountsCreated += 1;
                if (acc.deletedAt || acc.hardDeletedAt) {
                    archiveAfter.push({ newId: created.id, deletedAt: toDate(acc.deletedAt), hardDeletedAt: toDate(acc.hardDeletedAt) });
                }
            }
            const mapAccount = (oldId: number | null | undefined): number | null =>
                oldId == null ? null : accountIdMap.get(oldId) ?? null;

            // 3. Goals (recurringRuleId linked after rules exist)
            const existingGoals = mode === 'merge'
                ? await tx.goal.findMany({ where: { userId }, select: { name: true, targetAmount: true, linkedAccountId: true } })
                : [];
            const goalKeys = new Set(existingGoals.map((g: { name: string; targetAmount: bigint; linkedAccountId: number | null }) => `${g.name.toLowerCase()}|${g.targetAmount.toString()}|${g.linkedAccountId ?? ''}`));
            for (const goal of data.goals ?? []) {
                const linkedAccountId = mapAccount(goal.linkedAccountId);
                const key = `${goal.name.toLowerCase()}|${goal.targetAmount.toString()}|${linkedAccountId ?? ''}`;
                if (mode === 'merge' && goalKeys.has(key)) continue;
                const created = await tx.goal.create({
                    data: {
                        userId,
                        name: goal.name,
                        targetAmount: goal.targetAmount,
                        targetDate: toDate(goal.targetDate),
                        linkedAccountId,
                        baselineBalancePaise: goal.baselineBalancePaise ?? null,
                        baselineAt: toDate(goal.baselineAt),
                        savedPaise: goal.savedPaise ?? 0n,
                        notes: goal.notes ?? null,
                        archivedAt: toDate(goal.archivedAt),
                    },
                });
                if (goal.id) goalIdMap.set(goal.id, created.id);
                goalKeys.add(key);
                counts.goals += 1;
            }

            // 4. Budgets + plans
            const existingBudgets = mode === 'merge'
                ? await tx.budget.findMany({ where: { userId, deletedAt: null }, select: { name: true, period: true, startDate: true } })
                : [];
            const budgetKeys = new Set(existingBudgets.map((b: { name: string; period: string; startDate: Date }) => `${b.name.toLowerCase()}|${b.period}|${b.startDate.toISOString().slice(0, 10)}`));
            for (const budget of data.budgets ?? []) {
                const key = `${budget.name.toLowerCase()}|${budget.period ?? 'MONTHLY'}|${new Date(budget.startDate).toISOString().slice(0, 10)}`;
                if (mode === 'merge' && budgetKeys.has(key)) continue;
                const created = await tx.budget.create({
                    data: {
                        userId,
                        name: budget.name,
                        period: budget.period ?? 'MONTHLY',
                        startDate: new Date(budget.startDate),
                        endDate: toDate(budget.endDate),
                        rollover: budget.rollover ?? false,
                        rolloverCapPaise: budget.rolloverCapPaise ?? null,
                        type: budget.type ?? 'FIXED',
                        notes: budget.notes ?? null,
                        deletedAt: toDate(budget.deletedAt),
                    },
                });
                const itemIdMap = new Map<string, string>();
                const visitingItems = new Set<string>();
                const items = budget.items ?? [];
                const createItem = async (item: (typeof items)[number]): Promise<string> => {
                    if (item.id && itemIdMap.has(item.id)) return itemIdMap.get(item.id)!;
                    if (item.id) {
                        if (visitingItems.has(item.id)) {
                            throw new Error('Cyclic parentId detected in budget items.');
                        }
                        visitingItems.add(item.id);
                    }
                    try {
                        let parentId: string | null = null;
                        if (item.parentId) {
                            const parent = items.find((i) => i.id === item.parentId);
                            if (parent) parentId = await createItem(parent);
                        }
                        const row = await tx.budgetItem.create({
                            data: {
                                budgetId: created.id,
                                name: item.name ?? null,
                                accountId: mapAccount(item.accountId),
                                tag: item.tag ?? null,
                                amountPaise: item.amountPaise ?? 0n,
                                percent: item.percent ?? null,
                                parentId,
                                alertAt: item.alertAt ?? [50, 80, 100],
                            },
                        });
                        if (item.id) itemIdMap.set(item.id, row.id);
                        return row.id;
                    } finally {
                        if (item.id) visitingItems.delete(item.id);
                    }
                };
                for (const item of items) await createItem(item);
                budgetKeys.add(key);
                counts.budgets += 1;
            }

            const existingPlans = mode === 'merge'
                ? await tx.budgetPlan.findMany({ where: { userId, deletedAt: null }, select: { name: true, anchorMonth: true } })
                : [];
            const planKeys = new Set(existingPlans.map((p: { name: string; anchorMonth: string }) => `${p.name.toLowerCase()}|${p.anchorMonth}`));
            for (const plan of data.budgetPlans ?? []) {
                const key = `${plan.name.toLowerCase()}|${plan.anchorMonth}`;
                if (mode === 'merge' && planKeys.has(key)) continue;
                const created = await tx.budgetPlan.create({
                    data: {
                        userId,
                        name: plan.name,
                        period: plan.period ?? 'MONTHLY',
                        mode: plan.mode ?? 'PERCENT',
                        rolloverDefault: plan.rolloverDefault ?? false,
                        anchorMonth: plan.anchorMonth,
                        customStart: toDate(plan.customStart),
                        customEnd: toDate(plan.customEnd),
                        deletedAt: toDate(plan.deletedAt),
                    },
                });
                const lineIdMap = new Map<string, string>();
                const visitingLines = new Set<string>();
                const lines = plan.lines ?? [];
                const createLine = async (line: (typeof lines)[number]): Promise<string> => {
                    if (line.id && lineIdMap.has(line.id)) return lineIdMap.get(line.id)!;
                    if (line.id) {
                        if (visitingLines.has(line.id)) {
                            throw new Error('Cyclic parentId detected in budget plan lines.');
                        }
                        visitingLines.add(line.id);
                    }
                    try {
                        let parentId: string | null = null;
                        if (line.parentId) {
                            const parent = lines.find((l) => l.id === line.parentId);
                            if (parent) parentId = await createLine(parent);
                        }
                        const row = await tx.budgetLine.create({
                            data: {
                                planId: created.id,
                                parentId,
                                accountIds: (line.accountIds ?? []).map((id) => mapAccount(id)).filter((id): id is number => id != null),
                                categoryKeys: line.categoryKeys ?? [],
                                label: line.label ?? null,
                                percent: line.percent ?? null,
                                targetPaise: line.targetPaise ?? 0n,
                                rollover: line.rollover ?? false,
                                rolloverCapPaise: line.rolloverCapPaise ?? null,
                                order: line.order ?? 0,
                                notes: line.notes ?? null,
                            },
                        });
                        if (line.id) lineIdMap.set(line.id, row.id);
                        return row.id;
                    } finally {
                        if (line.id) visitingLines.delete(line.id);
                    }
                };
                for (const line of lines) await createLine(line);
                for (const week of plan.weeks ?? []) {
                    await tx.budgetWeek.create({
                        data: {
                            planId: created.id,
                            monthKey: week.monthKey,
                            weekIndex: week.weekIndex,
                            weekStart: new Date(week.weekStart),
                            incomePaise: week.incomePaise ?? 0n,
                        },
                    });
                }
                planKeys.add(key);
                counts.budgetPlans += 1;
            }

            // 5. Recurring rules + occurrences (transaction links applied after transactions)
            const existingRules = mode === 'merge'
                ? await tx.recurringRule.findMany({ where: { userId, deletedAt: null }, select: { id: true, name: true, rrule: true, startDate: true } })
                : [];
            const ruleByKey = new Map<string, string>(existingRules.map((r: { id: string; name: string; rrule: string; startDate: Date }) => [`${r.name.toLowerCase()}|${r.rrule}|${r.startDate.toISOString().slice(0, 10)}`, r.id]));
            const occurrenceLinks: { newOccurrenceId: string; oldTransactionId: number }[] = [];
            for (const rule of data.recurringRules ?? []) {
                const key = `${rule.name.toLowerCase()}|${rule.rrule}|${new Date(rule.startDate).toISOString().slice(0, 10)}`;
                let newRuleId: string | undefined = mode === 'merge' ? ruleByKey.get(key) : undefined;
                if (!newRuleId) {
                    const created = await tx.recurringRule.create({
                        data: {
                            userId,
                            name: rule.name,
                            template: remapTemplateAccounts(rule.template, accountIdMap) as never,
                            rrule: rule.rrule,
                            timezone: rule.timezone ?? 'Asia/Kolkata',
                            startDate: new Date(rule.startDate),
                            endDate: toDate(rule.endDate),
                            maxRuns: rule.maxRuns ?? null,
                            mode: rule.mode ?? 'AUTO_POST',
                            catchUp: rule.catchUp ?? 'ALL',
                            weekendPolicy: rule.weekendPolicy ?? 'SAME',
                            amountMode: rule.amountMode ?? 'FIXED',
                            formula: remapFormulaAccounts(rule.formula, accountIdMap),
                            allocation: remapAllocationAccounts(rule.allocation, accountIdMap) as never,
                            nextRunAt: new Date(rule.nextRunAt),
                            confirmLargeAmount: rule.confirmLargeAmount ?? false,
                            isActive: rule.isActive ?? true,
                            remindDaysBefore: rule.remindDaysBefore ?? 0,
                            runCount: rule.runCount ?? 0,
                            lastRunAt: toDate(rule.lastRunAt),
                            deletedAt: toDate(rule.deletedAt),
                        },
                    });
                    newRuleId = created.id;
                    ruleByKey.set(key, created.id);
                    counts.recurringRules += 1;
                }
                const resolvedRuleId = newRuleId as string;
                if (rule.id) ruleIdMap.set(rule.id, resolvedRuleId);
                const existingOccurrences = await tx.recurringOccurrence.findMany({
                    where: { ruleId: resolvedRuleId },
                    select: { id: true, dueDate: true },
                });
                const occByDue = new Map<string, string>(existingOccurrences.map((o: { id: string; dueDate: Date }) => [o.dueDate.toISOString(), o.id]));
                for (const occ of rule.occurrences ?? []) {
                    const dueDate = new Date(occ.dueDate);
                    let newOccId: string | undefined = occByDue.get(dueDate.toISOString());
                    if (!newOccId) {
                        const created = await tx.recurringOccurrence.create({
                            data: {
                                ruleId: resolvedRuleId,
                                dueDate,
                                status: occ.status ?? 'PENDING',
                                amountPaise: occ.amountPaise ?? null,
                                lines: occ.lines == null ? Prisma.DbNull : (remapTemplateAccounts(occ.lines, accountIdMap) as never),
                                retryCount: occ.retryCount ?? 0,
                                lastAttemptAt: toDate(occ.lastAttemptAt),
                                note: occ.note ?? null,
                                error: occ.error ?? null,
                                postedAt: toDate(occ.postedAt),
                            },
                        });
                        newOccId = created.id;
                        occByDue.set(dueDate.toISOString(), created.id);
                    }
                    const resolvedOccId = newOccId as string;
                    if (occ.id) occurrenceIdMap.set(occ.id, resolvedOccId);
                    if (occ.transactionId != null) occurrenceLinks.push({ newOccurrenceId: resolvedOccId, oldTransactionId: occ.transactionId });
                }
            }

            // Goals: link recurring rules now that they exist
            for (const goal of data.goals ?? []) {
                if (goal.id && goal.recurringRuleId && goalIdMap.has(goal.id) && ruleIdMap.has(goal.recurringRuleId)) {
                    await tx.goal.update({
                        where: { id: goalIdMap.get(goal.id)! },
                        data: { recurringRuleId: ruleIdMap.get(goal.recurringRuleId)! },
                    });
                }
            }

            // 6. Transactions in bulk (invariants checked in memory; history
            // rows written alongside). Per-row postTransaction() here cost
            // ~5 sequential queries per transaction and timed the restore
            // transaction out at backup scale (RPERF-02).
            const existingKeys = new Map<string, number>();
            const keyRows = await tx.transaction.findMany({
                where: { userId, idempotencyKey: { not: null } },
                select: { id: true, idempotencyKey: true },
            });
            for (const row of keyRows) if (row.idempotencyKey) existingKeys.set(row.idempotencyKey, row.id);

            const remapSourceId = (sourceId: string | null | undefined): string | null => {
                if (!sourceId) return null;
                return occurrenceIdMap.get(sourceId) ?? goalIdMap.get(sourceId) ?? sourceId;
            };

            const restoreTimeZone = await resolveUserTimeZone(tx, userId);
            type PreparedTx = {
                item: (typeof data.transactions)[number];
                key: string;
                date: Date;
                postStatus: (typeof data.transactions)[number]['status'];
                lines: { accountId: number; amount: bigint; units: string | number | null; reconciledAt: Date | null; statementRunId: string | null }[];
            };
            const preparedTxs: PreparedTx[] = [];
            const voidedLinksToRemap: { newTxId: number; raw: unknown }[] = [];
            for (let index = 0; index < data.transactions.length; index += 1) {
                const item = data.transactions[index];
                const key = item.idempotencyKey ?? `backup:${fingerprint}:${item.id ?? index}`;
                const existingId = existingKeys.get(key);
                if (existingId) {
                    if (item.id != null) txIdMap.set(item.id, existingId);
                    counts.transactionsDeduped += 1;
                    continue;
                }
                const lines = item.splits.map((split) => ({
                    accountId: accountIdMap.get(split.accountId)!,
                    amount: split.amount,
                    units: split.units ?? null,
                    reconciledAt: toDate(split.reconciledAt),
                    statementRunId: split.statementRunId ?? null,
                }));
                assertBalanced(lines);
                preparedTxs.push({
                    item,
                    key,
                    date: resolvePostDate(new Date(item.date).toISOString().slice(0, 10), restoreTimeZone),
                    postStatus: item.status === 'VOIDED' ? (item.preVoidStatus ?? 'COMPLETED') : item.status,
                    lines,
                });
                // Claim the key now so a duplicate later in the file dedupes
                // exactly like the sequential path did.
                existingKeys.set(key, -1);
            }

            const RESTORE_CHUNK = 500;
            for (let offset = 0; offset < preparedTxs.length; offset += RESTORE_CHUNK) {
                const chunk = preparedTxs.slice(offset, offset + RESTORE_CHUNK);
                await tx.transaction.createMany({
                    data: chunk.map(({ item, key, date, postStatus }) => ({
                        userId,
                        description: item.description,
                        date,
                        status: item.status === 'VOIDED' ? 'VOIDED' : postStatus,
                        source: item.source ?? 'IMPORT',
                        sourceId: remapSourceId(item.sourceId),
                        idempotencyKey: key,
                        tags: item.tags ?? [],
                        ...(item.status === 'VOIDED'
                            ? {
                                  deletedAt: toDate(item.deletedAt) ?? new Date(),
                                  voidReason: item.voidReason ?? null,
                                  preVoidStatus: item.preVoidStatus ?? postStatus,
                              }
                            : {}),
                    })),
                });
                const createdRows = await tx.transaction.findMany({
                    where: { userId, idempotencyKey: { in: chunk.map((c) => c.key) } },
                    select: { id: true, idempotencyKey: true },
                });
                const idByKey = new Map(createdRows.map((row) => [row.idempotencyKey as string, row.id]));
                const splitRows: Prisma.TransactionSplitCreateManyInput[] = [];
                const historyRows: Prisma.TransactionHistoryCreateManyInput[] = [];
                for (const prepared of chunk) {
                    const newId = idByKey.get(prepared.key);
                    if (!newId) throw new Error(`Restore lost transaction for key ${prepared.key}`);
                    existingKeys.set(prepared.key, newId);
                    if (prepared.item.id != null) txIdMap.set(prepared.item.id, newId);
                    counts.transactionsPosted += 1;
                    for (const line of prepared.lines) {
                        splitRows.push({
                            transactionId: newId,
                            accountId: line.accountId,
                            amount: line.amount,
                            units: line.units === null || line.units === '' ? null : line.units,
                            reconciledAt: line.reconciledAt,
                            statementRunId: line.statementRunId,
                        });
                    }
                    historyRows.push({
                        transactionId: newId,
                        userId,
                        action: 'CREATE',
                        before: Prisma.JsonNull,
                        after: Prisma.JsonNull,
                        actor: 'SYSTEM',
                    });
                    if (prepared.item.status === 'VOIDED') {
                        const snapshotSplits = prepared.lines.map((line) => ({ accountId: line.accountId, amount: line.amount, units: line.units }));
                        const diff = diffTransactionSnapshots(
                            {
                                description: prepared.item.description,
                                date: prepared.date,
                                status: prepared.postStatus,
                                source: prepared.item.source ?? 'IMPORT',
                                sourceId: remapSourceId(prepared.item.sourceId),
                                tags: prepared.item.tags ?? [],
                                voidReason: null,
                                splits: snapshotSplits,
                            },
                            {
                                description: prepared.item.description,
                                date: prepared.date,
                                status: 'VOIDED',
                                source: prepared.item.source ?? 'IMPORT',
                                sourceId: remapSourceId(prepared.item.sourceId),
                                tags: prepared.item.tags ?? [],
                                voidReason: prepared.item.voidReason ?? null,
                                splits: snapshotSplits,
                            },
                        );
                        historyRows.push({
                            transactionId: newId,
                            userId,
                            action: 'VOID',
                            before: diff.before as never,
                            after: diff.after as never,
                            actor: 'SYSTEM',
                        });
                        if (prepared.item.voidedSplitLinks != null) voidedLinksToRemap.push({ newTxId: newId, raw: prepared.item.voidedSplitLinks });
                    }
                }
                await tx.transactionSplit.createMany({ data: splitRows });
                await tx.transactionHistory.createMany({ data: historyRows });
            }

            // Link recurring occurrences to their imported transactions
            for (const link of occurrenceLinks) {
                const newTxId = txIdMap.get(link.oldTransactionId);
                if (newTxId) {
                    await tx.recurringOccurrence.update({
                        where: { id: link.newOccurrenceId },
                        data: { transactionId: newTxId },
                    });
                }
            }

            // 7. Split groups (owned groups; other members restore as offline members)
            const mapTx = (oldId: number | null | undefined): number | null =>
                oldId == null ? null : txIdMap.get(oldId) ?? null;
            const existingGroupNames = mode === 'merge'
                ? new Set((await tx.splitGroup.findMany({ where: { userId, deletedAt: null }, select: { name: true } })).map((g: { name: string }) => g.name.toLowerCase()))
                : new Set<string>();
            const splitEntityMaps = {
                shares: new Map<string, string>(),
                expenses: new Map<string, string>(),
                settlements: new Map<string, string>(),
                adjustmentEntries: new Map<string, string>(),
            };
            let unlinkedMemberCount = 0;
            for (const group of data.splitGroups ?? []) {
                if (mode === 'merge' && existingGroupNames.has(group.name.toLowerCase())) continue;
                const createdGroup = await tx.splitGroup.create({
                    data: {
                        userId,
                        name: group.name,
                        emoji: group.emoji ?? null,
                        postingMode: group.postingMode ?? 'DRAFT',
                        crossNetEnabled: group.crossNetEnabled ?? false,
                        deletedAt: toDate(group.deletedAt),
                    },
                });
                const memberIdMap = new Map<string, string>();
                for (const member of group.members) {
                    const isOwnerMember = member.isMe === true;
                    if (!isOwnerMember && member.userId) unlinkedMemberCount += 1;
                    const createdMember = await tx.splitMember.create({
                        data: {
                            groupId: createdGroup.id,
                            name: member.name,
                            email: member.email ?? null,
                            isMe: isOwnerMember,
                            userId: isOwnerMember ? userId : null,
                            status: isOwnerMember ? 'ACTIVE' : member.status ?? 'ACTIVE',
                            postAccountId: isOwnerMember ? mapAccount(member.postAccountId) : null,
                            accountId: mapAccount(member.accountId),
                            invitedAt: toDate(member.invitedAt),
                            respondedAt: toDate(member.respondedAt),
                        },
                    });
                    memberIdMap.set(member.id, createdMember.id);
                }
                const mapMember = (oldId: string): string | null => memberIdMap.get(oldId) ?? null;

                for (const expense of group.expenses ?? []) {
                    const paidById = mapMember(expense.paidById);
                    if (!paidById) continue;
                    const createdExpense = await tx.splitExpense.create({
                        data: {
                            groupId: createdGroup.id,
                            entryType: expense.entryType ?? 'EXPENSE',
                            description: expense.description,
                            amountPaise: expense.amountPaise,
                            date: new Date(expense.date),
                            category: expense.category ?? null,
                            paidById,
                            transactionId: mapTx(expense.transactionId),
                            accountId: mapAccount(expense.accountId),
                            categoryAccountId: mapAccount(expense.categoryAccountId),
                            status: expense.status ?? 'APPROVED',
                            clientRequestId: expense.clientRequestId ?? null,
                            confirmLargeAmount: expense.confirmLargeAmount ?? false,
                        },
                    });
                    splitEntityMaps.expenses.set(expense.id, createdExpense.id);
                    for (const share of expense.shares) {
                        const memberId = mapMember(share.memberId);
                        if (!memberId) continue;
                        const createdShare = await tx.splitShare.create({
                            data: {
                                expenseId: createdExpense.id,
                                memberId,
                                amountPaise: share.amountPaise,
                                transactionId: mapTx(share.transactionId),
                                shareForBooks: share.shareForBooks ?? true,
                            },
                        });
                        if (share.id) splitEntityMaps.shares.set(share.id, createdShare.id);
                    }
                    for (const approval of expense.approvals ?? []) {
                        const memberId = mapMember(approval.memberId);
                        if (!memberId) continue;
                        await tx.splitApproval.create({
                            data: {
                                expenseId: createdExpense.id,
                                memberId,
                                status: approval.status ?? 'PENDING',
                                respondedAt: toDate(approval.respondedAt),
                            },
                        });
                    }
                }

                for (const settlement of group.settlements ?? []) {
                    const fromId = mapMember(settlement.fromId);
                    const toId = mapMember(settlement.toId);
                    if (!fromId || !toId) continue;
                    const createdSettlement = await tx.splitSettlement.create({
                        data: {
                            groupId: createdGroup.id,
                            fromId,
                            toId,
                            amountPaise: settlement.amountPaise,
                            date: new Date(settlement.date),
                            note: settlement.note ?? null,
                            accountId: mapAccount(settlement.accountId),
                            transactionId: mapTx(settlement.transactionId),
                            counterAccountId: mapAccount(settlement.counterAccountId),
                            counterTransactionId: mapTx(settlement.counterTransactionId),
                        },
                    });
                    splitEntityMaps.settlements.set(settlement.id, createdSettlement.id);
                }

                for (const adjustment of group.adjustments ?? []) {
                    const createdAdjustment = await tx.splitAdjustment.create({
                        data: {
                            groupId: createdGroup.id,
                            createdById: adjustment.createdById ? mapMember(adjustment.createdById) : null,
                            date: new Date(adjustment.date),
                            note: adjustment.note,
                            hopsJson: (adjustment.hopsJson ?? []) as never,
                            explanation: adjustment.explanation ?? '',
                        },
                    });
                    for (const leg of adjustment.legs) {
                        const memberId = mapMember(leg.memberId);
                        const counterMemberId = mapMember(leg.counterMemberId);
                        if (!memberId || !counterMemberId) continue;
                        await tx.splitAdjustmentLeg.create({
                            data: { adjustmentId: createdAdjustment.id, memberId, counterMemberId, deltaPaise: leg.deltaPaise },
                        });
                    }
                    for (const entry of adjustment.entries ?? []) {
                        const memberId = mapMember(entry.memberId);
                        if (!memberId) continue;
                        const createdEntry = await tx.splitAdjustmentEntry.create({
                            data: { adjustmentId: createdAdjustment.id, memberId, transactionId: mapTx(entry.transactionId) },
                        });
                        if (entry.id) splitEntityMaps.adjustmentEntries.set(entry.id, createdEntry.id);
                    }
                }

                for (const counter of group.counterAccounts ?? []) {
                    const memberId = mapMember(counter.memberId);
                    const accountId = mapAccount(counter.accountId);
                    if (!memberId || !accountId) continue;
                    await tx.splitCounterAccount.create({
                        data: { userId, groupId: createdGroup.id, memberId, accountId },
                    });
                }
                existingGroupNames.add(group.name.toLowerCase());
                counts.splitGroups += 1;
            }
            if (unlinkedMemberCount > 0) {
                warnings.push(`${unlinkedMemberCount} split member(s) were restored without their fynd.money account link; re-invite them to reconnect their books.`);
            }

            // Remap SPLIT sourceIds + voided split-link snapshots to the new entity ids
            const splitSourceRemap = new Map<string, string>([
                ...splitEntityMaps.expenses,
                ...splitEntityMaps.settlements,
            ]);
            for (const item of data.transactions) {
                if (item.id == null || !item.sourceId) continue;
                const newSourceId = splitSourceRemap.get(item.sourceId);
                const newTxId = txIdMap.get(item.id);
                if (newSourceId && newTxId) {
                    await tx.transaction.update({ where: { id: newTxId }, data: { sourceId: newSourceId } });
                }
            }
            for (const { newTxId, raw } of voidedLinksToRemap) {
                const links = raw as {
                    shares?: string[];
                    expenses?: string[];
                    settlements?: { id: string; accountId: number | null }[];
                    counterSettlements?: { id: string; counterAccountId: number | null }[];
                    adjustmentEntries?: string[];
                };
                const remapped = {
                    shares: (links.shares ?? []).map((id) => splitEntityMaps.shares.get(id)).filter(Boolean),
                    expenses: (links.expenses ?? []).map((id) => splitEntityMaps.expenses.get(id)).filter(Boolean),
                    settlements: (links.settlements ?? [])
                        .map((s) => ({ id: splitEntityMaps.settlements.get(s.id), accountId: mapAccount(s.accountId) }))
                        .filter((s) => s.id),
                    counterSettlements: (links.counterSettlements ?? [])
                        .map((s) => ({ id: splitEntityMaps.settlements.get(s.id), counterAccountId: mapAccount(s.counterAccountId) }))
                        .filter((s) => s.id),
                    adjustmentEntries: (links.adjustmentEntries ?? []).map((id) => splitEntityMaps.adjustmentEntries.get(id)).filter(Boolean),
                };
                await tx.transaction.update({ where: { id: newTxId }, data: { voidedSplitLinks: remapped as never } });
            }

            // 8. Automations (secrets are never exported; webhook automations need a fresh secret)
            const existingAutomationNames = mode === 'merge'
                ? new Set((await tx.automation.findMany({ where: { userId }, select: { name: true } })).map((a: { name: string }) => a.name.toLowerCase()))
                : new Set<string>();
            for (const automation of data.automations ?? []) {
                if (mode === 'merge' && existingAutomationNames.has(automation.name.toLowerCase())) continue;
                const needsSecret = automation.triggerType === 'WEBHOOK';
                await tx.automation.create({
                    data: {
                        userId,
                        name: automation.name,
                        description: automation.description ?? null,
                        triggerType: automation.triggerType ?? 'MANUAL',
                        triggerConfig: (automation.triggerConfig ?? {}) as never,
                        script: automation.script,
                        variables: (automation.variables ?? {}) as never,
                        isActive: needsSecret ? false : automation.isActive ?? false,
                        archivedAt: toDate(automation.archivedAt),
                    },
                });
                if (needsSecret) warnings.push(`Automation "${automation.name}" was restored paused: generate a new webhook secret before enabling it.`);
                existingAutomationNames.add(automation.name.toLowerCase());
                counts.automations += 1;
            }

            // 9. Archived account state lands last so postings above stayed valid
            for (const entry of archiveAfter) {
                await tx.account.update({
                    where: { id: entry.newId },
                    data: { deletedAt: entry.deletedAt, hardDeletedAt: entry.hardDeletedAt },
                });
            }
        }, { timeout: 120_000, maxWait: 15_000 });

        res.json({ message: 'Import successful', mode, fingerprint, counts, warnings });
    } catch (error) {
        console.error('Import error:', error);
        res.status(500).json({ error: 'Failed to import data' });
    }
});

export default router;
