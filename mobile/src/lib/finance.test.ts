import {
  budgetPaceStatus,
  cashFlow,
  categoryTotals,
  monthlyCashFlow,
  netWorthTotals,
} from './finance';
import type { Account, Transaction } from '../hooks/useQueries';

function account(id: number, name: string, type: string, balance: string, subType?: string): Account {
  return { id, name, type, balance, subType };
}

function transaction(
  id: number,
  date: string,
  splits: { accountId: number; amount: string; type: 'ASSET' | 'EXPENSE' | 'INCOME' | 'LIABILITY' }[],
): Transaction {
  return {
    id,
    date,
    description: `t${id}`,
    status: 'COMPLETED',
    splits: splits.map((split, index) => ({
      id: id * 10 + index,
      accountId: split.accountId,
      amount: split.amount,
      account: account(split.accountId, `a${split.accountId}`, split.type, '0'),
    })),
  };
}

describe('cashFlow', () => {
  it('counts income as a negative credit and expense as a debit', () => {
    const rows = [
      transaction(1, '2026-11-02T10:00:00Z', [
        { accountId: 1, amount: '-5000000', type: 'INCOME' },
        { accountId: 2, amount: '5000000', type: 'ASSET' },
      ]),
      transaction(2, '2026-11-03T10:00:00Z', [
        { accountId: 3, amount: '125050', type: 'EXPENSE' },
        { accountId: 2, amount: '-125050', type: 'ASSET' },
      ]),
    ];
    const flow = cashFlow(rows);
    expect(flow.income).toBe(5000000n);
    expect(flow.expense).toBe(125050n);
    expect(flow.net).toBe(4874950n);
  });

  it('ignores transfers between two assets', () => {
    const rows = [
      transaction(3, '2026-11-04T10:00:00Z', [
        { accountId: 1, amount: '-100000', type: 'ASSET' },
        { accountId: 4, amount: '100000', type: 'ASSET' },
      ]),
    ];
    expect(cashFlow(rows)).toEqual({ income: 0n, expense: 0n, net: 0n });
  });

  it('respects the date window at both ends', () => {
    const rows = [
      transaction(4, '2026-10-31T23:59:59Z', [{ accountId: 3, amount: '100', type: 'EXPENSE' }]),
      transaction(5, '2026-11-01T00:00:00Z', [{ accountId: 3, amount: '200', type: 'EXPENSE' }]),
      transaction(6, '2026-11-30T23:59:59Z', [{ accountId: 3, amount: '400', type: 'EXPENSE' }]),
      transaction(7, '2026-12-01T00:00:00Z', [{ accountId: 3, amount: '800', type: 'EXPENSE' }]),
    ];
    const flow = cashFlow(
      rows,
      new Date('2026-11-01T00:00:00Z'),
      new Date('2026-11-30T23:59:59Z'),
    );
    expect(flow.expense).toBe(600n);
  });
});

describe('monthlyCashFlow', () => {
  it('buckets by calendar month, oldest first, including empty months', () => {
    const rows = [
      transaction(10, '2026-11-05T10:00:00Z', [{ accountId: 3, amount: '1000', type: 'EXPENSE' }]),
      transaction(11, '2026-09-05T10:00:00Z', [{ accountId: 1, amount: '-2000', type: 'INCOME' }]),
    ];
    const series = monthlyCashFlow(rows, 3, new Date('2026-11-15T12:00:00Z'));
    expect(series.map((point) => point.label.length > 0)).toEqual([true, true, true]);
    expect(series[0].income).toBe(2000n);
    expect(series[1].income).toBe(0n);
    expect(series[2].expense).toBe(1000n);
  });
});

