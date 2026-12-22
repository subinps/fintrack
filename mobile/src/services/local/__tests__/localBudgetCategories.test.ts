import { handleRequest } from '../router';
import { useTestBackend } from '../store';
import { seedLocalData } from '../extra';

const call = (method: string, url: string, data?: unknown) => handleRequest(method, url, data);
function ok<T>(response: { status: number; data: unknown }): T {
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Expected 2xx, got ${response.status}: ${JSON.stringify(response.data)}`);
  }
  return response.data as T;
}

describe('local budget plan dynamic categoryKeys', () => {
  it('tracks newly added accounts matching categoryKeys and deduplicates against pinned lines', async () => {
    useTestBackend();
    await seedLocalData();

    const today = new Date().toISOString().slice(0, 10);
    const bank = ok<{ id: number }>(
      await call('post', '/accounts', { name: 'Bank', type: 'ASSET', subType: 'savings', openingBalance: '5000' }),
    );
    const swiggy = ok<{ id: number }>(
      await call('post', '/accounts', { name: 'Swiggy', type: 'EXPENSE', subType: 'food' }),
    );

    ok(
      await call('post', '/transactions', {
        description: 'Lunch',
        date: today,
        splits: [
          { accountId: swiggy.id, amount: '15000' },
          { accountId: bank.id, amount: '-15000' },
        ],
      }),
    );

    const { plan: created } = ok<{ plan: { id: string; version: number } }>(
      await call('post', '/budget-plans', {
        name: 'Dynamic Plan',
        mode: 'FIXED',
        anchorMonth: today.slice(0, 7),
      }),
    );

    ok(
      await call('put', `/budget-plans/${created.id}/lines`, {
        version: created.version,
        lines: [
          { categoryKeys: ['food'], targetPaise: '50000', label: 'All Food' },
          { accountIds: [swiggy.id], targetPaise: '20000', label: 'Swiggy Pin' },
        ],
      }),
    );

    // Add a new account under the same category AFTER saving the plan.
    const zomato = ok<{ id: number }>(
      await call('post', '/accounts', { name: 'Zomato', type: 'EXPENSE', subType: 'Food' }),
    );
    ok(
      await call('post', '/transactions', {
        description: 'Dinner',
        date: today,
        splits: [
          { accountId: zomato.id, amount: '10000' },
          { accountId: bank.id, amount: '-10000' },
        ],
      }),
    );

    const { plan } = ok<{ plan: { totalSpentPaise: string; lines: Record<string, unknown>[] } }>(
      await call('get', `/budget-plans/${created.id}`),
    );
    const foodLine = plan.lines.find((l) => l.label === 'All Food')!;
    const swiggyLine = plan.lines.find((l) => l.label === 'Swiggy Pin')!;

    expect(foodLine.accountIds).toEqual([]);
    expect(foodLine.categoryKeys).toEqual(['food']);
    expect(foodLine.categoryNames).toEqual(['Food']);
    expect(foodLine.matchedAccountCount).toBe(2);
    expect(swiggyLine.spentPaise).toBe('15000');
    expect(foodLine.spentPaise).toBe('10000');
    expect(plan.totalSpentPaise).toBe('25000');

    const { categories } = ok<{ categories: { accountId: number; budgeted: boolean }[] }>(
      await call('get', '/budget-plans/categories'),
    );
    const zomatoCat = categories.find((c) => c.accountId === zomato.id);
    expect(zomatoCat?.budgeted).toBe(true);
  });
});
