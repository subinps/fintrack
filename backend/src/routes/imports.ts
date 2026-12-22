import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import multer from 'multer';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { assertOwnedAccounts, emitTransactionPosted, LedgerError, overdraftWarnings, postTransaction } from '../services/ledger';
import { matchRules, loadRuleMatcher, normaliseRows, annotateRows, importKey, readFile, suggestMapping, parseStatementAmount, MATCH_TOLERANCE_PAISE, type ColumnMapping, type ImportMode, type ParsedRow } from '../services/statements';
import { formatPaise, rupeesToPaise } from '../lib/money';
import { canonicalSubType } from '../lib/categories';
import { recordSubType } from '../lib/category-store';
import { openingBalanceAccount } from '../lib/opening-balance';
import { strictLimiter } from '../lib/validation';
import { compileSafeRegex } from '../lib/safe-regex';
import { accountsTemplate } from '../services/report-files';

const router = createAsyncRouter();

// Parsing an upload is the most expensive thing a user can ask for, so it gets a
// tighter bucket than the global limiter: 60 writes per 15 minutes per IP.
router.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    return strictLimiter(req, res, next);
});

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const ok = /\.(csv|tsv|txt|xlsx|xls|ofx|qfx)$/i.test(file.originalname);
        if (!ok) return cb(new Error('Upload a CSV, Excel or OFX file.'));
        cb(null, true);
    },
});

const send = (res: express.Response, error: unknown, fallback: string) => {
    if (error instanceof LedgerError) {
        return res.status(error.statusCode).json({
            error: error.message,
            code: error.code,
            ...(error.details ? { details: error.details } : {}),
        });
    }
    // Generic client message (L3): Prisma/parse internals stay in the log.
    console.error('[import]', error);
    return res.status(400).json({ error: fallback });
};

const OWNED_ACCOUNT = async (userId: string, accountId: number) => {
    const account = await prisma.account.findFirst({ where: { id: accountId, userId, deletedAt: null }, select: { id: true, name: true, type: true } });
    if (!account) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'Account not found.');
    return account;
};

router.get('/template.xlsx', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const buffer = await accountsTemplate(req.user!.id);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="fynd-money-account-template.xlsx"');
        res.send(buffer);
    } catch (error) {
        console.error('[import] template', error);
        res.status(500).json({ error: 'Could not build the import template.' });
    }
});

// ---------------------------------------------------------------------------
// Chart of accounts import
// ---------------------------------------------------------------------------

const TYPE_WORDS: Record<string, string> = {
    asset: 'ASSET',
    assets: 'ASSET',
    bank: 'ASSET',
    cash: 'ASSET',
    receivable: 'ASSET',
    receivables: 'ASSET',
    investment: 'ASSET',
    investments: 'ASSET',
    liability: 'LIABILITY',
    liabilities: 'LIABILITY',
    card: 'LIABILITY',
    'credit card': 'LIABILITY',
    payable: 'LIABILITY',
    payables: 'LIABILITY',
    loan: 'LIABILITY',
    loans: 'LIABILITY',
    income: 'INCOME',
    revenue: 'INCOME',
    expense: 'EXPENSE',
    expenses: 'EXPENSE',
    equity: 'EQUITY',
    capital: 'EQUITY',
};

const ACCOUNT_HEADERS = {
    name: ['name', 'account', 'accountname', 'account title', 'accounttitle', 'head'],
    type: ['type', 'group', 'accounttype', 'account type', 'head', 'headofaccount', 'category'],
    subType: ['subtype', 'sub type', 'subcategory', 'sub group', 'subgroup', 'group name'],
    openingBalance: ['openingbalance', 'opening balance', 'balance', 'opening', 'opbal'],
};

const normaliseHeader = (value: string) => String(value ?? '').toLowerCase().replace(/[\s_.\-]+/g, ' ').trim().replace(/\s/g, '');

const pickColumn = (headers: string[], candidates: string[]) => {
    const normalised = headers.map(normaliseHeader);
    for (const candidate of candidates) {
        const index = normalised.indexOf(normaliseHeader(candidate));
        if (index >= 0) return index;
    }
    return -1;
};

const parseOpening = (value: string): bigint | null => {
    const raw = String(value ?? '').trim();
    if (!raw) return 0n;
    const parsed = parseStatementAmount(raw);
    return parsed === null ? null : rupeesToPaise(parsed);
};

