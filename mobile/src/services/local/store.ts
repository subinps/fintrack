import { Platform } from 'react-native';
import { canonicalSubType, findCategoryDef, slugify } from '../../lib/categories';
import * as SecureStore from '../../lib/secureStore';

/**
 * The local (no server) data store.
 *
 * Every document is plain JSON so the same engine runs on the phone (expo-sqlite
 * key/value table) and in the browser (localStorage). Money is always integer
 * paise, never a float.
 */

export type AccountType = 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE' | 'EQUITY';
export type TxStatus = 'DRAFT' | 'COMPLETED' | 'VOIDED';

export interface AccountDoc {
    id: number;
    name: string;
    type: AccountType;
    subType?: string | null;
    currency: string;
    isArchived: boolean;
    interestRate?: number | null;
    dueDate?: string | null;
    symbol?: string | null;
    units?: number | null;
    averageBuyPrice?: number | null;
    lastMarketPrice?: number | null;
    lastMarketUpdate?: string | null;
    creditLimit?: number | null;
    minimumDue?: number | null;
    loanPrincipalPaise?: number | null;
    tenureMonths?: number | null;
    emiPaise?: number | null;
    creditLimitPaise?: number | null;
    statementDay?: number | null;
    dueDay?: number | null;
    notes?: string | null;
    createdAt: string;
}

export interface CategoryDoc {
    id: number;
    name: string;
    type: AccountType;
    color?: string | null;
    /** Canonical key a feature matches on; older rows fall back to their name. */
    key?: string | null;
    /** A feature owns this row: renaming or deleting it would break that screen. */
    isSystem?: boolean;
}

export interface TransactionDoc {
    id: number;
    date: string;
    description: string;
    notes?: string | null;
    status: TxStatus;
    tags: string[];
    source: string;
    sourceId?: string | null;
    createdAt: string;
    updatedAt: string;
    voidedAt?: string | null;
}

export interface SplitDoc {
    id: number;
    transactionId: number;
    accountId: number;
    amount: number;
    units?: number | null;
}

export interface MarketPriceDoc {
    symbol: string;
    price: number;
    lastUpdated: string;
}

export interface BudgetDoc {
    id: string;
    name: string;
    period: 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'CUSTOM';
    type: 'FIXED' | 'PERCENT_INCOME' | 'ZERO_BASED' | 'ENVELOPE';
    startDate: string;
    endDate: string | null;
    rollover: boolean;
    rolloverCapPaise: string | null;
    notes: string | null;
    createdAt: string;
}

export interface BudgetItemDoc {
    id: string;
    budgetId: string;
    name: string;
    accountId: number | null;
    tag: string | null;
    amountPaise: string;
    percent: number | null;
    parentId: string | null;
    alertAt: number[];
    createdAt: string;
}

export interface GoalDoc {
    id: string;
    name: string;
    targetAmountPaise: string;
    targetDate: string | null;
    linkedAccountId: number | null;
    recurringRuleId: string | null;
    manualSavedPaise: string;
    status: string;
    notes: string | null;
    createdAt: string;
}

export interface RecurringRuleDoc {
    id: string;
    name: string;
    template: { description: string; lines: { accountId: number; amountPaise: string; units?: string | null }[] };
    rrule: string;
    timezone: string;
    startDate: string;
    endDate: string | null;
    maxRuns: number | null;
    mode: 'AUTO_POST' | 'CONFIRM';
    catchUp: 'ALL' | 'LATEST' | 'SKIP';
    weekendPolicy: 'SAME' | 'PREV_BUSINESS' | 'NEXT_BUSINESS';
    amountMode: 'FIXED' | 'ASK' | 'FORMULA';
    formula: Record<string, unknown> | null;
    nextRunAt: string;
    isActive: boolean;
    remindDaysBefore: number;
    runCount: number;
    lastRunAt: string | null;
    createdAt: string;
}

export interface RecurringOccurrenceDoc {
    id: string;
    ruleId: string;
    dueDate: string;
    status: 'POSTED' | 'PENDING' | 'SKIPPED' | 'FAILED';
    transactionId: number | null;
    amountPaise: string | null;
    note: string | null;
    error: string | null;
    postedAt: string | null;
}

