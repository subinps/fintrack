import { handleRequest } from '../router';
import {
    getStoreRecoveryState,
    load,
    mutate,
    replaceBackend,
    restoreFromBackup,
    storeBackend,
    useTestBackend,
} from '../store';
import { seedLocalData } from '../extra';

const call = (method: string, url: string, data?: unknown, headers?: Record<string, string>) =>
    handleRequest(method, url, data, headers);

function ok<T>(response: { status: number; data: unknown }): T {
    if (response.status !== 200) {
        throw new Error(`Expected 200, got ${response.status}: ${JSON.stringify(response.data)}`);
    }
    return response.data as T;
}

interface TxView {
    id: number;
    description: string;
    splits: { accountId: number; amount: string }[];
}

async function bootstrap() {
    useTestBackend();
    await seedLocalData();
    const food = ok<{ id: number }>(await call('post', '/accounts', { name: 'Food', type: 'EXPENSE', subType: 'Food' }));
    const bank = ok<{ id: number }>(
        await call('post', '/accounts', { name: 'HDFC Savings', type: 'ASSET', subType: 'Savings', openingBalance: '5000.00' }),
    );
    return { food, bank };
}

async function createCoffee(foodId: number, bankId: number): Promise<TxView> {
    return ok<TxView>(
        await call('post', '/transactions', {
            description: 'Coffee',
            date: '2026-11-02',
            splits: [
                { accountId: foodId, amount: '25000' },
                { accountId: bankId, amount: '-25000' },
            ],
        }),
    );
}

describe('H12: local-mode writes are atomic', () => {
    it('a rejected unbalanced update leaves the original splits and description intact, durably', async () => {
        const { food, bank } = await bootstrap();
        const created = await createCoffee(food.id, bank.id);

        const rejected = await call('put', `/transactions/${created.id}`, {
            description: 'Coffee (edited)',
            splits: [
                { accountId: food.id, amount: '30000' },
                { accountId: bank.id, amount: '-25000' },
            ],
        });
        expect(rejected.status).toBe(400);
        expect((rejected.data as { code?: string }).code).toBe('UNBALANCED_TRANSACTION');

        const after = ok<TxView>(await call('get', `/transactions/${created.id}`));
        expect(after.description).toBe('Coffee');
        expect(after.splits.map((s) => s.amount).sort()).toEqual(['-25000', '25000']);

        // An unrelated successful write must not persist the rejected edit (the H12 bug).
        ok(await call('post', '/accounts', { name: 'Petty Cash', type: 'ASSET', subType: 'Cash' }));
        const afterUnrelated = ok<TxView>(await call('get', `/transactions/${created.id}`));
        expect(afterUnrelated.splits.map((s) => s.amount).sort()).toEqual(['-25000', '25000']);

        const accounts = ok<{ id: number; balance: string }[]>(await call('get', '/accounts'));
        expect(accounts.find((row) => row.id === bank.id)!.balance).toBe('475000');
    });

    it('a rejected update with an unknown account leaves the original splits intact', async () => {
        const { food, bank } = await bootstrap();
        const created = await createCoffee(food.id, bank.id);

        const rejected = await call('put', `/transactions/${created.id}`, {
            splits: [
                { accountId: food.id, amount: '25000' },
                { accountId: 999999, amount: '-25000' },
            ],
        });
        expect(rejected.status).toBe(400);

        const after = ok<TxView>(await call('get', `/transactions/${created.id}`));
        expect(after.splits.map((s) => s.accountId).sort((a, b) => a - b)).toEqual(
            [bank.id, food.id].sort((a, b) => a - b),
        );
    });

    it('rolls memory back when persist itself rejects', async () => {
        const { food, bank } = await bootstrap();
        const created = await createCoffee(food.id, bank.id);

        // Swap in a backend whose writes fail (simulated disk/quota failure).
        const real = storeBackend();
        replaceBackend({
            getItem: (key: string) => real.getItem(key),
            setItem: async () => {
                throw new Error('QuotaExceededError');
            },
        });
        // Re-seed memory from the test backend state is gone after replaceBackend;
        // drive the rollback through mutate directly on a fresh load instead.
        await load().catch(() => undefined);
        await expect(
            mutate((data) => {
                data.transactions.push({
                    id: 424242,
                    date: new Date().toISOString(),
                    description: 'Should not stick',
                    status: 'COMPLETED',
                    tags: [],
                    source: 'MANUAL',
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                });
            }),
        ).rejects.toThrow(/Quota/);

        const data = await load();
        expect(data.transactions.some((tx) => tx.id === 424242)).toBe(false);
        expect(getStoreRecoveryState()?.kind).toBe('persist-failed');
        void created;
    });
});

