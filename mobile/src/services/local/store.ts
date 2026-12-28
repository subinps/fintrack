import { Platform } from 'react-native';
import { canonicalSubType, findCategoryDef, slugify } from '../../lib/categories';
import { getSecureRandomBytes } from '../../lib/secureRandom';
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
    hardDeletedAt?: string | null;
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
    /** Client-generated key: a retry with the same key returns this row instead of duplicating it. */
    idempotencyKey?: string | null;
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
    accountIds?: number[];
    categoryKeys?: string[];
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
    baselineBalancePaise?: string | null;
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
    attachmentIds?: string[];
    createdAt: string;
}

export interface AttachmentDoc {
    id: string;
    transactionId: number | null;
    splitExpenseId: string | null;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    localUri: string;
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
    actor?: string;
    before?: Record<string, unknown> | null;
    after?: Record<string, unknown> | null;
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
    /** Canonical category keys (Account.subType) tracked dynamically. */
    categoryKeys?: string[];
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

export interface AutomationDoc {
    id: string;
    name: string;
    description: string | null;
    triggerType: 'MANUAL' | 'SCHEDULE' | 'EVENT' | 'WEBHOOK';
    triggerConfig: { cron?: string; events?: string[] };
    script: string;
    variables: Record<string, string | number>;
    secretKeys: string[];
    isActive: boolean;
    failCount: number;
    lastRunAt: string | null;
    lastRunStatus: 'OK' | 'FAILED' | 'DRY_RUN' | 'SKIPPED' | null;
    archivedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface AutomationRunDoc {
    id: string;
    automationId: string;
    trigger: string;
    status: 'OK' | 'FAILED' | 'DRY_RUN' | 'SKIPPED';
    logs: string[];
    error: string | null;
    transactionIds: number[];
    durationMs: number;
    isDryRun: boolean;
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
    attachments?: AttachmentDoc[];
    automations?: AutomationDoc[];
    automationRuns?: AutomationRunDoc[];
    sequences: Record<string, number>;
    meta: Record<string, string>;
}

export const SCHEMA_VERSION = 1;
const ROOT_KEY = 'fynd.local.v1';
/** Rolling copy of the last payload that persisted successfully. */
const BAK_KEY = 'fynd.local.v1.bak';
/** Corrupt payloads are moved here instead of being overwritten. */
const QUARANTINE_PREFIX = 'fynd.local.v1.quarantine.';
const DB_NAME = 'fynd_money.db';
const SQLCIPHER_KEY_STORE_NAME = 'fynd_sqlcipher_key_v1';
const HEX_KEY_RE = /^[0-9a-f]{64}$/i;

/**
 * API-shaped error mirroring the server's `{ error, code }` contract.
 * Defined here (not in ledger.ts) so the store's strict money parsing can
 * throw it without a circular import; ledger.ts re-exports it.
 */
export class ApiError extends Error {
    status: number;
    code?: string;
    details?: Record<string, unknown>;
    constructor(status: number, message: string, code?: string, details?: Record<string, unknown>) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

/** Why the on-device ledger needs the user's attention before it can be trusted. */
export type StoreRecoveryKind = 'corrupt' | 'key-mismatch' | 'persist-failed';

export interface StoreRecoveryState {
    kind: StoreRecoveryKind;
    detail: string;
    at: string;
    /** Kv key holding the quarantined raw payload, or the quarantined DB file path. */
    quarantineKey?: string;
    /** A rolling backup payload exists and can be restored. */
    hasBackup: boolean;
}

let recoveryState: StoreRecoveryState | null = null;
const recoveryListeners = new Set<() => void>();

export function getStoreRecoveryState(): StoreRecoveryState | null {
    return recoveryState;
}

export function subscribeStoreRecovery(listener: () => void): () => void {
    recoveryListeners.add(listener);
    return () => {
        recoveryListeners.delete(listener);
    };
}

function setRecoveryState(next: StoreRecoveryState | null): void {
    recoveryState = next;
    recoveryListeners.forEach((listener) => {
        try {
            listener();
        } catch {
            // A broken listener must not break store recovery bookkeeping.
        }
    });
}

export function clearStoreRecoveryState(): void {
    setRecoveryState(null);
}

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
    attachments: [],
    sequences: {},
    meta: {},
});

let memory: Db | null = null;
let loading: Promise<Db> | null = null;
let writeChain: Promise<void> = Promise.resolve();
/** Serialises mutate() so two writers cannot interleave snapshot/rollback. */
let mutateChain: Promise<unknown> = Promise.resolve();
/** Last payload known to be durably stored; rotated into the .bak slot on the next persist. */
let lastGoodPayload: string | null = null;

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

function generateRandomHexKey(): string {
    const bytes = getSecureRandomBytes(32);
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
            // DB exists on disk without matching SecureStore key (e.g. key store cleared):
            // quarantine the unreadable file instead of deleting it - if the
            // key ever comes back (restore, keychain sync) the ledger is recoverable,
            // and the user is told via the recovery surface rather than finding an
            // empty ledger. Never fall back to plaintext storage.
            console.warn('[fynd] Encrypted local database key is missing or mismatched; quarantining local encrypted store and starting fresh.');
            await database.closeAsync().catch(() => undefined);
            const quarantinedPath = await quarantineNativeDbFile();
            if (!quarantinedPath) {
                // No file access (web/test harness): deletion is the only way to
                // avoid a crash loop, but the recovery state still surfaces it.
                await sqlite.deleteDatabaseAsync(DB_NAME);
            }
            setRecoveryState({
                kind: 'key-mismatch',
                detail: quarantinedPath
                    ? 'The encrypted on-device ledger could not be opened with the key stored on this device. The unreadable database file was kept aside instead of deleted.'
                    : 'The encrypted on-device ledger could not be opened with the key stored on this device and had to be reset.',
                at: new Date().toISOString(),
                quarantineKey: quarantinedPath ?? undefined,
                hasBackup: false,
            });
            const fresh = await sqlite.openDatabaseAsync(DB_NAME);
            await applySqlCipherKey(fresh, hexKey);
            await fresh.getFirstAsync('SELECT count(*) AS cnt FROM sqlite_master;');
            await fresh.execAsync('CREATE TABLE IF NOT EXISTS local_store (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);');
            return fresh;
        }
    })();
    nativeDbPromise.catch(() => {
        nativeDbPromise = null;
    });
    return nativeDbPromise;
}

