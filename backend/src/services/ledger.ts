import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { emitLedgerEvent } from '../lib/events';
import { DEFAULT_USER_TIMEZONE, extractCalendarDateOnly, normalizeTimeZone, resolveUserTransactionDate } from '../lib/dates';

export class LedgerError extends Error {
    statusCode: number;
    code: string;

    constructor(statusCode: number, code: string, message: string) {
        super(message);
        this.name = 'LedgerError';
        this.statusCode = statusCode;
        this.code = code;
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
}

type Db = Prisma.TransactionClient;

const sumLines = (lines: LedgerLine[]): bigint => lines.reduce((total, line) => total + line.amount, BigInt(0));

export function assertBalanced(lines: LedgerLine[]): void {
    if (lines.length === 0) {
        throw new LedgerError(400, 'EMPTY_TRANSACTION', 'A transaction needs at least one split');
    }
    if (sumLines(lines) !== BigInt(0)) {
        throw new LedgerError(400, 'UNBALANCED_TRANSACTION', 'Transaction splits must sum to zero');
    }
}

export async function assertOwnedAccounts(userId: string, accountIds: number[], client: Db | typeof prisma = prisma): Promise<void> {
    const unique = [...new Set(accountIds)];
    const owned = await client.account.count({ where: { id: { in: unique }, userId } });
    if (owned !== unique.length) {
        throw new LedgerError(403, 'ACCOUNT_FORBIDDEN', 'Access denied. You do not own one or more accounts involved in this transaction.');
    }
}

async function resolveUserTimeZone(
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

const resolvePostDate = (value: Date | string | null | undefined, timeZone: string): Date => {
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
    if (!input.skipOwnershipCheck) {
        await assertOwnedAccounts(input.userId, input.lines.map((line) => line.accountId), input.client ?? prisma);
    }

    const run = async (client: Db) => {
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
    if (input.lines) assertBalanced(input.lines);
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
            await client.transactionSplit.deleteMany({ where: { transactionId: existing.id } });
            await client.transactionSplit.createMany({
                data: input.lines.map((line) => lineData(existing.id, line)),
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
    emitLedgerEvent({ type: 'transaction.updated', userId: input.userId, transactionId: updated.id });
    return updated;
}

export async function approveTransaction(id: number, userId: string, actor = 'USER') {
    const result = await prisma.$transaction(async (client) => {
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

        const approved = await client.transaction.update({
            where: { id: existing.id },
            data: { status: 'COMPLETED' },
            include: withSplits,
        });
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
        emitLedgerEvent({ type: 'transaction.completed', userId, transactionId: result.transaction.id });
    }
    return result.transaction;
}

export async function voidTransaction(id: number, userId: string, reason: string | null, actor = 'USER') {
    const result = await prisma.$transaction(async (client) => {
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

        const voided = await client.transaction.update({
            where: { id: existing.id },
            data: { status: 'VOIDED', deletedAt: new Date(), voidReason: reason },
            include: withSplits,
        });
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
            ]);
        }

        return { transaction: voided, changed: true };
    });

    if (result.changed) {
        emitLedgerEvent({ type: 'transaction.voided', userId, transactionId: result.transaction.id });
    }
    return result.transaction;
}

export async function restoreTransaction(id: number, userId: string, actor = 'USER') {
    const result = await prisma.$transaction(async (client) => {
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

        const restored = await client.transaction.update({
            where: { id: existing.id },
            data: { status: 'COMPLETED', deletedAt: null, voidReason: null },
            include: withSplits,
        });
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

    emitLedgerEvent({ type: 'transaction.restored', userId, transactionId: result.id });
    return result;
}

/**
 * Largest-remainder allocation: distributes `total` across `weights` so the parts
 * sum exactly to `total` and no fractional paise are lost. Used by percentage
 * split lines (bill splitting, automation) so rounding never unbalances a post.
 */
export function allocateByWeights(total: bigint, weights: number[]): bigint[] {
    const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
    if (weightSum <= 0) {
        throw new LedgerError(400, 'INVALID_WEIGHTS', 'Split weights must add up to a positive number');
    }

    const raw = weights.map((weight) => (Number(total) * weight) / weightSum);
    const floored = raw.map((value) => BigInt(Math.trunc(value)));
    let remainder = total - floored.reduce((sum, value) => sum + value, BigInt(0));

    const order = raw
        .map((value, index) => ({ index, fraction: value - Math.trunc(value) }))
        .sort((a, b) => b.fraction - a.fraction);

    const result = [...floored];
    const step = remainder >= BigInt(0) ? BigInt(1) : BigInt(-1);
    let cursor = 0;
    while (remainder !== BigInt(0) && order.length > 0) {
        const target = order[cursor % order.length].index;
        result[target] += step;
        remainder -= step;
        cursor += 1;
    }
    return result;
}