export interface SplitGroupDoc {
    id: string;
    name: string;
    emoji?: string | null;
    postingMode?: 'DRAFT' | 'AUTO' | 'APPROVE';
    createdBy: number;
    createdAt: string;
}

export interface SplitMemberDoc {
    id: string;
    groupId: string;
    accountId: number | null;
    email?: string | null;
    name: string;
    isSelf: boolean;
}

export interface SplitExpenseDoc {
    id: string;
    groupId: string;
    entryType?: 'EXPENSE' | 'ASSET' | 'LIABILITY' | 'INCOME';
    description: string;
    amountPaise: string;
    date: string;
    paidByMemberId: string;
    category: string | null;
    accountId?: number | null;
    categoryAccountId?: number | null;
    transactionId: number | null;
    createdAt: string;
}

export interface SplitShareDoc {
    id: string;
    expenseId: string;
    memberId: string;
    amountPaise: string;
}

export interface SplitSettlementDoc {
    id: string;
    groupId: string;
    fromMemberId: string;
    toMemberId: string;
    amountPaise: string;
    date: string;
    note: string | null;
    accountId?: number | null;
    transactionId: number | null;
}

export interface NotificationDoc {
    id: number;
    type: string;
    title: string;
    body: string;
    href: string | null;
    readAt: string | null;
    createdAt: string;
}

export interface HistoryDoc {
    id: number;
    transactionId: number;
    action: string;
    snapshot: string | null;
    createdAt: string;
}

export interface TaxProfileDoc {
    regime: string;
    fiscalYearStartMonth: number;
    deductions: { label: string; tag: string; limitPaise: string }[];
    notes: string | null;
}

export interface ImportRuleDoc {
    id: string;
    name: string;
    matchType: 'CONTAINS' | 'EQUALS' | 'REGEX';
    pattern: string;
    accountId: number;
    priority: number;
    active: boolean;
}

export interface ImportViewDoc {
    id: string;
    name: string;
    columns: Record<string, string>;
    dateFormat?: string | null;
    createdAt: string;
}

export interface ReconciledDoc {
    splitId: number;
    reconciledAt: string;
    statementRunId: string | null;
}

export interface BudgetPlanDoc {
    id: string;
    name: string;
    period: 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'CUSTOM';
    mode: 'PERCENT' | 'FIXED' | 'HYBRID';
    anchorMonth: string;
    rolloverDefault: boolean;
    version: number;
    customStart: string | null;
    customEnd: string | null;
    deletedAt: string | null;
    createdAt: string;
}

export interface BudgetLineDoc {
    id: string;
    planId: string;
    parentId: string | null;
    accountIds: number[];
    label: string | null;
    percent: number | null;
    targetPaise: string;
    rollover: boolean;
    rolloverCapPaise: string | null;
    order: number;
    notes: string | null;
}

export interface PlanWeekDoc {
    id: string;
    planId: string;
    monthKey: string;
    weekIndex: number;
    weekStart: string;
    incomePaise: string;
}

export interface PlanWarningDoc {
    id: string;
    planId: string;
    lineId: string | null;
    lineLabel: string | null;
    level: string;
    monthKey: string;
    acknowledgedAt: string | null;
    createdAt: string;
}

export interface Db {
    version: number;
    accounts: AccountDoc[];
    categories: CategoryDoc[];
    transactions: TransactionDoc[];
    splits: SplitDoc[];
    marketPrices: MarketPriceDoc[];
    budgets: BudgetDoc[];
    budgetItems: BudgetItemDoc[];
    budgetPlans?: BudgetPlanDoc[];
    budgetLines?: BudgetLineDoc[];
    planWeeks?: PlanWeekDoc[];
    planWarnings?: PlanWarningDoc[];
    goals: GoalDoc[];
    recurringRules: RecurringRuleDoc[];
    recurringOccurrences: RecurringOccurrenceDoc[];
    splitGroups: SplitGroupDoc[];
    splitMembers: SplitMemberDoc[];
    splitExpenses: SplitExpenseDoc[];
    splitShares: SplitShareDoc[];
    splitSettlements: SplitSettlementDoc[];
    notifications: NotificationDoc[];
    history: HistoryDoc[];
    taxProfile: TaxProfileDoc | null;
    importRules: ImportRuleDoc[];
    importViews?: ImportViewDoc[];
    reconciled: ReconciledDoc[];
    sequences: Record<string, number>;
    meta: Record<string, string>;
}

