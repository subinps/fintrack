import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { emitLedgerEvent } from '../lib/events';
import { DEFAULT_USER_TIMEZONE, extractCalendarDateOnly, normalizeTimeZone, resolveUserTransactionDate } from '../lib/dates';

export class LedgerError extends Error {
    statusCode: number;
    code: string;
    details?: Record<string, unknown>;

    constructor(statusCode: number, code: string, message: string, details?: Record<string, unknown>) {
        super(message);
        this.name = 'LedgerError';
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
    }
}

function parseLargeAmountThreshold(): bigint {
    const raw = process.env.LARGE_AMOUNT_THRESHOLD_PAISE?.trim();
    if (!raw) return 100_000_000n;
    try {
        const parsed = BigInt(raw);
        return parsed >= 0n ? parsed : 100_000_000n;
    } catch {
        return 100_000_000n;
    }
}

/** Threshold in paise at/above which an explicit confirmation is required. Set to 0 to disable. */
export const LARGE_AMOUNT_THRESHOLD_PAISE = parseLargeAmountThreshold();
export const MAX_LEDGER_LINES = 100;

export const maxAbsLine = (lines: LedgerLine[]): bigint =>
    lines.reduce((m, l) => { const a = l.amount < 0n ? -l.amount : l.amount; return a > m ? a : m; }, 0n);

export function assertLargeAmountConfirmed(lines: LedgerLine[], confirmLargeAmount?: boolean): void {
    const threshold = LARGE_AMOUNT_THRESHOLD_PAISE;
    if (threshold <= 0n) return;
    const max = maxAbsLine(lines);
    if (max >= threshold && confirmLargeAmount !== true) {
        const rupees = (Number(threshold) / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 });
        throw new LedgerError(409, 'LARGE_AMOUNT_CONFIRMATION_REQUIRED',
            `This amount is ₹${rupees} or more. Confirm the amount to continue.`,
            { amountPaise: max.toString(), thresholdPaise: threshold.toString(), confirmField: 'confirmLargeAmount' });
    }
}

export type LedgerLine = {
    accountId: number;
    amount: bigint;
    units?: string | number | Prisma.Decimal | null;
};

export type TransactionStatusValue = 'DRAFT' | 'COMPLETED' | 'VOIDED';

export interface PostTransactionInput {
    userId: string;
    description: string;
    date?: Date | string | null;
    lines: LedgerLine[];
    tags?: string[];
    status?: TransactionStatusValue;
    source?: string;
    sourceId?: string | null;
    idempotencyKey?: string | null;
    actor?: string;
    client?: Prisma.TransactionClient;
    skipOwnershipCheck?: boolean;
    timeZone?: string | null;
    /** explicit confirmation for amounts >= ₹10 lakh (captured at template/import creation for scheduled posters). */
    confirmLargeAmount?: boolean;
    /** P2-6: explicit confirmation to post even though a cash/wallet account goes negative. */
    confirmOverdraft?: boolean;
}

export interface UpdateTransactionInput {
    userId: string;
    id: number;
    description?: string;
    date?: Date | string;
    lines?: LedgerLine[];
    tags?: string[];
    status?: TransactionStatusValue;
    actor?: string;
    client?: Prisma.TransactionClient;
    skipOwnershipCheck?: boolean;
    timeZone?: string | null;
    confirmLargeAmount?: boolean;
    confirmOverdraft?: boolean;
    /** explicit opt-in to edit a reconciled transaction (un-reconciles changed lines). */
    allowReconciledEdit?: boolean;
}

type Db = Prisma.TransactionClient;

const sumLines = (lines: LedgerLine[]): bigint => lines.reduce((total, line) => total + line.amount, BigInt(0));

export function assertBalanced(lines: LedgerLine[]): void {
    if (lines.length === 0) {
        throw new LedgerError(400, 'EMPTY_TRANSACTION', 'A transaction needs at least one split');
    }
    if (lines.length > MAX_LEDGER_LINES) {
        throw new LedgerError(400, 'TOO_MANY_LINES', `A transaction may have at most ${MAX_LEDGER_LINES} lines`);
    }
    if (lines.every((l) => l.amount === 0n)) {
        throw new LedgerError(400, 'ALL_ZERO_TRANSACTION', 'A transaction cannot have all-zero amounts');
    }
    if (sumLines(lines) !== BigInt(0)) {
        throw new LedgerError(400, 'UNBALANCED_TRANSACTION', 'Transaction splits must sum to zero');
    }
}