describe('M48: local money parsing mirrors the server contract', () => {
    it('rejects decimal and non-numeric split amounts with INVALID_SPLIT', async () => {
        const { food, bank } = await bootstrap();
        for (const bad of ['12.50', 'abc', '1e3', '  ']) {
            const res = await call('post', '/transactions', {
                description: 'Bad amount',
                date: '2026-11-02',
                splits: [
                    { accountId: food.id, amount: bad },
                    { accountId: bank.id, amount: '-100' },
                ],
            });
            expect(res.status).toBe(400);
            expect((res.data as { code?: string }).code).toBe('INVALID_SPLIT');
        }
    });

    it('rejects an all-zero split set and unsafe magnitudes', async () => {
        const { food, bank } = await bootstrap();
        const zeros = await call('post', '/transactions', {
            description: 'Zeros',
            date: '2026-11-02',
            splits: [
                { accountId: food.id, amount: '0' },
                { accountId: bank.id, amount: '0' },
            ],
        });
        expect(zeros.status).toBe(400);
        expect((zeros.data as { code?: string }).code).toBe('INVALID_SPLIT');

        const huge = await call('post', '/transactions', {
            description: 'Huge',
            date: '2026-11-02',
            splits: [
                { accountId: food.id, amount: '99999999999999999999' },
                { accountId: bank.id, amount: '-99999999999999999999' },
            ],
        });
        expect(huge.status).toBe(400);
        expect((huge.data as { code?: string }).code).toBe('INVALID_SPLIT');
    });
});

describe('H1 (local): large-amount confirmation guard', () => {
    it('holds a ₹10 lakh+ entry at 409 until confirmed, then posts it once', async () => {
        const { food, bank } = await bootstrap();
        const body = {
            description: 'Big purchase',
            date: '2026-11-02',
            splits: [
                { accountId: food.id, amount: '100000001' },
                { accountId: bank.id, amount: '-100000001' },
            ],
        };
        const held = await call('post', '/transactions', body);
        expect(held.status).toBe(409);
        expect((held.data as { code?: string }).code).toBe('LARGE_AMOUNT_CONFIRMATION_REQUIRED');
        expect((held.data as { amountPaise?: string }).amountPaise).toBe('100000001');

        const posted = ok<TxView>(await call('post', '/transactions', { ...body, confirmLargeAmount: true }));
        expect(posted.description).toBe('Big purchase');

        const list = ok<{ data: TxView[] }>(await call('get', '/transactions'));
        expect(list.data.filter((tx) => tx.description === 'Big purchase')).toHaveLength(1);
    });
});

describe('M44 (local): idempotency keys dedupe retries', () => {
    it('returns the original transaction for a repeated Idempotency-Key', async () => {
        const { food, bank } = await bootstrap();
        const body = {
            description: 'Retry me',
            date: '2026-11-02',
            splits: [
                { accountId: food.id, amount: '1000' },
                { accountId: bank.id, amount: '-1000' },
            ],
        };
        const first = ok<TxView>(await call('post', '/transactions', body, { 'idempotency-key': 'test-key-1' }));
        const second = ok<TxView>(await call('post', '/transactions', body, { 'idempotency-key': 'test-key-1' }));
        expect(second.id).toBe(first.id);

        const list = ok<{ data: TxView[] }>(await call('get', '/transactions'));
        expect(list.data.filter((tx) => tx.description === 'Retry me')).toHaveLength(1);
    });
});

describe('M49: corrupt payloads are quarantined, not silently lost', () => {
    it('quarantines truncated JSON, reports recovery state, and keeps the raw payload after a later write', async () => {
        const store = new Map<string, string>();
        const truncated = '{"accounts":[{"id":1,"name":"Bank"';
        store.set('fynd.local.v1', truncated);
        replaceBackend({
            getItem: async (key: string) => store.get(key) ?? null,
            setItem: async (key: string, value: string) => {
                store.set(key, value);
            },
        });

        const data = await load();
        expect(data.accounts).toEqual([]);

        const state = getStoreRecoveryState();
        expect(state?.kind).toBe('corrupt');
        expect(state?.quarantineKey).toBeTruthy();
        expect(store.get(state!.quarantineKey!)).toBe(truncated);

        // A subsequent successful write overwrites the main key but the
        // quarantined raw payload survives.
        await mutate((db) => {
            db.meta.touched = '1';
        });
        expect(store.get(state!.quarantineKey!)).toBe(truncated);
        expect(store.get('fynd.local.v1')).not.toBe(truncated);
    });

    it('restores the rolling backup when the main payload is corrupt', async () => {
        const store = new Map<string, string>();
        const good = JSON.stringify({
            version: 1,
            accounts: [
                {
                    id: 7,
                    name: 'Recovered Bank',
                    type: 'ASSET',
                    currency: 'INR',
                    isArchived: false,
                    createdAt: new Date().toISOString(),
                },
            ],
            categories: [],
            transactions: [],
            splits: [],
            sequences: { account: 7 },
            meta: {},
        });
        store.set('fynd.local.v1', 'not json at all');
        store.set('fynd.local.v1.bak', good);
        replaceBackend({
            getItem: async (key: string) => store.get(key) ?? null,
            setItem: async (key: string, value: string) => {
                store.set(key, value);
            },
        });

        const data = await load();
        expect(data.accounts.map((a) => a.name)).toEqual(['Recovered Bank']);
        expect(getStoreRecoveryState()?.hasBackup).toBe(true);

        await expect(restoreFromBackup()).resolves.toBe(true);
        expect(getStoreRecoveryState()).toBeNull();
        expect(JSON.parse(store.get('fynd.local.v1')!).accounts[0].name).toBe('Recovered Bank');
    });
});