export const SCHEMA_VERSION = 1;
const ROOT_KEY = 'fynd.local.v1';
const DB_NAME = 'fynd_money.db';
const SQLCIPHER_KEY_STORE_NAME = 'fynd_sqlcipher_key_v1';
const HEX_KEY_RE = /^[0-9a-f]{64}$/i;
const LEGACY_V0_TABLES = ['accounts', 'transactions', 'transaction_splits', 'categories', 'settings'] as const;

/** Old local ledgers stored category names and kept a copy per screen; fold them
 *  onto the canonical key so a feature has exactly one row to match. */
function normaliseCategoryKeys(data: Db): Db {
    const seen = new Map<string, CategoryDoc>();
    for (const category of data.categories) {
        const key = category.key || canonicalSubType(category.type, category.name) || slugify(category.name);
        const scoped = `${category.type}:${key}`;
        const def = findCategoryDef(category.type, key);
        const existing = seen.get(scoped);
        if (existing) {
            if (!existing.isSystem && (category.isSystem || def?.feature)) existing.isSystem = true;
            continue;
        }
        seen.set(scoped, {
            ...category,
            key,
            isSystem: Boolean(category.isSystem) || Boolean(def?.feature),
        });
    }
    data.categories = Array.from(seen.values());
    for (const account of data.accounts) {
        if (!account.subType) continue;
        account.subType = canonicalSubType(account.type, account.subType);
    }
    return data;
}

const emptyDb = (): Db => ({
    version: SCHEMA_VERSION,
    accounts: [],
    categories: [],
    transactions: [],
    splits: [],
    marketPrices: [],
    budgets: [],
    budgetItems: [],
    budgetPlans: [],
    budgetLines: [],
    planWeeks: [],
    planWarnings: [],
    goals: [],
    recurringRules: [],
    recurringOccurrences: [],
    splitGroups: [],
    splitMembers: [],
    splitExpenses: [],
    splitShares: [],
    splitSettlements: [],
    notifications: [],
    history: [],
    taxProfile: null,
    importRules: [],
    importViews: [],
    reconciled: [],
    sequences: {},
    meta: {},
});

let memory: Db | null = null;
let loading: Promise<Db> | null = null;
let writeChain: Promise<void> = Promise.resolve();

type Kb = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };

interface NativeSqliteHandle {
    execAsync(source: string): Promise<void>;
    getFirstAsync<T = Record<string, unknown>>(source: string, params?: unknown[]): Promise<T | null>;
    getAllAsync<T = Record<string, unknown>>(source: string, params?: unknown[]): Promise<T[]>;
    runAsync(source: string, params?: unknown[]): Promise<unknown>;
    closeAsync(): Promise<void>;
}

let kb: Kb | null = null;
let nativeDbPromise: Promise<NativeSqliteHandle> | null = null;
let migratedLegacyTables = new Map<string, Record<string, unknown>[]>();

export function takeMigratedLegacyTable(table: string): Record<string, unknown>[] | null {
    const rows = migratedLegacyTables.get(table);
    if (!rows) return null;
    migratedLegacyTables.delete(table);
    return rows;
}

function generateRandomHexKey(): string {
    const bytes = new Uint8Array(32);
    const cryptoApi = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } }).crypto;
    if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
        throw new Error('CSPRNG unavailable for local database encryption');
    }
    cryptoApi.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function getOrCreateSqlCipherHexKey(): Promise<string> {
    const existing = await SecureStore.getItemAsync(SQLCIPHER_KEY_STORE_NAME);
    if (existing && HEX_KEY_RE.test(existing)) {
        return existing.toLowerCase();
    }
    const created = generateRandomHexKey();
    await SecureStore.setItemAsync(SQLCIPHER_KEY_STORE_NAME, created);
    return created;
}