/** P2-6: accounts whose post-entry balance would go negative (liquid ASSET subtypes only). */
export async function overdraftWarnings(
    client: Db | typeof prisma,
    userId: string,
    lines: LedgerLine[],
    opts: { excludeTransactionId?: number } = {},
): Promise<{ accountId: number; accountName: string; balanceAfterPaise: string }[]> {
    const liquid = new Set(['bank', 'cash', 'wallet', 'savings', 'current', 'checking', 'savings account', 'current account']);
    const ids = [...new Set(lines.map((l) => l.accountId))];
    const accounts = await client.account.findMany({ where: { id: { in: ids }, userId }, select: { id: true, name: true, type: true, subType: true } });
    const warnings: { accountId: number; accountName: string; balanceAfterPaise: string }[] = [];
    for (const acc of accounts) {
        if (acc.type !== 'ASSET') continue;
        const sub = (acc.subType ?? '').trim().toLowerCase();
        // Cash/wallet/bank accounts warn; investments/receivables/possessions do not.
        if (sub && !liquid.has(sub) && !/bank|cash|wallet/.test(sub)) continue;
        const delta = lines.filter((l) => l.accountId === acc.id).reduce((s, l) => s + l.amount, 0n);
        if (delta >= 0n) continue;
        const agg = await client.transactionSplit.aggregate({
            where: { accountId: acc.id, transaction: { status: 'COMPLETED', deletedAt: null, ...(opts.excludeTransactionId ? { id: { not: opts.excludeTransactionId } } : {}) } },
            _sum: { amount: true },
        });
        const after = BigInt(agg._sum.amount ?? 0n) + delta;
        if (after < 0n) warnings.push({ accountId: acc.id, accountName: acc.name, balanceAfterPaise: after.toString() });
    }
    return warnings;
}

export async function assertOverdraftConfirmed(
    client: Db | typeof prisma,
    userId: string,
    lines: LedgerLine[],
    confirmOverdraft?: boolean,
    opts: { excludeTransactionId?: number; status?: string } = {},
): Promise<{ accountId: number; accountName: string; balanceAfterPaise: string }[]> {
    if (opts.status === 'DRAFT' || opts.status === 'VOIDED') return [];
    // A confirmed posting discards the warnings anyway - skip the balance
    // aggregates entirely (they are the quadratic term in bulk imports).
    if (confirmOverdraft === true) return [];
    const warnings = await overdraftWarnings(client, userId, lines, opts);
    if (warnings.length > 0) {
        throw new LedgerError(409, 'OVERDRAFT_CONFIRMATION_REQUIRED',
            'This entry would take a cash/bank account below zero. Confirm to post anyway.',
            { warnings, confirmField: 'confirmOverdraft' });
    }
    return warnings;
}

export async function assertOwnedAccounts(userId: string, accountIds: number[], client: Db | typeof prisma = prisma): Promise<void> {
    const unique = [...new Set(accountIds)];
    const owned = await client.account.count({ where: { id: { in: unique }, userId, deletedAt: null } });
    if (owned !== unique.length) {
        throw new LedgerError(403, 'ACCOUNT_FORBIDDEN', 'Access denied. You do not own one or more accounts involved in this transaction.');
    }
}

export async function resolveUserTimeZone(
    client: Db,
    userId: string,
    explicit?: string | null,
): Promise<string> {
    if (explicit?.trim()) return normalizeTimeZone(explicit);
    const clientWithUser = client as unknown as {
        user?: { findUnique?: (args: { where: { id: string }; select: { timezone: boolean } }) => Promise<{ timezone?: string | null } | null> };
    };
    if (typeof clientWithUser.user?.findUnique === 'function') {
        const user = await clientWithUser.user.findUnique({ where: { id: userId }, select: { timezone: true } });
        if (user?.timezone) return normalizeTimeZone(user.timezone);
    }
    return DEFAULT_USER_TIMEZONE;
}

export const resolvePostDate = (value: Date | string | null | undefined, timeZone: string): Date => {
    const resolved = resolveUserTransactionDate(value, timeZone);
    if (Number.isNaN(resolved.getTime())) {
        throw new LedgerError(400, 'INVALID_DATE', 'Expected a valid ISO date or datetime');
    }
    return resolved;
};

const toUnits = (value: LedgerLine['units']) => (value === undefined || value === null || value === '' ? null : value);

