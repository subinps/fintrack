import express from 'express';
import rateLimit from 'express-rate-limit';
import { createAsyncRouter } from '../lib/async-handler';
import { parsePositiveIntId } from '../lib/id';
import { z } from 'zod';
import { Account, Prisma, TransactionSplit } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { parseBody } from '../lib/validation';
import ExcelJS from 'exceljs';
import { neutralizeSpreadsheetCell, safeLedgerExportNumber } from '../lib/safe-export';
import { LedgerError, postTransaction } from '../services/ledger';
import { emitLedgerEvent } from '../lib/events';
import { serializeAccount } from '../lib/serialize';
import { recordSubType } from '../lib/category-store';
import { openingBalanceAccount } from '../lib/opening-balance';
import { rupeesToPaise } from '../lib/money';
import { createAccount, updateAccount } from '../services/accounts';
import { canonicalSubType } from '../lib/categories';

const otpSendLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: (req) => `user:${(req as AuthRequest).user?.id || 'anonymous'}`,
    validate: { keyGeneratorIpFallback: false },
    message: 'Too many verification code requests. Please try again after 15 minutes.',
    standardHeaders: true,
    legacyHeaders: false,
});
import { removeAttachmentFile } from '../lib/attachment-store';
import { sendUserStepUpOtp, verifyUserStepUp } from '../lib/user-stepup';
import { unitsFromLegs } from '../services/investments';

const router = createAsyncRouter();

function computeInvestmentCostState(
    accountUnits: number | Prisma.Decimal | null,
    sortedSplits: { amount: bigint; units: Prisma.Decimal | number | null; transaction: { description: string } }[],
) {
    const openingTx = sortedSplits.find((s) => s.transaction.description.toLowerCase().includes('opening balance'));
    let currentUnits = !openingTx && accountUnits ? Number(accountUnits) : 0;
    let currentCostBasis = 0;

    for (const split of sortedSplits) {
        let units = split.units ? Number(split.units.toString()) : 0;
        const amount = Number(split.amount);

        // Legacy Fix: If Opening Balance has no units, use Account.units
        if (openingTx && split === openingTx && units === 0 && accountUnits) {
            units = Number(accountUnits);
        }

        if (units > 0) {
            currentUnits += units;
            currentCostBasis += amount;
        } else if (units < 0) {
            if (currentUnits > 0) {
                const avgCost = currentCostBasis / currentUnits;
                currentCostBasis -= Math.abs(units) * avgCost;
                currentUnits += units;
            } else {
                currentUnits += units;
            }
        }
    }

    const averageBuyPrice = currentUnits > 0 ? currentCostBasis / currentUnits : 0;
    return { currentUnits, averageBuyPrice };
}