/** Move the unreadable SQLite file aside. Returns the new path, or null when file access is unavailable. */
async function quarantineNativeDbFile(): Promise<string | null> {
    try {
        const FileSystem = require('expo-file-system') as {
            documentDirectory?: string | null;
            moveAsync?: (options: { from: string; to: string }) => Promise<void>;
        };
        if (!FileSystem.documentDirectory || !FileSystem.moveAsync) return null;
        const from = `${FileSystem.documentDirectory}SQLite/${DB_NAME}`;
        const to = `${FileSystem.documentDirectory}SQLite/${DB_NAME}.quarantine-${Date.now()}`;
        await FileSystem.moveAsync({ from, to });
        return to;
    } catch {
        return null;
    }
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
            // Quota failures must surface: silently keeping the in-memory
            // copy authoritative loses hours of entries on reload with no warning.
            // persist() turns this throw into a rollback + recovery banner.
            storage?.setItem(key, value);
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
    lastGoodPayload = null;
    setRecoveryState(null);
    kb = { getItem: async () => null, setItem: async () => undefined };
}

export function replaceBackend(next: Kb | null): void {
    kb = next;
    nativeDbPromise = null;
    memory = null;
    loading = null;
    lastGoodPayload = null;
    setRecoveryState(null);
}

/** Wipe all cached local-mode data (memory, encrypted SQLite/localStorage, key, pending writes). */
export async function wipeLocalStore(): Promise<void> {
    memory = null;
    loading = null;
    lastGoodPayload = null;
    setRecoveryState(null);
    await writeChain.catch(() => undefined);
    if (Platform.OS === 'web') {
        try {
            const storage = (globalThis as { localStorage?: Storage }).localStorage;
            storage?.removeItem(ROOT_KEY);
            storage?.removeItem(BAK_KEY);
            // Quarantined payloads are still the user's ledger data; a wipe removes them too.
            if (storage) {
                const doomed: string[] = [];
                for (let i = 0; i < storage.length; i += 1) {
                    const key = storage.key(i);
                    if (key && key.startsWith(QUARANTINE_PREFIX)) doomed.push(key);
                }
                doomed.forEach((key) => storage.removeItem(key));
            }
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
    } finally {
        try {
            const FileSystem = require('expo-file-system') as {
                documentDirectory?: string | null;
                deleteAsync?: (uri: string, opts?: { idempotent?: boolean }) => Promise<void>;
                readDirectoryAsync?: (uri: string) => Promise<string[]>;
            };
            if (FileSystem.documentDirectory && FileSystem.deleteAsync) {
                await FileSystem.deleteAsync(`${FileSystem.documentDirectory}local_attachments`, { idempotent: true }).catch(() => undefined);
                // Quarantined DB files hold ledger data too; a wipe must not leave them behind.
                if (FileSystem.readDirectoryAsync) {
                    const sqliteDir = `${FileSystem.documentDirectory}SQLite`;
                    const names = await FileSystem.readDirectoryAsync(sqliteDir).catch(() => [] as string[]);
                    for (const name of names) {
                        if (name.startsWith(`${DB_NAME}.quarantine-`)) {
                            await FileSystem.deleteAsync(`${sqliteDir}/${name}`, { idempotent: true }).catch(() => undefined);
                        }
                    }
                }
            }
        } catch {
            // Ignore attachment folder wipe failures
        }
    }
}

/** Parse + shape-check a stored payload. Throws on anything that is not a recognisable ledger. */
function parseStoredDb(raw: string): Db {
    const parsed = JSON.parse(raw) as Partial<Db> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Stored ledger payload is not an object');
    }
    for (const key of ['accounts', 'categories', 'transactions', 'splits'] as const) {
        if (parsed[key] !== undefined && !Array.isArray(parsed[key])) {
            throw new Error(`Stored ledger payload has a malformed ${key} section`);
        }
    }
    if (!Array.isArray(parsed.accounts)) {
        throw new Error('Stored ledger payload is missing its accounts section');
    }
    const data = { ...emptyDb(), ...parsed } as Db;
    data.sequences = parsed.sequences ?? {};
    data.meta = parsed.meta ?? {};
    return normaliseCategoryKeys(data);
}