const lineData = (transactionId: number, line: LedgerLine) => ({
    transactionId,
    accountId: line.accountId,
    amount: line.amount,
    units: toUnits(line.units),
});

type SnapshotSource = {
    description: string;
    date: Date;
    status: string;
    source: string;
    sourceId: string | null;
    tags?: string[];
    voidReason?: string | null;
    splits: { accountId: number; amount: bigint; units: unknown }[];
};

const normalizeSplits = (splits: SnapshotSource['splits']) =>
    splits
        .map((split) => ({
            accountId: split.accountId,
            amount: split.amount.toString(),
            units: split.units === null || split.units === undefined ? null : String(split.units),
        }))
        .sort((a, b) => a.accountId - b.accountId || a.amount.localeCompare(b.amount) || (a.units ?? '').localeCompare(b.units ?? ''));

const snapshotFields = (transaction: SnapshotSource) => ({
    description: transaction.description,
    date: transaction.date.toISOString().slice(0, 10),
    status: transaction.status,
    tags: [...(transaction.tags ?? [])],
    voidReason: transaction.voidReason ?? null,
    splits: normalizeSplits(transaction.splits),
});

/**
 * Returns only the fields that actually changed between two transaction states so
 * TransactionHistory never duplicates untouched splits, dates, or descriptions.
 */
export function diffTransactionSnapshots(
    previous: SnapshotSource,
    next: SnapshotSource
): { before: Record<string, unknown>; after: Record<string, unknown>; hasChanges: boolean } {
    const prevFields = snapshotFields(previous);
    const nextFields = snapshotFields(next);
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};

    const keys: (keyof typeof prevFields)[] = ['description', 'date', 'status', 'tags', 'voidReason', 'splits'];
    for (const key of keys) {
        if (JSON.stringify(prevFields[key]) !== JSON.stringify(nextFields[key])) {
            before[key] = prevFields[key];
            after[key] = nextFields[key];
        }
    }

    return { before, after, hasChanges: Object.keys(after).length > 0 };
}

async function recordHistory(
    client: Db,
    entry: {
        transactionId: number;
        userId: string;
        action: 'CREATE' | 'UPDATE' | 'VOID' | 'RESTORE';
        before?: Prisma.InputJsonValue | null;
        after?: Prisma.InputJsonValue | null;
        actor?: string;
    }
): Promise<void> {
    await client.transactionHistory.create({
        data: {
            transactionId: entry.transactionId,
            userId: entry.userId,
            action: entry.action,
            before: entry.before ?? Prisma.JsonNull,
            after: entry.after ?? Prisma.JsonNull,
            actor: entry.actor ?? 'USER',
        },
    });
}

const withSplits = { splits: true } satisfies Prisma.TransactionInclude;

const isUniqueViolation = (error: unknown): boolean =>
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

export function emitTransactionPosted(
    created: { id: number; userId: string; status: string },
    actor?: string
): void {
    emitLedgerEvent({
        type: created.status === 'VOIDED' ? 'transaction.voided' : 'transaction.created',
        userId: created.userId,
        transactionId: created.id,
        actor,
    });
    if (created.status === 'COMPLETED') {
        emitLedgerEvent({
            type: 'transaction.completed',
            userId: created.userId,
            transactionId: created.id,
            actor,
        });
    }
}

export async function postTransaction(input: PostTransactionInput) {
    assertBalanced(input.lines);
    if (input.source !== 'OPENING') {
        assertLargeAmountConfirmed(input.lines, input.confirmLargeAmount);
    }
    if (!input.skipOwnershipCheck) {
        await assertOwnedAccounts(input.userId, input.lines.map((line) => line.accountId), input.client ?? prisma);
    }

    const run = async (client: Db) => {
        await assertOverdraftConfirmed(client, input.userId, input.lines, input.confirmOverdraft, { status: input.status ?? 'COMPLETED' });
        const userTimeZone = await resolveUserTimeZone(client, input.userId, input.timeZone);
        const created = await client.transaction.create({
            data: {
                userId: input.userId,
                description: input.description,
                date: resolvePostDate(input.date, userTimeZone),
                status: input.status ?? 'COMPLETED',
                source: input.source ?? 'MANUAL',
                sourceId: input.sourceId ?? null,
                idempotencyKey: input.idempotencyKey ?? null,
                tags: input.tags ?? [],
                splits: {
                    create: input.lines.map((line) => ({
                        accountId: line.accountId,
                        amount: line.amount,
                        units: toUnits(line.units),
                    })),
                },
            },
            include: withSplits,
        });
        await recordHistory(client, {
            transactionId: created.id,
            userId: input.userId,
            action: 'CREATE',
            // Initial state lives on the Transaction row itself; only subsequent edits store diffs.
            actor: input.actor,
        });
        return created;
    };

    if (input.client) {
        return run(input.client);
    }

    let created;
    try {
        created = await prisma.$transaction(run);
    } catch (error) {
        if (isUniqueViolation(error) && input.idempotencyKey) {
            // Keys are scoped per user (unique index userId+idempotencyKey): never
            // resolve another user's transaction on a collision.
            const existing = await prisma.transaction.findFirst({
                where: { userId: input.userId, idempotencyKey: input.idempotencyKey },
                include: withSplits,
            });
            if (existing) return existing;
        }
        throw error;
    }

    emitTransactionPosted(created, input.actor);
    return created;
}