async function applySqlCipherKey(database: NativeSqliteHandle, hexKey: string): Promise<void> {
    if (!HEX_KEY_RE.test(hexKey)) {
        throw new Error('Invalid SQLCipher hex key format');
    }
    await database.execAsync(`PRAGMA key = "x'${hexKey}'";`);
}

async function migratePlaintextDatabase(
    sqlite: {
        openDatabaseAsync(name: string): Promise<NativeSqliteHandle>;
        deleteDatabaseAsync(name: string): Promise<void>;
    },
    hexKey: string,
): Promise<NativeSqliteHandle> {
    let rawRootValue: string | null = null;
    const legacySnapshot = new Map<string, Record<string, unknown>[]>();
    const legacy = await sqlite.openDatabaseAsync(DB_NAME);
    try {
        const rootRow = await legacy.getFirstAsync<{ value?: string }>(
            'SELECT value FROM local_store WHERE key = ?',
            [ROOT_KEY],
        ).catch(() => null);
        if (rootRow?.value) {
            rawRootValue = rootRow.value;
        } else {
            for (const table of LEGACY_V0_TABLES) {
                const rows = await legacy.getAllAsync(`SELECT * FROM ${table}`).catch(() => []);
                if (rows.length > 0) legacySnapshot.set(table, rows);
            }
        }
    } finally {
        await legacy.closeAsync().catch(() => undefined);
    }

    await sqlite.deleteDatabaseAsync(DB_NAME);

    const encrypted = await sqlite.openDatabaseAsync(DB_NAME);
    await applySqlCipherKey(encrypted, hexKey);
    await encrypted.getFirstAsync('SELECT count(*) AS cnt FROM sqlite_master;');
    await encrypted.execAsync('CREATE TABLE IF NOT EXISTS local_store (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);');
    if (rawRootValue !== null) {
        await encrypted.runAsync('INSERT OR REPLACE INTO local_store (key, value) VALUES (?, ?)', [
            ROOT_KEY,
            rawRootValue,
        ]);
    }
    if (legacySnapshot.size > 0) {
        migratedLegacyTables = legacySnapshot;
    }
    return encrypted;
}

export async function openEncryptedNativeDb(): Promise<NativeSqliteHandle> {
    if (nativeDbPromise) return nativeDbPromise;
    nativeDbPromise = (async () => {
        const sqlite = require('expo-sqlite') as {
            openDatabaseAsync(name: string): Promise<NativeSqliteHandle>;
            deleteDatabaseAsync(name: string): Promise<void>;
        };
        const hexKey = await getOrCreateSqlCipherHexKey();
        const database = await sqlite.openDatabaseAsync(DB_NAME);
        await applySqlCipherKey(database, hexKey);
        try {
            await database.getFirstAsync('SELECT count(*) AS cnt FROM sqlite_master;');
            await database.execAsync('CREATE TABLE IF NOT EXISTS local_store (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);');
            return database;
        } catch {
            await database.closeAsync().catch(() => undefined);
            return migratePlaintextDatabase(sqlite, hexKey);
        }
    })();
    nativeDbPromise.catch(() => {
        nativeDbPromise = null;
    });
    return nativeDbPromise;
}

function nativeKb(): Kb {
    // Required lazily: the web bundle has no expo-sqlite implementation.
    return {
        async getItem(key: string) {
            const database = await openEncryptedNativeDb();
            const row = await database.getFirstAsync<{ value?: string }>('SELECT value FROM local_store WHERE key = ?', [key]);
            return row?.value ?? null;
        },
        async setItem(key: string, value: string) {
            const database = await openEncryptedNativeDb();
            await database.runAsync('INSERT OR REPLACE INTO local_store (key, value) VALUES (?, ?)', [key, value]);
        },
    };
}

function webKb(): Kb {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    return {
        async getItem(key: string) {
            try {
                return storage?.getItem(key) ?? null;
            } catch {
                return null;
            }
        },
        async setItem(key: string, value: string) {
            try {
                storage?.setItem(key, value);
            } catch {
                // Quota: the in-memory copy stays authoritative for this session.
            }
        },
    };
}

