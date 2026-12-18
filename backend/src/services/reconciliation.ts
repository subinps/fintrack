import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { formatPaise, rupeesToPaise } from '../lib/money';
import { LedgerError } from './ledger';

/** Phase 5: bank reconciliation. Cleared lines are marked per split. */

const assertOwned = async (userId: string, accountId: number) => {
    const account = await prisma.account.findFirst({
        where: { id: accountId, userId, deletedAt: null },
        select: { id: true, name: true, type: true, symbol: true, units: true },
    });
    if (!account) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'Account not found.');
    return account;
};

export interface ReconLine {
    splitId: number;
    transactionId: number;
    date: string;
    description: string;
    amount: string;
    status: string;
    source: string;
    tags: string[];
    reconciledAt: string | null;
    statementRunId: string | null;
}

export interface ReconPage {
    lines: ReconLine[];
    nextCursor: number | null;
}

export async function listLinesPage(
    userId: string,
    accountId: number,
    options: { from?: string; to?: string; status?: 'all' | 'cleared' | 'uncleared'; limit?: number; cursor?: number }
): Promise<ReconPage> {
    await assertOwned(userId, accountId);
    const status = options.status ?? 'all';
    const limit = Math.min(Math.max(options.limit ?? 400, 1), 1000);
    const where: Prisma.TransactionSplitWhereInput = {
        accountId,
        transaction: {
            userId,
            status: 'COMPLETED', deletedAt: null,
            ...(options.from || options.to
                ? {
                      date: {
                          ...(options.from ? { gte: new Date(`${options.from}T00:00:00Z`) } : {}),
                          ...(options.to ? { lte: new Date(`${options.to}T23:59:59Z`) } : {}),
                      },
                  }
                : {}),
        },
        ...(status === 'cleared' ? { reconciledAt: { not: null } } : {}),
        ...(status === 'uncleared' ? { reconciledAt: null } : {}),
    };

    if (options.cursor) {
        const cursorSplit = await prisma.transactionSplit.findFirst({
            where: { id: options.cursor, accountId, transaction: { userId } },
            include: { transaction: { select: { date: true } } },
        });
        if (cursorSplit) {
            const cursorDate = cursorSplit.transaction.date;
            where.OR = [
                { transaction: { date: { lt: cursorDate } } },
                { transaction: { date: cursorDate }, id: { lt: cursorSplit.id } },
            ];
        }
    }

    const splits = await prisma.transactionSplit.findMany({
        where,
        include: { transaction: { select: { id: true, date: true, description: true, status: true, source: true, tags: true } } },
        orderBy: [{ transaction: { date: 'desc' } }, { id: 'desc' }],
        take: limit,
    });

    const lines = splits.map((split: { id: number; amount: bigint; reconciledAt: Date | null; statementRunId: string | null; transaction: { id: number; date: Date; description: string; status: string; source: string; tags: string[] } }) => ({
        splitId: split.id,
        transactionId: split.transaction.id,
        date: split.transaction.date.toISOString().slice(0, 10),
        description: split.transaction.description,
        amount: formatPaise(split.amount),
        status: split.transaction.status,
        source: split.transaction.source,
        tags: split.transaction.tags,
        reconciledAt: split.reconciledAt ? split.reconciledAt.toISOString() : null,
        statementRunId: split.statementRunId,
    }));
    return { lines, nextCursor: splits.length === limit ? splits[splits.length - 1].id : null };
}

export async function listLines(
    userId: string,
    accountId: number,
    options: { from?: string; to?: string; status?: 'all' | 'cleared' | 'uncleared'; limit?: number }
): Promise<ReconLine[]> {
    return (await listLinesPage(userId, accountId, options)).lines;
}

export interface ReconSummary {
    accountId: number;
    accountName: string;
    ledgerBalance: string;
    clearedBalance: string;
    unclearedBalance: string;
    unclearedCount: number;
    clearedCount: number;
    lastReconciledAt: string | null;
}

