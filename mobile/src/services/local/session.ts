import { Platform } from 'react-native';
import { Db, load, mutate, nextId, openEncryptedNativeDb, takeMigratedLegacyTable } from './store';
import { defaultCategories } from './ledger';
import { canonicalSubType } from '../../lib/categories';

interface LegacyRow {
    [key: string]: unknown;
}

const LEGACY_TABLE_ALLOWLIST = new Set(['accounts', 'transactions', 'transaction_splits', 'categories', 'settings']);

async function readLegacy(table: string): Promise<LegacyRow[]> {
    if (!LEGACY_TABLE_ALLOWLIST.has(table)) return [];
    const preMigrated = takeMigratedLegacyTable(table);
    if (preMigrated) return preMigrated as LegacyRow[];
    try {
        const db = await openEncryptedNativeDb();
        return (await db.getAllAsync(`SELECT * FROM ${table}`)) as LegacyRow[];
    } catch {
        return [];
    }
}

/**
 * Older builds kept accounts in a handful of SQLite tables. Copy them into the
 * document store once, so an upgrade never loses a ledger.
 */
export async function migrateLegacy(): Promise<{ migrated: boolean; accounts: number; transactions: number }> {
    if (Platform.OS === 'web') return { migrated: false, accounts: 0, transactions: 0 };
    const data = await load();
    if (data.meta.migratedLegacy === '1') return { migrated: false, accounts: 0, transactions: 0 };

    const accounts = await readLegacy('accounts');
    const transactions = await readLegacy('transactions');
    const splits = await readLegacy('transaction_splits');
    const categories = await readLegacy('categories');
    const settings = await readLegacy('settings');

    if (accounts.length === 0 && transactions.length === 0) {
        await mutate((state) => {
            state.meta.migratedLegacy = '1';
        });
        return { migrated: false, accounts: 0, transactions: 0 };
    }

    const amountsAreIntegers = splits.every((row) => Number.isInteger(Number(row.amount)));

    await mutate((state) => {
        const accountIds = new Set<number>();
        for (const row of accounts) {
            const id = Number(row.id);
            if (!Number.isFinite(id) || accountIds.has(id)) continue;
            const type = String(row.type ?? 'ASSET').toUpperCase();
            state.accounts.push({
                id,
                name: String(row.name ?? 'Account'),
                type: (['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'].includes(type) ? type : 'ASSET') as Db['accounts'][number]['type'],
                subType: row.sub_type ? String(row.sub_type) : null,
                currency: String(row.currency ?? 'INR'),
                isArchived: Number(row.is_archived ?? 0) === 1,
                interestRate: row.interest_rate === null || row.interest_rate === undefined ? null : Number(row.interest_rate),
                dueDate: row.due_date ? String(row.due_date) : null,
                symbol: row.symbol ? String(row.symbol) : null,
                units: row.units === null || row.units === undefined ? null : Number(row.units),
                averageBuyPrice: null,
                lastMarketPrice: row.last_market_price === null || row.last_market_price === undefined ? null : Number(row.last_market_price),
                lastMarketUpdate: row.last_market_update ? String(row.last_market_update) : null,
                creditLimit: null,
                minimumDue: null,
                notes: null,
                createdAt: new Date().toISOString(),
            });
            accountIds.add(id);
        }

        const categoryIds = new Set<number>();
        for (const row of categories) {
            const id = Number(row.id);
            if (!Number.isFinite(id) || categoryIds.has(id)) continue;
            const restoredType = String(row.type ?? 'EXPENSE').toUpperCase() as Db['categories'][number]['type'];
            const restoredName = String(row.name ?? 'Category');
            state.categories.push({
                id,
                name: restoredName,
                type: restoredType,
                key: canonicalSubType(restoredType, restoredName),
                color: null,
            });
            categoryIds.add(id);
        }

        const transactionIds = new Set<number>();
        for (const row of transactions) {
            const id = Number(row.id);
            if (!Number.isFinite(id) || transactionIds.has(id)) continue;
            state.transactions.push({
                id,
                date: new Date(String(row.date ?? new Date().toISOString())).toISOString(),
                description: String(row.description ?? 'Transaction'),
                notes: row.notes ? String(row.notes) : null,
                status: (String(row.status ?? 'COMPLETED').toUpperCase() as Db['transactions'][number]['status']) ?? 'COMPLETED',
                tags: [],
                source: 'legacy',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            });
            transactionIds.add(id);
        }

        const splitIds = new Set<number>();
        for (const row of splits) {
            const id = Number(row.id);
            const transactionId = Number(row.transaction_id);
            const accountId = Number(row.account_id);
            if (!Number.isFinite(id) || splitIds.has(id) || !transactionIds.has(transactionId) || !accountIds.has(accountId)) continue;
            const raw = Number(row.amount);
            state.splits.push({ id, transactionId, accountId, amount: amountsAreIntegers ? Math.round(raw) : Math.round(raw * 100), units: null });
            splitIds.add(id);
        }

        for (const row of settings) {
            if (row.key === 'user_name' && row.value) state.meta.userName = String(row.value);
        }

        state.sequences.account = Math.max(state.sequences.account ?? 0, ...state.accounts.map((account) => account.id), 0);
        state.sequences.category = Math.max(state.sequences.category ?? 0, ...state.categories.map((category) => category.id), 0);
        state.sequences.transaction = Math.max(state.sequences.transaction ?? 0, ...state.transactions.map((transaction) => transaction.id), 0);
        state.sequences.split = Math.max(state.sequences.split ?? 0, ...state.splits.map((split) => split.id), 0);
        state.meta.migratedLegacy = '1';
    });

    return { migrated: true, accounts: accounts.length, transactions: transactions.length };
}

const STARTER_LOCAL_ACCOUNTS: ReadonlyArray<{
    name: string;
    type: Db['accounts'][number]['type'];
    subType: string;
}> = [
    { name: 'Cash', type: 'ASSET', subType: 'Cash' },
    { name: 'Bank Account', type: 'ASSET', subType: 'Bank' },
    { name: 'Food & Dining', type: 'EXPENSE', subType: 'Food' },
    { name: 'Shopping & Bills', type: 'EXPENSE', subType: 'Bills' },
    { name: 'Salary', type: 'INCOME', subType: 'Salary' },
];

export async function startLocalSession(name: string) {
    const displayName = String(name ?? '').trim() || 'Local User';
    await migrateLegacy().catch(() => undefined);
    await mutate((state) => {
        state.meta.userName = displayName;
        state.meta.createdAt ??= new Date().toISOString();
        if (state.categories.length === 0) {
            for (const category of defaultCategories()) {
                state.categories.push({
                    id: nextId(state, 'category'),
                    name: category.name,
                    type: category.type,
                    key: category.key,
                    isSystem: category.isSystem,
                    color: null,
                });
            }
        }
        if (state.accounts.length === 0) {
            const now = new Date().toISOString();
            for (const starter of STARTER_LOCAL_ACCOUNTS) {
                state.accounts.push({
                    id: nextId(state, 'account'),
                    name: starter.name,
                    type: starter.type,
                    subType: starter.subType,
                    currency: 'INR',
                    isArchived: false,
                    createdAt: now,
                });
            }
        }
    });
    const { runDueRules } = require('./recurring');
    await mutate((state) => runDueRules(state));
    return displayName;
}

export async function readLocalProfile() {
    await migrateLegacy().catch(() => undefined);
    const data = await load();
    return { name: data.meta.userName ?? 'Local User' };
}
