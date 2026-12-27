import {
    AccountDoc,
    AccountType,
    ApiError,
    CategoryDoc,
    Db,
    SplitDoc,
    TransactionDoc,
    money,
    mutate,
    nextId,
    paise,
    parseIntegerPaise,
    load,
} from './store';
import { canonicalSubType, defaultCategoryRows, featureFor, findCategoryDef, OPENING_BALANCE_ACCOUNT, OPENING_BALANCE_KEY, slugify } from '../../lib/categories';
import { normalizeTransactionSource, transactionSourceLabel } from '../../lib/transactionSources';

export { ApiError };

export type LedgerEventName =
    | 'transaction.created'
    | 'transaction.completed'
    | 'transaction.updated'
    | 'transaction.voided'
    | 'transaction.restored'
    | 'account.changed';

type LedgerEventListener = (eventName: LedgerEventName, transactionId?: number) => Promise<void> | void;
let ledgerEventListener: LedgerEventListener | null = null;

export function registerLedgerEventListener(listener: LedgerEventListener | null): void {
    ledgerEventListener = listener;
}

async function emitLedgerEvent(eventName: LedgerEventName, transactionId?: number): Promise<void> {
    if (!ledgerEventListener) return;
    try {
        await ledgerEventListener(eventName, transactionId);
    } catch {
        // Event listeners must never fail primary ledger writes.
    }
}

/** ₹10 lakh in paise: entries at or above this need explicit confirmation. */
export const LARGE_AMOUNT_THRESHOLD_PAISE = 100_000_000;

/**
 * The local mirror of the server's large-amount guard: a line at or
 * above ₹10 lakh is rejected with 409 LARGE_AMOUNT_CONFIRMATION_REQUIRED
 * unless the caller confirmed it, so an extra-digits slip cannot post silently.
 */
export function assertLargeAmountConfirmed(
    lines: { amount: number }[],
    confirmLargeAmount?: boolean,
): void {
    const maxAbs = lines.reduce((max, line) => Math.max(max, Math.abs(line.amount)), 0);
    if (maxAbs >= LARGE_AMOUNT_THRESHOLD_PAISE && confirmLargeAmount !== true) {
        throw new ApiError(
            409,
            'This entry moves ₹10 lakh or more. Confirm the amount to record it.',
            'LARGE_AMOUNT_CONFIRMATION_REQUIRED',
            { amountPaise: String(maxAbs), thresholdPaise: String(LARGE_AMOUNT_THRESHOLD_PAISE) },
        );
    }
}

const TYPE_VALUES: AccountType[] = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'];

export function defaultCategories(): { key: string; name: string; type: AccountType; isSystem: boolean }[] {
    return defaultCategoryRows().map((row) => ({ ...row, type: row.type as AccountType }));
}

/** Stored key wins; older rows only have a label, so their label is canonicalised. */
const categoryKeyOf = (category: CategoryDoc): string =>
    category.key ?? canonicalSubType(category.type, category.name) ?? slugify(category.name);

const serializeCategory = (category: CategoryDoc) => {
    const key = categoryKeyOf(category);
    const def = findCategoryDef(category.type, key);
    return {
        id: category.id,
        name: def?.name ?? category.name,
        type: category.type,
        key,
        isSystem: Boolean(category.isSystem) || Boolean(def?.feature),
    };
};

export interface LedgerIndex {
    accountById: Map<number, AccountDoc>;
    balancesByAccountId: Map<number, number>;
    splitsByTxId: Map<number, SplitDoc[]>;
}