router.post('/accounts', authenticateToken, upload.single('file'), async (req: AuthRequest, res) => {
    try {
        if (!req.file) throw new LedgerError(400, 'FILE_REQUIRED', 'Choose a file to import.');
        const userId = req.user!.id;
        const reading = await readFile({ buffer: req.file.buffer, originalname: req.file.originalname });
        if (!reading.rows.length) throw new LedgerError(400, 'EMPTY_FILE', 'That file has no rows under its header.');

        const nameAt = pickColumn(reading.headers, ACCOUNT_HEADERS.name);
        const typeAt = pickColumn(reading.headers, ACCOUNT_HEADERS.type);
        if (nameAt < 0) throw new LedgerError(400, 'NAME_COLUMN_REQUIRED', 'Add a column called "Name" or "Account" to the file.');

        const subTypeAt = pickColumn(reading.headers, ACCOUNT_HEADERS.subType);
        const openingAt = pickColumn(reading.headers, ACCOUNT_HEADERS.openingBalance);
        const existing = await prisma.account.findMany({ where: { userId, deletedAt: null }, select: { name: true, type: true } });
        const confirmLargeAmount = req.body?.confirmLargeAmount === 'true' || req.body?.confirmLargeAmount === true;
        const seen = new Set(existing.map((account: { name: string; type: string }) => `${account.name.toLowerCase()}|${account.type}`));

        const skipped: string[] = [];
        const errors: { row: number; message: string }[] = [];
        let created = 0;
        const max = Math.min(reading.rows.length, 2000);

        for (let index = 0; index < max; index += 1) {
            const row = reading.rows[index];
            const name = String(row[nameAt] ?? '').trim();
            if (!name) {
                if (row.some((cell) => String(cell ?? '').trim())) errors.push({ row: index + 2, message: 'Missing account name.' });
                continue;
            }
            if (name.length > 80) {
                errors.push({ row: index + 2, message: `"${name.slice(0, 30)}…" is longer than 80 characters.` });
                continue;
            }
            const rawType = String(row[typeAt] ?? '').toLowerCase().trim();
            const type = TYPE_WORDS[rawType] ?? (['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'].includes(rawType.toUpperCase()) ? rawType.toUpperCase() : '');
            if (!type) {
                errors.push({ row: index + 2, message: rawType ? `"${rawType}" is not an account group. Use Asset, Liability, Income, Expense or Equity.` : 'Missing account group.' });
                continue;
            }
            if (seen.has(`${name.toLowerCase()}|${type}`)) {
                skipped.push(name);
                continue;
            }
            const opening = openingAt >= 0 ? parseOpening(String(row[openingAt] ?? '')) : 0n;
            if (opening === null) {
                errors.push({ row: index + 2, message: `"${row[openingAt]}" is not a number for the opening balance.` });
                continue;
            }
            const subType = subTypeAt >= 0 ? String(row[subTypeAt] ?? '').trim().slice(0, 60) || null : null;

            // M20: account + subtype + opening post land together or not at all;
            // a failed row is reported and the remaining rows still import.
            try {
                await prisma.$transaction(async (tx) => {
                    const account = await tx.account.create({
                        data: { name, type, subType: canonicalSubType(type, subType), userId },
                    });
                    if (subType) {
                        await recordSubType(tx, { userId, type, subType, label: subType });
                    }
                    if (opening !== 0n) {
                        const equityAccount = await openingBalanceAccount(tx, { userId, excludeAccountId: account.id });
                        const sign = type === 'ASSET' || type === 'EXPENSE' ? 1n : -1n;
                        await postTransaction({
                            userId,
                            description: 'Opening Balance',
                            lines: [
                                { accountId: account.id, amount: sign * opening },
                                { accountId: equityAccount.id, amount: -sign * opening },
                            ],
                            client: tx,
                            confirmLargeAmount,
                            confirmOverdraft: true,
                        });
                    }
                });
            } catch (error) {
                errors.push({
                    row: index + 2,
                    message: error instanceof LedgerError
                        ? `${error.message} (${error.code})`
                        : 'Could not create this account.',
                });
                continue;
            }
            seen.add(`${name.toLowerCase()}|${type}`);
            created += 1;
        }

        res.json({ source: reading.source, created, skipped, errors: errors.slice(0, 50), total: max });
    } catch (error) {
        send(res, error, 'Could not import that file.');
    }
});