export async function updateTransaction(input: UpdateTransactionInput) {
    if (input.lines) { assertBalanced(input.lines); assertLargeAmountConfirmed(input.lines, input.confirmLargeAmount); }
    if (input.lines) {
        await assertOwnedAccounts(input.userId, input.lines.map((line) => line.accountId), input.client ?? prisma);
    }

    const run = async (client: Db) => {
        if (typeof (client as { $queryRaw?: unknown }).$queryRaw === 'function') {
            await client.$queryRaw`SELECT id FROM "Transaction" WHERE id = ${input.id} AND "userId" = ${input.userId} FOR UPDATE`;
        }
        const existing = await client.transaction.findFirst({
            where: { id: input.id, userId: input.userId },
            include: withSplits,
        });
        if (!existing) {
            throw new LedgerError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
        }
        if (existing.status === 'VOIDED') {
            throw new LedgerError(409, 'TRANSACTION_VOIDED', 'A voided transaction cannot be edited. Restore it first.');
        }
        // reconciled lines are proof against a bank statement - block edits
        // that would change amount/account unless explicitly un-reconciling.
        const reconciledLines = existing.splits.filter((s) => s.reconciledAt != null || s.statementRunId != null);
        const statusChange = input.status !== undefined && input.status !== existing.status;
        if (reconciledLines.length > 0 && (input.lines !== undefined || statusChange) && !input.allowReconciledEdit) {
            const unchanged = input.lines !== undefined && !statusChange &&
                input.lines.length === existing.splits.length &&
                input.lines.every((l) => existing.splits.some((s) => s.accountId === l.accountId && s.amount === l.amount));
            if (!unchanged) {
                throw new LedgerError(409, 'RECONCILED_TRANSACTION_LOCKED',
                    'This transaction is reconciled. Un-reconcile it first, or resend with allowReconciledEdit to clear its reconciliation marks.',
                    { reconciledSplitIds: reconciledLines.map((s) => s.id) });
            }
        }
        if (input.lines && (input.status ?? existing.status) === 'COMPLETED') {
            await assertOverdraftConfirmed(client, input.userId, input.lines, input.confirmOverdraft, { excludeTransactionId: existing.id });
        }

        let date: Date | undefined;
        if (input.date !== undefined) {
            const userTimeZone = await resolveUserTimeZone(client, input.userId, input.timeZone);
            const resolved = resolvePostDate(input.date, userTimeZone);
            const calendarOnly = extractCalendarDateOnly(input.date);
            // Preserve the original time-of-day if editing without changing the calendar day.
            date =
                calendarOnly && resolved.toISOString().slice(0, 10) === existing.date.toISOString().slice(0, 10)
                    ? existing.date
                    : resolved;
        }
        await client.transaction.update({
            where: { id: existing.id },
            data: {
                description: input.description ?? undefined,
                date,
                status: input.status ?? undefined,
                tags: input.tags ?? undefined,
            },
        });

        if (input.lines) {
            const dateUnchanged = date === undefined || date.getTime() === existing.date.getTime();
            const preserved = new Map<string, { reconciledAt: Date | null; statementRunId: string | null }>();
            if (dateUnchanged) {
                for (const s of existing.splits) {
                    if (s.reconciledAt != null || s.statementRunId != null) {
                        preserved.set(`${s.accountId}:${s.amount.toString()}`, { reconciledAt: s.reconciledAt, statementRunId: s.statementRunId });
                    }
                }
            }
            await client.transactionSplit.deleteMany({ where: { transactionId: existing.id } });
            await client.transactionSplit.createMany({
                data: input.lines.map((line) => {
                    const key = `${line.accountId}:${line.amount.toString()}`;
                    const keep = preserved.get(key);
                    if (keep) preserved.delete(key);
                    return { ...lineData(existing.id, line), ...(keep ?? {}) };
                }),
            });
        }

        const updated = await client.transaction.findUniqueOrThrow({
            where: { id: existing.id },
            include: withSplits,
        });

        const diff = diffTransactionSnapshots(existing, updated);
        if (diff.hasChanges) {
            await recordHistory(client, {
                transactionId: updated.id,
                userId: input.userId,
                action: 'UPDATE',
                before: diff.before as Prisma.InputJsonValue,
                after: diff.after as Prisma.InputJsonValue,
                actor: input.actor,
            });
        }

        return updated;
    };

    if (input.client) {
        return run(input.client);
    }

    const updated = await prisma.$transaction(run);
    emitLedgerEvent({ type: 'transaction.updated', userId: input.userId, transactionId: updated.id, actor: input.actor ?? 'USER' });
    return updated;
}