export async function load(): Promise<Db> {
    if (memory) return memory;
    if (loading) return loading;
    loading = (async () => {
        try {
            const backend = storeBackend();
            const raw = await backend.getItem(ROOT_KEY);
            let data = emptyDb();
            if (raw) {
                try {
                    data = parseStoredDb(raw);
                    lastGoodPayload = raw;
                } catch {
                    // never silently start empty over a corrupt-but-maybe-
                    // recoverable payload. Quarantine the raw bytes, fall back to
                    // the rolling backup when one parses, and block on the
                    // recovery surface until the user chooses what happens next.
                    const quarantineKey = `${QUARANTINE_PREFIX}${Date.now()}`;
                    await backend.setItem(quarantineKey, raw).catch(() => undefined);
                    let restoredFromBackup = false;
                    const bak = await backend.getItem(BAK_KEY).catch(() => null);
                    if (bak) {
                        try {
                            data = parseStoredDb(bak);
                            lastGoodPayload = bak;
                            restoredFromBackup = true;
                        } catch {
                            // Backup is unreadable too; keep the empty shell and
                            // let the recovery surface offer raw export.
                        }
                    }
                    data.meta = { ...data.meta, corrupt: '1' };
                    setRecoveryState({
                        kind: 'corrupt',
                        detail: restoredFromBackup
                            ? 'The on-device ledger could not be read, so the last good backup was loaded. The unreadable data was kept aside - export it before continuing if you need it.'
                            : 'The on-device ledger could not be read. The unreadable data was kept aside instead of being overwritten - export it, restore a backup, or start fresh.',
                        at: new Date().toISOString(),
                        quarantineKey,
                        hasBackup: restoredFromBackup,
                    });
                }
            }
            memory = data;
            return data;
        } finally {
            loading = null;
        }
    })();
    return loading;
}

/**
 * Persist after a write. Serialised so two writes cannot interleave, while
 * surfacing disk errors. The previous good payload is rotated into the .bak
 * slot first; a failure writing the main payload rejects and raises
 * the recovery state so the UI can warn instead of losing data silently.
 */
export function persist(): Promise<void> {
    const snapshot = memory;
    if (!snapshot) return Promise.resolve();
    const payload = JSON.stringify(snapshot);
    const next = writeChain.catch(() => undefined).then(async () => {
        const backend = storeBackend();
        if (lastGoodPayload && lastGoodPayload !== payload) {
            // Best effort: a failed backup rotation must not block the real write.
            await backend.setItem(BAK_KEY, lastGoodPayload).catch(() => undefined);
        }
        try {
            await backend.setItem(ROOT_KEY, payload);
        } catch (error) {
            setRecoveryState({
                kind: 'persist-failed',
                detail:
                    'Changes could not be saved on this device (storage may be full). Export a backup now - unsaved changes will be lost when the app closes.',
                at: new Date().toISOString(),
                hasBackup: Boolean(lastGoodPayload),
            });
            throw error;
        }
        lastGoodPayload = payload;
        if (recoveryState?.kind === 'persist-failed') setRecoveryState(null);
    });
    writeChain = next;
    return next;
}

function cloneDb(data: Db): Db {
    // Db is plain JSON by construction, so a JSON round-trip is a faithful,
    // Hermes-safe structured clone.
    return JSON.parse(JSON.stringify(data)) as Db;
}

