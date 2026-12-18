import { load } from './local/store';

/**
 * Local→server migration (H13/L31): maps the on-device ledger into the
 * server's backup-import shape (`POST /user/import`) so signing into a
 * server account can bring the offline ledger along instead of abandoning
 * it. The local copy is never deleted by migration.
 */

export interface ServerImportPayload {
    version: 1;
    exportedAt: string;
    categories: { id: number; name: string; type: 'INCOME' | 'EXPENSE' }[];
    accounts: {
        id: number;
        name: string;
        type: string;
        subType: string | null;
        interestRate: number | null;
        dueDate: string | null;
        symbol: string | null;
        units: number | null;
        lastMarketPrice: number | null;
    }[];
    transactions: {
        description: string;
        date: string;
        status: 'DRAFT' | 'COMPLETED' | 'VOIDED';
        splits: { accountId: number; amount: string; units: string | null }[];
    }[];
}

/** True when the on-device ledger holds anything worth migrating. */
export async function hasLocalLedgerData(): Promise<boolean> {
    try {
        const data = await load();
        return data.transactions.length > 0 || data.accounts.length > 0;
    } catch {
        return false;
    }
}

export async function buildServerImportPayload(): Promise<ServerImportPayload> {
    const data = await load();
    const splitsByTx = new Map<number, typeof data.splits>();
    for (const split of data.splits) {
        const list = splitsByTx.get(split.transactionId) ?? [];
        list.push(split);
        splitsByTx.set(split.transactionId, list);
    }
    return {
        version: 1,
        exportedAt: new Date().toISOString(),
        // The server seeds ASSET/LIABILITY/EQUITY categories itself; only
        // INCOME/EXPENSE categories travel in the import contract.
        categories: data.categories
            .filter((category) => category.type === 'INCOME' || category.type === 'EXPENSE')
            .map((category) => ({
                id: category.id,
                name: category.name,
                type: category.type as 'INCOME' | 'EXPENSE',
            })),
        accounts: data.accounts.map((account) => ({
            id: account.id,
            name: account.name,
            type: account.type,
            subType: account.subType ?? null,
            interestRate: account.interestRate ?? null,
            dueDate: account.dueDate ?? null,
            symbol: account.symbol ?? null,
            units: account.units ?? null,
            lastMarketPrice: account.lastMarketPrice ?? null,
        })),
        transactions: data.transactions
            .map((tx) => ({
                description: tx.description || 'Transaction',
                date: tx.date,
                status: tx.status,
                splits: (splitsByTx.get(tx.id) ?? []).map((split) => ({
                    accountId: split.accountId,
                    amount: String(split.amount),
                    units: split.units === null || split.units === undefined ? null : String(split.units),
                })),
            }))
            // The server requires at least two splits per transaction.
            .filter((tx) => tx.splits.length >= 2),
    };
}
