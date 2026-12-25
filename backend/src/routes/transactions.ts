import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { sheetToRows } from '../services/statements';
import { loadSafeWorkbook } from '../lib/safe-xlsx';
import { retentionPolicy } from '../services/retention';
import {
    approveTransaction,
    assertOwnedAccounts,
    emitTransactionPosted,
    LedgerError,
    LedgerLine,
    postTransaction,
    restoreTransaction,
    updateTransaction,
    voidTransaction,
} from '../services/ledger';
import { serializeTransaction, serializeTransactions } from '../lib/serialize';
import { transactionSourceLabel } from '../lib/transaction-sources';
import { bulkItemLimiter, sanitizeTags, writeLimiter } from '../lib/validation';
import { parseBulkIds, parsePositiveIntId } from '../lib/id';
import { rupeesToPaise } from '../lib/money';
import { createHash } from 'crypto';

// File upload config with size limit (5MB max)
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

const router = createAsyncRouter();

// Ledger writes are the endpoints a script or a retry loop abuses; every
// non-GET on this router shares one 300-per-15-minutes bucket per IP.
router.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    return writeLimiter(req, res, next);
});

/** Strict :id parsing: malformed ids are a 400, never a Prisma 500. */
function txId(req: AuthRequest, res: express.Response): number | null {
    const id = parsePositiveIntId(req.params.id);
    if (id === null) {
        res.status(400).json({ error: 'Invalid transaction id', code: 'VALIDATION_ERROR' });
        return null;
    }
    return id;
}

const sendLedgerError = (res: express.Response, error: unknown, fallbackMessage: string) => {
    if (error instanceof LedgerError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) });
    }
    console.error(error);
    return res.status(500).json({ error: fallbackMessage });
};

// Split lines arrive from browsers, the mobile app and MCP tokens alike, so a
// decimal rupee amount or a missing accountId is a client error (400), not a
// crash: BigInt("12.50") would otherwise throw its way into a 500.
const linesFromBody = (splits: any[]): LedgerLine[] =>
    (splits ?? []).map((split: any) => {
        const accountId = Number(split?.accountId);
        if (!Number.isInteger(accountId) || accountId <= 0) {
            throw new LedgerError(400, 'INVALID_SPLIT', 'Every split needs an accountId that is a positive whole number');
        }
        const rawAmount = typeof split?.amount === 'string' ? split.amount.trim() : String(split?.amount ?? '');
        if (!/^-?\d{1,19}$/.test(rawAmount)) {
            throw new LedgerError(400, 'INVALID_SPLIT', 'Split amounts are integer paise as a string, e.g. "1250" for ₹12.50');
        }
        return {
            accountId,
            amount: BigInt(rawAmount),
            units: split.units ?? null,
        };
    });


const parseStatusFilter = (raw: unknown): Prisma.TransactionWhereInput['status'] => {
    const value = typeof raw === 'string' && raw.length > 0 ? raw.toUpperCase() : 'COMPLETED';
    if (value === 'ALL') return { in: ['DRAFT', 'COMPLETED'] };
    if (value === 'COMPLETED' || value === 'DRAFT' || value === 'VOIDED') return value;
    throw new LedgerError(400, 'INVALID_STATUS', 'status must be one of COMPLETED, DRAFT, VOIDED or ALL');
};

const encodeCursor = (transaction: { date: Date; id: number }) => `${transaction.date.getTime()}_${transaction.id}`;

const decodeCursor = (raw: unknown): { date: Date; id: number } | null => {
    if (typeof raw !== 'string' || !raw.includes('_')) return null;
    const [time, id] = raw.split('_');
    const millis = Number(time);
    const parsedId = Number(id);
    if (!Number.isFinite(millis) || !Number.isFinite(parsedId)) {
        throw new LedgerError(400, 'INVALID_CURSOR', 'cursor is not valid');
    }
    return { date: new Date(millis), id: parsedId };
};