/**
 * Transactional write: snapshot before `fn`, restore the snapshot when
 * `fn` throws OR when persisting its result rejects. Without this, a rejected
 * edit stayed in the shared in-memory object and the next successful write
 * persisted the corruption. Mutations are serialised so snapshots cannot
 * interleave.
 */
export function mutate<T>(fn: (data: Db) => T | Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
        const data = await load();
        const snapshot = cloneDb(data);
        let result: T;
        try {
            result = await fn(data);
        } catch (error) {
            memory = snapshot;
            throw error;
        }
        try {
            await persist();
        } catch (error) {
            memory = snapshot;
            throw error;
        }
        return result;
    };
    const next = mutateChain.catch(() => undefined).then(run);
    mutateChain = next;
    return next;
}

/** Raw quarantined payload for export from the recovery surface, or the live ledger when saving failed. */
export async function exportRecoveryRaw(): Promise<string | null> {
    const state = recoveryState;
    if (state?.quarantineKey && state.quarantineKey.startsWith(QUARANTINE_PREFIX)) {
        return storeBackend().getItem(state.quarantineKey).catch(() => null);
    }
    if (state?.kind === 'persist-failed' && memory) {
        return JSON.stringify(memory);
    }
    return null;
}

/** Restore the rolling backup over the live ledger (M49 recovery action). */
export async function restoreFromBackup(): Promise<boolean> {
    const bak = await storeBackend().getItem(BAK_KEY).catch(() => null);
    if (!bak) return false;
    let data: Db;
    try {
        data = parseStoredDb(bak);
    } catch {
        return false;
    }
    memory = data;
    lastGoodPayload = bak;
    await persist();
    setRecoveryState(null);
    return true;
}

/**
 * Accept the current in-memory ledger (backup-restored or empty) as the new
 * starting point (M49 recovery action). The quarantined copy is kept - it is
 * still the user's data and can be exported later.
 */
export async function acknowledgeRecoveryStartFresh(): Promise<void> {
    if (!memory) memory = emptyDb();
    if (memory.meta) delete memory.meta.corrupt;
    await persist();
    setRecoveryState(null);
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

const INTEGER_PAISE_RE = /^-?\d+$/;
const MAX_SAFE_PAISE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_PAISE = BigInt(Number.MIN_SAFE_INTEGER);

/**
 * Strict integer-paise parsing mirroring the server contract: amounts
 * are integer paise (`/^-?\d+$/` strings, safe-integer numbers, or bigints).
 * `"12.50"` and `"abc"` are errors here, never silently rounded or zeroed.
 * Amounts beyond the safe-integer range are rejected because the local store
 * keeps paise in JS numbers - accepting them would corrupt balances.
 */
export function parseIntegerPaise(value: unknown): number {
    const reject = (): never => {
        throw new ApiError(
            400,
            'Split amounts are integer paise as a string, e.g. "1250" for ₹12.50',
            'INVALID_SPLIT',
        );
    };
    if (typeof value === 'bigint') {
        if (value > MAX_SAFE_PAISE || value < MIN_SAFE_PAISE) reject();
        return Number(value);
    }
    if (typeof value === 'number') {
        if (!Number.isSafeInteger(value)) reject();
        return value;
    }
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!INTEGER_PAISE_RE.test(trimmed)) reject();
        const parsed = BigInt(trimmed);
        if (parsed > MAX_SAFE_PAISE || parsed < MIN_SAFE_PAISE) reject();
        return Number(parsed);
    }
    return reject();
}

/**
 * Lenient numeric coercion for internal, already-validated values (stored
 * rows, computed sums). API-shaped input must go through parseIntegerPaise.
 * Unsafe magnitudes still throw rather than silently losing paise.
 */
export function money(value: number | string | bigint | null | undefined): number {
    if (value === null || value === undefined) return 0;
    const numeric = typeof value === 'bigint' ? Number(value) : Number(value);
    if (!Number.isFinite(numeric)) return 0;
    const rounded = Math.round(numeric);
    if (!Number.isSafeInteger(rounded)) {
        throw new ApiError(400, 'Amount is too large to record exactly', 'INVALID_SPLIT');
    }
    return rounded;
}

/** Paise as the API represents them: an integer string. Malformed strings throw. */
export function paise(value: number | string | bigint | null | undefined): string {
    if (value === null || value === undefined || value === '') return '0';
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'string') return parseIntegerPaise(value).toString();
    if (!Number.isFinite(value)) {
        throw new ApiError(400, 'Split amounts are integer paise as a string, e.g. "1250" for ₹12.50', 'INVALID_SPLIT');
    }
    const rounded = Math.round(value);
    if (!Number.isSafeInteger(rounded)) {
        throw new ApiError(400, 'Amount is too large to record exactly', 'INVALID_SPLIT');
    }
    return rounded.toString();
}