export async function approveTransaction(id: number, userId: string, actor = 'USER', confirmLargeAmount?: boolean) {
    const result = await prisma.$transaction(async (client) => {
        if (typeof (client as { $queryRaw?: unknown }).$queryRaw === 'function') {
            await client.$queryRaw`SELECT id FROM "Transaction" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
        }
        const existing = await client.transaction.findFirst({
            where: { id, userId },
            include: withSplits,
        });
        if (!existing) {
            throw new LedgerError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
        }
        if (existing.status === 'VOIDED') {
            throw new LedgerError(409, 'TRANSACTION_VOIDED', 'A voided transaction cannot be approved. Restore it first.');
        }
        if (existing.status === 'COMPLETED') {
            return { transaction: existing, changed: false };
        }
        assertLargeAmountConfirmed(existing.splits.map((s) => ({ accountId: s.accountId, amount: s.amount })), confirmLargeAmount);

        const claim = await client.transaction.updateMany({
            where: { id: existing.id, userId, status: 'DRAFT' },
            data: { status: 'COMPLETED' },
        });
        if (claim.count !== 1) throw new LedgerError(409, 'TRANSACTION_STATE_CHANGED', 'Transaction state changed concurrently; reload and retry.');
        const approved = await client.transaction.findUniqueOrThrow({ where: { id: existing.id }, include: withSplits });
        const diff = diffTransactionSnapshots(existing, approved);
        if (diff.hasChanges) {
            await recordHistory(client, {
                transactionId: approved.id,
                userId,
                action: 'UPDATE',
                before: diff.before as Prisma.InputJsonValue,
                after: diff.after as Prisma.InputJsonValue,
                actor,
            });
        }
        return { transaction: approved, changed: true };
    });

    if (result.changed) {
        emitLedgerEvent({ type: 'transaction.completed', userId, transactionId: result.transaction.id, actor });
    }
    return result.transaction;
}

export async function voidTransaction(id: number, userId: string, reason: string | null, actor = 'USER', opts: { allowReconciledVoid?: boolean } = {}) {
    const result = await prisma.$transaction(async (client) => {
        if (typeof (client as { $queryRaw?: unknown }).$queryRaw === 'function') {
            await client.$queryRaw`SELECT id FROM "Transaction" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
        }
        const existing = await client.transaction.findFirst({
            where: { id, userId },
            include: withSplits,
        });
        if (!existing) {
            throw new LedgerError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
        }
        if (existing.status === 'VOIDED') {
            return { transaction: existing, changed: false };
        }
        if (!opts.allowReconciledVoid && existing.splits.some((s) => s.reconciledAt != null || s.statementRunId != null)) {
            throw new LedgerError(409, 'RECONCILED_TRANSACTION_LOCKED', 'This transaction is reconciled. Un-reconcile it before voiding.');
        }

        // snapshot split links so restore can re-link them exactly.
        let voidedSplitLinks: unknown = null;
        if (existing.source === 'SPLIT') {
            const [shares, expenses, settlements, counterSettlements, adjEntries] = await Promise.all([
                client.splitShare.findMany({ where: { transactionId: existing.id }, select: { id: true } }),
                client.splitExpense.findMany({ where: { transactionId: existing.id }, select: { id: true } }),
                client.splitSettlement.findMany({ where: { transactionId: existing.id }, select: { id: true, accountId: true } }),
                client.splitSettlement.findMany({ where: { counterTransactionId: existing.id }, select: { id: true, counterAccountId: true } }),
                client.splitAdjustmentEntry.findMany({ where: { transactionId: existing.id }, select: { id: true } }),
            ]);
            voidedSplitLinks = {
                shares: shares.map((s) => s.id),
                expenses: expenses.map((s) => s.id),
                settlements: settlements.map((s) => ({ id: s.id, accountId: s.accountId })),
                counterSettlements: counterSettlements.map((s) => ({ id: s.id, counterAccountId: s.counterAccountId })),
                adjustmentEntries: adjEntries.map((s) => s.id),
            };
        }

        const claim = await client.transaction.updateMany({
            where: { id: existing.id, userId, status: { not: 'VOIDED' } },
            data: { status: 'VOIDED', deletedAt: new Date(), voidReason: reason, preVoidStatus: existing.status, voidedSplitLinks: voidedSplitLinks as Prisma.InputJsonValue },
        });
        if (claim.count !== 1) throw new LedgerError(409, 'TRANSACTION_STATE_CHANGED', 'Transaction state changed concurrently; reload and retry.');
        const voided = await client.transaction.findUniqueOrThrow({ where: { id: existing.id }, include: withSplits });
        const diff = diffTransactionSnapshots(existing, voided);
        await recordHistory(client, {
            transactionId: voided.id,
            userId,
            action: 'VOID',
            before: diff.before as Prisma.InputJsonValue,
            after: diff.after as Prisma.InputJsonValue,
            actor,
        });

        // If a posted shared-split transaction is deleted/voided in the ledger, unlink its
        // group references so the group shows it unposted again instead of permanently wedged.
        if (existing.source === 'SPLIT') {
            await Promise.all([
                client.splitShare.updateMany({ where: { transactionId: existing.id }, data: { transactionId: null } }),
                client.splitExpense.updateMany({ where: { transactionId: existing.id }, data: { transactionId: null } }),
                client.splitSettlement.updateMany({
                    where: { transactionId: existing.id },
                    data: { transactionId: null, accountId: null },
                }),
                client.splitSettlement.updateMany({
                    where: { counterTransactionId: existing.id },
                    data: { counterTransactionId: null, counterAccountId: null },
                }),
                client.splitAdjustmentEntry.updateMany({ where: { transactionId: existing.id }, data: { transactionId: null } }),
            ]);
        }

        return { transaction: voided, changed: true };
    });

    if (result.changed) {
        emitLedgerEvent({ type: 'transaction.voided', userId, transactionId: result.transaction.id, actor });
    }
    return result.transaction;
}

