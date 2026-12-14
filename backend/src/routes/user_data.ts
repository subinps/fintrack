import express from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createAsyncRouter } from '../lib/async-handler';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { canonicalLabel, canonicalSubType, isSystemCategory } from '../lib/categories';
import { strictLimiter } from '../lib/validation';
import multer from 'multer';

const router = createAsyncRouter();

const MAX_JSON_IMPORT_BYTES = 10 * 1024 * 1024;
// Transactions are written in chunks so a large restore stays inside one transaction without
// turning into thousands of round trips (RPERF-02).
const IMPORT_TRANSACTION_CHUNK = 500;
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

const importCategorySchema = z.object({
    id: z.coerce.number().int(),
    name: z.string().trim().min(1).max(120),
    type: z.enum(['INCOME', 'EXPENSE']),
});

const importAccountSchema = z.object({
    id: z.coerce.number().int(),
    name: z.string().trim().min(1).max(120),
    type: z.enum(VALID_ACCOUNT_TYPES),
    subType: z.string().trim().max(80).nullable().optional(),
    interestRate: z.number().finite().nullable().optional(),
    dueDate: z.union([z.string(), z.date()]).nullable().optional(),
    symbol: z.string().trim().max(40).nullable().optional(),
    units: z.number().finite().nullable().optional(),
    lastMarketPrice: z.union([z.string(), z.number()]).nullable().optional(),
});

const bigIntAmountSchema = z.union([z.string(), z.number().int(), z.bigint()]).transform((val, ctx) => {
    try {
        if (typeof val === 'number' && !Number.isSafeInteger(val)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Split amount must be an exact integer paise value' });
            return z.NEVER;
        }
        return BigInt(val);
    } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid split amount' });
        return z.NEVER;
    }
});

const importSplitSchema = z.object({
    accountId: z.coerce.number().int(),
    amount: bigIntAmountSchema,
    units: z.union([z.string(), z.number()]).nullable().optional(),
});

const importTransactionSchema = z.object({
    description: z.string().trim().min(1).max(500),
    date: z.union([z.string(), z.date()]).refine((d) => !Number.isNaN(new Date(d).getTime()), 'Invalid transaction date'),
    status: z.enum(VALID_TRANSACTION_STATUSES).optional().default('COMPLETED'),
    splits: z.array(importSplitSchema).min(2).max(100),
});

const importBackupSchema = z.object({
    categories: z.array(importCategorySchema).max(1000).optional(),
    accounts: z.array(importAccountSchema).max(1000),
    transactions: z.array(importTransactionSchema).max(20_000),
});

const stringifySafe = (value: unknown) =>
    JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v));

// Export User Data (streaming JSON in O(500) heap batches)
router.get('/export', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const userId = req.user!.id;

        const [accounts, categories] = await Promise.all([
            prisma.account.findMany({ where: { userId } }),
            prisma.category.findMany({ where: { userId } }),
        ]);

        res.setHeader('Content-Disposition', `attachment; filename="fynd_money_backup_${new Date().toISOString().split('T')[0]}.json"`);
        res.setHeader('Content-Type', 'application/json');

        res.write(`{"version":1,"exportedAt":${JSON.stringify(new Date())},"accounts":${stringifySafe(accounts)},"categories":${stringifySafe(categories)},"transactions":[`);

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

        res.end(']}');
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

        const declaredAccountIds = new Set(data.accounts.map((a) => a.id));
        for (const txItem of data.transactions) {
            const sum = txItem.splits.reduce((acc, s) => acc + s.amount, 0n);
            if (sum !== 0n) {
                return res.status(400).json({
                    error: `Transaction "${txItem.description}" is not balanced (splits sum to ${sum.toString()}, must be 0).`,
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

        // Transactional Import
        await prisma.$transaction(async (tx) => {
            const accountIdMap = new Map<number, number>();

            // 1. Import Categories
            if (data.categories) {
                for (const cat of data.categories) {
                    const key = canonicalSubType(cat.type, cat.name) ?? cat.name;
                    let category = await tx.category.findFirst({
                        where: { userId, key, type: cat.type },
                    });

                    if (!category) {
                        category = await tx.category.create({
                            data: {
                                name: canonicalLabel(cat.type, cat.name) ?? cat.name,
                                key,
                                type: cat.type,
                                isSystem: isSystemCategory(cat.type, key),
                                userId,
                            },
                        });
                    }
                    void category;
                }
            }

            // 2. Import Accounts
            for (const acc of data.accounts) {
                const newAccount = await tx.account.create({
                    data: {
                        name: acc.name,
                        type: acc.type,
                        subType: acc.subType ?? null,
                        interestRate: acc.interestRate ?? null,
                        dueDate: acc.dueDate ? new Date(acc.dueDate) : null,
                        symbol: acc.symbol ?? null,
                        units: acc.units ?? null,
                        lastMarketPrice: acc.lastMarketPrice ?? null,
                        userId,
                    },
                });
                accountIdMap.set(acc.id, newAccount.id);
            }

            // 3. Import Transactions
            // Batched: a per-row create loop inside one interactive transaction exceeded Prisma's 5 s
            // timeout at a few thousand rows, so a large restore answered 500 and stored nothing
            // (RPERF-02). Chunks are matched back to their splits through an import-scoped
            // idempotency key, which is unique per user.
            const importBatchId = randomUUID();
            for (let offset = 0; offset < data.transactions.length; offset += IMPORT_TRANSACTION_CHUNK) {
                const chunk = data.transactions.slice(offset, offset + IMPORT_TRANSACTION_CHUNK);
                const keys = chunk.map((_, index) => `backup:${importBatchId}:${offset + index}`);

                await tx.transaction.createMany({
                    data: chunk.map((t, index) => ({
                        description: t.description,
                        date: new Date(t.date),
                        status: t.status,
                        userId,
                        idempotencyKey: keys[index],
                    })),
                });

                const created = await tx.transaction.findMany({
                    where: { userId, idempotencyKey: { in: keys } },
                    select: { id: true, idempotencyKey: true },
                });
                const idByKey = new Map(created.map((row) => [row.idempotencyKey as string, row.id]));

                const splits = chunk.flatMap((t, index) => {
                    const transactionId = idByKey.get(keys[index]);
                    if (!transactionId) {
                        throw new Error(`Imported transaction ${offset + index} could not be resolved.`);
                    }
                    return t.splits.map((s) => {
                        const newAccountId = accountIdMap.get(s.accountId);
                        if (!newAccountId) {
                            throw new Error(`Account ID ${s.accountId} not found in import map.`);
                        }
                        return {
                            transactionId,
                            accountId: newAccountId,
                            amount: s.amount,
                            units: s.units ?? null,
                        };
                    });
                });
                if (splits.length > 0) {
                    await tx.transactionSplit.createMany({ data: splits });
                }
            }
        }, { timeout: 120_000, maxWait: 15_000 });

        res.json({ message: 'Import successful' });
    } catch (error) {
        console.error('Import error:', error);
        res.status(500).json({ error: 'Failed to import data' });
    }
});

export default router;
