import { prisma } from '../lib/prisma';
import { storedDayKey, storedMonthKey } from '../lib/dates';
import { recordSubType } from '../lib/category-store';
import { emitLedgerEvent } from '../lib/events';
import { openingBalanceAccount } from '../lib/opening-balance';
import { LedgerError, postTransaction } from './ledger';
import { nextDueDate } from './loans';

export const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export interface AccountInput {
    name: string;
    type: AccountType;
    subType?: string | null;
    interestRate?: number | null;
    dueDate?: string | Date | null;
    symbol?: string | null;
    units?: number | null;
    lastMarketPrice?: number | null;
    loanPrincipalPaise?: bigint | null;
    tenureMonths?: number | null;
    emiPaise?: bigint | null;
    creditLimitPaise?: bigint | null;
    statementDay?: number | null;
    dueDay?: number | null;
}

export type AccountPatch = Partial<AccountInput>;

/**
 * Creates an account and, when an opening balance is given, posts it against the single
 * opening-balance equity account in the same transaction.
 */
export async function createAccount(userId: string, input: AccountInput & { openingPaise?: bigint; confirmLargeAmount?: boolean }) {
    const openingPaise = input.openingPaise ?? 0n;
    const account = await prisma.$transaction(async (tx) => {
        // M45: one active account per (name, type) — name-based resolution must stay unambiguous.
        const duplicate = await tx.account.findFirst({
            where: { userId, name: { equals: input.name.trim(), mode: 'insensitive' }, type: input.type, deletedAt: null },
            select: { id: true },
        });
        if (duplicate) throw new LedgerError(409, 'ACCOUNT_NAME_TAKEN', 'An account with that name and type already exists');
        // One category per canonical key, whether it arrived as "mutual-fund" or "Mutual Fund".
        const canonical = await recordSubType(tx, { userId, type: input.type, subType: input.subType });
        const resolvedDueDate = input.dueDate
            ? new Date(input.dueDate)
            : input.dueDay != null
              ? new Date(`${nextDueDate(input.dueDay).due}T00:00:00.000Z`)
              : null;

        const created = await tx.account.create({
            data: {
                name: input.name,
                type: input.type,
                subType: canonical,
                interestRate: input.interestRate ?? null,
                dueDate: resolvedDueDate,
                symbol: input.symbol ?? null,
                units: input.units ?? null,
                lastMarketPrice: input.lastMarketPrice ?? null,
                loanPrincipalPaise: input.loanPrincipalPaise ?? null,
                tenureMonths: input.tenureMonths ?? null,
                emiPaise: input.emiPaise ?? null,
                creditLimitPaise: input.creditLimitPaise ?? null,
                statementDay: input.statementDay ?? null,
                dueDay: input.dueDay ?? null,
                userId,
            },
        });

        if (openingPaise !== 0n) {
            const equityAccount = await openingBalanceAccount(tx, { userId, excludeAccountId: created.id });
            // ASSET/EXPENSE rise on the debit side; LIABILITY/INCOME/EQUITY on the credit side.
            const debit = input.type === 'ASSET' || input.type === 'EXPENSE';
            await postTransaction({
                userId,
                description: 'Opening Balance',
                date: new Date(),
                source: 'OPENING',
                sourceId: String(created.id),
                lines: [
                    { accountId: created.id, amount: debit ? openingPaise : -openingPaise, units: input.units ?? null },
                    { accountId: equityAccount.id, amount: debit ? -openingPaise : openingPaise },
                ],
                client: tx,
                confirmLargeAmount: input.confirmLargeAmount,
                confirmOverdraft: true,
            });
        }

        return created;
    });

    emitLedgerEvent({ type: 'account.changed', userId, accountIds: [account.id] });
    return { account, balance: openingPaise };
}

