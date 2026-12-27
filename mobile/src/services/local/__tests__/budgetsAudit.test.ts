import { budgetPaceStatus } from '../../../lib/finance';
import { budgetStatus } from '../budgets';
import { mutate, useTestBackend } from '../store';

describe('Group 6: Budgets multi-bucket deduplication, pace formula, and floor rounding', () => {
  beforeEach(async () => {
    useTestBackend();
    const today = new Date().toISOString().slice(0, 10);
    await mutate((db) => {
      db.accounts = [
        { id: 1, name: 'Bank', type: 'ASSET', subType: 'savings', currency: 'INR', isArchived: false, createdAt: today },
        { id: 2, name: 'Dining', type: 'EXPENSE', subType: 'food', currency: 'INR', isArchived: false, createdAt: today },
      ];
      db.transactions = [
        { id: 1, description: 'Dinner', date: `${today}T00:00:00.000Z`, status: 'COMPLETED', source: 'MANUAL', tags: ['eat'], createdAt: today, updatedAt: today },
      ];
      db.splits = [
        { id: 1, transactionId: 1, accountId: 2, amount: 1000_00 },
        { id: 2, transactionId: 1, accountId: 1, amount: -1000_00 },
      ];
      db.budgets = [
        {
          id: 'b1',
          name: 'Monthly',
          period: 'MONTHLY',
          type: 'FIXED',
          rollover: false,
          rolloverCapPaise: null,
          startDate: `${today.slice(0, 7)}-01`,
          endDate: null,
          notes: null,
          createdAt: today,
        },
      ];
      db.budgetItems = [
        { id: 'i1', budgetId: 'b1', name: 'Food bucket', accountId: 2, accountIds: [2], categoryKeys: [], tag: null, amountPaise: '500000', percent: null, alertAt: [80, 100], parentId: null, createdAt: today },
        { id: 'i2', budgetId: 'b1', name: 'Tag bucket', accountId: null, accountIds: [], categoryKeys: [], tag: 'eat', amountPaise: '200000', percent: null, alertAt: [80, 100], parentId: null, createdAt: today },
      ];
    });
  });

  test('overlapping buckets count the same expense split only once in totalSpentPaise', async () => {
    const now = new Date();
    const status = await mutate((db) => budgetStatus(db, db.budgets[0], now));
    expect(status.totalSpentPaise).toBe('100000');
    expect(status.totalLimitPaise).toBe('700000');
    expect(status.dailyAllowanceRule).toBe('floor');
    expect(status.paceFormula).toMatch(/OVER when spent > limit/);
  });

  test('budgetPaceStatus uses floor rounding for safeDaily and matches backend thresholds', () => {
    const from = new Date('2026-12-01T00:00:00Z');
    const to = new Date('2026-12-31T00:00:00Z');
    const now = new Date('2026-12-28T00:00:00Z');
    const res = budgetPaceStatus(1000_00n, 1001_00n, { from, to, now });
    expect(res.daysLeft).toBe(3);
    expect(res.safeDaily).toBe(33n);
    expect(res.pace).toBe('WATCH');
  });
});