// ---------------------------------------------------------------------------
// File preview
// ---------------------------------------------------------------------------

const flipRowSigns = (rows: ParsedRow[]): ParsedRow[] =>
    rows.map((row) => {
        if (row.error || !row.amount) return row;
        const paise = rupeesToPaise(row.amount);
        return { ...row, amount: formatPaise(-paise) };
    });

/**
 * M31: decide whether statement signs must flip for the target account.
 * Card statements list purchases as positive amounts while a LIABILITY
 * account's ledger balance falls as money is owed, so card-style files flip.
 * When a balance column is present its movement disambiguates the convention.
 */
const decideSignFlip = (accountType: string, rows: ParsedRow[], requested?: string): boolean => {
    if (requested === 'true') return true;
    if (requested === 'false') return false;
    if (accountType !== 'LIABILITY') return false;
    const valid = rows.filter((row) => !row.error);
    const withBalance = valid.filter((row) => row.balance != null && row.balance !== '');
    if (withBalance.length >= 2) {
        const sumRaw = valid.reduce((sum, row) => sum + rupeesToPaise(row.amount), 0n);
        const first = withBalance[0];
        const last = withBalance[withBalance.length - 1];
        const opening = rupeesToPaise(first.balance!) - rupeesToPaise(first.amount);
        const balanceChange = rupeesToPaise(last.balance!) - opening;
        const abs = (v: bigint) => (v < 0n ? -v : v);
        // Raw amounts already move the statement balance the ledger way: no flip.
        if (abs(sumRaw + balanceChange) < abs(sumRaw - balanceChange)) return false;
    }
    return true;
};

router.post('/preview', authenticateToken, upload.single('file'), async (req: AuthRequest, res) => {
    try {
        const accountId = Number.parseInt(String(req.body.accountId ?? ''), 10);
        if (!Number.isFinite(accountId)) throw new LedgerError(400, 'ACCOUNT_REQUIRED', 'Choose the account this file belongs to.');
        if (!req.file) throw new LedgerError(400, 'FILE_REQUIRED', 'Choose a file to import.');
        const mode: ImportMode = req.body.mode === 'statement' ? 'statement' : 'ledger';
        const account = await OWNED_ACCOUNT(req.user!.id, accountId);

        const reading = await readFile({ buffer: req.file.buffer, originalname: req.file.originalname });
        let mapping = suggestMapping(reading.headers);
        if (typeof req.body.mapping === 'string' && req.body.mapping.length <= 4096) {
            try {
                const supplied = JSON.parse(req.body.mapping);
                if (supplied && typeof supplied === 'object' && !Array.isArray(supplied)) {
                    const allowedKeys = new Set(['date', 'description', 'amount', 'debit', 'credit', 'balance', 'externalId', 'category', 'notes', 'dateFormat']);
                    const safeOverride: Record<string, string | null> = {};
                    for (const [k, v] of Object.entries(supplied as Record<string, unknown>)) {
                        if (!allowedKeys.has(k)) continue;
                        if (v === null || (typeof v === 'string' && v.length <= 120)) {
                            safeOverride[k] = v;
                        }
                    }
                    mapping = { ...mapping, ...(safeOverride as Partial<ColumnMapping>) };
                }
            } catch {
                /* keep the suggestion */
            }
        }
        const boundedReading = reading.rows.length > 1000 ? { ...reading, rows: reading.rows.slice(0, 1000) } : reading;
        const parsedRows = normaliseRows(boundedReading, mapping);
        const signFlipped = decideSignFlip(account.type, parsedRows, typeof req.body.flipSigns === 'string' ? req.body.flipSigns : undefined);
        const rows = signFlipped ? flipRowSigns(parsedRows) : parsedRows;
        const annotated = await annotateRows(req.user!.id, accountId, rows, mode);
        const total = annotated.reduce((sum, row) => (row.error ? sum : sum + rupeesToPaise(row.amount)), 0n);
        const currentAgg = await prisma.transactionSplit.aggregate({
            where: { accountId, transaction: { userId: req.user!.id, status: 'COMPLETED', deletedAt: null } },
            _sum: { amount: true },
        });
        const currentBalance = currentAgg._sum.amount ?? 0n;

        res.json({
            source: reading.source,
            headers: reading.headers,
            mapping,
            rows: annotated,
            signFlipped,
            summary: {
                count: annotated.length,
                sum: formatPaise(total),
                duplicates: annotated.filter((row) => row.duplicate).length,
                matched: annotated.filter((row) => row.match).length,
                invalid: annotated.filter((row) => row.error).length,
                largeAmounts: annotated.filter((row) => row.largeAmount).length,
                // M31: the balance effect of committing these rows, shown before commit.
                balanceDelta: formatPaise(total),
                projectedBalance: formatPaise(currentBalance + total),
                ...(account.type === 'LIABILITY' ? { amountOwedDelta: formatPaise(-total) } : {}),
            },
        });
    } catch (error) {
        send(res, error, 'Could not read that file.');
    }
});

