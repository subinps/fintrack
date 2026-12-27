type SerialisableAccount = {
    loanPrincipalPaise?: bigint | null;
    emiPaise?: bigint | null;
    creditLimitPaise?: bigint | null;
} & Record<string, unknown>;

type SerialisableSplit = {
    amount: bigint;
    account?: SerialisableAccount | null;
} & Record<string, unknown>;

type SerialisableTransaction = {
    splits: SerialisableSplit[];
    _count?: { attachments?: number };
} & Record<string, unknown>;

const paise = (value?: bigint | null) => (value === undefined ? undefined : value === null ? null : value.toString());

/** Account rows carry paise amounts as BigInt; widen them to strings so JSON can carry them. */
export function serializeAccount<T extends SerialisableAccount>(account: T) {
    return {
        ...account,
        ...('loanPrincipalPaise' in account ? { loanPrincipalPaise: paise(account.loanPrincipalPaise) } : {}),
        ...('emiPaise' in account ? { emiPaise: paise(account.emiPaise) } : {}),
        ...('creditLimitPaise' in account ? { creditLimitPaise: paise(account.creditLimitPaise) } : {}),
    };
}

const serializeSplit = (split: SerialisableSplit) => ({
    ...split,
    amount: split.amount.toString(),
    ...(split.account ? { account: serializeAccount(split.account) } : {}),
});

/**
 * Transaction dates are calendar days, not instants. Sending `2026-12-01` keeps
 * every client on the same day; an ISO midnight instant renders as the previous
 * day for anyone west of UTC.
 */
const calendarDay = (value: unknown) =>
    value instanceof Date ? value.toISOString().slice(0, 10) : value;

export function serializeTransaction<T extends SerialisableTransaction>(transaction: T) {
    const { _count, ...rest } = transaction;
    return {
        ...rest,
        date: 'date' in transaction ? calendarDay(transaction.date) : undefined,
        splits: transaction.splits.map(serializeSplit),
        ...(_count?.attachments !== undefined ? { attachmentCount: _count.attachments } : {}),
    };
}

export function serializeTransactions<T extends SerialisableTransaction>(transactions: T[]) {
    return transactions.map(serializeTransaction);
}
