import { Db, SCHEMA_VERSION, load, mutate, nextId } from './store';
import { ApiError, accountBalance, defaultCategories } from './ledger';

const COLLECTIONS = [
    'accounts',
    'categories',
    'transactions',
    'splits',
    'marketPrices',
    'budgets',
    'budgetItems',
    'budgetPlans',
    'budgetLines',
    'planWeeks',
    'planWarnings',
    'goals',
    'recurringRules',
    'recurringOccurrences',
    'splitGroups',
    'splitMembers',
    'splitExpenses',
    'splitShares',
    'splitSettlements',
    'notifications',
    'history',
    'importRules',
    'importViews',
    'reconciled',
] as const;

export function serverOnly(feature: string): never {
    throw new ApiError(501, `${feature} needs a Fynd Money server. Connect one in Settings to use it.`);
}

export async function currentUser() {
    const data = await load();
    return {
        id: 'local',
        name: data.meta.userName ?? 'Local User',
        email: 'local@device',
        mode: 'local',
        createdAt: data.meta.createdAt ?? new Date().toISOString(),
    };
}

export async function setLocalName(name: string) {
    return mutate((data) => {
        data.meta.userName = String(name || 'Local User').trim() || 'Local User';
        data.meta.createdAt ??= new Date().toISOString();
        return { success: true, name: data.meta.userName };
    });
}

/** First-run chart of accounts: the categories every new ledger starts with. */
export async function seedLocalData() {
    return mutate((data) => {
        if (data.categories.length === 0) {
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
        }
        return { success: true };
    });
}

export async function resetData() {
    return mutate((data) => {
        const name = data.meta.userName;
        for (const key of COLLECTIONS) {
            (data[key] as unknown[]).length = 0;
        }
        data.reconciled.length = 0;
        data.sequences = {};
        data.meta = { userName: name ?? 'Local User', createdAt: new Date().toISOString() };
        data.taxProfile = null;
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
        return { success: true };
    });
}

export async function chartOfAccounts() {
    const data = await load();
    const types = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
    return {
        groups: types.map((type) => ({
            type,
            accounts: data.accounts
                .filter((account) => account.type === type && !account.isArchived)
                .map((account) => ({
                    id: account.id,
                    name: account.name,
                    subType: account.subType ?? null,
                    balance: String(accountBalance(data, account.id)),
                    entries: data.splits.filter((split) => split.accountId === account.id).length,
                }))
                .sort((a, b) => a.name.localeCompare(b.name)),
        })),
        archived: data.accounts.filter((account) => account.isArchived).map((account) => ({ id: account.id, name: account.name, type: account.type })),
    };
}

export async function exportData() {
    const data = await load();
    return {
        app: 'fynd-money',
        version: SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        data: {
            accounts: data.accounts,
            categories: data.categories,
            transactions: data.transactions,
            splits: data.splits,
            marketPrices: data.marketPrices,
            budgets: data.budgets,
            budgetItems: data.budgetItems,
            budgetPlans: data.budgetPlans ?? [],
            budgetLines: data.budgetLines ?? [],
            planWeeks: data.planWeeks ?? [],
            planWarnings: data.planWarnings ?? [],
            goals: data.goals,
            recurringRules: data.recurringRules,
            recurringOccurrences: data.recurringOccurrences,
            splitGroups: data.splitGroups,
            splitMembers: data.splitMembers,
            splitExpenses: data.splitExpenses,
            splitShares: data.splitShares,
            splitSettlements: data.splitSettlements,
            notifications: data.notifications,
            history: data.history,
            taxProfile: data.taxProfile,
            importRules: data.importRules,
            importViews: data.importViews ?? [],
            reconciled: data.reconciled,
            sequences: data.sequences,
            meta: data.meta,
        },
    };
}

function assertArray(value: unknown, name: string): unknown[] {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw new ApiError(400, `The backup's ${name} section is not a list`);
    return value;
}