describe('netWorthTotals', () => {
  it('treats a negative liability balance as money owed', () => {
    const totals = netWorthTotals([
      account(1, 'HDFC', 'ASSET', '10000000', 'bank'),
      account(2, 'Cash', 'ASSET', '250000', 'cash'),
      account(3, 'Home loan', 'LIABILITY', '-4000000'),
    ]);
    expect(totals.assets).toBe(10250000n);
    expect(totals.liabilities).toBe(4000000n);
    expect(totals.netWorth).toBe(6250000n);
    expect(totals.liquid).toBe(10250000n);
  });

  it('counts investment accounts in assets but not in liquid cash', () => {
    const totals = netWorthTotals([
      account(1, 'Zerodha', 'ASSET', '5000000', 'stock'),
      account(2, 'Wallet', 'ASSET', '100000', 'wallet'),
    ]);
    expect(totals.assets).toBe(5100000n);
    expect(totals.liquid).toBe(0n);
  });
});

describe('budgetPaceStatus', () => {
  const from = new Date('2026-11-01T00:00:00Z');
  const to = new Date('2026-11-30T23:59:59Z');
  const half = new Date('2026-11-15T12:00:00Z');

  it('is on track when spending follows the calendar', () => {
    const status = budgetPaceStatus(50000n, 100000n, { from, to, now: half });
    expect(status.pace).toBe('ON_TRACK');
  });

  it('watches a budget that is ahead of the calendar', () => {
    const status = budgetPaceStatus(80000n, 100000n, { from, to, now: half });
    expect(status.pace).toBe('WATCH');
  });

  it('is over the moment the limit is reached, not only past it', () => {
    const status = budgetPaceStatus(100000n, 100000n, { from, to, now: half });
    expect(status.pace).toBe('OVER');
  });

  it('stays on track exactly at the watch threshold', () => {
    const status = budgetPaceStatus(65000n, 100000n, { from, to, now: half });
    expect(status.ratioTime).toBeCloseTo(0.5, 2);
    expect(status.pace).toBe('ON_TRACK');
  });

  it('keeps a zero limit safe instead of dividing by zero', () => {
    const status = budgetPaceStatus(0n, 0n, { from, to, now: half });
    expect(status.pace).toBe('ON_TRACK');
    expect(status.ratioUsed).toBe(0);
    expect(status.safeDaily).toBe(0n);
  });

  it('reports the daily allowance from what is left', () => {
    const status = budgetPaceStatus(40000n, 100000n, { from, to, now: half });
    expect(status.daysLeft).toBeGreaterThan(0);
    expect(status.safeDaily * BigInt(status.daysLeft) <= 60000n).toBe(true);
  });
});

describe('categoryTotals', () => {
  it('sums by account, sorts largest first and shares sum to one', () => {
    const accounts = [
      account(1, 'Salary', 'INCOME', '0'),
      account(2, 'Groceries', 'EXPENSE', '0'),
      account(3, 'Fuel', 'EXPENSE', '0'),
    ];
    const rows = [
      transaction(20, '2026-11-02T10:00:00Z', [
        { accountId: 2, amount: '300000', type: 'EXPENSE' },
        { accountId: 1, amount: '-300000', type: 'INCOME' },
      ]),
      transaction(21, '2026-11-03T10:00:00Z', [
        { accountId: 3, amount: '100000', type: 'EXPENSE' },
        { accountId: 1, amount: '-100000', type: 'INCOME' },
      ]),
    ];
    const totals = categoryTotals(rows, accounts, { type: 'EXPENSE' });
    expect(totals.map((row) => row.account.name)).toEqual(['Groceries', 'Fuel']);
    expect(totals[0].total).toBe(300000n);
    expect(totals.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(1, 6);
  });

  it('drops categories with no activity in the window', () => {
    const accounts = [account(2, 'Groceries', 'EXPENSE', '0')];
    const rows = [
      transaction(22, '2026-09-02T10:00:00Z', [{ accountId: 2, amount: '300000', type: 'EXPENSE' }]),
    ];
    expect(
      categoryTotals(rows, accounts, { from: new Date('2026-11-01T00:00:00Z') }),
    ).toEqual([]);
  });
});
