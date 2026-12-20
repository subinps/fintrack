import { handleRequest } from '../router';
import { useTestBackend } from '../store';
import { seedLocalData } from '../extra';

const call = (method: string, url: string, data?: unknown) => handleRequest(method, url, data);
function ok<T>(response: { status: number; data: unknown }): T {
    if (response.status !== 200) throw new Error(`Expected 200, got ${response.status}: ${JSON.stringify(response.data)}`);
    return response.data as T;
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

async function postExpense(foodId: number, bankId: number) {
    return ok<{ id: number }>(
        await call('post', '/transactions', {
            date: '2026-12-20',
            description: 'Lunch',
            splits: [
                { accountId: foodId, amount: 25000 },
                { accountId: bankId, amount: -25000 },
            ],
        }),
    );
}

describe('local API: account deletion recovery paths (C3 parity)', () => {
    it('blocks plain delete with ACCOUNT_HAS_TRANSACTIONS and counts', async () => {
        const { food, bank } = await bootstrap();
        await postExpense(food.id, bank.id);
        const res = await call('delete', `/accounts/${food.id}`);
        expect(res.status).toBe(409);
        expect(res.data).toMatchObject({ code: 'ACCOUNT_HAS_TRANSACTIONS', transactionCount: 1 });
    });

    it('archives an account with transactions and hides it from the list', async () => {
        const { food, bank } = await bootstrap();
        await postExpense(food.id, bank.id);
        ok(await call('post', `/accounts/${food.id}/archive`));
        const accounts = ok<{ id: number }[]>(await call('get', '/accounts'));
        expect(accounts.some((row) => row.id === food.id)).toBe(false);
        const again = await call('post', `/accounts/${food.id}/archive`);
        expect(again.status).toBe(409);
        expect(again.data).toMatchObject({ code: 'ACCOUNT_ARCHIVED' });
    });

    it('hard-deletes with typed-name confirmation and voids touching transactions', async () => {
        const { food, bank } = await bootstrap();
        const tx = await postExpense(food.id, bank.id);

        const mismatch = await call('delete', `/accounts/${food.id}`, { mode: 'hard', confirmName: 'Wrong' });
        expect(mismatch.status).toBe(400);
        expect(mismatch.data).toMatchObject({ code: 'CONFIRMATION_MISMATCH' });

        const res = ok<{ voidedTransactions: number }>(
            await call('delete', `/accounts/${food.id}`, { mode: 'hard', confirmName: 'Food' }),
        );
        expect(res.voidedTransactions).toBe(1);

        const accounts = ok<{ id: number }[]>(await call('get', '/accounts'));
        expect(accounts.some((row) => row.id === food.id)).toBe(false);
        const voided = ok<{ status: string }>(await call('get', `/transactions/${tx.id}`));
        expect(voided.status).toBe('VOIDED');

        const again = await call('delete', `/accounts/${food.id}`, { mode: 'hard', confirmName: 'Food' });
        expect(again.status).toBe(409);
        expect(again.data).toMatchObject({ code: 'ACCOUNT_HARD_DELETED' });
    });

    it('still deletes unused accounts outright and protects opening equity', async () => {
        const { bank } = await bootstrap();
        const spare = ok<{ id: number }>(await call('post', '/accounts', { name: 'Spare', type: 'ASSET', subType: 'Cash' }));
        ok(await call('delete', `/accounts/${spare.id}`));

        const accounts = ok<{ id: number; type: string }[]>(await call('get', '/accounts'));
        const equity = accounts.find((row) => row.type === 'EQUITY')!;
        const res = await call('post', `/accounts/${equity.id}/archive`);
        expect(res.status).toBe(409);
        expect(res.data).toMatchObject({ code: 'ACCOUNT_PROTECTED' });
        expect(bank.id).toBeGreaterThan(0);
    });
});