// ---------------------------------------------------------------------------
// Commit
// ---------------------------------------------------------------------------

const commitSchema = z.object({
    accountId: z.number().int().positive(),
    mode: z.enum(['ledger', 'statement']).default('ledger'),
    skipDuplicates: z.boolean().default(true),
    confirmLargeAmount: z.boolean().default(false),
    confirmOverdraft: z.boolean().default(false),
    flipSigns: z.boolean().default(false),
    rows: z
        .array(
            z.object({
                date: z.string().min(4),
                description: z.string().min(1).max(240),
                amount: z.string().min(1),
                categoryAccountId: z.number().int().positive().nullish(),
                matchSplitId: z.number().int().positive().nullish(),
                confirmMatch: z.boolean().optional(),
                externalId: z.string().max(120).nullish(),
            })
        )
        .min(1)
        .max(1000),
});

router.post('/commit', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = commitSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({ error: 'Check the rows you are importing.', details: parsed.error.flatten() });
        }
        const { accountId, mode, rows, skipDuplicates, confirmLargeAmount, confirmOverdraft, flipSigns } = parsed.data;
        const userId = req.user!.id;
        await OWNED_ACCOUNT(userId, accountId);

        let uncategorisedIncome: number | null = null;
        let uncategorisedExpense: number | null = null;
        const ensureUncategorised = async (type: 'INCOME' | 'EXPENSE') => {
            const cached = type === 'INCOME' ? uncategorisedIncome : uncategorisedExpense;
            if (cached) return cached;
            const existing = await prisma.account.findFirst({
                where: { userId, deletedAt: null, name: 'Uncategorised', type },
                select: { id: true },
            });
            let account = existing;
            if (!account) {
                try {
                    account = await prisma.account.create({ data: { userId, name: 'Uncategorised', type, subType: 'category' }, select: { id: true } });
                } catch (error) {
                    if ((error as { code?: string }).code !== 'P2002') throw error;
                    account = await prisma.account.findFirst({
                        where: { userId, deletedAt: null, name: 'Uncategorised', type },
                        select: { id: true },
                    });
                    if (!account) throw error;
                }
            }
            if (type === 'INCOME') uncategorisedIncome = account.id;
            else uncategorisedExpense = account.id;
            return account.id;
        };

        const result = {
            posted: 0,
            skipped: 0,
            reconciled: 0,
            dedupedRows: [] as number[],
            matchRejected: [] as { index: number; reason: string }[],
            failed: [] as { index: number; error: string; code?: string }[],
        };

        const matchedRowIndexes = new Set<number>();
        if (mode === 'statement') {
            // M16: client-supplied matchSplitId is re-validated at commit — the
            // split must belong to this account, be COMPLETED, and equal the row
            // amount (or sit within tolerance with confirmMatch). Anything else
            // imports as a new row instead of clearing the wrong split.
            const statementRunId = `statement:${new Date().toISOString().slice(0, 10)}`;
            const claimedSplitIds = new Set<number>();
            for (let index = 0; index < rows.length; index += 1) {
                const row = rows[index];
                if (!row.matchSplitId) continue;
                const reject = (reason: string) => result.matchRejected.push({ index, reason });
                if (claimedSplitIds.has(row.matchSplitId)) {
                    reject('Split already matched by another row in this import');
                    continue;
                }
                const split = await prisma.transactionSplit.findFirst({
                    where: { id: row.matchSplitId, accountId, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
                    select: { id: true, amount: true, reconciledAt: true },
                });
                if (!split) {
                    reject('Matched split not found on this account');
                    continue;
                }
                const rowPaise = rupeesToPaise(row.amount) * (flipSigns ? -1n : 1n);
                const diff = split.amount - rowPaise;
                const absDiff = diff < 0n ? -diff : diff;
                if (absDiff > MATCH_TOLERANCE_PAISE || (absDiff > 0n && row.confirmMatch !== true)) {
                    reject('Matched split amount differs from the statement row');
                    continue;
                }
                claimedSplitIds.add(split.id);
                matchedRowIndexes.add(index);
                if (split.reconciledAt) {
                    result.skipped += 1;
                    result.dedupedRows.push(index);
                    continue;
                }
                const updated = await prisma.transactionSplit.updateMany({
                    where: { id: split.id, reconciledAt: null, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
                    data: { reconciledAt: new Date(), statementRunId },
                });
                if (updated.count === 1) result.reconciled += 1;
                else {
                    result.skipped += 1;
                    result.dedupedRows.push(index);
                }
            }
        }

        const toPost = rows
            .map((row, index) => ({ row, index }))
            .filter(({ index }) => !matchedRowIndexes.has(index));

        // BE-A11: load matching rules and existing idempotency keys once for the whole file,
        // scoped strictly to candidate keys in this batch so memory does not grow with account age.
        const ruleMatcher = await loadRuleMatcher(userId);
        const knownKeys = new Set<string>();
        const candidateKeys: string[] = [];
        const preOccByBase = new Map<string, number>();
        if (skipDuplicates) {
            for (const { row } of toPost) {
                try {
                    const paise = rupeesToPaise(row.amount) * (flipSigns ? -1n : 1n);
                    if (paise === 0n) continue;
                    const baseKey = importKey(accountId, { ...row, amount: formatPaise(paise) });
                    const occ = preOccByBase.get(baseKey) ?? 0;
                    preOccByBase.set(baseKey, occ + 1);
                    candidateKeys.push(importKey(accountId, { ...row, amount: formatPaise(paise) }, occ));
                } catch {
                    // Invalid rows are surfaced in the preparation loop below.
                }
            }
            if (candidateKeys.length > 0) {
                const existing = await prisma.transaction.findMany({
                    where: { userId, idempotencyKey: { in: candidateKeys } },
                    select: { idempotencyKey: true },
                });
                for (const row of existing) if (row.idempotencyKey) knownKeys.add(row.idempotencyKey);
            }
        }

        const distinctCats = [
            ...new Set(toPost.map(({ row }) => row.categoryAccountId).filter((id): id is number => id != null)),
        ];
        if (distinctCats.length > 0) {
            await assertOwnedAccounts(userId, distinctCats);
        }

        const prepared: {
            index: number;
            row: (typeof toPost)[number]['row'];
            paise: bigint;
            key: string;
            categoryId: number;
        }[] = [];

        const occurrenceByBase = new Map<string, number>();
        for (const { row, index } of toPost) {
            try {
                const paise = rupeesToPaise(row.amount) * (flipSigns ? -1n : 1n);
                if (paise === 0n) {
                    result.skipped += 1;
                    continue;
                }
                // M29: nth identical row in this file gets its own key.
                const baseKey = importKey(accountId, { ...row, amount: formatPaise(paise) });
                const occurrence = occurrenceByBase.get(baseKey) ?? 0;
                occurrenceByBase.set(baseKey, occurrence + 1);
                const key = importKey(accountId, { ...row, amount: formatPaise(paise) }, occurrence);
                if (skipDuplicates && knownKeys.has(key)) {
                    result.skipped += 1;
                    result.dedupedRows.push(index);
                    continue;
                }
                const parsedDate = new Date(`${row.date}T12:00:00Z`);
                if (Number.isNaN(parsedDate.getTime())) {
                    throw new LedgerError(400, 'INVALID_DATE', 'Invalid date on row.');
                }

                let categoryId: number;
                if (row.categoryAccountId) {
                    categoryId = row.categoryAccountId;
                } else {
                    const rule = ruleMatcher(row.description);
                    categoryId = rule?.accountId ?? (await ensureUncategorised(paise < 0n ? 'EXPENSE' : 'INCOME'));
                }
                knownKeys.add(key);
                prepared.push({ index, row, paise, key, categoryId });
            } catch (error) {
                result.failed.push({
                    index,
                    error: error instanceof Error ? error.message : 'Could not post this row.',
                    ...(error instanceof LedgerError ? { code: error.code } : {}),
                });
            }
        }

        // P2-6 at commit level: if posting these rows in order would take the
        // target account below zero, surface one 409 for the whole import
        // instead of letting every row fail silently inside the chunk loop.
        if (!confirmOverdraft && prepared.length > 0) {
            let running = 0n;
            let minDelta = 0n;
            for (const item of prepared) {
                running += item.paise;
                if (running < minDelta) minDelta = running;
            }
            if (minDelta < 0n) {
                const warnings = await overdraftWarnings(prisma, userId, [{ accountId, amount: minDelta }]);
                if (warnings.length > 0) {
                    throw new LedgerError(
                        409,
                        'OVERDRAFT_CONFIRMATION_REQUIRED',
                        'This import would take a cash/bank account below zero. Confirm to post anyway.',
                        { warnings, confirmField: 'confirmOverdraft' },
                    );
                }
            }
        }

        const CHUNK_SIZE = 50;
        const createdIds: number[] = [];
        const createdEvents: { id: number; userId: string; status: string }[] = [];
        const statementTag = mode === 'statement' ? `statement:${new Date().toISOString().slice(0, 10)}` : null;

        for (let offset = 0; offset < prepared.length; offset += CHUNK_SIZE) {
            const chunk = prepared.slice(offset, offset + CHUNK_SIZE);
            try {
                const chunkCreated = await prisma.$transaction(async (tx) => {
                    const posted: { id: number; userId: string; status: string }[] = [];
                    for (const item of chunk) {
                        const created = await postTransaction({
                            userId,
                            description: item.row.description,
                            date: item.row.date,
                            source: 'IMPORT',
                            idempotencyKey: item.key,
                            lines: [
                                { accountId, amount: item.paise },
                                { accountId: item.categoryId, amount: -item.paise },
                            ],
                            client: tx,
                            skipOwnershipCheck: true,
                            confirmLargeAmount,
                            confirmOverdraft,
                        });
                        posted.push({ id: created.id, userId: created.userId, status: created.status });
                    }
                    if (statementTag && posted.length > 0) {
                        await tx.transactionSplit.updateMany({
                            where: { transactionId: { in: posted.map((c) => c.id) }, accountId },
                            data: { reconciledAt: new Date(), statementRunId: statementTag },
                        });
                    }
                    return posted;
                });
                for (const c of chunkCreated) {
                    createdIds.push(c.id);
                    createdEvents.push(c);
                }
                result.posted += chunkCreated.length;
            } catch {
                // Fall back row-by-row for this chunk so one bad row never aborts valid neighbors.
                for (const item of chunk) {
                    try {
                        const created = await postTransaction({
                            userId,
                            description: item.row.description,
                            date: item.row.date,
                            source: 'IMPORT',
                            idempotencyKey: item.key,
                            lines: [
                                { accountId, amount: item.paise },
                                { accountId: item.categoryId, amount: -item.paise },
                            ],
                            skipOwnershipCheck: true,
                            confirmLargeAmount,
                            confirmOverdraft,
                        });
                        if (statementTag) {
                            await prisma.transactionSplit.updateMany({
                                where: { transactionId: created.id, accountId },
                                data: { reconciledAt: new Date(), statementRunId: statementTag },
                            });
                        }
                        createdIds.push(created.id);
                        createdEvents.push({ id: created.id, userId: created.userId, status: created.status });
                        result.posted += 1;
                    } catch (error) {
                        result.failed.push({
                            index: item.index,
                            error: error instanceof Error ? error.message : 'Could not post this row.',
                            ...(error instanceof LedgerError ? { code: error.code } : {}),
                        });
                    }
                }
            }
        }
        for (const ev of createdEvents) {
            emitTransactionPosted(ev, 'IMPORT');
        }

        res.json(result);
    } catch (error) {
        send(res, error, 'Could not import those rows.');
    }
});