export async function summarise(userId: string, accountId: number): Promise<ReconSummary> {
    const account = await assertOwned(userId, accountId);
    // BE-B5: totals, counts and the last cleared date are computed in SQL instead of loading
    // every split of the account and summing them in JS.
    const base = { accountId, transaction: { userId, status: 'COMPLETED' as const, deletedAt: null } };
    const clearedWhere = { ...base, reconciledAt: { not: null } };
    const [ledgerAgg, clearedAgg, totalCount, clearedCount, lastCleared] = await Promise.all([
        prisma.transactionSplit.aggregate({ where: base, _sum: { amount: true } }),
        prisma.transactionSplit.aggregate({ where: clearedWhere, _sum: { amount: true } }),
        prisma.transactionSplit.count({ where: base }),
        prisma.transactionSplit.count({ where: clearedWhere }),
        prisma.transactionSplit.findFirst({
            where: clearedWhere,
            orderBy: { reconciledAt: 'desc' },
            select: { reconciledAt: true },
        }),
    ]);
    const ledger = ledgerAgg._sum.amount ?? 0n;
    const cleared = clearedAgg._sum.amount ?? 0n;
    const last = lastCleared?.reconciledAt ?? null;
    return {
        accountId,
        accountName: account.name,
        ledgerBalance: formatPaise(ledger),
        clearedBalance: formatPaise(cleared),
        unclearedBalance: formatPaise(ledger - cleared),
        unclearedCount: totalCount - clearedCount,
        clearedCount,
        lastReconciledAt: last ? last.toISOString() : null,
    };
}

export interface CompleteResult {
    reconciled: number;
    /** Requested splits that were already reconciled and left untouched (M16). */
    alreadyReconciled: number;
    runId: string;
    summary: ReconSummary;
    difference: string | null;
    balanced: boolean | null;
}

export const MAX_RECONCILE_SPLIT_IDS = 1000;

export function validateSplitIds(splitIds: unknown): number[] {
    if (!Array.isArray(splitIds) || splitIds.length === 0) {
        throw new LedgerError(400, 'NO_LINES', 'Select at least one line to reconcile.');
    }
    if (splitIds.length > MAX_RECONCILE_SPLIT_IDS) {
        throw new LedgerError(400, 'TOO_MANY_LINES', `Reconcile at most ${MAX_RECONCILE_SPLIT_IDS} lines at a time.`);
    }
    const ids = splitIds.map((value) => {
        const id = typeof value === 'number' ? value : Number(value);
        if (!Number.isInteger(id) || id <= 0) {
            throw new LedgerError(400, 'BAD_SPLIT_ID', 'Split ids must be positive integers.');
        }
        return id;
    });
    return [...new Set(ids)];
}

export async function completeReconciliation(
    userId: string,
    accountId: number,
    splitIds: number[],
    statementBalance?: string,
    options?: { allowReReconcile?: boolean }
): Promise<CompleteResult> {
    await assertOwned(userId, accountId);
    const ids = validateSplitIds(splitIds);
    // M16: only COMPLETED, non-deleted splits can clear; an existing
    // statementRunId is never overwritten without explicit re-reconcile.
    const eligible = await prisma.transactionSplit.findMany({
        where: { id: { in: ids }, accountId, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
        select: { id: true, reconciledAt: true },
    });
    const alreadyReconciled = eligible.filter((split: { reconciledAt: Date | null }) => split.reconciledAt).length;
    const runId = randomUUID();
    const updated = await prisma.transactionSplit.updateMany({
        where: {
            id: { in: ids },
            accountId,
            transaction: { userId, status: 'COMPLETED', deletedAt: null },
            ...(options?.allowReReconcile ? {} : { reconciledAt: null }),
        },
        data: { reconciledAt: new Date(), statementRunId: runId },
    });
    const summary = await summarise(userId, accountId);
    let difference: string | null = null;
    let balanced: boolean | null = null;
    if (statementBalance !== undefined && statementBalance !== null && statementBalance !== '') {
        const statementPaise = rupeesToPaise(statementBalance);
        const clearedPaise = rupeesToPaise(summary.clearedBalance);
        difference = formatPaise(clearedPaise - statementPaise);
        balanced = clearedPaise === statementPaise;
    }
    return { reconciled: updated.count, alreadyReconciled, runId, summary, difference, balanced };
}

export async function undoReconciliation(userId: string, accountId: number, splitIds: number[]): Promise<CompleteResult> {
    await assertOwned(userId, accountId);
    const ids = validateSplitIds(splitIds);
    const updated = await prisma.transactionSplit.updateMany({
        where: { id: { in: ids }, accountId, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
        data: { reconciledAt: null, statementRunId: null },
    });
    return {
        reconciled: updated.count,
        alreadyReconciled: 0,
        runId: '',
        summary: await summarise(userId, accountId),
        difference: null,
        balanced: null,
    };
}

/** "Create adjustment" posts the rupee difference so cleared balance equals the statement. */
export async function adjustmentSuggestion(userId: string, accountId: number, statementBalance: string) {
    const summary = await summarise(userId, accountId);
    const difference = rupeesToPaise(summary.clearedBalance) - rupeesToPaise(statementBalance);
    return { difference: formatPaise(difference), accountId, needed: difference !== 0n };
}