export async function updateAccount(userId: string, accountId: number, patch: AccountPatch) {
    const account = await prisma.$transaction(async (tx) => {
        const existing = await tx.account.findFirst({ where: { id: accountId, userId } });
        if (!existing) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');
        // M45: type is structural — changing it reinterprets all history. Block when splits exist.
        if (patch.type !== undefined && patch.type !== existing.type) {
            const splitCount = await tx.transactionSplit.count({ where: { accountId: existing.id } });
            if (splitCount > 0) {
                throw new LedgerError(409, 'ACCOUNT_TYPE_LOCKED', 'This account has transactions, so its type cannot be changed. Create a new account and transfer the balance instead.');
            }
        }
        // M45: renaming into an existing active (name, type) is a duplicate.
        const nextName = patch.name ?? existing.name;
        const nextType = patch.type ?? existing.type;
        if (patch.name !== undefined || patch.type !== undefined) {
            const duplicate = await tx.account.findFirst({
                where: { userId, id: { not: existing.id }, name: { equals: nextName.trim(), mode: 'insensitive' }, type: nextType, deletedAt: null },
                select: { id: true },
            });
            if (duplicate) throw new LedgerError(409, 'ACCOUNT_NAME_TAKEN', 'An account with that name and type already exists');
        }
        const effectiveType = patch.type ?? existing.type;
        const canonical =
            patch.subType === undefined
                ? undefined
                : await recordSubType(tx, { userId, type: effectiveType, subType: patch.subType });

        const resolvedDueDate =
            patch.dueDate !== undefined
                ? patch.dueDate
                    ? new Date(patch.dueDate)
                    : null
                : patch.dueDay !== undefined
                  ? patch.dueDay != null
                      ? new Date(`${nextDueDate(patch.dueDay).due}T00:00:00.000Z`)
                      : existing.dueDate
                  : undefined;

        return tx.account.update({
            where: { id: existing.id },
            data: {
                ...(patch.name !== undefined ? { name: patch.name } : {}),
                ...(patch.type !== undefined ? { type: patch.type } : {}),
                ...(patch.subType !== undefined ? { subType: canonical } : {}),
                ...(patch.interestRate !== undefined ? { interestRate: patch.interestRate } : {}),
                ...(resolvedDueDate !== undefined ? { dueDate: resolvedDueDate } : {}),
                ...(patch.symbol !== undefined ? { symbol: patch.symbol } : {}),
                ...(patch.units !== undefined ? { units: patch.units } : {}),
                ...(patch.lastMarketPrice !== undefined ? { lastMarketPrice: patch.lastMarketPrice } : {}),
                ...(patch.loanPrincipalPaise !== undefined ? { loanPrincipalPaise: patch.loanPrincipalPaise } : {}),
                ...(patch.tenureMonths !== undefined ? { tenureMonths: patch.tenureMonths } : {}),
                ...(patch.emiPaise !== undefined ? { emiPaise: patch.emiPaise } : {}),
                ...(patch.creditLimitPaise !== undefined ? { creditLimitPaise: patch.creditLimitPaise } : {}),
                ...(patch.statementDay !== undefined ? { statementDay: patch.statementDay } : {}),
                ...(patch.dueDay !== undefined ? { dueDay: patch.dueDay } : {}),
            },
        });
    });

    emitLedgerEvent({ type: 'account.changed', userId, accountIds: [account.id] });
    return account;
}

export async function accountBalance(userId: string, accountId: number): Promise<bigint> {
    const aggregate = await prisma.transactionSplit.aggregate({
        where: { accountId, transaction: { status: 'COMPLETED', deletedAt: null } },
        _sum: { amount: true },
    });
    return BigInt(aggregate._sum.amount ?? 0n);
}

export interface TransferInput {
    fromAccountId: number;
    toAccountId: number;
    amountPaise: bigint;
    date?: Date;
    description?: string;
    confirmLargeAmount?: boolean;
    confirmOverdraft?: boolean;
}

/** A transfer is one transaction with two lines, so both balances move together. */
export async function transferBetweenAccounts(userId: string, input: TransferInput) {
    if (input.fromAccountId === input.toAccountId) {
        throw new LedgerError(400, 'SAME_ACCOUNT', 'Choose two different accounts');
    }
    if (input.amountPaise <= 0n) throw new LedgerError(400, 'INVALID_AMOUNT', 'A transfer must be more than zero');

    const accounts = await prisma.account.findMany({
        where: { userId, id: { in: [input.fromAccountId, input.toAccountId] } },
        select: { id: true, name: true },
    });
    if (accounts.length !== 2) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'Both accounts must belong to you');

    const to = accounts.find((account) => account.id === input.toAccountId)!;
    return postTransaction({
        userId,
        description: input.description?.trim() || `Transfer to ${to.name}`,
        date: input.date ?? new Date(),
        source: 'TRANSFER',
        lines: [
            { accountId: input.fromAccountId, amount: -input.amountPaise },
            { accountId: input.toAccountId, amount: input.amountPaise },
        ],
        confirmLargeAmount: input.confirmLargeAmount,
        confirmOverdraft: input.confirmOverdraft,
    });
}

export interface BalancePoint {
    date: string;
    /** Closing balance for the bucket, in paise as a decimal string. */
    balance: string;
}

/**
 * Closing balance per day or per month, bucketed on the user's calendar. Uses a running
 * total over completed splits, so it matches the account's balance today.
 */
export async function accountBalanceHistory(
    userId: string,
    accountId: number,
    period: 'day' | 'month' = 'day'
): Promise<BalancePoint[]> {
    const account = await prisma.account.findFirst({ where: { id: accountId, userId }, select: { id: true } });
    if (!account) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');

    const splits = await prisma.transactionSplit.findMany({
        where: { accountId, transaction: { status: 'COMPLETED', deletedAt: null } },
        select: { amount: true, transaction: { select: { date: true } } },
        orderBy: { transaction: { date: 'asc' } },
    });

    let running = 0n;
    const history = new Map<string, bigint>();
    for (const split of splits) {
        running += BigInt(split.amount);
        // M28: bucket on stored (pseudo-UTC) fields, never re-convert by zone.
        const key = period === 'month' ? storedMonthKey(new Date(split.transaction.date)) : storedDayKey(new Date(split.transaction.date));
        history.set(key, running);
    }

    return [...history].map(([date, balance]) => ({ date, balance: balance.toString() }));
}