// ---------------------------------------------------------------------------
// Import rules
// ---------------------------------------------------------------------------

const ruleSchema = z.object({
    name: z.string().min(1).max(80),
    matchType: z.enum(['CONTAINS', 'EQUALS', 'REGEX']).default('CONTAINS'),
    pattern: z.string().min(1).max(160),
    accountId: z.number().int().positive(),
    priority: z.number().int().min(1).max(1000).default(100),
    active: z.boolean().default(true),
});

router.get('/rules', authenticateToken, async (req: AuthRequest, res) => {
    const rules = await prisma.importRule.findMany({
        where: { userId: req.user!.id },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
        include: { account: { select: { id: true, name: true, type: true } } },
    });
    res.json(rules);
});

router.post('/rules', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = ruleSchema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: 'Check the rule fields.', details: parsed.error.flatten() });
        await assertOwnedAccounts(req.user!.id, [parsed.data.accountId]);
        if (parsed.data.matchType === 'REGEX') {
            const compiled = compileSafeRegex(parsed.data.pattern);
            if (!compiled.ok) return res.status(400).json({ error: compiled.error, code: 'UNSAFE_REGEX' });
        }
        const rule = await prisma.importRule.create({
            data: { ...parsed.data, userId: req.user!.id },
            include: { account: { select: { id: true, name: true, type: true } } },
        });
        res.status(201).json(rule);
    } catch (error) {
        send(res, error, 'Could not save that rule.');
    }
});