export async function importData(input: Record<string, unknown>) {
    const payload = (input.data ?? input) as Record<string, unknown>;
    if (!payload || typeof payload !== 'object') throw new ApiError(400, 'That file is not a Fynd Money backup');
    if (payload.version !== undefined && Number(payload.version) > SCHEMA_VERSION) {
        throw new ApiError(400, 'That backup was made by a newer version of the app');
    }
    const accounts = assertArray(payload.accounts, 'accounts') as Db['accounts'];
    const transactions = assertArray(payload.transactions, 'transactions') as Db['transactions'];
    const splits = assertArray(payload.splits, 'splits') as Db['splits'];
    if (!Array.isArray(accounts) || accounts.length === 0) throw new ApiError(400, 'That backup has no accounts');
    const ids = new Set<number>();
    for (const account of accounts) {
        if (!account || typeof account.name !== 'string' || typeof account.id !== 'number') throw new ApiError(400, 'The backup contains an invalid account');
        if (ids.has(account.id)) throw new ApiError(400, 'The backup contains duplicate account ids');
        ids.add(account.id);
    }
    for (const split of splits) {
        if (!accounts.some((account) => account.id === split.accountId)) throw new ApiError(400, 'The backup has entries for an account it does not contain');
        if (!transactions.some((transaction) => transaction.id === split.transactionId)) throw new ApiError(400, 'The backup has entries without a transaction');
    }

    return mutate((data) => {
        const assign = <K extends keyof Db>(key: K, value: Db[K]) => {
            data[key] = value;
        };
        assign('accounts', accounts);
        assign('categories', assertArray(payload.categories, 'categories') as Db['categories']);
        assign('transactions', transactions);
        assign('splits', splits);
        assign('marketPrices', assertArray(payload.marketPrices, 'prices') as Db['marketPrices']);
        assign('budgets', assertArray(payload.budgets, 'budgets') as Db['budgets']);
        assign('budgetItems', assertArray(payload.budgetItems, 'budget items') as Db['budgetItems']);
        assign('budgetPlans', assertArray(payload.budgetPlans, 'budget plans') as NonNullable<Db['budgetPlans']>);
        assign('budgetLines', assertArray(payload.budgetLines, 'budget lines') as NonNullable<Db['budgetLines']>);
        assign('planWeeks', assertArray(payload.planWeeks, 'plan weeks') as NonNullable<Db['planWeeks']>);
        assign('planWarnings', assertArray(payload.planWarnings, 'plan warnings') as NonNullable<Db['planWarnings']>);
        assign('goals', assertArray(payload.goals, 'goals') as Db['goals']);
        assign('recurringRules', assertArray(payload.recurringRules, 'recurring rules') as Db['recurringRules']);
        assign('recurringOccurrences', assertArray(payload.recurringOccurrences, 'recurring runs') as Db['recurringOccurrences']);
        assign('splitGroups', assertArray(payload.splitGroups, 'groups') as Db['splitGroups']);
        assign('splitMembers', assertArray(payload.splitMembers, 'group members') as Db['splitMembers']);
        assign('splitExpenses', assertArray(payload.splitExpenses, 'group expenses') as Db['splitExpenses']);
        assign('splitShares', assertArray(payload.splitShares, 'group shares') as Db['splitShares']);
        assign('splitSettlements', assertArray(payload.splitSettlements, 'settlements') as Db['splitSettlements']);
        assign('importRules', assertArray(payload.importRules, 'import rules') as Db['importRules']);
        assign('importViews', assertArray(payload.importViews, 'import views') as NonNullable<Db['importViews']>);
        assign('reconciled', assertArray(payload.reconciled, 'reconciliation') as Db['reconciled']);
        assign('notifications', assertArray(payload.notifications, 'notifications') as Db['notifications']);
        assign('history', assertArray(payload.history, 'history') as Db['history']);
        data.taxProfile = (payload.taxProfile as Db['taxProfile']) ?? null;
        data.meta = { ...(payload.meta as Db['meta'] ?? {}), userName: data.meta.userName ?? 'Local User', importedAt: new Date().toISOString() };
        const sequences = (payload.sequences as Db['sequences']) ?? {};
        const highest = (items: { id: number | string }[]) =>
            items.reduce((max, item) => (typeof item.id === 'number' ? Math.max(max, item.id) : max), 0);
        data.sequences = {
            account: Math.max(sequences.account ?? 0, highest(accounts), ...accounts.map((account) => account.id)),
            category: Math.max(sequences.category ?? 0, highest(data.categories)),
            transaction: Math.max(sequences.transaction ?? 0, highest(transactions), ...transactions.map((transaction) => transaction.id)),
            split: Math.max(sequences.split ?? 0, highest(splits), ...splits.map((split) => split.id)),
            history: Math.max(sequences.history ?? 0, highest(data.history)),
            notification: Math.max(sequences.notification ?? 0, highest(data.notifications)),
        };
        return { success: true, accounts: accounts.length, transactions: transactions.length };
    });
}
