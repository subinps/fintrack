import { Db, load, mutate, nextId } from './store';
import { defaultCategories } from './ledger';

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

export interface StartLocalSessionOptions {
    /**
     * When true (default for standalone helpers/tests), seeds everyday starter
     * accounts immediately. The interactive app passes false so fresh offline
     * users enter the Guided Ledger Setup wizard with an empty ledger.
     */
    seedStarterAccounts?: boolean;
}

export async function hasLocalAccounts(): Promise<boolean> {
    const data = await load();
    return data.accounts.length > 0;
}

export async function startLocalSession(name: string, options: StartLocalSessionOptions = {}) {
    const { seedStarterAccounts = true } = options;
    const displayName = String(name ?? '').trim() || 'Local User';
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
        if (seedStarterAccounts && state.accounts.length === 0) {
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
    const { sweepDueLocalAutomations } = require('./automations');
    await sweepDueLocalAutomations().catch(() => undefined);
    return displayName;
}

export async function readLocalProfile() {
    const data = await load();
    return { name: data.meta.userName ?? 'Local User' };
}