router.patch('/rules/:id', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const existing = await prisma.importRule.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
        if (!existing) return res.status(404).json({ error: 'Rule not found.' });
        const parsed = ruleSchema.partial().safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: 'Check the rule fields.', details: parsed.error.flatten() });
        if (parsed.data.accountId) await assertOwnedAccounts(req.user!.id, [parsed.data.accountId]);
        const effectiveType = parsed.data.matchType ?? existing.matchType;
        const effectivePattern = parsed.data.pattern ?? existing.pattern;
        if (effectiveType === 'REGEX') {
            const compiled = compileSafeRegex(effectivePattern);
            if (!compiled.ok) return res.status(400).json({ error: compiled.error, code: 'UNSAFE_REGEX' });
        }
        const rule = await prisma.importRule.update({
            where: { id: existing.id },
            data: parsed.data,
            include: { account: { select: { id: true, name: true, type: true } } },
        });
        res.json(rule);
    } catch (error) {
        send(res, error, 'Could not update that rule.');
    }
});

router.delete('/rules/:id', authenticateToken, async (req: AuthRequest, res) => {
    const deleted = await prisma.importRule.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    if (deleted.count === 0) return res.status(404).json({ error: 'Rule not found.' });
    res.json({ deleted: deleted.count });
});

router.post('/rules/test', authenticateToken, async (req: AuthRequest, res) => {
    const description = String(req.body?.description ?? '').slice(0, 500);
    if (!description.trim()) return res.status(400).json({ error: 'Type a description to test.' });
    const rule = await matchRules(req.user!.id, description);
    res.json({ description, match: rule });
});