const parseOptionalDate = (raw: unknown, boundary: 'start' | 'end'): Date | undefined => {
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        return new Date(`${trimmed}T${boundary === 'start' ? '00:00:00.000' : '23:59:59.999'}Z`);
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
        throw new LedgerError(400, 'INVALID_DATE', `Invalid ${boundary === 'start' ? 'startDate' : 'endDate'} parameter`);
    }
    return parsed;
};

const parseOptionalPaise = (raw: unknown, field: string): bigint | undefined => {
    if (raw === undefined || raw === null || raw === '') return undefined;
    let paise: bigint;
    try { paise = rupeesToPaise(typeof raw === 'number' ? raw : String(raw)); } catch {
        throw new LedgerError(400, 'INVALID_AMOUNT', `${field} must be a non-negative number`);
    }
    if (paise < 0n) throw new LedgerError(400, 'INVALID_AMOUNT', `${field} must be a non-negative number`);
    return paise;
};

// Get all transactions (strictly paginated up to MAX_PAGE=200 with server-side filtering)
router.get('/', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const userId = req.user!.id;
        const rawPage = req.query.page !== undefined ? Number.parseInt(req.query.page as string, 10) : 1;
        const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(rawPage, 100_000) : 1;
        const MAX_PAGE = 200; // ?limit is strictly bounded per request; callers loop cursor pages if all rows are needed
        const rawLimit = req.query.limit !== undefined ? Number.parseInt(req.query.limit as string, 10) : 50;
        if (req.query.limit !== undefined && !Number.isFinite(rawLimit)) {
            throw new LedgerError(400, 'INVALID_LIMIT', 'limit must be a number');
        }
        const limit = Math.min(Math.max(rawLimit, 1), MAX_PAGE);

        const cursor = decodeCursor(req.query.cursor);
        const skip = cursor ? undefined : (page - 1) * limit;

        const status = parseStatusFilter(req.query.status);
        const tagFilter = typeof req.query.tag === 'string' ? req.query.tag.trim().toLowerCase() : '';
        const sourceFilter = typeof req.query.source === 'string' ? req.query.source.trim().toUpperCase() : '';

        const rawAccountId = req.query.accountId;
        let accountId: number | undefined;
        if (rawAccountId !== undefined && rawAccountId !== '' && rawAccountId !== 'all') {
            const parsedId = Number.parseInt(String(rawAccountId), 10);
            if (!Number.isInteger(parsedId) || parsedId <= 0) {
                throw new LedgerError(400, 'INVALID_ACCOUNT_ID', 'accountId must be a positive integer');
            }
            accountId = parsedId;
        }

        const startDate = parseOptionalDate(req.query.startDate ?? req.query.from, 'start');
        const endDate = parseOptionalDate(req.query.endDate ?? req.query.to, 'end');
        const dateFilter: Prisma.DateTimeFilter | undefined =
            startDate || endDate ? { ...(startDate ? { gte: startDate } : {}), ...(endDate ? { lte: endDate } : {}) } : undefined;

        const searchRaw = req.query.q ?? req.query.search;
        const searchTerm = typeof searchRaw === 'string' ? searchRaw.trim().slice(0, 120) : '';

        const rawType = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : '';
        if (rawType && rawType !== 'all' && rawType !== 'income' && rawType !== 'expense' && rawType !== 'transfer') {
            throw new LedgerError(400, 'INVALID_TYPE', 'type must be income, expense, transfer, or all');
        }

        const minPaise = parseOptionalPaise(req.query.minAmount, 'minAmount');
        const maxPaise = parseOptionalPaise(req.query.maxAmount, 'maxAmount');

        let amountIdFilter: number[] | undefined;
        if (minPaise !== undefined || maxPaise !== undefined) {
            const statusSql =
                typeof status === 'string'
                    ? status === 'VOIDED'
                        ? Prisma.sql`t."status"::text = 'VOIDED'`
                        : Prisma.sql`t."status"::text = ${status} AND t."deletedAt" IS NULL`
                    : Prisma.sql`t."status"::text IN ('DRAFT', 'COMPLETED') AND t."deletedAt" IS NULL`;
            const havingSql =
                minPaise !== undefined && maxPaise !== undefined
                    ? Prisma.sql`COALESCE(SUM(s."amount"), 0) >= ${minPaise} AND COALESCE(SUM(s."amount"), 0) <= ${maxPaise}`
                    : minPaise !== undefined
                      ? Prisma.sql`COALESCE(SUM(s."amount"), 0) >= ${minPaise}`
                      : Prisma.sql`COALESCE(SUM(s."amount"), 0) <= ${maxPaise!}`;
            const matchingRows = await prisma.$queryRaw<{ id: number }[]>`
                SELECT t."id"
                FROM "Transaction" t
                JOIN "TransactionSplit" s ON s."transactionId" = t."id"
                WHERE t."userId" = ${userId}
                  AND ${statusSql}
                  AND s."amount" > 0
                GROUP BY t."id"
                HAVING ${havingSql}
            `;
            amountIdFilter = matchingRows.map((r) => r.id);
        }

        const andFilters: Prisma.TransactionWhereInput[] = [];
        if (accountId !== undefined) {
            andFilters.push({ splits: { some: { accountId } } });
        }
        if (rawType === 'income') {
            andFilters.push({ splits: { some: { account: { type: 'INCOME' } } } });
        } else if (rawType === 'expense') {
            andFilters.push({ splits: { some: { account: { type: 'EXPENSE' } } } });
        } else if (rawType === 'transfer') {
            andFilters.push(
                { splits: { none: { account: { type: 'INCOME' } } } },
                { splits: { none: { account: { type: 'EXPENSE' } } } },
            );
        }
        if (amountIdFilter !== undefined) {
            andFilters.push({ id: { in: amountIdFilter } });
        }

        const baseWhere: Prisma.TransactionWhereInput = {
            userId,
            status,
            ...(status === 'VOIDED' ? {} : { deletedAt: null }),
            ...(tagFilter ? { tags: { has: tagFilter } } : {}),
            ...(sourceFilter ? { source: sourceFilter } : {}),
            ...(dateFilter ? { date: dateFilter } : {}),
            ...(searchTerm ? { description: { contains: searchTerm, mode: 'insensitive' } } : {}),
            ...(andFilters.length > 0 ? { AND: andFilters } : {}),
        };
        const where: Prisma.TransactionWhereInput = cursor
            ? {
                ...baseWhere,
                OR: [
                    { date: { lt: cursor.date } },
                    { date: cursor.date, id: { lt: cursor.id } },
                ],
            }
            : baseWhere;

        const [transactions, total] = await Promise.all([
            prisma.transaction.findMany({
                where,
                include: {
                    splits: {
                        include: {
                            // The client only reads name and type from a split's account;
                            // sending every column (loans, prices, paise fields) four times
                            // per row was the bulk of this response.
                            account: { select: { id: true, name: true, type: true, subType: true, symbol: true } }
                        }
                    },
                    _count: { select: { attachments: true } },
                },
                orderBy: [{ date: 'desc' }, { id: 'desc' }],
                take: limit,
                skip,
            }),
            cursor ? Promise.resolve(0) : prisma.transaction.count({ where: baseWhere })
        ]);

        res.json({
            data: serializeTransactions(transactions),
            ...(status === 'VOIDED'
                ? {
                      trash: {
                          retentionDays: retentionPolicy().trashDays,
                          note: 'Voided and deleted entries stay restorable for this many days, then are permanently purged.',
                      },
                  }
                : {}),
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.max(1, Math.ceil(total / limit)),
                nextCursor: transactions.length === limit ? encodeCursor(transactions[transactions.length - 1]) : null,
                truncated: false,
            }
        });
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Distinct tags used by this user, most used first - powers the filter chips.
// Counting happens in Postgres; the earlier version pulled 5,000 tag arrays into
// Node and folded them in a Map on every filter-chip render.
router.get('/tags', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const rows = await prisma.$queryRaw<Array<{ name: string; count: bigint }>>`
            SELECT tag AS name, COUNT(*) AS count
            FROM "Transaction" t, unnest(t.tags) AS tag
            WHERE t."userId" = ${req.user?.id} AND t."deletedAt" IS NULL
            GROUP BY tag
            ORDER BY count DESC, tag ASC
            LIMIT 40
        `;
        res.json({ data: rows.map((row) => ({ name: row.name, count: Number(row.count) })) });
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Days that already have postings, for the date picker's dot markers.
// One grouped SQL query per visible month (the picker asks for a 6-week window).
router.get('/dates', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parse = (value: unknown) => {
            if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
            const date = new Date(`${value}T00:00:00.000Z`);
            return Number.isNaN(date.getTime()) ? null : date;
        };
        const now = new Date();
        const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
        const defaultTo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 1));
        const from = parse(req.query.from) ?? defaultFrom;
        const to = parse(req.query.to) ?? defaultTo;
        const spanDays = (to.getTime() - from.getTime()) / 86_400_000;
        if (spanDays <= 0 || spanDays > 366) {
            return res.status(400).json({ error: 'from and to must span between 1 and 366 days', code: 'INVALID_RANGE' });
        }

        const rows = await prisma.$queryRaw<Array<{ day: string; count: bigint }>>`
            SELECT to_char(t.date, 'YYYY-MM-DD') AS day, COUNT(*) AS count
            FROM "Transaction" t
            WHERE t."userId" = ${req.user?.id}
              AND t."deletedAt" IS NULL
              AND t.date >= ${from}
              AND t.date < ${to}
            GROUP BY 1
            ORDER BY 1
        `;
        res.json({ data: rows.map((row) => ({ date: row.day, count: Number(row.count) })) });
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Where the postings in the ledger came from, with counts - powers the source filter and the drafts inbox.
router.get('/sources', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const rows = await prisma.transaction.groupBy({
            by: ['source'],
            where: { userId: req.user?.id, deletedAt: null },
            _count: { _all: true },
        });
        res.json({
            data: rows
                .map((row) => ({
                    source: row.source,
                    label: transactionSourceLabel(row.source),
                    count: row._count._all,
                }))
                .sort((a, b) => b.count - a.count),
        });
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Everything waiting for a human: drafts grouped by the module that wrote them.
router.get('/drafts', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const drafts = await prisma.transaction.findMany({
            where: { userId: req.user?.id, status: 'DRAFT', deletedAt: null },
            include: { splits: { include: { account: { select: { id: true, name: true, type: true } } } } },
            orderBy: [{ date: 'desc' }, { id: 'desc' }],
            take: 200,
        });
        const counts = new Map<string, number>();
        for (const draft of drafts) {
            const key = draft.source || 'MANUAL';
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        res.json({
            data: serializeTransactions(drafts),
            total: drafts.length,
            bySource: [...counts.entries()].map(([source, count]) => ({
                source,
                label: transactionSourceLabel(source),
                count,
            })),
        });
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Get single transaction
router.get('/:id', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const id = txId(req, res);
        if (id === null) return;
        const transaction = await prisma.transaction.findFirst({
            where: {
                id,
                userId: req.user?.id
            },
            include: {
                splits: {
                    include: {
                        account: true
                    }
                },
                history: {
                    orderBy: { createdAt: 'desc' },
                    select: { id: true, action: true, actor: true, createdAt: true },
                },
                _count: { select: { attachments: true } },
            }
        });

        if (!transaction) {
            return res.status(404).json({ error: 'Transaction not found' });
        }

        res.json(serializeTransaction(transaction));
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Get the full edit/void history of one transaction
router.get('/:id/history', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const id = txId(req, res);
        if (id === null) return;
        const transaction = await prisma.transaction.findFirst({
            where: { id, userId: req.user!.id },
            select: { id: true },
        });
        if (!transaction) {
            return res.status(404).json({ error: 'Transaction not found' });
        }
        const history = await prisma.transactionHistory.findMany({
            where: { transactionId: transaction.id },
            orderBy: { createdAt: 'desc' },
            include: { user: { select: { name: true, email: true } } },
        });
        res.json(history);
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Create transaction with splits
router.post('/', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const { description, date, splits, status, tags } = req.body;
        if (!Array.isArray(splits) || splits.length < 2) {
            return res.status(400).json({ error: 'A transaction needs at least two splits' });
        }
        // Idempotency-Key header (or body field) makes retries safe.
        const rawKey = req.headers['idempotency-key'] ?? req.body?.idempotencyKey;
        const idempotencyKey = typeof rawKey === 'string' && rawKey.trim() ? rawKey.trim().slice(0, 200) : null;

        const transaction = await postTransaction({
            userId: req.user!.id,
            description,
            date,
            lines: linesFromBody(splits),
            tags: sanitizeTags(tags),
            status: status === 'DRAFT' ? 'DRAFT' : 'COMPLETED',
            idempotencyKey,
            confirmLargeAmount: req.body?.confirmLargeAmount === true,
            confirmOverdraft: req.body?.confirmOverdraft === true,
        });

        res.json(serializeTransaction(transaction));
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Update transaction
router.put('/:id', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const { description, date, splits, status, tags } = req.body;
        const lines = Array.isArray(splits) ? linesFromBody(splits) : undefined;

        const id = txId(req, res);
        if (id === null) return;
        const updated = await updateTransaction({
            userId: req.user!.id,
            id,
            description,
            date,
            lines,
            tags: tags === undefined ? undefined : sanitizeTags(tags),
            status: status === 'DRAFT' || status === 'COMPLETED' ? status : undefined,
            confirmLargeAmount: req.body?.confirmLargeAmount === true,
            confirmOverdraft: req.body?.confirmOverdraft === true,
            allowReconciledEdit: req.body?.allowReconciledEdit === true,
        });

        const withAccounts = await prisma.transaction.findUniqueOrThrow({
            where: { id: updated.id },
            include: { splits: { include: { account: true } }, history: { orderBy: { createdAt: 'desc' }, take: 5 } },
        });

        res.json(serializeTransaction(withAccounts));
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Delete transaction (soft delete: the row is kept as VOIDED and can be restored)
router.delete('/:id', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const reason = typeof req.body?.reason === 'string' ? req.body.reason : null;
        const id = txId(req, res);
        if (id === null) return;
        const transaction = await voidTransaction(id, req.user!.id, reason, 'USER', { allowReconciledVoid: req.body?.allowReconciledEdit === true });
        res.json({
            message: 'Transaction deleted',
            transaction: serializeTransaction(transaction),
        });
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Restore a voided transaction
router.post('/:id/restore', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const id = txId(req, res);
        if (id === null) return;
        const transaction = await restoreTransaction(id, req.user!.id);
        res.json(serializeTransaction(transaction));
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Bulk void / approve / restore. Each item is validated on its own so one bad id
// does not discard the rest of the batch.
router.post('/bulk', authenticateToken, bulkItemLimiter(), async (req: AuthRequest, res) => {
    try {
        const { ids, action } = req.body ?? {};
        if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100) {
            return res.status(400).json({ error: 'ids must be an array of 1 to 100 transaction ids' });
        }
        if (!['void', 'approve', 'restore'].includes(action)) {
            return res.status(400).json({ error: "action must be 'void', 'approve' or 'restore'" });
        }

        // Strict id parsing: "12abc" is rejected per-item, never read as 12.
        const { valid, invalid } = parseBulkIds(ids);
        const results: { id: number | string; status: string; error?: string }[] = invalid.map((value) => ({
            id: String(value),
            status: 'error',
            error: 'Invalid id',
        }));
        for (const rawId of valid) {
            try {
                if (action === 'void') {
                    const transaction = await voidTransaction(rawId, req.user!.id, typeof req.body.reason === 'string' ? req.body.reason : null);
                    results.push({ id: rawId, status: transaction.status });
                } else if (action === 'approve') {
                    const transaction = await approveTransaction(rawId, req.user!.id, 'USER', req.body.confirmLargeAmount === true);
                    results.push({ id: rawId, status: transaction.status });
                } else {
                    const transaction = await restoreTransaction(rawId, req.user!.id);
                    results.push({ id: rawId, status: transaction.status });
                }
            } catch (error) {
                results.push({ id: rawId, status: 'error', error: error instanceof LedgerError ? error.message : 'Server error' });
            }
        }

        res.json({ results });
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Approve Draft Transaction
router.put('/:id/approve', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const id = txId(req, res);
        if (id === null) return;
        const approved = await approveTransaction(id, req.user!.id, 'USER', req.body?.confirmLargeAmount === true);
        const transaction = await prisma.transaction.findUniqueOrThrow({
            where: { id: approved.id },
            include: { splits: { include: { account: true } } },
        });
        res.json(serializeTransaction(transaction));
    } catch (error) {
        sendLedgerError(res, error, 'Server error');
    }
});

// Download Excel Template
router.get('/template/download', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const accounts = await prisma.account.findMany({
            where: { userId: req.user!.id },
            select: { name: true, type: true }
        });

        const workbook = new ExcelJS.Workbook();

        // 1. Data Sheet (Hidden)
        const dataSheet = workbook.addWorksheet('Data');
        dataSheet.state = 'hidden';

        // Add Account Names to Column A
        accounts.forEach((acc, index) => {
            dataSheet.getCell(`A${index + 1}`).value = acc.name;
        });

        // 2. Template Sheet
        const sheet = workbook.addWorksheet('Template');

        // Headers
        sheet.columns = [
            { header: 'Date', key: 'date', width: 15 },
            { header: 'Description', key: 'description', width: 30 },
            { header: 'Amount', key: 'amount', width: 15 },
            { header: 'Category', key: 'category', width: 20 },
            { header: 'Type', key: 'type', width: 15 },
            { header: 'Units', key: 'units', width: 10 },
        ];

        // Add Sample Data
        sheet.addRow(['2024-03-20', 'Grocery Store', '-1500', 'Groceries', 'EXPENSE', '']);
        sheet.addRow(['2024-03-21', 'Salary', '50000', 'Salary', 'INCOME', '']);
        sheet.addRow(['2024-03-22', 'Stock Purchase', '-10000', 'AAPL', 'ASSET', '10']);

        // Data Validation
        // We'll apply validation to rows 2-1000
        const rowCount = 1000;

        for (let i = 2; i <= rowCount; i++) {
            // Category Dropdown (Column D)
            // Reference the Data sheet Column A. 
            // Note: ExcelJS requires the formula to be explicit range or named range.
            // Let's use a safe range like A1:A1000 on Data sheet.
            const categoryCell = sheet.getCell(`D${i}`);
            categoryCell.dataValidation = {
                type: 'list',
                allowBlank: true,
                formulae: [`Data!$A$1:$A$${Math.max(accounts.length, 1)}`]
            };

            // Type Dropdown (Column E)
            const typeCell = sheet.getCell(`E${i}`);
            typeCell.dataValidation = {
                type: 'list',
                allowBlank: true,
                formulae: ['"INCOME,EXPENSE,ASSET,LIABILITY,EQUITY"']
            };
        }

        res.setHeader('Content-Disposition', 'attachment; filename="Transaction_Template.xlsx"');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

        await workbook.xlsx.write(res);
        res.end();

    } catch (error) {
        console.error('Template download error:', error);
        res.status(500).json({ error: 'Failed to generate template' });
    }
});

// Import Transactions from Excel
router.post('/import', authenticateToken, upload.single('file'), async (req: AuthRequest, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        // Validate file type (Excel files only)
        const validMimeTypes = [
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.ms-excel'
        ];
        if (!validMimeTypes.includes(req.file.mimetype)) {
            return res.status(400).json({ error: 'Invalid file type. Please upload an Excel file (.xlsx or .xls).' });
        }

        const { accountId } = req.body;
        if (!accountId) {
            return res.status(400).json({ error: 'Account ID is required' });
        }

        // Security: Validate Account Ownership
        const account = await prisma.account.findFirst({
            where: { id: parseInt(accountId), userId: req.user!.id }
        });

        if (!account) {
            return res.status(403).json({ error: 'Access denied. Account not found or does not belong to you.' });
        }

        if (req.file.mimetype === 'application/vnd.ms-excel') {
            return res.status(400).json({ error: 'Legacy .xls files are not supported - save the sheet as .xlsx or CSV and upload it again.' });
        }

        const workbook = await loadSafeWorkbook(req.file.buffer);

        // Find the correct sheet
        let sheet = workbook.getWorksheet('Template');
        if (!sheet) {
            // If 'Template' doesn't exist, take the first sheet that is NOT 'Data'
            sheet = workbook.worksheets.find((candidate) => candidate.name !== 'Data') ?? workbook.worksheets[0];
        }

        if (!sheet) {
            return res.status(400).json({ error: 'No valid sheet found in Excel file' });
        }

        const tableRows = sheetToRows(sheet).filter((cells) => cells.some((cell) => (cell ?? '').trim() !== ''));
        const [headerRow = [], ...bodyRows] = tableRows;
        const headers = headerRow.map((cell) => cell.trim());
        const data = bodyRows.map((cells) => {
            const record: Record<string, string> = {};
            headers.forEach((header, index) => {
                if (header) record[header] = cells[index] ?? '';
            });
            return record;
        });

        const fileHash = createHash('sha256').update(req.file.buffer).digest('hex').slice(0, 32);
        const confirmLargeAmount = req.body?.confirmLargeAmount === true || req.body?.confirmLargeAmount === 'true';
        const skipped: { row: number; reason: string }[] = [];
        let deduped = 0;
        const results = await prisma.$transaction(async (tx) => {
            const importedTransactions = [];

            for (let rowIndex = 0; rowIndex < data.length; rowIndex++) {
                const row = data[rowIndex] as any;
                const rowNo = rowIndex + 2;
                const dateStr = row['Date'];
                const description = row['Description'];
                const categoryName = row['Category'];
                const typeStr = row['Type'] ? row['Type'].toUpperCase() : 'EXPENSE';
                let amountPaise: bigint;
                try { amountPaise = rupeesToPaise(String(row['Amount'] ?? '').trim()); } catch {
                    skipped.push({ row: rowNo, reason: `Amount "${row['Amount'] ?? ''}" is not a valid number` }); continue;
                }
                const unitsRaw = row['Units'] ? String(row['Units']).trim() : '';
                const units = unitsRaw ? unitsRaw : undefined;
                if (units !== undefined && !/^[+-]?\d+(\.\d+)?$/.test(units.replace(/,/g, ''))) {
                    skipped.push({ row: rowNo, reason: `Units "${unitsRaw}" is not a valid number` }); continue;
                }

                if (!dateStr || !description || !categoryName) {
                    skipped.push({ row: rowNo, reason: 'Missing Date, Description or Category' }); continue;
                }

                // Validate Type
                const validTypes = ['INCOME', 'EXPENSE', 'ASSET', 'LIABILITY', 'EQUITY'];
                const type = validTypes.includes(typeStr) ? typeStr : 'EXPENSE';

                // Handle Excel serial date or string date
                let date: Date;
                const numericDate = typeof dateStr === 'number'
                    ? dateStr
                    : (/^\d{4,6}$/.test(String(dateStr).trim()) ? Number(dateStr) : null);
                if (numericDate !== null) {
                    date = new Date(Math.round((numericDate - 25569) * 86400 * 1000));
                } else {
                    date = new Date(dateStr);
                }
                if (Number.isNaN(date.getTime())) {
                    skipped.push({ row: rowNo, reason: `Date "${dateStr}" is not valid` }); continue;
                }
                // M33/H1: content-hash idempotency per file+row; large rows need confirmation.
                const idempotencyKey = `excel:${fileHash}:${rowIndex}`;
                const existingImport = await tx.transaction.findFirst({ where: { userId: req.user!.id, idempotencyKey }, select: { id: true } });
                if (existingImport) { deduped += 1; continue; }
                const absAmount = amountPaise < 0n ? -amountPaise : amountPaise;
                if (absAmount >= 100_000_000n && !confirmLargeAmount) {
                    throw new LedgerError(409, 'LARGE_AMOUNT_CONFIRMATION_REQUIRED', `Row ${rowNo} is ₹10 lakh or more. Confirm large amounts to import.`, { row: rowNo, amountPaise: absAmount.toString(), confirmField: 'confirmLargeAmount' });
                }

                // Find or create category account
                let categoryAccount = await tx.account.findFirst({
                    where: {
                        userId: req.user!.id,
                        name: { equals: categoryName, mode: 'insensitive' },
                        type,
                    }
                });

                if (!categoryAccount) {
                    try {
                        categoryAccount = await tx.account.create({
                            data: {
                                name: categoryName,
                                type: type,
                                subType: 'category',
                                userId: req.user!.id
                            }
                        });
                    } catch (error) {
                        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
                            categoryAccount = await tx.account.findFirstOrThrow({
                                where: {
                                    userId: req.user!.id,
                                    name: { equals: categoryName, mode: 'insensitive' },
                                    type,
                                }
                            });
                        } else {
                            throw error;
                        }
                    }
                }

                // Create Transaction
                // Split 1: Selected Account (Source)
                // Split 2: Category Account (Destination)

                // Amount logic:
                // If row amount is negative (Expense):
                // Source Account: -100 (Credit)
                // Category Account: +100 (Debit)

                // If row amount is positive (Income):
                // Source Account: +100 (Debit)
                // Category Account: -100 (Credit)

                if (amountPaise === 0n) {
                    skipped.push({ row: rowNo, reason: 'Amount is zero' }); continue;
                }
                const transactionAmount = amountPaise;

                const newTx = await postTransaction({
                    client: tx,
                    userId: req.user!.id,
                    description,
                    date,
                    source: 'IMPORT',
                    idempotencyKey,
                    confirmLargeAmount,
                    confirmOverdraft: true,
                    lines: [
                        {
                            accountId: parseInt(accountId),
                            amount: transactionAmount, // Source impact matches the sign in Excel
                        },
                        {
                            accountId: categoryAccount.id,
                            amount: -transactionAmount, // Counter entry
                            units: units ?? null, // Units apply to the category/investment account
                        },
                    ],
                });
                importedTransactions.push(newTx);
            }
            return importedTransactions;
        });

        for (const imported of results) {
            emitTransactionPosted(imported);
        }

        res.json({ message: `Successfully imported ${results.length} transactions`, count: results.length, deduped, skipped });

    } catch (error) {
        if (error instanceof LedgerError) return sendLedgerError(res, error, 'Failed to import transactions');
        console.error('Import error:', error);
        res.status(500).json({ error: 'Failed to import transactions' });
    }
});

export default router;