/** Local calendar day YYYY-MM-DD (never UTC-shifted near midnight). */
export function localTodayIsoDay(now = new Date()): string {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/** Build O(T + S) lookup maps so list/report serializers avoid quadratic scans. */
export function buildLedgerIndex(data: Db, options?: { asOfDate?: string }): LedgerIndex {
    const accountById = new Map<number, AccountDoc>();
    for (const acc of data.accounts) accountById.set(acc.id, acc);

    const excludedFromBalance = new Set<number>();
    const cutoff = options?.asOfDate;
    for (const tx of data.transactions) {
        if (tx.status === 'VOIDED') {
            excludedFromBalance.add(tx.id);
        } else if (cutoff && String(tx.source ?? '').toUpperCase() !== 'OPENING' && dayKey(tx.date) > cutoff) {
            excludedFromBalance.add(tx.id);
        }
    }

    const balancesByAccountId = new Map<number, number>();
    const splitsByTxId = new Map<number, SplitDoc[]>();
    for (const split of data.splits) {
        let list = splitsByTxId.get(split.transactionId);
        if (!list) {
            list = [];
            splitsByTxId.set(split.transactionId, list);
        }
        list.push(split);
        if (!excludedFromBalance.has(split.transactionId)) {
            balancesByAccountId.set(split.accountId, (balancesByAccountId.get(split.accountId) ?? 0) + split.amount);
        }
    }
    return { accountById, balancesByAccountId, splitsByTxId };
}

export function accountBalance(data: Db, accountId: number, asOfDate?: string): number {
    const excluded = new Set(
        data.transactions
            .filter(
                (transaction) =>
                    transaction.status === 'VOIDED' ||
                    (asOfDate && String(transaction.source ?? '').toUpperCase() !== 'OPENING' && dayKey(transaction.date) > asOfDate),
            )
            .map((transaction) => transaction.id),
    );
    return data.splits
        .filter((split) => split.accountId === accountId && !excluded.has(split.transactionId))
        .reduce((total, split) => total + split.amount, 0);
}

/**
 * Replays non-voided COMPLETED splits chronologically to compute live units,
 * cost basis (paise), weighted-average buy price (paise/unit), and realised P&L (paise),
 * matching the backend accounts/investments average-cost logic.
 */
export function computeInvestmentPosition(data: Db, account: AccountDoc, idx?: LedgerIndex) {
    const txById = new Map<number, TransactionDoc>();
    for (const tx of data.transactions) txById.set(tx.id, tx);

    const splitsForAccount = data.splits
        .filter((split) => {
            if (split.accountId !== account.id) return false;
            const tx = txById.get(split.transactionId);
            return Boolean(tx && tx.status === 'COMPLETED');
        })
        .map((split) => ({ split, tx: txById.get(split.transactionId)! }))
        .sort((a, b) => {
            const cmp = String(a.tx.date).localeCompare(String(b.tx.date));
            return cmp !== 0 ? cmp : a.split.id - b.split.id;
        });

    const tracksUnits = account.units !== null && account.units !== undefined
        ? true
        : Boolean(account.symbol) || splitsForAccount.some(({ split }) => split.units !== null && split.units !== undefined);

    if (!tracksUnits) {
        const rawBalance = idx ? (idx.balancesByAccountId.get(account.id) ?? 0) : accountBalance(data, account.id);
        return {
            tracksUnits: false,
            units: account.units ?? null,
            costBasisPaise: rawBalance,
            averageBuyPrice: null as number | null,
            realisedPaise: 0,
            firstBuy: null as string | null,
        };
    }

    const openingItem = splitsForAccount.find(({ tx }) => tx.description.toLowerCase().includes('opening balance'));
    let currentUnits = !openingItem && account.units ? Number(account.units) : 0;
    let currentCostBasis = 0;
    let realisedPaise = 0;
    let firstBuy: string | null = null;

    for (const item of splitsForAccount) {
        let units = item.split.units !== null && item.split.units !== undefined ? Number(item.split.units) : 0;
        const amount = Number(item.split.amount);

        if (openingItem && item === openingItem && units === 0 && account.units) {
            units = Number(account.units);
        }

        if (units > 0) {
            currentUnits += units;
            currentCostBasis += amount;
            if (!firstBuy) firstBuy = item.tx.date;
        } else if (units < 0) {
            if (currentUnits > 0) {
                const avgCost = currentCostBasis / currentUnits;
                const soldCost = Math.abs(units) * avgCost;
                realisedPaise += Math.round(-amount - soldCost);
                currentCostBasis -= soldCost;
                currentUnits += units;
            } else {
                currentUnits += units;
            }
        }
    }

    const averageBuyPrice = currentUnits > 0 ? currentCostBasis / currentUnits : 0;
    return {
        tracksUnits: true,
        units: currentUnits || account.units || 0,
        costBasisPaise: Math.round(currentCostBasis),
        averageBuyPrice,
        realisedPaise,
        firstBuy,
    };
}

export function serializeAccount(data: Db, account: AccountDoc, idx?: LedgerIndex) {
    const rawBalance = idx ? (idx.balancesByAccountId.get(account.id) ?? 0) : accountBalance(data, account.id);
    const hasUnitTracking =
        Boolean(account.symbol) ||
        (account.units !== null && account.units !== undefined) ||
        data.splits.some((s) => s.accountId === account.id && s.units !== null && s.units !== undefined);
    const position = hasUnitTracking ? computeInvestmentPosition(data, account, idx) : null;
    return {
        id: account.id,
        name: account.name,
        type: account.type,
        subType: account.subType ?? null,
        currency: account.currency,
        isArchived: account.isArchived,
        balance: paise(rawBalance),
        interestRate: account.interestRate ?? null,
        dueDate: account.dueDate ?? null,
        symbol: account.symbol ?? null,
        units: position ? position.units : (account.units ?? null),
        averageBuyPrice: position ? position.averageBuyPrice : (account.averageBuyPrice ?? null),
        lastMarketPrice: account.lastMarketPrice ?? null,
        lastMarketUpdate: account.lastMarketUpdate ?? null,
        creditLimit: account.creditLimit ?? null,
        minimumDue: account.minimumDue ?? null,
        loanPrincipalPaise: account.loanPrincipalPaise != null ? paise(account.loanPrincipalPaise) : null,
        tenureMonths: account.tenureMonths ?? null,
        emiPaise: account.emiPaise != null ? paise(account.emiPaise) : null,
        creditLimitPaise: (account.creditLimitPaise ?? account.creditLimit) != null ? paise(account.creditLimitPaise ?? account.creditLimit!) : null,
        statementDay: account.statementDay ?? null,
        dueDay: account.dueDay ?? null,
        notes: account.notes ?? null,
        createdAt: account.createdAt,
    };
}

export function serializeSplit(data: Db, split: SplitDoc, idx?: LedgerIndex) {
    const account = idx ? idx.accountById.get(split.accountId) : data.accounts.find((row) => row.id === split.accountId);
    return {
        id: split.id,
        amount: paise(split.amount),
        accountId: split.accountId,
        units: split.units ?? null,
        account: account ? serializeAccount(data, account, idx) : undefined,
    };
}

export function serializeTransaction(data: Db, transaction: TransactionDoc, idx?: LedgerIndex) {
    const txSplits = idx ? (idx.splitsByTxId.get(transaction.id) ?? []) : data.splits.filter((split) => split.transactionId === transaction.id);
    return {
        id: transaction.id,
        date: transaction.date,
        description: transaction.description,
        notes: transaction.notes ?? null,
        status: transaction.status,
        tags: transaction.tags ?? [],
        source: normalizeTransactionSource(transaction.source),
        sourceId: transaction.sourceId ?? null,
        splits: txSplits.map((split) => serializeSplit(data, split, idx)),
        createdAt: transaction.createdAt,
        updatedAt: transaction.updatedAt,
    };
}

export async function listAccounts() {
    const data = await load();
    const idx = buildLedgerIndex(data, { asOfDate: localTodayIsoDay() });
    return data.accounts
        .filter((account) => !account.isArchived)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((account) => serializeAccount(data, account, idx));
}

export async function getAccount(id: number) {
    const data = await load();
    const account = data.accounts.find((row) => row.id === id);
    if (!account) throw new ApiError(404, 'Account not found');
    const idx = buildLedgerIndex(data, { asOfDate: localTodayIsoDay() });
    return serializeAccount(data, account, idx);
}

function ensureType(value: unknown): AccountType {
    const type = String(value ?? '').toUpperCase() as AccountType;
    if (!TYPE_VALUES.includes(type)) throw new ApiError(400, 'Invalid account type');
    return type;
}

function nameOf(value: unknown): string {
    const name = String(value ?? '').trim();
    if (!name) throw new ApiError(400, 'Account name is required');
    if (name.length > 120) throw new ApiError(400, 'Account name is too long');
    return name;
}

/** One equity account for every opening balance, matched on its canonical key.
 *
 *  Older builds looked it up by the name "Opening Balances", so a rename (or a
 *  chart of accounts synced from the server) produced a second equity account and
 *  split the balance across both. Match the key, keep the row holding the postings.
 */
function openingBalanceAccount(data: Db, excludeAccountId?: number): AccountDoc {
    const legacy = ['opening balance equity', 'opening balances', 'opening balance'];
    const candidates = data.accounts.filter(
        (account) =>
            account.id !== excludeAccountId &&
            account.type === 'EQUITY' &&
            (canonicalSubType('EQUITY', account.subType ?? null) === OPENING_BALANCE_KEY ||
                legacy.includes(account.name.trim().toLowerCase())),
    );
    if (candidates.length === 0) {
        const account: AccountDoc = {
            id: nextId(data, 'account'),
            name: OPENING_BALANCE_ACCOUNT,
            type: 'EQUITY',
            subType: OPENING_BALANCE_KEY,
            currency: 'INR',
            isArchived: false,
            createdAt: new Date().toISOString(),
        };
        data.accounts.push(account);
        return account;
    }
    const postings = (id: number) => data.splits.filter((split) => split.accountId === id).length;
    const primary = [...candidates].sort((a, b) => postings(b.id) - postings(a.id) || a.id - b.id)[0];
    primary.subType = OPENING_BALANCE_KEY;
    return primary;
}

function resolveLocalTransactionDate(rawInput?: string | null, existingIso?: string): string {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const ms = String(now.getMilliseconds()).padStart(3, '0');

    if (!rawInput || !rawInput.trim()) {
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}T${hh}:${mm}:${ss}.${ms}Z`;
    }

    const trimmed = rawInput.trim();
    const dayMatch =
        /^(\d{4}-\d{2}-\d{2})$/.exec(trimmed) ??
        /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.0+)?(?:Z|\+00:00|-00:00)$/i.exec(trimmed);
    if (dayMatch) {
        if (existingIso && existingIso.slice(0, 10) === dayMatch[1]) {
            return existingIso;
        }
        return `${dayMatch[1]}T${hh}:${mm}:${ss}.${ms}Z`;
    }

    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
        return resolveLocalTransactionDate(undefined);
    }
    const py = parsed.getFullYear();
    const pm = String(parsed.getMonth() + 1).padStart(2, '0');
    const pd = String(parsed.getDate()).padStart(2, '0');
    const ph = String(parsed.getHours()).padStart(2, '0');
    const pmin = String(parsed.getMinutes()).padStart(2, '0');
    const ps = String(parsed.getSeconds()).padStart(2, '0');
    const pms = String(parsed.getMilliseconds()).padStart(3, '0');
    return `${py}-${pm}-${pd}T${ph}:${pmin}:${ps}.${pms}Z`;
}

function postTransaction(
    data: Db,
    input: {
        description: string;
        date: string;
        status?: 'COMPLETED' | 'DRAFT';
        tags?: string[];
        source?: string;
        sourceId?: string | null;
        idempotencyKey?: string | null;
    },
    lines: { accountId: number; amount: number; units?: number | null }[],
    opts?: { confirmLargeAmount?: boolean },
) {
    // Validate everything before touching `data`: a rejected post must
    // leave the ledger exactly as it was. mutate()'s snapshot is the backstop.
    if (lines.length < 2) throw new ApiError(400, 'A transaction needs at least two lines', 'INVALID_SPLIT');
    const amounts = lines.map((line) => parseIntegerPaise(line.amount));
    if (amounts.every((amount) => amount === 0)) {
        throw new ApiError(400, 'Transaction splits cannot all be zero', 'INVALID_SPLIT');
    }
    const total = amounts.reduce((sum, amount) => sum + amount, 0);
    if (total !== 0) throw new ApiError(400, 'Transaction splits must sum to zero', 'UNBALANCED_TRANSACTION');
    for (const line of lines) {
        if (!data.accounts.some((account) => account.id === line.accountId)) {
            throw new ApiError(400, 'Transaction line refers to an unknown account', 'ACCOUNT_NOT_FOUND');
        }
    }
    assertLargeAmountConfirmed(
        amounts.map((amount) => ({ amount })),
        opts?.confirmLargeAmount,
    );
    const now = new Date().toISOString();
    const transaction: TransactionDoc = {
        id: nextId(data, 'transaction'),
        date: resolveLocalTransactionDate(input.date),
        description: String(input.description ?? '').trim() || 'Transaction',
        status: input.status ?? 'COMPLETED',
        tags: (input.tags ?? []).map((tag) => String(tag).trim()).filter(Boolean),
        source: normalizeTransactionSource(input.source ?? 'MANUAL'),
        sourceId: input.sourceId ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        createdAt: now,
        updatedAt: now,
    };
    data.transactions.push(transaction);
    for (const line of lines) {
        data.splits.push({
            id: nextId(data, 'split'),
            transactionId: transaction.id,
            accountId: line.accountId,
            amount: money(line.amount),
            units: line.units ?? null,
        });
    }
    data.history.push({
        id: nextId(data, 'history'),
        transactionId: transaction.id,
        action: 'CREATE',
        actor: 'USER',
        before: null,
        after: null,
        snapshot: null,
        createdAt: now,
    });
    return transaction;
}

type LocalHistorySnapshot = {
    description: string;
    date: string;
    status: string;
    tags: string[];
    voidReason: string | null;
    splits: { accountId: number; amount: string; units: string | null }[];
};

function captureLocalSnapshot(data: Db, transaction: TransactionDoc): LocalHistorySnapshot {
    const splits = data.splits
        .filter((s) => s.transactionId === transaction.id)
        .map((s) => ({
            accountId: s.accountId,
            amount: String(s.amount),
            units: s.units === null || s.units === undefined ? null : String(s.units),
        }))
        .sort((a, b) => a.accountId - b.accountId || a.amount.localeCompare(b.amount) || (a.units ?? '').localeCompare(b.units ?? ''));
    return {
        description: transaction.description,
        date: String(transaction.date).slice(0, 10),
        status: transaction.status,
        tags: [...(transaction.tags ?? [])],
        voidReason: null,
        splits,
    };
}

function diffLocalSnapshots(previous: LocalHistorySnapshot, next: LocalHistorySnapshot) {
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const keys: (keyof LocalHistorySnapshot)[] = ['description', 'date', 'status', 'tags', 'voidReason', 'splits'];
    for (const key of keys) {
        if (JSON.stringify(previous[key]) !== JSON.stringify(next[key])) {
            before[key] = previous[key];
            after[key] = next[key];
        }
    }
    return { before, after, hasChanges: Object.keys(after).length > 0 };
}

/** Parse a client openingBalance / rupee value (major units / rupees) into paise, matching backend POST /accounts. */
function openingBalanceToPaise(value: unknown): number {
    if (value === undefined || value === null || value === '') return 0;
    const amount = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
    if (!Number.isFinite(amount)) throw new ApiError(400, 'Amount must be a number');
    return Math.round(amount * 100);
}

function optionalRupeesToPaise(value: unknown): number | null {
    if (value === undefined || value === null || value === '') return null;
    const paise = openingBalanceToPaise(value);
    if (paise < 0) throw new ApiError(400, 'Amount cannot be negative');
    return paise;
}

export async function createAccount(body: Record<string, unknown>) {
    const name = nameOf(body.name);
    const type = ensureType(body.type);
    const created = await mutate((data) => {
        const opening = openingBalanceToPaise(body.openingBalance);
        // Opening balances distort everything downstream when mistyped (H1 matrix).
        assertLargeAmountConfirmed([{ amount: opening }], body.confirmLargeAmount === true);
        const dueDay = body.dueDay === undefined || body.dueDay === null || body.dueDay === '' ? null : Number(body.dueDay);
        const statementDay = body.statementDay === undefined || body.statementDay === null || body.statementDay === '' ? null : Number(body.statementDay);
        const loanPrincipalPaise = optionalRupeesToPaise(body.loanPrincipal);
        const emiPaise = optionalRupeesToPaise(body.emi);
        const creditLimitVal = optionalRupeesToPaise(body.creditLimit);
        const resolvedDueDate = body.dueDate
            ? String(body.dueDate)
            : dueDay
              ? (() => {
                    const now = new Date();
                    const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
                    let d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.min(dueDay, lastDay)));
                    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
                    if (d < today) {
                        const nextLast = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 0)).getUTCDate();
                        d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, Math.min(dueDay, nextLast)));
                    }
                    return d.toISOString();
                })()
              : null;

        const account: AccountDoc = {
            id: nextId(data, 'account'),
            name,
            type,
            subType: canonicalSubType(type, body.subType ? String(body.subType) : null),
            currency: String(body.currency ?? 'INR'),
            isArchived: false,
            interestRate: body.interestRate === undefined || body.interestRate === null || body.interestRate === '' ? null : Number(body.interestRate),
            dueDate: resolvedDueDate,
            symbol: body.symbol ? String(body.symbol).trim().toUpperCase() : null,
            units: body.units === undefined || body.units === null || body.units === '' ? null : Number(body.units),
            averageBuyPrice: (() => {
                const parsedUnits = body.units === undefined || body.units === null || body.units === '' ? 0 : Number(body.units);
                if (opening > 0 && Number.isFinite(parsedUnits) && parsedUnits > 0) {
                    return opening / parsedUnits;
                }
                return null;
            })(),
            lastMarketPrice: body.lastMarketPrice === undefined || body.lastMarketPrice === null || body.lastMarketPrice === '' ? null : Number(body.lastMarketPrice),
            creditLimit: creditLimitVal,
            minimumDue: emiPaise ?? (body.minimumDue === undefined || body.minimumDue === null || body.minimumDue === '' ? null : money(body.minimumDue as string)),
            loanPrincipalPaise,
            tenureMonths: body.tenureMonths === undefined || body.tenureMonths === null || body.tenureMonths === '' ? null : Number(body.tenureMonths),
            emiPaise,
            creditLimitPaise: creditLimitVal,
            statementDay,
            dueDay,
            notes: body.notes ? String(body.notes) : null,
            createdAt: new Date().toISOString(),
        };
        data.accounts.push(account);

        if (opening !== 0) {
            if (type === 'ASSET' || type === 'EXPENSE') {
                const equity = openingBalanceAccount(data, account.id);
                postTransaction(
                    data,
                    { description: 'Opening balance', date: new Date().toISOString(), source: 'OPENING', sourceId: String(account.id) },
                    [
                        { accountId: account.id, amount: opening, units: account.units ?? null },
                        { accountId: equity.id, amount: -opening },
                    ],
                    { confirmLargeAmount: true },
                );
            } else if (type === 'LIABILITY') {
                const equity = openingBalanceAccount(data, account.id);
                postTransaction(
                    data,
                    { description: 'Opening balance', date: new Date().toISOString(), source: 'OPENING', sourceId: String(account.id) },
                    [
                        { accountId: account.id, amount: -Math.abs(opening) },
                        { accountId: equity.id, amount: Math.abs(opening) },
                    ],
                    { confirmLargeAmount: true },
                );
            }
        }
        return serializeAccount(data, account);
    });
    await emitLedgerEvent('account.changed');
    return created;
}

export async function updateAccount(id: number, body: Record<string, unknown>) {
    const updated = await mutate((data) => {
        const account = data.accounts.find((row) => row.id === id);
        if (!account) throw new ApiError(404, 'Account not found');
        if (body.name !== undefined) account.name = nameOf(body.name);
        if (body.type !== undefined) account.type = ensureType(body.type);
        if (body.subType !== undefined) account.subType = canonicalSubType(account.type, body.subType ? String(body.subType) : null);
        if (body.currency !== undefined) account.currency = String(body.currency);
        if (body.isArchived !== undefined) account.isArchived = Boolean(body.isArchived);
        if (body.interestRate !== undefined) account.interestRate = body.interestRate === '' || body.interestRate === null ? null : Number(body.interestRate);
        if (body.dueDate !== undefined) account.dueDate = body.dueDate ? String(body.dueDate) : null;
        if (body.symbol !== undefined) account.symbol = body.symbol ? String(body.symbol).trim().toUpperCase() : null;
        if (body.units !== undefined) account.units = body.units === '' || body.units === null ? null : Number(body.units);
        if (body.averageBuyPrice !== undefined) account.averageBuyPrice = body.averageBuyPrice === '' || body.averageBuyPrice === null ? null : Number(body.averageBuyPrice);
        if (body.lastMarketPrice !== undefined) account.lastMarketPrice = body.lastMarketPrice === '' || body.lastMarketPrice === null ? null : Number(body.lastMarketPrice);
        if (body.creditLimit !== undefined) {
            const limit = optionalRupeesToPaise(body.creditLimit);
            account.creditLimit = limit;
            account.creditLimitPaise = limit;
        }
        if (body.minimumDue !== undefined) account.minimumDue = body.minimumDue === '' || body.minimumDue === null ? null : money(body.minimumDue as string);
        if (body.loanPrincipal !== undefined) account.loanPrincipalPaise = optionalRupeesToPaise(body.loanPrincipal);
        if (body.tenureMonths !== undefined) account.tenureMonths = body.tenureMonths === '' || body.tenureMonths === null ? null : Number(body.tenureMonths);
        if (body.emi !== undefined) {
            const emiVal = optionalRupeesToPaise(body.emi);
            account.emiPaise = emiVal;
            account.minimumDue = emiVal;
        }
        if (body.statementDay !== undefined) account.statementDay = body.statementDay === '' || body.statementDay === null ? null : Number(body.statementDay);
        if (body.dueDay !== undefined) account.dueDay = body.dueDay === '' || body.dueDay === null ? null : Number(body.dueDay);
        if (body.notes !== undefined) account.notes = body.notes ? String(body.notes) : null;
        if (body.openingBalance !== undefined && body.openingBalance !== '') {
            const rawOpening = String(body.openingBalance).trim();
            if (!/^-?\d+(\.\d{1,2})?$/.test(rawOpening)) {
                throw new ApiError(400, 'Enter a valid opening balance amount.');
            }
            const parsedOpening = parseIntegerPaise(Math.round(Number(rawOpening) * 100));
            const targetAmount = account.type === 'LIABILITY' ? -parsedOpening : parsedOpening;
            const openingTx = data.transactions.find(
                (tx) =>
                    tx.status !== 'VOIDED' &&
                    String(tx.source ?? '').toUpperCase() === 'OPENING' &&
                    data.splits.some((split) => split.transactionId === tx.id && split.accountId === account.id),
            );
            if (openingTx) {
                const txSplits = data.splits.filter((split) => split.transactionId === openingTx.id);
                const accountSplit = txSplits.find((split) => split.accountId === account.id);
                const equitySplit = txSplits.find((split) => split.accountId !== account.id);
                if (accountSplit && equitySplit && txSplits.length === 2) {
                    accountSplit.amount = targetAmount;
                    equitySplit.amount = -targetAmount;
                    openingTx.updatedAt = new Date().toISOString();
                } else {
                    throw new ApiError(409, 'This account has a complex opening entry. Edit the opening transaction directly in Activity.');
                }
            } else if (targetAmount !== 0) {
                const equity = openingBalanceAccount(data, account.id);
                postTransaction(
                    data,
                    { description: 'Opening balance', date: new Date().toISOString(), source: 'OPENING', sourceId: String(account.id) },
                    [
                        { accountId: account.id, amount: targetAmount, units: account.units ?? null },
                        { accountId: equity.id, amount: -targetAmount },
                    ],
                    { confirmLargeAmount: true },
                );
            }
        }
        return serializeAccount(data, account, buildLedgerIndex(data, { asOfDate: localTodayIsoDay() }));
    });
    await emitLedgerEvent('account.changed');
    return updated;
}

export async function updateAccountPrice(id: number, price: number) {
    if (!Number.isFinite(price) || price <= 0) throw new ApiError(400, 'Enter a price greater than zero');
    const updated = await mutate((data) => {
        const account = data.accounts.find((row) => row.id === id);
        if (!account) throw new ApiError(404, 'Holding not found');
        const now = new Date().toISOString();
        account.lastMarketPrice = price;
        account.lastMarketUpdate = now;
        if (account.symbol) {
            const upper = account.symbol.trim().toUpperCase();
            const existing = data.marketPrices.find((row) => row.symbol === upper);
            if (existing) {
                existing.price = price;
                existing.lastUpdated = now;
            } else {
                data.marketPrices.push({ symbol: upper, price, lastUpdated: now });
            }
        }
        return {
            id: account.id,
            name: account.name,
            lastMarketPrice: account.lastMarketPrice,
            lastMarketUpdate: account.lastMarketUpdate,
        };
    });
    await emitLedgerEvent('account.changed');
    return updated;
}

export async function exportAccountCsv(accountId: number) {
    const entries = await accountLedger(accountId, {});
    const header = 'Date,Description,Counterparty,Debit,Credit,Balance';
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = entries.map((e) =>
        [e.date.slice(0, 10), e.description, e.accountInvolved ?? '', e.debit ?? '', e.credit ?? '', e.balance.toFixed(2)]
            .map(esc)
            .join(','),
    );
    return [header, ...rows].join('\n');
}

function isOpeningEquityAccount(account: AccountDoc): boolean {
    const legacy = ['opening balance equity', 'opening balances', 'opening balance'];
    return (
        account.type === 'EQUITY' &&
        (canonicalSubType('EQUITY', account.subType ?? null) === OPENING_BALANCE_KEY ||
            legacy.includes(account.name.trim().toLowerCase()))
    );
}

export async function archiveAccount(id: number) {
    const result = await mutate((data) => {
        const account = data.accounts.find((row) => row.id === id);
        if (!account) throw new ApiError(404, 'Account not found', 'ACCOUNT_NOT_FOUND');
        if (account.isArchived) throw new ApiError(409, 'Account is already archived', 'ACCOUNT_ARCHIVED');
        const splitCount = data.splits.filter((split) => split.accountId === id).length;
        if (isOpeningEquityAccount(account) && splitCount > 0) {
            throw new ApiError(409, 'The opening-balance equity account cannot be archived while it carries opening balances', 'ACCOUNT_PROTECTED', { splitCount });
        }
        account.isArchived = true;
        return { message: 'Account archived' };
    });
    await emitLedgerEvent('account.changed');
    return result;
}

export async function deleteAccount(id: number, body: Record<string, unknown> = {}) {
    return mutate((data) => {
        const account = data.accounts.find((row) => row.id === id);
        if (!account) throw new ApiError(404, 'Account not found', 'ACCOUNT_NOT_FOUND');
        const splitCount = data.splits.filter((split) => split.accountId === id).length;

        if (body.mode === 'hard') {
            // Local mode has no server credential to step up with; the typed
            // account name is the confirmation (mirrors the server's C3 flow).
            if (account.hardDeletedAt) {
                throw new ApiError(409, 'This account was already permanently deleted', 'ACCOUNT_HARD_DELETED');
            }
            if (isOpeningEquityAccount(account) && splitCount > 0) {
                throw new ApiError(409, 'The opening-balance equity account cannot be permanently deleted while it carries opening balances', 'ACCOUNT_PROTECTED', { splitCount });
            }
            const confirmName = typeof body.confirmName === 'string' ? body.confirmName.trim() : '';
            if (confirmName !== account.name) {
                throw new ApiError(400, `Type the account name exactly ("${account.name}") to confirm permanent deletion`, 'CONFIRMATION_MISMATCH');
            }
            const touchingIds = new Set(
                data.splits.filter((split) => split.accountId === id).map((split) => split.transactionId),
            );
            let voidedTransactions = 0;
            for (const tx of data.transactions) {
                if (!touchingIds.has(tx.id) || tx.status === 'VOIDED') continue;
                tx.status = 'VOIDED';
                tx.voidedAt = new Date().toISOString();
                tx.updatedAt = tx.voidedAt;
                voidedTransactions += 1;
            }
            account.isArchived = true;
            account.hardDeletedAt = new Date().toISOString();
            return { message: 'Account permanently deleted', voidedTransactions };
        }

        if (splitCount > 0) {
            const transactionCount = new Set(
                data.splits.filter((split) => split.accountId === id).map((split) => split.transactionId),
            ).size;
            throw new ApiError(
                409,
                'This account has transactions and cannot be deleted. Archive it instead, or permanently delete it with confirmation.',
                'ACCOUNT_HAS_TRANSACTIONS',
                { splitCount, transactionCount },
            );
        }
        data.accounts = data.accounts.filter((row) => row.id !== id);
        data.budgets.forEach((budget) => {
            const items = data.budgetItems.filter((item) => item.budgetId === budget.id && item.accountId === id);
            data.budgetItems = data.budgetItems.filter((item) => !items.includes(item));
        });
        data.goals = data.goals.filter((goal) => goal.linkedAccountId !== id);
        return { success: true };
    });
}

export async function accountLedger(accountId: number, range: { startDate?: string; endDate?: string }) {
    const data = await load();
    const account = data.accounts.find((row) => row.id === accountId);
    if (!account) throw new ApiError(404, 'Account not found');
    const start = range.startDate ? new Date(range.startDate).getTime() : -Infinity;
    const end = range.endDate ? new Date(`${range.endDate}T23:59:59.999`).getTime() : Infinity;

    const rows = data.splits
        .filter((split) => split.accountId === accountId)
        .map((split) => {
            const transaction = data.transactions.find((row) => row.id === split.transactionId);
            return { split, transaction };
        })
        .filter((row) => row.transaction && row.transaction.status !== 'VOIDED')
        .sort((a, b) => new Date(a.transaction!.date).getTime() - new Date(b.transaction!.date).getTime() || a.split.id - b.split.id);

    let running = rows
        .filter((row) => new Date(row.transaction!.date).getTime() < start)
        .reduce((sum, row) => sum + row.split.amount, 0);

    const isCreditNormal = account.type === 'LIABILITY' || account.type === 'INCOME' || account.type === 'EQUITY';
    const entries = [];
    for (const row of rows) {
        const when = new Date(row.transaction!.date).getTime();
        if (when < start || when > end) continue;
        running += row.split.amount;
        const counter = data.splits.filter((split) => split.transactionId === row.split.transactionId && split.id !== row.split.id);
        const other = counter.length === 1 ? data.accounts.find((acc) => acc.id === counter[0].accountId) : null;
        const positive = row.split.amount >= 0;
        entries.push({
            id: row.split.id,
            transactionId: row.split.transactionId,
            date: row.transaction!.date,
            description: row.transaction!.description,
            accountInvolved: other ? other.name : counter.length > 1 ? 'Split entry' : null,
            debit: isCreditNormal ? (positive ? null : (Math.abs(row.split.amount) / 100).toFixed(2)) : positive ? (row.split.amount / 100).toFixed(2) : null,
            credit: isCreditNormal ? (positive ? (row.split.amount / 100).toFixed(2) : null) : !positive ? (Math.abs(row.split.amount) / 100).toFixed(2) : null,
            balance: isCreditNormal ? -(running / 100) : running / 100,
        });
    }
    return entries;
}

function dayKey(date: string) {
    return new Date(date).toISOString().slice(0, 10);
}

export async function balanceHistory(accountId: number, period: 'day' | 'month' = 'day') {
    const data = await load();
    const account = data.accounts.find((row) => row.id === accountId);
    if (!account) throw new ApiError(404, 'Account not found');
    const byDate = new Map<string, number>();
    const sorted = data.splits
        .filter((split) => split.accountId === accountId)
        .map((split) => ({ split, transaction: data.transactions.find((row) => row.id === split.transactionId) }))
        .filter((row) => row.transaction && row.transaction.status !== 'VOIDED')
        .sort((a, b) => new Date(a.transaction!.date).getTime() - new Date(b.transaction!.date).getTime());

    let running = 0;
    for (const row of sorted) {
        running += row.split.amount;
        const key = period === 'month' ? dayKey(row.transaction!.date).slice(0, 7) : dayKey(row.transaction!.date);
        byDate.set(key, running);
    }
    return [...byDate.entries()].map(([date, balance]) => ({ date, balance }));
}

export async function netWorthHistory() {
    const data = await load();
    const points = new Map<string, { assets: number; liabilities: number }>();
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));

    const sorted = [...data.splits].sort((a, b) => {
        const left = txById.get(a.transactionId);
        const right = txById.get(b.transactionId);
        return new Date(left?.date ?? 0).getTime() - new Date(right?.date ?? 0).getTime() || a.id - b.id;
    });

    const today = localTodayIsoDay();
    let assets = 0;
    let liabilities = 0;
    for (const split of sorted) {
        const transaction = txById.get(split.transactionId);
        const account = accountById.get(split.accountId);
        if (!transaction || !account || account.isArchived || transaction.status !== 'COMPLETED') continue;
        if (String(transaction.source ?? '').toUpperCase() !== 'OPENING' && dayKey(transaction.date) > today) continue;
        if (account.type === 'ASSET') {
            assets += split.amount;
        } else if (account.type === 'LIABILITY') {
            liabilities += -split.amount;
        }
        const key = dayKey(transaction.date);
        points.set(key, { assets, liabilities });
    }

    const history = [...points.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, value]) => ({ date, netWorth: value.assets - value.liabilities, assets: value.assets, liabilities: value.liabilities }));

    // Investments are held at cost in the ledger; the latest point uses their market value.
    const idx = buildLedgerIndex(data, { asOfDate: today });
    let marketAdjustment = 0;
    for (const account of data.accounts) {
        if (account.type !== 'ASSET' || account.isArchived) continue;
        if (account.units && account.lastMarketPrice) {
            marketAdjustment += Math.round(account.units * account.lastMarketPrice * 100) - (idx.balancesByAccountId.get(account.id) ?? 0);
        }
    }

    if (history.length === 0) {
        return [{ date: today, netWorth: marketAdjustment, assets: marketAdjustment, liabilities: 0 }];
    }
    const last = history[history.length - 1];
    if (last.date < today) {
        history.push({
            date: today,
            netWorth: last.netWorth + marketAdjustment,
            assets: last.assets + marketAdjustment,
            liabilities: last.liabilities,
        });
    } else if (marketAdjustment !== 0) {
        last.assets += marketAdjustment;
        last.netWorth += marketAdjustment;
    }
    return history;
}

export function matchesStatus(transaction: TransactionDoc, status: string) {
    if (!status || status === 'ALL') return true;
    return transaction.status === status;
}

export async function listTransactions(params: {
    status?: string;
    limit?: number;
    tag?: string;
    source?: string;
    cursor?: string;
    accountId?: number;
    q?: string;
    startDate?: string;
    endDate?: string;
}) {
    const data = await load();
    const rawLimit = params.limit ?? 50;
    const status = params.status ?? 'COMPLETED';
    let rows = data.transactions.filter((transaction) => matchesStatus(transaction, status));
    if (params.tag) rows = rows.filter((transaction) => (transaction.tags ?? []).includes(params.tag as string));
    if (params.source) {
        const expectedSource = normalizeTransactionSource(params.source);
        rows = rows.filter((transaction) => normalizeTransactionSource(transaction.source) === expectedSource);
    }
    if (params.startDate) {
        const start = new Date(params.startDate).getTime();
        rows = rows.filter((transaction) => new Date(transaction.date).getTime() >= start);
    }
    if (params.endDate) {
        const end = new Date(`${params.endDate.slice(0, 10)}T23:59:59.999Z`).getTime();
        rows = rows.filter((transaction) => new Date(transaction.date).getTime() <= end);
    }
    if (params.accountId) {
        const txIds = new Set(data.splits.filter((s) => s.accountId === params.accountId).map((s) => s.transactionId));
        rows = rows.filter((transaction) => txIds.has(transaction.id));
    }
    if (params.q && params.q.trim()) {
        const needle = params.q.trim().toLowerCase();
        rows = rows.filter((transaction) => transaction.description.toLowerCase().includes(needle));
    }
    rows = rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime() || b.id - a.id);

    const offset = Math.max(0, Number(params.cursor ?? 0) || 0);
    const pageSize = Math.min(Math.max(rawLimit, 1), 200);
    const capped = rows.slice(offset, offset + pageSize);
    const idx = buildLedgerIndex(data);
    const items = capped.map((transaction) => serializeTransaction(data, transaction, idx));
    const nextOffset = offset + capped.length;
    return {
        data: items,
        pagination: {
            total: rows.length,
            page: Math.floor(offset / pageSize) + 1,
            limit: pageSize,
            totalPages: Math.max(1, Math.ceil(rows.length / pageSize)),
            nextCursor: nextOffset < rows.length ? String(nextOffset) : null,
            truncated: false,
        },
    };
}

export async function getTransaction(id: number) {
    const data = await load();
    const transaction = data.transactions.find((row) => row.id === id);
    if (!transaction) throw new ApiError(404, 'Transaction not found');
    return serializeTransaction(data, transaction);
}

interface SplitInput {
    accountId: number;
    amount: string | number;
    units?: string | number | null;
}

/**
 * API-shaped split parsing mirroring the server contract: integer-paise
 * amounts only, positive whole-number account ids, machine-readable codes.
 * `"12.50"` / `"abc"` are 400 INVALID_SPLIT, never rounded or zeroed.
 */
function parseLines(splits: SplitInput[]) {
    if (!Array.isArray(splits) || splits.length < 2) {
        throw new ApiError(400, 'A transaction needs at least two lines', 'INVALID_SPLIT');
    }
    return splits.map((split) => {
        if (!split || split.accountId === undefined) {
            throw new ApiError(400, 'Every split needs an accountId that is a positive whole number', 'INVALID_SPLIT');
        }
        const accountId = Number(split.accountId);
        if (!Number.isSafeInteger(accountId) || accountId <= 0) {
            throw new ApiError(400, 'Every split needs an accountId that is a positive whole number', 'INVALID_SPLIT');
        }
        const units =
            split.units === null || split.units === undefined || split.units === '' ? null : Number(split.units);
        if (units !== null && !Number.isFinite(units)) {
            throw new ApiError(400, 'Split units must be a number', 'INVALID_SPLIT');
        }
        return {
            accountId,
            amount: parseIntegerPaise(split.amount),
            units,
        };
    });
}

export async function createTransaction(body: Record<string, unknown>) {
    let createdNew = false;
    const serialized = await mutate((data) => {
        // a retry carrying the same idempotency key returns the original
        // transaction instead of posting a duplicate.
        const idempotencyKey =
            typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
                ? body.idempotencyKey.trim().slice(0, 200)
                : null;
        if (idempotencyKey) {
            const existing = data.transactions.find((row) => row.idempotencyKey === idempotencyKey);
            if (existing) return serializeTransaction(data, existing);
        }
        const transaction = postTransaction(
            data,
            {
                description: String(body.description ?? ''),
                date: body.date ? String(body.date) : new Date().toISOString(),
                status: body.status === 'DRAFT' ? 'DRAFT' : 'COMPLETED',
                tags: Array.isArray(body.tags) ? (body.tags as string[]) : [],
                source: normalizeTransactionSource(body.source ? String(body.source) : 'MANUAL'),
                idempotencyKey,
            },
            parseLines((body.splits ?? []) as SplitInput[]),
            { confirmLargeAmount: body.confirmLargeAmount === true },
        );
        createdNew = true;
        return serializeTransaction(data, transaction);
    });
    if (createdNew && serialized.status === 'COMPLETED') {
        await emitLedgerEvent('transaction.created', serialized.id);
        await emitLedgerEvent('transaction.completed', serialized.id);
    }
    return serialized;
}

export async function updateTransaction(id: number, body: Record<string, unknown>) {
    let becameCompleted = false;
    const serialized = await mutate((data) => {
        const transaction = data.transactions.find((row) => row.id === id);
        if (!transaction) throw new ApiError(404, 'Transaction not found', 'TRANSACTION_NOT_FOUND');
        if (transaction.status === 'VOIDED') {
            throw new ApiError(409, 'A voided transaction cannot be edited. Restore it first.', 'TRANSACTION_VOIDED');
        }
        // Validate replacement lines fully BEFORE mutating anything:
        // previously description/splits were overwritten first and the
        // zero-sum check ran last, so a rejected edit corrupted the ledger.
        let lines: ReturnType<typeof parseLines> | null = null;
        if (Array.isArray(body.splits)) {
            lines = parseLines(body.splits as SplitInput[]);
            if (lines.every((line) => line.amount === 0)) {
                throw new ApiError(400, 'Transaction splits cannot all be zero', 'INVALID_SPLIT');
            }
            for (const line of lines) {
                if (!data.accounts.some((account) => account.id === line.accountId)) {
                    throw new ApiError(400, 'Transaction line refers to an unknown account', 'ACCOUNT_NOT_FOUND');
                }
            }
            const total = lines.reduce((sum, line) => sum + line.amount, 0);
            if (total !== 0) throw new ApiError(400, 'Transaction splits must sum to zero', 'UNBALANCED_TRANSACTION');
            assertLargeAmountConfirmed(lines, body.confirmLargeAmount === true);
        }
        const prevStatus = transaction.status;
        const prevSnap = captureLocalSnapshot(data, transaction);
        if (body.description !== undefined) transaction.description = String(body.description).trim() || 'Transaction';
        if (body.date !== undefined) {
            transaction.date = resolveLocalTransactionDate(String(body.date), transaction.date);
        }
        if (body.status === 'DRAFT' || body.status === 'COMPLETED') transaction.status = body.status;
        if (Array.isArray(body.tags)) transaction.tags = (body.tags as string[]).map((tag) => String(tag).trim()).filter(Boolean);
        if (lines) {
            data.splits = data.splits.filter((split) => split.transactionId !== id);
            for (const line of lines) {
                data.splits.push({ id: nextId(data, 'split'), transactionId: id, accountId: line.accountId, amount: line.amount, units: line.units });
            }
        }
        transaction.updatedAt = new Date().toISOString();
        becameCompleted = prevStatus !== 'COMPLETED' && transaction.status === 'COMPLETED';
        const nextSnap = captureLocalSnapshot(data, transaction);
        const diff = diffLocalSnapshots(prevSnap, nextSnap);
        if (diff.hasChanges) {
            data.history.push({
                id: nextId(data, 'history'),
                transactionId: id,
                action: 'UPDATE',
                actor: 'USER',
                before: diff.before,
                after: diff.after,
                snapshot: null,
                createdAt: transaction.updatedAt,
            });
        }
        return serializeTransaction(data, transaction);
    });
    await emitLedgerEvent('transaction.updated', serialized.id);
    if (becameCompleted) {
        await emitLedgerEvent('transaction.completed', serialized.id);
    }
    return serialized;
}

export async function voidTransaction(id: number) {
    const result = await mutate((data) => {
        const transaction = data.transactions.find((row) => row.id === id);
        if (!transaction) throw new ApiError(404, 'Transaction not found');
        const prevSnap = captureLocalSnapshot(data, transaction);
        transaction.status = 'VOIDED';
        transaction.voidedAt = new Date().toISOString();
        transaction.updatedAt = transaction.voidedAt;
        const nextSnap = captureLocalSnapshot(data, transaction);
        const diff = diffLocalSnapshots(prevSnap, nextSnap);
        data.history.push({
            id: nextId(data, 'history'),
            transactionId: id,
            action: 'VOID',
            actor: 'USER',
            before: diff.hasChanges ? diff.before : null,
            after: diff.hasChanges ? diff.after : null,
            snapshot: null,
            createdAt: transaction.voidedAt,
        });
        data.reconciled = data.reconciled.filter((row) => !data.splits.some((split) => split.transactionId === id && split.id === row.splitId));
        return { success: true, id, status: 'VOIDED' };
    });
    await emitLedgerEvent('transaction.voided', id);
    return result;
}

export async function restoreTransaction(id: number) {
    const serialized = await mutate((data) => {
        const transaction = data.transactions.find((row) => row.id === id);
        if (!transaction) throw new ApiError(404, 'Transaction not found');
        const prevSnap = captureLocalSnapshot(data, transaction);
        transaction.status = 'COMPLETED';
        transaction.voidedAt = null;
        transaction.updatedAt = new Date().toISOString();
        const nextSnap = captureLocalSnapshot(data, transaction);
        const diff = diffLocalSnapshots(prevSnap, nextSnap);
        data.history.push({
            id: nextId(data, 'history'),
            transactionId: id,
            action: 'RESTORE',
            actor: 'USER',
            before: diff.hasChanges ? diff.before : null,
            after: diff.hasChanges ? diff.after : null,
            snapshot: null,
            createdAt: transaction.updatedAt,
        });
        return serializeTransaction(data, transaction);
    });
    await emitLedgerEvent('transaction.restored', serialized.id);
    return serialized;
}

export async function approveTransaction(id: number) {
    const serialized = await mutate((data) => {
        const transaction = data.transactions.find((row) => row.id === id);
        if (!transaction) throw new ApiError(404, 'Transaction not found');
        if (transaction.status !== 'DRAFT') throw new ApiError(409, 'Only a draft can be approved');
        const prevSnap = captureLocalSnapshot(data, transaction);
        transaction.status = 'COMPLETED';
        transaction.updatedAt = new Date().toISOString();
        const nextSnap = captureLocalSnapshot(data, transaction);
        const diff = diffLocalSnapshots(prevSnap, nextSnap);
        data.history.push({
            id: nextId(data, 'history'),
            transactionId: id,
            action: 'UPDATE',
            actor: 'USER',
            before: diff.hasChanges ? diff.before : null,
            after: diff.hasChanges ? diff.after : null,
            snapshot: null,
            createdAt: transaction.updatedAt,
        });
        return serializeTransaction(data, transaction);
    });
    await emitLedgerEvent('transaction.completed', serialized.id);
    return serialized;
}

export async function bulkTransactionAction(body: Record<string, unknown>) {
    const ids = Array.isArray(body.ids) ? (body.ids as unknown[]).map(Number).filter(Number.isFinite) : [];
    const action = String(body.action ?? '');
    if (ids.length === 0) throw new ApiError(400, 'Pick at least one transaction');
    if (action !== 'void' && action !== 'restore' && action !== 'approve') throw new ApiError(400, 'Unknown bulk action');
    const changedIds: number[] = [];
    const result = await mutate((data) => {
        let changed = 0;
        for (const id of ids) {
            const transaction = data.transactions.find((row) => row.id === id);
            if (!transaction) continue;
            if (action === 'void' && transaction.status !== 'VOIDED') {
                transaction.status = 'VOIDED';
                transaction.voidedAt = new Date().toISOString();
                transaction.updatedAt = transaction.voidedAt;
                changed += 1;
                changedIds.push(id);
            } else if (action === 'restore' && transaction.status === 'VOIDED') {
                transaction.status = 'COMPLETED';
                transaction.voidedAt = null;
                transaction.updatedAt = new Date().toISOString();
                changed += 1;
                changedIds.push(id);
            } else if (action === 'approve' && transaction.status === 'DRAFT') {
                transaction.status = 'COMPLETED';
                transaction.updatedAt = new Date().toISOString();
                changed += 1;
                changedIds.push(id);
            }
        }
        return { success: true, changed };
    });
    const eventName: LedgerEventName =
        action === 'void' ? 'transaction.voided' : action === 'restore' ? 'transaction.restored' : 'transaction.completed';
    for (const id of changedIds) {
        await emitLedgerEvent(eventName, id);
    }
    return result;
}

export async function transactionHistory(id: number) {
    const data = await load();
    return data.history
        .filter((row) => row.transactionId === id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id - a.id)
        .map((row) => ({
            id: row.id,
            action: row.action,
            actor: row.actor ?? 'USER',
            before: row.before ?? null,
            after: row.after ?? null,
            createdAt: row.createdAt,
            user: null,
        }));
}

export async function listCategories() {
    const data = await load();
    return data.categories.map(serializeCategory);
}

export async function createCategory(body: Record<string, unknown>) {
    const typed = String(body.name ?? '').trim();
    if (!typed) throw new ApiError(400, 'Category name is required');
    const type = ensureType(body.type);
    // "Mutual Fund" typed on any screen is the one catalog row, never a second copy.
    const def = findCategoryDef(type, typed);
    const key = def?.key ?? slugify(typed);
    const name = def?.name ?? typed;
    return mutate((data) => {
        const duplicate = data.categories.find((category) => categoryKeyOf(category) === key && category.type === type);
        if (duplicate) throw new ApiError(409, 'That category already exists');
        const category: CategoryDoc = {
            id: nextId(data, 'category'),
            name,
            type,
            key,
            isSystem: Boolean(def?.feature),
            color: null,
        };
        data.categories.push(category);
        return serializeCategory(category);
    });
}

export async function transactionDates() {
    const data = await load();
    const dates = new Set<string>();
    for (const tx of data.transactions) {
        if (tx.status !== 'VOIDED' && tx.date) {
            dates.add(tx.date.slice(0, 10));
        }
    }
    return [...dates].sort((a, b) => b.localeCompare(a));
}

export async function updateCategory(id: number, body: Record<string, unknown>) {
    return mutate((data) => {
        const category = data.categories.find((row) => row.id === id);
        if (!category) throw new ApiError(404, 'Category not found');
        if (body.name !== undefined) {
            const name = String(body.name).trim();
            if (!name) throw new ApiError(400, 'Category name is required');
            category.name = name;
        }
        if (body.type !== undefined) category.type = ensureType(body.type);
        return { id: category.id, name: category.name, type: category.type };
    });
}

export async function deleteCategory(id: number) {
    return mutate((data) => {
        const category = data.categories.find((row) => row.id === id);
        if (!category) throw new ApiError(404, 'Category not found');
        const feature = featureFor(category.type, categoryKeyOf(category));
        if (feature) throw new ApiError(409, `${category.name} is used by ${feature}. Rename or remove it there instead.`);
        data.categories = data.categories.filter((row) => row.id !== id);
        return { success: true };
    });
}

export async function ensureSeedCategories() {
    return mutate((data) => {
        if (data.categories.length > 0) return;
        for (const category of defaultCategories()) {
            data.categories.push({
                id: nextId(data, 'category'),
                name: category.name,
                type: category.type,
                key: category.key,
                isSystem: category.isSystem,
                color: null,
            });
        }
    });
}

export async function pricesFor(symbols: string[]) {
    const data = await load();
    const unique = [...new Set(symbols.map((symbol) => symbol.trim().toUpperCase()).filter(Boolean))];
    return unique.map((symbol) => {
        const stored = data.marketPrices.find((row) => row.symbol === symbol);
        const account = data.accounts.find((row) => (row.symbol ?? '').toUpperCase() === symbol && row.lastMarketPrice);
        if (stored) return { symbol, price: stored.price, lastUpdated: stored.lastUpdated, stale: false };
        if (account?.lastMarketPrice) return { symbol, price: account.lastMarketPrice, lastUpdated: account.lastMarketUpdate ?? account.createdAt, stale: true };
        return { symbol, price: null, lastUpdated: null, stale: true };
    });
}

export async function postTransfer(
    fromAccountId: number,
    toAccountId: number,
    amount: number,
    description: string,
    source = 'TRANSFER',
    sourceId: string | null = null,
    opts?: { confirmLargeAmount?: boolean },
) {
    return mutate((data) => {
        if (!data.accounts.some((account) => account.id === fromAccountId) || !data.accounts.some((account) => account.id === toAccountId)) {
            throw new ApiError(400, 'Unknown account', 'ACCOUNT_NOT_FOUND');
        }
        const transaction = postTransaction(
            data,
            { description, date: new Date().toISOString(), source, sourceId },
            [
                { accountId: fromAccountId, amount: -Math.abs(amount) },
                { accountId: toAccountId, amount: Math.abs(amount) },
            ],
            opts,
        );
        return serializeTransaction(data, transaction);
    });
}

/**
 * Post a balanced transaction from another module (recurring, splits, imports).
 * Callers whose amount was already confirmed at a human decision point
 * (template creation, expense entry, import preview) pass
 * `confirmLargeAmount: true`; the H1 guard otherwise applies here too.
 */
export function postLines(
    data: Db,
    input: { description: string; date: string; tags?: string[]; source?: string; sourceId?: string | null; status?: 'COMPLETED' | 'DRAFT' },
    lines: { accountId: number; amount: number }[],
    opts?: { confirmLargeAmount?: boolean },
) {
    const transaction = postTransaction(data, input, lines, opts);
    return serializeTransaction(data, transaction);
}

export async function listTransactionSources() {
    const data = await load();
    const counts = new Map<string, number>();
    for (const tx of data.transactions) {
        if (tx.status === 'VOIDED') continue;
        const source = normalizeTransactionSource(tx.source);
        counts.set(source, (counts.get(source) ?? 0) + 1);
    }
    return {
        data: [...counts.entries()]
            .map(([source, count]) => ({
                source,
                label: transactionSourceLabel(source),
                count,
            }))
            .sort((a, b) => b.count - a.count),
    };
}

export async function listTransactionDrafts() {
    const data = await load();
    const drafts = data.transactions
        .filter((tx) => tx.status === 'DRAFT')
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime() || b.id - a.id)
        .slice(0, 200);
    const counts = new Map<string, number>();
    for (const draft of drafts) {
        const key = normalizeTransactionSource(draft.source);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const idx = buildLedgerIndex(data);
    return {
        data: drafts.map((draft) => serializeTransaction(data, draft, idx)),
        total: drafts.length,
        bySource: [...counts.entries()].map(([source, count]) => ({
            source,
            label: transactionSourceLabel(source),
            count,
        })),
    };
}

export async function listTransactionTags() {
    const data = await load();
    const counts = new Map<string, number>();
    for (const tx of data.transactions) {
        if (tx.status === 'VOIDED') continue;
        for (const tag of tx.tags ?? []) {
            const clean = tag.trim();
            if (clean) counts.set(clean, (counts.get(clean) ?? 0) + 1);
        }
    }
    return {
        data: [...counts.entries()]
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    };
}

export async function setManualPrice(symbol: string, price: number) {
    return mutate((data) => {
        const upper = symbol.trim().toUpperCase();
        if (!upper) throw new ApiError(400, 'Symbol is required');
        if (!Number.isFinite(price) || price <= 0) throw new ApiError(400, 'Price must be a positive number');
        const now = new Date().toISOString();
        const existing = data.marketPrices.find((row) => row.symbol === upper);
        if (existing) {
            existing.price = price;
            existing.lastUpdated = now;
        } else {
            data.marketPrices.push({ symbol: upper, price, lastUpdated: now });
        }
        data.accounts.filter((account) => (account.symbol ?? '').toUpperCase() === upper).forEach((account) => {
            account.lastMarketPrice = price;
            account.lastMarketUpdate = now;
        });
        return { symbol: upper, price, lastUpdated: now };
    });
}

export interface TickerMatch {
    symbol: string;
    name: string | null;
    exchange: string | null;
    instrumentType: string | null;
}

const SEARCHABLE_TYPES = new Set(['EQUITY', 'ETF', 'MUTUALFUND', 'CRYPTOCURRENCY', 'INDEX', 'CURRENCY', 'FUTURE']);

function searchText(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Yahoo's search payload in the rows the picker shows. Pure, so the rules are testable offline. */
export function tickerMatchesFromSearch(payload: unknown, limit = 8): TickerMatch[] {
    const quotes = (payload as { quotes?: unknown } | null)?.quotes;
    if (!Array.isArray(quotes)) return [];

    const seen = new Set<string>();
    const matches: TickerMatch[] = [];
    for (const quote of quotes) {
        if (matches.length >= limit) break;
        if (!quote || typeof quote !== 'object') continue;
        const row = quote as Record<string, unknown>;
        const symbol = searchText(row.symbol);
        if (!symbol) continue;
        const upper = symbol.toUpperCase();
        if (seen.has(upper)) continue;
        const instrumentType = searchText(row.quoteType)?.toUpperCase() ?? null;
        if (instrumentType && !SEARCHABLE_TYPES.has(instrumentType)) continue;
        seen.add(upper);
        matches.push({
            symbol: upper,
            name: searchText(row.longname) ?? searchText(row.shortname),
            exchange: searchText(row.exchDisp) ?? searchText(row.exchange),
            instrumentType,
        });
    }
    return matches;
}

/** Finds a ticker from a company or fund name, so a holding can be added without knowing its suffix. */
export async function searchTickers(query: string, limit = 8): Promise<TickerMatch[]> {
    const trimmed = query.trim();
    if (!trimmed) throw new ApiError(400, 'Type at least one letter to search.');
    if (trimmed.length > 48) throw new ApiError(400, 'Search text is too long.');

    if (typeof fetch !== 'function') {
        throw new ApiError(503, 'This device cannot reach Yahoo Finance. Type the ticker instead.');
    }

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 4500) : null;
    try {
        const res = await fetch(
            `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(trimmed)}&quotesCount=${limit * 2}&newsCount=0`,
            controller ? { signal: controller.signal } : undefined,
        );
        if (!res.ok) throw new ApiError(502, 'Yahoo Finance search is unavailable right now. Type the ticker instead.');
        return tickerMatchesFromSearch((await res.json()) as unknown, limit);
    } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(502, 'Yahoo Finance search is unavailable right now. Type the ticker instead.');
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export async function lookupSymbol(symbol: string) {
    const upper = symbol.trim().toUpperCase();
    if (!/^[A-Za-z0-9.\-^]{1,16}$/.test(upper)) {
        throw new ApiError(400, 'That does not look like a Yahoo Finance ticker.');
    }
    const data = await load();
    const stored = data.marketPrices.find((row) => row.symbol === upper);
    const matched = data.accounts.find((account) => (account.symbol ?? '').toUpperCase() === upper);
    if (stored || matched) {
        return {
            symbol: upper,
            name: matched?.name ?? upper,
            currency: 'INR',
            exchange: null,
            instrumentType: matched?.subType ?? null,
            price: stored?.price ?? matched?.lastMarketPrice ?? null,
        };
    }

    if (typeof fetch === 'function') {
        try {
            const controller = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = controller ? setTimeout(() => controller.abort(), 4500) : null;
            const res = await fetch(
                `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(upper)}?range=1d&interval=1d`,
                controller ? { signal: controller.signal } : undefined,
            );
            if (timer) clearTimeout(timer);
            if (res.ok) {
                const payload = (await res.json()) as {
                    chart?: { result?: { meta?: { longName?: string; shortName?: string; currency?: string; fullExchangeName?: string; exchangeName?: string; instrumentType?: string; regularMarketPrice?: number; chartPreviousClose?: number } }[] };
                };
                const meta = payload.chart?.result?.[0]?.meta;
                if (meta && (meta.longName || meta.shortName || meta.regularMarketPrice !== undefined)) {
                    return {
                        symbol: upper,
                        name: meta.longName || meta.shortName || null,
                        currency: meta.currency ?? null,
                        exchange: meta.fullExchangeName || meta.exchangeName || null,
                        instrumentType: meta.instrumentType ?? null,
                        price: typeof meta.regularMarketPrice === 'number'
                            ? meta.regularMarketPrice
                            : typeof meta.chartPreviousClose === 'number'
                                ? meta.chartPreviousClose
                                : null,
                    };
                }
            }
        } catch {
            // Fall through to 404 when offline or symbol cannot be resolved.
        }
    }

    throw new ApiError(404, `No cached or live price found for "${upper}". You can still save it and enter a price manually.`);
}