export async function restoreTransaction(id: number, userId: string, actor = 'USER') {
    const result = await prisma.$transaction(async (client) => {
        if (typeof (client as { $queryRaw?: unknown }).$queryRaw === 'function') {
            await client.$queryRaw`SELECT id FROM "Transaction" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
        }
        const existing = await client.transaction.findFirst({
            where: { id, userId },
            include: withSplits,
        });
        if (!existing) {
            throw new LedgerError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
        }
        if (existing.status !== 'VOIDED') {
            throw new LedgerError(409, 'TRANSACTION_NOT_VOIDED', 'Only voided transactions can be restored');
        }

        // restore to the pre-void status (a voided DRAFT comes back as a DRAFT).
        const targetStatus = existing.preVoidStatus === 'DRAFT' ? 'DRAFT' : 'COMPLETED';

        // re-link split references snapshotted at void time; if a share was
        // re-posted meanwhile, refuse rather than double-post.
        type Links = { shares?: string[]; expenses?: string[]; settlements?: { id: string; accountId: number | null }[]; counterSettlements?: { id: string; counterAccountId: number | null }[]; adjustmentEntries?: string[] };
        const links = (existing.voidedSplitLinks ?? null) as Links | null;
        if (links) {
            const checks: Promise<boolean>[] = [];
            for (const shareId of links.shares ?? []) checks.push(client.splitShare.findUnique({ where: { id: shareId }, select: { transactionId: true } }).then((r) => !r || r.transactionId === null || r.transactionId === existing.id));
            for (const expId of links.expenses ?? []) checks.push(client.splitExpense.findUnique({ where: { id: expId }, select: { transactionId: true } }).then((r) => !r || r.transactionId === null || r.transactionId === existing.id));
            for (const s of links.settlements ?? []) checks.push(client.splitSettlement.findUnique({ where: { id: s.id }, select: { transactionId: true } }).then((r) => !r || r.transactionId === null || r.transactionId === existing.id));
            for (const s of links.counterSettlements ?? []) checks.push(client.splitSettlement.findUnique({ where: { id: s.id }, select: { counterTransactionId: true } }).then((r) => !r || r.counterTransactionId === null || r.counterTransactionId === existing.id));
            const ok = await Promise.all(checks);
            if (ok.some((v) => !v)) {
                throw new LedgerError(409, 'SPLIT_ALREADY_REPOSTED', 'A split share from this transaction was already re-posted; restoring would duplicate it.');
            }
        }

        const claim = await client.transaction.updateMany({
            where: { id: existing.id, userId, status: 'VOIDED' },
            data: { status: targetStatus, deletedAt: null, voidReason: null, preVoidStatus: null, voidedSplitLinks: Prisma.JsonNull },
        });
        if (claim.count !== 1) throw new LedgerError(409, 'TRANSACTION_STATE_CHANGED', 'Transaction state changed concurrently; reload and retry.');
        const restored = await client.transaction.findUniqueOrThrow({ where: { id: existing.id }, include: withSplits });

        if (links) {
            await Promise.all([
                ...(links.shares ?? []).map((shareId) => client.splitShare.updateMany({ where: { id: shareId, transactionId: null }, data: { transactionId: existing.id } })),
                ...(links.expenses ?? []).map((expId) => client.splitExpense.updateMany({ where: { id: expId, transactionId: null }, data: { transactionId: existing.id } })),
                ...(links.settlements ?? []).map((s) => client.splitSettlement.updateMany({ where: { id: s.id, transactionId: null }, data: { transactionId: existing.id, accountId: s.accountId } })),
                ...(links.counterSettlements ?? []).map((s) => client.splitSettlement.updateMany({ where: { id: s.id, counterTransactionId: null }, data: { counterTransactionId: existing.id, counterAccountId: s.counterAccountId } })),
                ...(links.adjustmentEntries ?? []).map((entryId) => client.splitAdjustmentEntry.updateMany({ where: { id: entryId, transactionId: null }, data: { transactionId: existing.id } })),
            ]);
        }
        const diff = diffTransactionSnapshots(existing, restored);
        await recordHistory(client, {
            transactionId: restored.id,
            userId,
            action: 'RESTORE',
            before: diff.before as Prisma.InputJsonValue,
            after: diff.after as Prisma.InputJsonValue,
            actor,
        });
        return restored;
    });

    emitLedgerEvent({ type: 'transaction.restored', userId, transactionId: result.id, actor });
    return result;
}

/**
 * Largest-remainder allocation: distributes `total` across `weights` so the parts
 * sum exactly to `total` and no fractional paise are lost. Used by percentage
 * split lines (bill splitting, automation) so rounding never unbalances a post.
 */
export function allocateByWeights(total: bigint, weights: number[]): bigint[] {
    // Pure-BigInt largest-remainder: weights are scaled to integers at
    // 1e6 precision so no float ever touches the money total.
    const scaled = weights.map((w) => {
        if (!Number.isFinite(w) || w < 0) throw new LedgerError(400, 'INVALID_WEIGHTS', 'Split weights must be non-negative numbers');
        return BigInt(Math.round(w * 1_000_000));
    });
    const weightSum = scaled.reduce((s, w) => s + w, 0n);
    if (weightSum <= 0n) {
        throw new LedgerError(400, 'INVALID_WEIGHTS', 'Split weights must add up to a positive number');
    }
    const negative = total < 0n;
    const absTotal = negative ? -total : total;
    const parts = scaled.map((w) => {
        const num = absTotal * w;
        return { floor: num / weightSum, rem: num % weightSum };
    });
    let remainder = absTotal - parts.reduce((s, p) => s + p.floor, 0n);
    const order = parts.map((p, i) => ({ i, rem: p.rem })).sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.i - b.i));
    const result = parts.map((p) => p.floor);
    let cursor = 0;
    while (remainder > 0n && order.length > 0) {
        result[order[cursor % order.length].i] += 1n;
        remainder -= 1n;
        cursor += 1;
    }
    return negative ? result.map((v) => -v) : result;
}
