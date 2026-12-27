import { cashFlow, isFutureDate, netWorthTotals } from '../../../lib/finance';
import { decimalToMinor, minor } from '../../../lib/money';
import type { Account, Transaction } from '../../../hooks/useQueries';
import { balanceSheet, cashFlow as localCashFlow, netWorthBreakdown, netWorthSnapshots, netWorthTimeline } from '../finance';
import { listAccounts, netWorthHistory } from '../ledger';
import { mutate, useTestBackend } from '../store';

function offsetIsoDay(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

describe('Group 2: Future-dated entries excluded until their date', () => {
  beforeEach(() => {
    useTestBackend();
  });

  test('future expense of 850 is excluded from balances, net worth, cash flow, and activity totals', async () => {
    const today = offsetIsoDay(0);
    const tomorrow = offsetIsoDay(1);

    await mutate((db) => {
      db.accounts = [
        { id: 1, name: 'Bank', type: 'ASSET', subType: 'savings', currency: 'INR', isArchived: false, createdAt: today },
        { id: 2, name: 'Food', type: 'EXPENSE', subType: 'food', currency: 'INR', isArchived: false, createdAt: today },
        { id: 3, name: 'Opening Balances', type: 'EQUITY', subType: 'opening-balance', currency: 'INR', isArchived: false, createdAt: today },
      ];
      db.transactions = [
        { id: 1, description: 'Opening balance', date: `${today}T00:00:00.000Z`, status: 'COMPLETED', source: 'OPENING', tags: [], createdAt: today, updatedAt: today },
        { id: 2, description: 'Future dinner', date: `${tomorrow}T00:00:00.000Z`, status: 'COMPLETED', source: 'MANUAL', tags: [], createdAt: today, updatedAt: today },
      ];
      db.splits = [
        { id: 1, transactionId: 1, accountId: 1, amount: 33045_00 },
        { id: 2, transactionId: 1, accountId: 3, amount: -33045_00 },
        { id: 3, transactionId: 2, accountId: 2, amount: 850_00 },
        { id: 4, transactionId: 2, accountId: 1, amount: -850_00 },
      ];
    });

    const accounts = await listAccounts();
    const bank = accounts.find((a) => a.id === 1)!;
    expect(minor(bank.balance)).toBe(33045_00n);

    const uiNw = netWorthTotals(accounts as unknown as Account[]);
    expect(uiNw.netWorth).toBe(33045_00n);

    const bs = await balanceSheet(today);
    expect(decimalToMinor(bs.totalAssets)).toBe(33045_00n);

    expect((await netWorthBreakdown()).netWorth).toBe(33045_00);
    expect((await netWorthTimeline(3)).points.slice(-1)[0].netWorth).toBe(33045_00);
    expect(minor((await netWorthSnapshots()).slice(-1)[0].netWorth)).toBe(33045_00n);
    expect((await netWorthHistory()).slice(-1)[0].netWorth).toBe(33045_00);

    const cf = await localCashFlow(offsetIsoDay(-30), offsetIsoDay(30));
    expect(decimalToMinor(cf.closing)).toBe(33045_00n);

    const uiTx: Transaction[] = [
      {
        id: 2,
        description: 'Future dinner',
        date: tomorrow,
        status: 'COMPLETED',
        splits: [
          { id: 3, amount: '85000', accountId: 2, account: { id: 2, name: 'Food', type: 'EXPENSE' } },
          { id: 4, amount: '-85000', accountId: 1, account: { id: 1, name: 'Bank', type: 'ASSET' } },
        ],
      } as unknown as Transaction,
    ];
    expect(isFutureDate(tomorrow)).toBe(true);
    expect(isFutureDate(today)).toBe(false);
    expect(cashFlow(uiTx).expense).toBe(0n);
  });

  test('Grace case: future entry of 1,500 keeps Overview and Balance sheet aligned at 9,606', async () => {
    const today = offsetIsoDay(0);
    const nextWeek = offsetIsoDay(7);

    await mutate((db) => {
      db.accounts = [
        { id: 1, name: 'Bank', type: 'ASSET', subType: 'savings', currency: 'INR', isArchived: false, createdAt: today },
        { id: 2, name: 'Salary', type: 'INCOME', subType: 'salary', currency: 'INR', isArchived: false, createdAt: today },
        { id: 3, name: 'Opening Balances', type: 'EQUITY', subType: 'opening-balance', currency: 'INR', isArchived: false, createdAt: today },
      ];
      db.transactions = [
        { id: 1, description: 'Opening balance', date: `${today}T00:00:00.000Z`, status: 'COMPLETED', source: 'OPENING', tags: [], createdAt: today, updatedAt: today },
        { id: 2, description: 'Future bonus', date: `${nextWeek}T00:00:00.000Z`, status: 'COMPLETED', source: 'MANUAL', tags: [], createdAt: today, updatedAt: today },
      ];
      db.splits = [
        { id: 1, transactionId: 1, accountId: 1, amount: 9606_00 },
        { id: 2, transactionId: 1, accountId: 3, amount: -9606_00 },
        { id: 3, transactionId: 2, accountId: 1, amount: 1500_00 },
        { id: 4, transactionId: 2, accountId: 2, amount: -1500_00 },
      ];
    });

    const accounts = await listAccounts();
    expect(netWorthTotals(accounts as unknown as Account[]).netWorth).toBe(9606_00n);
    const bs = await balanceSheet(today);
    expect(decimalToMinor(bs.totalAssets) - decimalToMinor(bs.totalLiabilities)).toBe(9606_00n);
    const cf = await localCashFlow(offsetIsoDay(-30), offsetIsoDay(30));
    expect(decimalToMinor(cf.closing)).toBe(9606_00n);
  });
});