// ---------------------------------------------------------------------------
// Saved views (transaction filters the user keeps)
// ---------------------------------------------------------------------------

const viewSchema = z.object({
    name: z.string().min(1).max(60),
    filters: z.record(z.string(), z.unknown()),
});

router.get('/views', authenticateToken, async (req: AuthRequest, res) => {
    const views = await prisma.savedView.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'asc' } });
    res.json(views);
});

router.post('/views', authenticateToken, async (req: AuthRequest, res) => {
    const parsed = viewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Give the view a name.' });
    const view = await prisma.savedView.create({
        data: { userId: req.user!.id, name: parsed.data.name, filters: parsed.data.filters as Prisma.InputJsonValue },
    });
    res.status(201).json(view);
});

router.patch('/views/:id', authenticateToken, async (req: AuthRequest, res) => {
    const parsed = viewSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Check the view fields.' });
    const existing = await prisma.savedView.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!existing) return res.status(404).json({ error: 'View not found.' });
    const view = await prisma.savedView.update({
        where: { id: existing.id },
        data: { ...(parsed.data.name ? { name: parsed.data.name } : {}), ...(parsed.data.filters ? { filters: parsed.data.filters as Prisma.InputJsonValue } : {}) },
    });
    res.json(view);
});

router.delete('/views/:id', authenticateToken, async (req: AuthRequest, res) => {
    const deleted = await prisma.savedView.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    if (deleted.count === 0) return res.status(404).json({ error: 'View not found.' });
    res.json({ deleted: deleted.count });
});

export default router;