export function storeBackend(): Kb {
    if (!kb) kb = Platform.OS === 'web' ? webKb() : nativeKb();
    return kb;
}

/** Test seam: run the whole engine against a throwaway in-memory database. */
export function useTestBackend(initial?: Partial<Db>): void {
    memory = { ...emptyDb(), ...(initial ?? {}) };
    loading = Promise.resolve(memory);
    kb = { getItem: async () => null, setItem: async () => undefined };
}

export function replaceBackend(next: Kb | null): void {
    kb = next;
    nativeDbPromise = null;
    migratedLegacyTables.clear();
    memory = null;
    loading = null;
}

/** Wipe all cached local-mode data (memory, encrypted SQLite/localStorage, key, pending writes). */
export async function wipeLocalStore(): Promise<void> {
    memory = null;
    loading = null;
    migratedLegacyTables.clear();
    await writeChain.catch(() => undefined);
    if (Platform.OS === 'web') {
        try {
            (globalThis as { localStorage?: Storage }).localStorage?.removeItem(ROOT_KEY);
        } catch {
            // Ignore storage access errors
        }
        return;
    }
    const existingPromise = nativeDbPromise;
    nativeDbPromise = null;
    kb = null;
    try {
        if (existingPromise) {
            const opened = await existingPromise.catch(() => null);
            await opened?.closeAsync().catch(() => undefined);
        }
        const sqlite = require('expo-sqlite') as {
            deleteDatabaseAsync(name: string): Promise<void>;
        };
        await sqlite.deleteDatabaseAsync(DB_NAME);
        await SecureStore.deleteItemAsync(SQLCIPHER_KEY_STORE_NAME);
    } catch {
        await SecureStore.deleteItemAsync(SQLCIPHER_KEY_STORE_NAME).catch(() => undefined);
        await storeBackend().setItem(ROOT_KEY, JSON.stringify(emptyDb())).catch(() => undefined);
    }
}

export async function load(): Promise<Db> {
    if (memory) return memory;
    if (loading) return loading;
    loading = (async () => {
        const raw = await storeBackend().getItem(ROOT_KEY);
        let data = emptyDb();
        if (raw) {
            try {
                const parsed = JSON.parse(raw) as Partial<Db>;
                data = { ...data, ...parsed } as Db;
                data.sequences = parsed.sequences ?? {};
                data.meta = parsed.meta ?? {};
                data = normaliseCategoryKeys(data);
            } catch {
                data.meta = { corrupt: '1' };
            }
        }
        memory = data;
        return data;
    })();
    return loading;
}

/** Persist after a write. Serialised so two writes cannot interleave. */
export function persist(): Promise<void> {
    const snapshot = memory;
    if (!snapshot) return Promise.resolve();
    writeChain = writeChain.then(async () => {
        try {
            await storeBackend().setItem(ROOT_KEY, JSON.stringify(snapshot));
        } catch {
            // A failed write keeps the in-memory copy; the next write retries.
        }
    });
    return writeChain;
}

export async function mutate<T>(fn: (data: Db) => T | Promise<T>): Promise<T> {
    const data = await load();
    const result = await fn(data);
    await persist();
    return result;
}

export function nextId(data: Db, sequence: string): number {
    const value = (data.sequences[sequence] ?? 0) + 1;
    data.sequences[sequence] = value;
    return value;
}

let stringCounter = 0;
export function nextKey(prefix: string): string {
    stringCounter += 1;
    return `${prefix}_${Date.now().toString(36)}${stringCounter.toString(36)}`;
}

export function money(value: number | string | bigint | null | undefined): number {
    if (value === null || value === undefined) return 0;
    const numeric = typeof value === 'bigint' ? Number(value) : Number(value);
    return Number.isFinite(numeric) ? Math.round(numeric) : 0;
}

/** Paise as the API represents them: an integer string. */
export function paise(value: number | string | bigint | null | undefined): string {
    if (value === null || value === undefined) return '0';
    const numeric = typeof value === 'bigint' ? value : BigInt(Math.round(Number(value) || 0));
    return numeric.toString();
}