// Get all accounts
router.get('/', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const includeArchived = req.query.includeArchived === 'true';
        const accounts = await prisma.account.findMany({
            where: { userId: req.user?.id, ...(includeArchived ? {} : { deletedAt: null }) },
            orderBy: { name: 'asc' },
        });

        // Fetch all relevant market prices
        const symbols = accounts
            .map(a => a.symbol)
            .filter((s): s is string => !!s)
            .map(s => s.toUpperCase());

        const marketPrices = await prisma.marketPrice.findMany({
            where: {
                symbol: { in: symbols }
            }
        });

        const priceMap = new Map(marketPrices.map(mp => [mp.symbol, mp]));

        // Balances for every account, unit legs only for the ones that can hold units (BE-A9:
        // the previous query loaded every split of every account just to price investments).
        const accountIds = accounts.map((acc: Account) => acc.id);
        const unitAccountIds = accounts.filter((acc: Account) => acc.symbol || acc.units != null).map((acc: Account) => acc.id);
        const completedSplitsWhere = {
            accountId: { in: accountIds },
            transaction: { status: 'COMPLETED' as const, deletedAt: null },
        };

        const [balanceRows, splitsByAccount] = await Promise.all([
            prisma.transactionSplit.groupBy({
                by: ['accountId'],
                where: completedSplitsWhere,
                _sum: { amount: true },
            }),
            prisma.transactionSplit.findMany({
                where: { ...completedSplitsWhere, accountId: { in: unitAccountIds } },
                select: {
                    id: true,
                    accountId: true,
                    amount: true,
                    units: true,
                    transaction: { select: { date: true, description: true } },
                },
                orderBy: [{ transaction: { date: 'asc' } }, { id: 'asc' }],
            }),
        ]);

        const balanceMap = new Map<number, bigint>(
            balanceRows.map((row) => [row.accountId, BigInt(row._sum.amount ?? BigInt(0))])
        );

        const splitsMap = new Map<number, typeof splitsByAccount>();
        for (const split of splitsByAccount) {
            const bucket = splitsMap.get(split.accountId);
            if (bucket) {
                bucket.push(split);
            } else {
                splitsMap.set(split.accountId, [split]);
            }
        }

        const accountsWithBalance = accounts.map((acc: Account) => {
            const balance = balanceMap.get(acc.id) ?? BigInt(0);
            const sortedSplits = splitsMap.get(acc.id) ?? [];
            const { currentUnits, averageBuyPrice } = computeInvestmentCostState(acc.units, sortedSplits);

            // Merge Market Price
            let lastMarketPrice = acc.lastMarketPrice;
            let lastMarketUpdate = acc.lastMarketUpdate;

            if (acc.symbol) {
                const mp = priceMap.get(acc.symbol.toUpperCase());
                if (mp) {
                    lastMarketPrice = mp.price;
                    lastMarketUpdate = mp.lastUpdated;
                }
            }

            return serializeAccount({
                ...acc,
                balance: balance.toString(),
                units: currentUnits,
                averageBuyPrice,
                lastMarketPrice,
                lastMarketUpdate
            });
        });

        res.json(accountsWithBalance);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Create account
const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'] as const;
const optionalMoney = z.preprocess(
    (value) => (value === '' || value === null ? null : value),
    z.coerce.number().finite().min(-1e12).max(1e12).nullable().optional()
);
const optionalInt = (min: number, max: number) =>
    z.preprocess(
        (value) => (value === '' || value === null ? null : value),
        z.coerce.number().int().min(min).max(max).nullable().optional()
    );
const optionalRupees = z.preprocess(
    (value) => (value === '' || value === null ? null : value),
    z.union([z.string(), z.number()]).nullable().optional()
);
const ACCOUNT_BASE = {
    name: z.string().trim().min(1, 'Name is required').max(80),
    type: z.enum(ACCOUNT_TYPES),
    subType: z.string().trim().max(60).nullish(),
    interestRate: optionalMoney,
    dueDate: z.string().datetime({ offset: true }).or(z.string().date()).nullish(),
    symbol: z.preprocess(
        (value) => (value === '' ? null : value),
        z.string().trim().regex(/^[A-Za-z0-9.\-^]{1,16}$/, 'Invalid symbol').nullable().optional()
    ),
    units: optionalMoney,
    lastMarketPrice: optionalMoney,
    loanPrincipal: optionalRupees,
    tenureMonths: optionalInt(1, 600),
    emi: optionalRupees,
    creditLimit: optionalRupees,
    statementDay: optionalInt(1, 31),
    dueDay: optionalInt(1, 31),
};
const CREATE_ACCOUNT_SCHEMA = z.object({
    ...ACCOUNT_BASE,
    openingBalance: z.union([z.string(), z.number()]).optional(),
});
const UPDATE_ACCOUNT_SCHEMA = z.object(ACCOUNT_BASE).partial();

/** Parse a client money value (rupees) into paise without ever producing NaN. */
function toPaise(value: string | number | undefined): bigint {
    if (value === undefined || value === '') return 0n;
    try { return rupeesToPaise(value); } catch { throw new LedgerError(400, 'INVALID_AMOUNT', 'That amount is not a number'); }
}

function optionalToPaise(value: string | number | null | undefined): bigint | null | undefined {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;
    const paise = toPaise(value);
    if (paise < 0n) throw new LedgerError(400, 'INVALID_AMOUNT', 'Amount cannot be negative');
    return paise;
}

router.post('/', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = parseBody(CREATE_ACCOUNT_SCHEMA, req.body);
        if (!parsed.ok) return res.status(400).json(parsed.error);
        const {
            name, type, subType, interestRate, dueDate, symbol, units, lastMarketPrice, openingBalance,
            loanPrincipal, tenureMonths, emi, creditLimit, statementDay, dueDay,
        } = parsed.data;
        const openingPaise = toPaise(openingBalance);

        const { account } = await createAccount(req.user!.id, {
            name,
            type,
            subType,
            interestRate,
            dueDate,
            symbol: symbol?.toUpperCase() ?? symbol,
            units,
            lastMarketPrice,
            loanPrincipalPaise: optionalToPaise(loanPrincipal),
            tenureMonths,
            emiPaise: optionalToPaise(emi),
            creditLimitPaise: optionalToPaise(creditLimit),
            statementDay,
            dueDay,
            openingPaise,
            confirmLargeAmount: req.body?.confirmLargeAmount === true,
        });

        const averageBuyPrice =
            account.units && Number(account.units) > 0 && openingPaise > 0n
                ? Number(openingPaise) / Number(account.units)
                : 0;

        res.json(serializeAccount({
            ...account,
            balance: openingPaise.toString(),
            ...(account.symbol || account.units != null ? { averageBuyPrice } : {}),
        }));
    } catch (error) {
        if (error instanceof LedgerError) {
            return res.status(error.statusCode).json({ error: error.message, code: error.code });
        }
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            return res.status(409).json({ error: 'An account with that name and type already exists' });
        }
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Update account
router.put('/:id', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const { id } = req.params;
        const parsed = parseBody(UPDATE_ACCOUNT_SCHEMA, req.body);
        if (!parsed.ok) return res.status(400).json(parsed.error);
        const patch = parsed.data;
        const {
            name, type, subType, interestRate, dueDate, symbol, units, lastMarketPrice,
            loanPrincipal, tenureMonths, emi, creditLimit, statementDay, dueDay,
        } = patch;

        const account = await updateAccount(req.user!.id, parseInt(id), {
            name,
            type,
            subType,
            interestRate,
            dueDate,
            symbol: symbol === undefined ? undefined : symbol ? symbol.toUpperCase() : null,
            units,
            lastMarketPrice,
            loanPrincipalPaise: optionalToPaise(loanPrincipal),
            tenureMonths,
            emiPaise: optionalToPaise(emi),
            creditLimitPaise: optionalToPaise(creditLimit),
            statementDay,
            dueDay,
        });

        // Fetch balance and weighted-average purchase state
        const [balanceAggregate, unitSplits] = await Promise.all([
            prisma.transactionSplit.aggregate({
                where: { accountId: account.id, transaction: { status: 'COMPLETED', deletedAt: null } },
                _sum: { amount: true },
            }),
            account.symbol || account.units != null
                ? prisma.transactionSplit.findMany({
                      where: { accountId: account.id, transaction: { status: 'COMPLETED', deletedAt: null } },
                      select: {
                          id: true,
                          amount: true,
                          units: true,
                          transaction: { select: { date: true, description: true } },
                      },
                      orderBy: [{ transaction: { date: 'asc' } }, { id: 'asc' }],
                  })
                : Promise.resolve([]),
        ]);
        const balance = BigInt(balanceAggregate._sum.amount ?? BigInt(0));
        const unitState = account.symbol || account.units != null ? computeInvestmentCostState(account.units, unitSplits) : null;

        res.json(serializeAccount({
            ...account,
            balance: balance.toString(),
            ...(unitState ? { units: unitState.currentUnits, averageBuyPrice: unitState.averageBuyPrice } : {}),
        }));
    } catch (error) {
        if (error instanceof LedgerError) {
            return res.status(error.statusCode).json({ error: error.message, code: error.code });
        }
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            return res.status(409).json({ error: 'An account with that name and type already exists' });
        }
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

const marketPriceSchema = z.object({
    price: z.number().finite().positive('Price must be a positive number'),
});

// Update market price
router.patch('/:id/price', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const accountId = parsePositiveIntId(req.params.id);
        if (accountId === null) {
            return res.status(400).json({ error: 'Invalid account ID' });
        }

        const parsed = parseBody(marketPriceSchema, req.body);
        if (!parsed.ok) {
            return res.status(400).json(parsed.error);
        }

        const account = await prisma.account.update({
            where: { id: accountId, userId: req.user!.id },
            data: {
                lastMarketPrice: parsed.data.price,
                lastMarketUpdate: new Date(),
            },
        });

        emitLedgerEvent({ type: 'account.changed', userId: req.user!.id, accountIds: [account.id] });

        res.json(serializeAccount(account));
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
            return res.status(404).json({ error: 'Account not found' });
        }
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

// --- Account archive / restore / hard delete (C3, M60) ---

const parseAccountId = (raw: string): number | null => {
    const id = Number.parseInt(raw, 10);
    return Number.isInteger(id) && id > 0 && String(id) === String(raw).trim() ? id : null;
};

const isOpeningEquity = (account: { type: string; subType: string | null }): boolean =>
    account.type === 'EQUITY' && canonicalSubType('EQUITY', account.subType) === 'opening-balance';

router.post('/:id/archive', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const id = parseAccountId(req.params.id);
        if (id === null) return res.status(400).json({ error: 'Invalid account ID', code: 'INVALID_ACCOUNT_ID' });
        const userId = req.user!.id;
        const account = await prisma.account.findFirst({ where: { id, userId } });
        if (!account) return res.status(404).json({ error: 'Account not found', code: 'ACCOUNT_NOT_FOUND' });
        if (account.deletedAt) return res.status(409).json({ error: 'Account is already archived', code: 'ACCOUNT_ARCHIVED' });
        if (isOpeningEquity(account)) {
            const splitCount = await prisma.transactionSplit.count({ where: { accountId: id } });
            if (splitCount > 0) return res.status(409).json({ error: 'The opening-balance equity account cannot be archived while it carries opening balances', code: 'ACCOUNT_PROTECTED', details: { splitCount } });
        }
        const archived = await prisma.account.update({ where: { id }, data: { deletedAt: new Date() } });
        emitLedgerEvent({ type: 'account.changed', userId, accountIds: [id] });
        res.json({ message: 'Account archived', account: serializeAccount(archived) });
    } catch (error) {
        console.error('Archive account error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.post('/:id/restore', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const id = parseAccountId(req.params.id);
        if (id === null) return res.status(400).json({ error: 'Invalid account ID', code: 'INVALID_ACCOUNT_ID' });
        const userId = req.user!.id;
        const account = await prisma.account.findFirst({ where: { id, userId } });
        if (!account) return res.status(404).json({ error: 'Account not found', code: 'ACCOUNT_NOT_FOUND' });
        if (account.hardDeletedAt) return res.status(409).json({ error: 'This account was permanently deleted and cannot be restored', code: 'ACCOUNT_HARD_DELETED' });
        if (!account.deletedAt) return res.status(409).json({ error: 'Account is not archived', code: 'ACCOUNT_NOT_ARCHIVED' });
        const duplicate = await prisma.account.findFirst({
            where: { userId, id: { not: id }, name: { equals: account.name, mode: 'insensitive' }, type: account.type, deletedAt: null },
            select: { id: true },
        });
        if (duplicate) return res.status(409).json({ error: 'An active account with that name and type already exists', code: 'ACCOUNT_NAME_TAKEN' });
        const restored = await prisma.account.update({ where: { id }, data: { deletedAt: null } });
        emitLedgerEvent({ type: 'account.changed', userId, accountIds: [id] });
        res.json({ message: 'Account restored', account: serializeAccount(restored) });
    } catch (error) {
        console.error('Restore account error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.post('/:id/hard-delete/send-otp', authenticateToken, otpSendLimiter, async (req: AuthRequest, res) => {
    try {
        const result = await sendUserStepUpOtp(req.user!.id, 'hard_delete_account', 'Permanently delete account');
        if (!result.ok) return res.status(result.statusCode).json({ error: result.error, code: result.code });
        res.json({ message: `Verification code sent to ${result.maskedEmail}`, challengeToken: result.challengeToken, maskedEmail: result.maskedEmail, expiresInSeconds: result.expiresInSeconds });
    } catch (error) {
        console.error('Hard-delete OTP error:', error);
        res.status(500).json({ error: 'Failed to send verification code' });
    }
});

// Delete account. Default: blocked (409) when the account has ledger splits —
// archive instead. ?mode=hard (or body.mode='hard') requires step-up + typing
// the account name, voids (never deletes) its transactions in one DB
// transaction, removes attachment files, and tombstones the account row so
// split FKs and history stay intact. Accounts with no splits delete cleanly.
router.delete('/:id', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const id = parseAccountId(req.params.id);
        if (id === null) return res.status(400).json({ error: 'Invalid account ID', code: 'INVALID_ACCOUNT_ID' });
        const userId = req.user!.id;
        const account = await prisma.account.findFirst({ where: { id, userId } });
        if (!account) return res.status(404).json({ error: 'Account not found', code: 'ACCOUNT_NOT_FOUND' });

        const hard = req.query.mode === 'hard' || req.body?.mode === 'hard';
        const splitCount = await prisma.transactionSplit.count({ where: { accountId: id } });

        if (!hard) {
            if (splitCount > 0) {
                const transactionCount = await prisma.transaction.count({ where: { userId, splits: { some: { accountId: id } } } });
                return res.status(409).json({
                    error: 'This account has transactions and cannot be deleted. Archive it instead, or permanently delete it with step-up confirmation.',
                    code: 'ACCOUNT_HAS_TRANSACTIONS',
                    details: { splitCount, transactionCount, archivePath: `/api/accounts/${id}/archive`, hardDelete: 'DELETE with mode=hard, confirmName and step-up credential' },
                });
            }
            await prisma.$transaction(async (tx) => {
                const fresh = await tx.account.findFirst({ where: { id, userId }, select: { id: true } });
                if (!fresh) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');
                const recount = await tx.transactionSplit.count({ where: { accountId: id } });
                if (recount > 0) throw new LedgerError(409, 'ACCOUNT_HAS_TRANSACTIONS', 'This account has transactions and cannot be deleted. Archive it instead.');
                await tx.account.delete({ where: { id } });
            });
            emitLedgerEvent({ type: 'account.changed', userId, accountIds: [id] });
            return res.json({ message: 'Account deleted' });
        }

        // Hard delete: step-up + typed confirmation.
        if (isOpeningEquity(account) && splitCount > 0) {
            return res.status(409).json({ error: 'The opening-balance equity account cannot be permanently deleted while it carries opening balances', code: 'ACCOUNT_PROTECTED', details: { splitCount } });
        }
        const confirmName = typeof req.body?.confirmName === 'string' ? req.body.confirmName.trim() : '';
        if (confirmName !== account.name) {
            return res.status(400).json({ error: `Type the account name exactly ("${account.name}") to confirm permanent deletion`, code: 'CONFIRMATION_MISMATCH' });
        }
        const stepUp = await verifyUserStepUp(userId, req.body ?? {}, 'hard_delete_account');
        if (!stepUp.ok) return res.status(stepUp.statusCode).json({ error: stepUp.error, code: stepUp.code });

        const storageKeys: string[] = [];
        let voidedCount = 0;
        await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "Account" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
            const fresh = await tx.account.findFirst({ where: { id, userId } });
            if (!fresh) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');
            if (fresh.hardDeletedAt) throw new LedgerError(409, 'ACCOUNT_HARD_DELETED', 'This account was already permanently deleted');

            const touching = await tx.transaction.findMany({
                where: { userId, splits: { some: { accountId: id } } },
                select: { id: true, status: true, source: true },
            });
            const txIds = touching.map((row: { id: number }) => row.id);

            // Void (never delete) every live transaction touching the account,
            // with history rows and split-link cleanup, mirroring voidTransaction.
            for (const row of touching) {
                if (row.status === 'VOIDED') continue;
                await tx.transaction.update({
                    where: { id: row.id },
                    data: { status: 'VOIDED', deletedAt: new Date(), voidReason: `Account "${fresh.name}" permanently deleted`, preVoidStatus: row.status as 'DRAFT' | 'COMPLETED' },
                });
                await tx.transactionHistory.create({
                    data: { transactionId: row.id, userId, action: 'VOID', actor: 'USER' },
                });
                voidedCount += 1;
            }
            if (txIds.length > 0) {
                await tx.splitShare.updateMany({ where: { transactionId: { in: txIds } }, data: { transactionId: null } });
                await tx.splitExpense.updateMany({ where: { transactionId: { in: txIds } }, data: { transactionId: null } });
                await tx.splitSettlement.updateMany({ where: { transactionId: { in: txIds } }, data: { transactionId: null, accountId: null } });
                await tx.splitSettlement.updateMany({ where: { counterTransactionId: { in: txIds } }, data: { counterTransactionId: null, counterAccountId: null } });
                await tx.splitAdjustmentEntry.updateMany({ where: { transactionId: { in: txIds } }, data: { transactionId: null } });

                const attachments = await tx.attachment.findMany({
                    where: { transactionId: { in: txIds } },
                    select: { id: true, storageKey: true },
                });
                for (const att of attachments) if (att.storageKey) storageKeys.push(att.storageKey);
                await tx.attachment.deleteMany({ where: { transactionId: { in: txIds } } });
            }

            await tx.account.update({ where: { id }, data: { deletedAt: new Date(), hardDeletedAt: new Date() } });
        });

        // Files go after commit; only remove keys no surviving row references.
        for (const key of [...new Set(storageKeys)]) {
            const stillReferenced = await prisma.attachment.count({ where: { storageKey: key } }).catch(() => 1);
            if (stillReferenced === 0) await removeAttachmentFile(key).catch(() => undefined);
        }

        emitLedgerEvent({ type: 'account.changed', userId, accountIds: [id] });
        res.json({ message: 'Account permanently deleted; its transactions were voided and history retained', voidedTransactions: voidedCount });
    } catch (error) {
        if (error instanceof LedgerError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
        console.error('Delete account error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

const ledgerSplitInclude = {
    transaction: {
        include: {
            splits: {
                include: { account: { select: { id: true, name: true } } }
            }
        }
    }
} satisfies Prisma.TransactionSplitInclude;

type LedgerSplit = Prisma.TransactionSplitGetPayload<{ include: typeof ledgerSplitInclude }>;

const LEDGER_DEFAULT_LIMIT = 200;
const LEDGER_MAX_LIMIT = 1000;

function parseLedgerLimit(raw: unknown): number {
    const parsed = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
    if (!Number.isFinite(parsed) || parsed <= 0) return LEDGER_DEFAULT_LIMIT;
    return Math.min(Math.floor(parsed), LEDGER_MAX_LIMIT);
}

// Helper to calculate ledger data
async function calculateLedgerData(
    accountId: number,
    startDate?: string,
    endDate?: string,
    opts: { limit?: number | null; beforeId?: number } = {}
) {
    const whereClause: any = {
        accountId,
        transaction: { status: 'COMPLETED', deletedAt: null }
    };

    // If we have a start date, we need to calculate opening balance up to that date
    let openingBalance = BigInt(0);

    if (startDate) {
        const openingAgg = await prisma.transactionSplit.aggregate({
            where: {
                accountId,
                transaction: {
                    status: 'COMPLETED',
                    deletedAt: null,
                    date: { lt: new Date(startDate) }
                }
            },
            _sum: { amount: true },
        });
        openingBalance = openingAgg._sum.amount ?? BigInt(0);

        whereClause.transaction = {
            status: 'COMPLETED',
            deletedAt: null,
            date: { gte: new Date(startDate) }
        };
    }

    if (endDate) {
        whereClause.transaction = {
            ...whereClause.transaction,
            date: {
                ...whereClause.transaction?.date,
                lte: new Date(endDate)
            }
        };
    }

    // A window keeps a large account from serialising its whole history into one
    // response. The carried balance is the sum of everything older than the
    // window, so every returned row keeps the running balance it has when the
    // ledger is read without a limit.
    const limit = opts.limit;
    const beforeId = opts.beforeId;
    let splits: LedgerSplit[];
    let carriedBalance = openingBalance;
    let truncated = false;

    if (typeof limit === 'number') {
        const cursor = beforeId
            ? await prisma.transaction.findFirst({
                where: { id: beforeId, splits: { some: { accountId } } },
                select: { date: true }
            })
            : null;

        const ageFilter = cursor && beforeId
            ? {
                OR: [
                    { date: { lt: cursor.date } },
                    { date: cursor.date, id: { lt: beforeId } }
                ]
            }
            : {};

        const windowTxs = await prisma.transaction.findMany({
            where: {
                splits: { some: { accountId } },
                status: 'COMPLETED',
                deletedAt: null,
                ...(whereClause.transaction?.date ? { date: whereClause.transaction.date } : {}),
                ...ageFilter,
            },
            orderBy: [{ date: 'desc' }, { id: 'desc' }],
            take: limit + 1,
            select: { id: true, date: true },
        });

        truncated = windowTxs.length > limit;
        const keptTxs = truncated ? windowTxs.slice(0, limit) : windowTxs;
        const windowIds = keptTxs.map((tx) => tx.id);
        const oldest = keptTxs[keptTxs.length - 1];

        // Everything older than the window, summed in one query, is the balance
        // the first windowed row starts from. Transactions newer than the window
        // must stay out of it, which is why this cannot be total minus window.
        const [windowSplits, olderAgg] = await Promise.all([
            prisma.transactionSplit.findMany({
                where: { ...whereClause, transactionId: { in: windowIds } },
                include: ledgerSplitInclude,
            }),
            oldest
                ? prisma.transactionSplit.aggregate({
                    where: {
                        accountId,
                        transaction: {
                            ...whereClause.transaction,
                            OR: [
                                { date: { lt: oldest.date } },
                                { date: oldest.date, id: { lt: oldest.id } }
                            ]
                        }
                    },
                    _sum: { amount: true },
                })
                : Promise.resolve({ _sum: { amount: BigInt(0) } }),
        ]);

        splits = windowSplits.sort(
            (a, b) =>
                a.transaction.date.getTime() - b.transaction.date.getTime() ||
                a.transaction.id - b.transaction.id
        );

        carriedBalance = openingBalance + (olderAgg._sum.amount ?? BigInt(0));
    } else {
        splits = await prisma.transactionSplit.findMany({
            where: whereClause,
            include: ledgerSplitInclude,
            orderBy: [{ transaction: { date: 'asc' } }, { transaction: { id: 'asc' } }]
        });
    }

    // Calculate running balance and opposing accounts in a single pass.
    const finalRows: any[] = [];
    let currentBalance = carriedBalance;

    if ((startDate && openingBalance !== BigInt(0)) || truncated) {
        finalRows.push({
            id: 'opening',
            date: startDate ?? (splits[0]?.transaction.date.toISOString().split('T')[0] ?? ''),
            description: 'Opening Balance',
            accountInvolved: '-',
            debit: carriedBalance > 0 ? (Number(carriedBalance) / 100).toFixed(2) : '',
            credit: carriedBalance < 0 ? (Math.abs(Number(carriedBalance)) / 100).toFixed(2) : '',
            balance: (Number(currentBalance) / 100).toFixed(2),
            isOpening: true
        });
    }

    splits.forEach(split => {
        const amount = BigInt(split.amount);
        // Don't add to balance yet, add per row

        const transaction = split.transaction;
        const otherSplits = transaction.splits.filter(s => s.id !== split.id);
        const mySign = amount > 0 ? 1 : -1;
        const mySideSplits = transaction.splits.filter(s => (BigInt(s.amount) > 0 ? 1 : -1) === mySign);

        const opposingSplits = otherSplits.filter(s => {
            const sAmount = BigInt(s.amount);
            return (sAmount > 0 ? 1 : -1) !== mySign;
        });

        if (mySideSplits.length === 1 && opposingSplits.length > 0) {
            // 1-to-Many (I am the 1). Split into multiple rows.
            opposingSplits.forEach((oppSplit, index) => {
                const oppAmount = BigInt(oppSplit.amount);
                const rowAmount = -oppAmount; // This part of MY amount corresponds to this opposing split

                currentBalance += rowAmount;

                let debit = '';
                let credit = '';
                if (rowAmount > 0) debit = (Number(rowAmount) / 100).toFixed(2);
                else if (rowAmount < 0) credit = (Math.abs(Number(rowAmount)) / 100).toFixed(2);

                finalRows.push({
                    id: `${transaction.id}-${index}`,
                    transactionId: transaction.id,
                    date: transaction.date.toISOString().split('T')[0],
                    description: transaction.description,
                    accountInvolved: oppSplit.account.name,
                    accountInvolvedId: oppSplit.account.id,
                    debit,
                    credit,
                    balance: (Number(currentBalance) / 100).toFixed(2)
                });
            });
        } else {
            // Many-to-Many or Simple 1-to-1 or No-Opposing.
            currentBalance += amount;

            let debit = '';
            let credit = '';
            if (amount > 0) debit = (Number(amount) / 100).toFixed(2);
            else if (amount < 0) credit = (Math.abs(Number(amount)) / 100).toFixed(2);

            let accountInvolved = 'Split / Multiple';
            let accountInvolvedId: number | null = null;

            if (opposingSplits.length === 1) {
                accountInvolved = opposingSplits[0].account.name;
                accountInvolvedId = opposingSplits[0].account.id;
            } else if (opposingSplits.length === 0) {
                accountInvolved = 'Unknown';
            }

            finalRows.push({
                id: `${transaction.id}-0`,
                transactionId: transaction.id,
                date: transaction.date.toISOString().split('T')[0],
                description: transaction.description,
                accountInvolved,
                accountInvolvedId,
                debit,
                credit,
                balance: (Number(currentBalance) / 100).toFixed(2)
            });
        }
    });

    return finalRows;
}

// Get Ledger Data (JSON)
router.get('/:id/ledger', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const accountId = parseAccountId(req.params.id);
        if (accountId === null) {
            return res.status(400).json({ error: 'Invalid account ID', code: 'INVALID_ACCOUNT_ID' });
        }
        const { startDate, endDate, limit, beforeId } = req.query;
        const userId = req.user!.id;

        const account = await prisma.account.findFirst({
            where: { id: accountId, userId },
        });

        if (!account) {
            return res.status(404).json({ error: 'Account not found' });
        }

        const cursor = typeof beforeId === 'string' && /^\d+$/.test(beforeId) && Number(beforeId) > 0
            ? Number(beforeId)
            : undefined;

        const rows = await calculateLedgerData(
            accountId,
            startDate as string,
            endDate as string,
            { limit: parseLedgerLimit(limit), beforeId: cursor },
        );

        res.json(rows);
    } catch (error) {
        console.error('Ledger error:', error);
        res.status(500).json({ error: 'Failed to fetch ledger' });
    }
});

// Export Ledger (Excel)
router.get('/:id/export', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const accountId = parseAccountId(req.params.id);
        if (accountId === null) {
            return res.status(400).json({ error: 'Invalid account ID', code: 'INVALID_ACCOUNT_ID' });
        }
        const { startDate, endDate } = req.query;
        const userId = req.user!.id;

        const account = await prisma.account.findFirst({
            where: { id: accountId, userId },
        });

        if (!account) {
            return res.status(404).json({ error: 'Account not found' });
        }

        const rows = await calculateLedgerData(
            accountId,
            startDate as string,
            endDate as string,
            { limit: null },
        );

        res.setHeader('Content-Disposition', `attachment; filename="ledger_${account.name.replace(/[^a-z0-9]/gi, '_')}.xlsx"`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

        const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: false });
        const sheet = workbook.addWorksheet('Ledger');

        sheet.columns = [
            { header: 'Trans ID', key: 'id', width: 10 },
            { header: 'Date', key: 'date', width: 15 },
            { header: 'Description', key: 'description', width: 40 },
            { header: 'Account Involved', key: 'accountInvolved', width: 30 },
            { header: 'Debit', key: 'debit', width: 15 },
            { header: 'Credit', key: 'credit', width: 15 },
            { header: 'Balance', key: 'balance', width: 15 },
        ];

        for (const row of rows) {
            sheet.addRow({
                id: row.id,
                date: row.date,
                description: neutralizeSpreadsheetCell(row.description),
                accountInvolved: neutralizeSpreadsheetCell(row.accountInvolved),
                debit: safeLedgerExportNumber(row.debit),
                credit: safeLedgerExportNumber(row.credit),
                balance: safeLedgerExportNumber(row.balance),
            }).commit();
        }

        sheet.commit();
        await workbook.commit();
    } catch (error) {
        console.error('Export error:', error);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to export ledger' });
        } else if (!res.writableEnded) {
            res.end();
        }
    }
});

export default router;
