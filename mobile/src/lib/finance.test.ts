import {
  balanceSheetAccounts,
  budgetPaceStatus,
  cashFlow,
  categoryTotals,
  flowCategories,
  flowEntries,
  flowStats,
  isLiquidAssetAccount,
  monthlyCashFlow,
  netWorthTotals,
  trendBarHeight,
} from './finance';
import {
  buildJournal,
  draftFromTransaction,
  entryDisplay,
  isInvestmentAccount,
  journalToSplits,
  keypadReduce,
  REALIZED_GAIN_PREVIEW_ID,
  simpleLegs,
  unassigned,
  unposted,
} from './journal';
import { visibleTabs } from './tabs';
import type { Account, Transaction } from '../hooks/useQueries';

function account(id: number, name: string, type: string, balance: string, subType?: string): Account {
  return { id, name, type, balance, subType };
}

function transaction(
  id: number,
  date: string,
  splits: { accountId: number; amount: string; type: 'ASSET' | 'EXPENSE' | 'INCOME' | 'LIABILITY'; name?: string }[],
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
      account: account(split.accountId, split.name ?? `a${split.accountId}`, split.type, '0'),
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

  it('counts wallet in liquid cash but excludes investment accounts', () => {
    const totals = netWorthTotals([
      account(1, 'Zerodha', 'ASSET', '5000000', 'stock'),
      account(2, 'Wallet', 'ASSET', '100000', 'wallet'),
      account(3, 'Credit Card', 'LIABILITY', '-250000', 'credit-card'),
    ]);
    expect(totals.assets).toBe(5100000n);
    expect(totals.liabilities).toBe(250000n);
    expect(totals.netWorth).toBe(4850000n);
    expect(totals.liquid).toBe(100000n);
  });

  it('excludes INCOME, EXPENSE, and EQUITY accounts from net worth', () => {
    const totals = netWorthTotals([
      account(1, 'HDFC', 'ASSET', '500000', 'bank'),
      account(2, 'Card', 'LIABILITY', '-100000', 'credit-card'),
      account(3, 'Salary', 'INCOME', '-800000'),
      account(4, 'Food', 'EXPENSE', '200000'),
      account(5, 'Opening Balances', 'EQUITY', '-400000'),
    ]);
    expect(totals.assets).toBe(500000n);
    expect(totals.liabilities).toBe(100000n);
    expect(totals.netWorth).toBe(400000n);
    expect(totals.liquid).toBe(500000n);
  });

  it('excludes credit cards and investment accounts from isLiquidAssetAccount', () => {
    expect(isLiquidAssetAccount({ type: 'ASSET', subType: 'bank-account' })).toBe(true);
    expect(isLiquidAssetAccount({ type: 'ASSET', subType: 'wallet' })).toBe(true);
    expect(isLiquidAssetAccount({ type: 'LIABILITY', subType: 'credit-card' })).toBe(false);
    expect(isLiquidAssetAccount({ type: 'ASSET', subType: 'credit-card' })).toBe(false);
    expect(isLiquidAssetAccount({ type: 'ASSET', subType: 'mutual-fund' })).toBe(false);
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

  it('is over only once the limit is exceeded', () => {
    const status = budgetPaceStatus(100001n, 100000n, { from, to, now: half });
    expect(status.pace).toBe('OVER');
    expect(budgetPaceStatus(100000n, 100000n, { from, to, now: half }).pace).toBe('WATCH');
  });

  it('stays on track up to 125% of elapsed time (at 60%+ used)', () => {
    const status = budgetPaceStatus(62000n, 100000n, { from, to, now: half });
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

describe('entry keypad', () => {
  it('builds an amount from discrete key presses without an input field', () => {
    let text = '';
    for (const key of ['1', '2', '.', '5'] as const) text = keypadReduce(text, key);
    expect(text).toBe('12.5');
    expect(keypadReduce('12.5', '5')).toBe('12.55');
  });

  it('stops at the currency decimal places', () => {
    expect(keypadReduce('12.55', '7')).toBe('12.55');
    expect(keypadReduce('12.5', '.')).toBe('12.5');
  });

  it('treats the first zero as a placeholder, not a leading digit', () => {
    expect(keypadReduce('', '0')).toBe('0');
    expect(keypadReduce('0', '5')).toBe('5');
    expect(keypadReduce('0', '.')).toBe('0.');
    expect(keypadReduce('0', '00')).toBe('0');
  });

  it('appends double zeros and deletes one character at a time', () => {
    expect(keypadReduce('1', '00')).toBe('100');
    expect(keypadReduce('100', 'back')).toBe('10');
    expect(keypadReduce('1', 'back')).toBe('');
  });

  it('caps the whole part at nine digits', () => {
    expect(keypadReduce('123456789', '9')).toBe('123456789');
  });

  it('groups typing the way the amount hero shows it', () => {
    expect(entryDisplay('')).toBe('0');
    expect(entryDisplay('1234567.8')).toBe('12,34,567.8');
    expect(entryDisplay('1234567.8', 'en-US')).toBe('1,234,567.8');
  });
});

describe('double entry journal', () => {
  it('posts a single expense as DR category / CR account', () => {
    const journal = buildJournal({
      kind: 'EXPENSE',
      total: 125000n,
      sourceAccountId: 1,
      categoryAccountId: 2,
    });
    expect(journal.debits.map((row) => [row.accountId, row.amount])).toEqual([[2, 125000n]]);
    expect(journal.credits.map((row) => [row.accountId, row.amount])).toEqual([[1, 125000n]]);
    expect(journal.balanced).toBe(true);
    expect(journalToSplits(journal)).toEqual([
      { accountId: 2, amount: '125000' },
      { accountId: 1, amount: '-125000' },
    ]);
  });

  it('balances a multi-line entry with an automatic credit leg', () => {
    const journal = buildJournal({
      kind: 'EXPENSE',
      total: 25000n,
      sourceAccountId: 1,
      lines: [
        { key: 'a', accountId: 2, amount: 20000n },
        { key: 'b', accountId: 3, amount: 5000n },
      ],
    });
    expect(journal.debits).toHaveLength(2);
    expect(journal.credits).toHaveLength(1);
    expect(journal.credits[0]).toMatchObject({ accountId: 1, amount: 25000n, auto: true });
    const splits = journalToSplits(journal);
    const net = splits.reduce((sum, split) => sum + BigInt(split.amount), 0n);
    expect(net).toBe(0n);
  });

  it('keeps the funding leg at the typed amount so a partly assigned split cannot post', () => {
    const lines = [
      { key: 'a', accountId: 2, amount: 50000n },
      { key: 'b', accountId: null, amount: 50000n },
    ];
    const journal = buildJournal({ kind: 'EXPENSE', total: 100000n, sourceAccountId: 1, lines });
    expect(journal.credits).toHaveLength(1);
    expect(journal.credits[0].amount).toBe(100000n);
    expect(journal.debitTotal).toBe(50000n);
    expect(journal.balanced).toBe(false);
    expect(journal.difference).toBe(-50000n);
    expect(unassigned(100000n, lines)).toBe(0n);
    expect(unposted(100000n, lines)).toBe(50000n);
  });

  it('flags a split whose lines add up to more than the amount', () => {
    const journal = buildJournal({
      kind: 'EXPENSE',
      total: 100000n,
      sourceAccountId: 1,
      lines: [
        { key: 'a', accountId: 2, amount: 70000n },
        { key: 'b', accountId: 3, amount: 70000n },
      ],
    });
    expect(journal.creditTotal).toBe(100000n);
    expect(journal.debitTotal).toBe(140000n);
    expect(journal.balanced).toBe(false);
  });

  it('mirrors the sides for income', () => {
    const journal = buildJournal({
      kind: 'INCOME',
      total: 500000n,
      sourceAccountId: 1,
      categoryAccountId: 9,
    });
    expect(journal.credits.map((row) => row.accountId)).toEqual([9]);
    expect(journal.debits.map((row) => row.accountId)).toEqual([1]);
    const splits = journalToSplits(journal).sort((a, b) => a.accountId - b.accountId);
    expect(splits).toEqual([
      { accountId: 1, amount: '500000' },
      { accountId: 9, amount: '-500000' },
    ]);
  });

  it('moves money between two accounts on a transfer', () => {
    const journal = buildJournal({
      kind: 'TRANSFER',
      total: 300000n,
      sourceAccountId: 1,
      transferTo: 4,
    });
    expect(journal.debits[0]).toMatchObject({ accountId: 4, side: 'DR' });
    expect(journal.credits[0]).toMatchObject({ accountId: 1, side: 'CR' });
    expect(journal.balanced).toBe(true);
  });

  it('refuses to call an empty entry balanced', () => {
    const journal = buildJournal({ kind: 'EXPENSE', total: 0n, sourceAccountId: 1, categoryAccountId: null });
    expect(journal.balanced).toBe(false);
    expect(unassigned(1000n, [{ key: 'a', accountId: 2, amount: 400n }])).toBe(600n);
  });

  it('rebuilds the original journal when editing', () => {
    const existing = transaction(7, '2026-11-20T10:00:00Z', [
      { accountId: 2, amount: '125000', type: 'EXPENSE' },
      { accountId: 1, amount: '-125000', type: 'ASSET' },
    ]);
    const draft = draftFromTransaction(existing);
    expect(draft.kind).toBe('EXPENSE');
    expect(draft.total).toBe(125000n);
    expect(draft.sourceAccountId).toBe(1);
    expect(draft.categoryAccountId).toBe(2);
    expect(draft.lines).toEqual([]);
  });
});
 

describe('simple mode legs', () => {
  const fund: Account = {
    id: 7,
    name: 'Index Fund',
    type: 'ASSET',
    subType: 'mutual-fund',
    balance: '0',
    averageBuyPrice: 100_000,
  };
  const bank = account(3, 'Bank', 'ASSET', '0');

  it('splits an investment sale at cost basis and books the gain', () => {
    const legs = simpleLegs({
      fromId: fund.id,
      toId: bank.id,
      amount: 1_500_000n,
      units: 10,
      fromAccount: fund,
      toAccount: bank,
      gainAccountId: REALIZED_GAIN_PREVIEW_ID,
    });

    expect(legs).toEqual([
      { accountId: bank.id, amount: 1_500_000n, units: undefined },
      { accountId: fund.id, amount: -1_000_000n, units: -10 },
      { accountId: REALIZED_GAIN_PREVIEW_ID, amount: -500_000n },
    ]);
    expect(legs.reduce((total, leg) => total + leg.amount, 0n)).toBe(0n);
  });

  it('debits an expense account when an investment sells at a loss', () => {
    const legs = simpleLegs({
      fromId: fund.id,
      toId: bank.id,
      amount: 900_000n,
      units: 10,
      fromAccount: fund,
      toAccount: bank,
      gainAccountId: 42,
    });

    expect(legs).toEqual([
      { accountId: bank.id, amount: 900_000n, units: undefined },
      { accountId: fund.id, amount: -1_000_000n, units: -10 },
      { accountId: 42, amount: 100_000n },
    ]);
    expect(legs.reduce((total, leg) => total + leg.amount, 0n)).toBe(0n);
  });

  it('leaves the gain leg out when nothing is gained or lost', () => {
    const legs = simpleLegs({
      fromId: fund.id,
      toId: bank.id,
      amount: 1_000_000n,
      units: 10,
      fromAccount: fund,
      toAccount: bank,
      gainAccountId: REALIZED_GAIN_PREVIEW_ID,
    });

    expect(legs).toHaveLength(2);
  });

  it('posts a plain transfer when the average cost is unknown', () => {
    const legs = simpleLegs({
      fromId: 9,
      toId: bank.id,
      amount: 250_000n,
      units: 4,
      fromAccount: { id: 9, name: 'New Fund', type: 'ASSET', subType: 'mutual-fund', balance: '0' },
      toAccount: bank,
    });

    expect(legs).toEqual([
      { accountId: bank.id, amount: 250_000n, units: undefined },
      { accountId: 9, amount: -250_000n, units: -4 },
    ]);
  });

  it('carries units on both sides of a purchase', () => {
    const legs = simpleLegs({
      fromId: bank.id,
      toId: fund.id,
      amount: 500_000n,
      units: 5,
      fromAccount: bank,
      toAccount: fund,
    });

    expect(legs).toEqual([
      { accountId: fund.id, amount: 500_000n, units: 5 },
      { accountId: bank.id, amount: -500_000n, units: undefined },
    ]);
  });

  it('treats only asset holdings as investments', () => {
    expect(isInvestmentAccount(fund)).toBe(true);
    expect(isInvestmentAccount(bank)).toBe(false);
    expect(isInvestmentAccount({ ...fund, type: 'EXPENSE' })).toBe(false);
    expect(isInvestmentAccount(undefined)).toBe(false);
  });
});

describe("visible tabs", () => {
  it("drops routes parked in the (tabs) group so the bar keeps five items", () => {
    const routes = [
      { name: "index" },
      { name: "investments" },
      { name: "transactions" },
      { name: "debts" },
      { name: "settings" },
    ];
    expect(visibleTabs(routes).map((route) => route.name)).toEqual(["index", "transactions", "settings"]);
  });

  it("keeps the declared order of the visible tabs", () => {
    const routes = [{ name: "settings" }, { name: "index" }, { name: "plan" }];
    expect(visibleTabs(routes).map((route) => route.name)).toEqual(["settings", "index", "plan"]);
  });
});

describe('trendBarHeight', () => {
  it('scales positive values proportionally against the track and floors tiny/empty months at minimum', () => {
    expect(trendBarHeight(0, 1000, 120)).toBe(4);
    expect(trendBarHeight(500, 1000, 120)).toBe(60);
    expect(trendBarHeight(2000, 1000, 120)).toBe(120);
    expect(trendBarHeight(-250, 1000, 120)).toBe(30);
  });
});

describe('balanceSheetAccounts and flow helpers', () => {
  it('filters balance sheet accounts to positive ASSETs and LIABILITYs only', () => {
    const result = balanceSheetAccounts([
      account(1, 'Bank', 'ASSET', '250000', 'bank'),
      account(2, 'Zero Asset', 'ASSET', '0', 'bank'),
      account(3, 'Card', 'LIABILITY', '-50000', 'credit-card'),
      account(4, 'Salary', 'INCOME', '-800000'),
      account(5, 'Food', 'EXPENSE', '120000'),
    ]);
    expect(result.assets.map((a) => a.id)).toEqual([1]);
    expect(result.liabilities.map((a) => a.id)).toEqual([3]);
  });

  it('aggregates income and expense flow stats by category', () => {
    const rows = [
      transaction(1, '2026-11-10T10:00:00Z', [
        { accountId: 10, amount: '-500000', type: 'INCOME', name: 'Salary' },
        { accountId: 1, amount: '500000', type: 'ASSET', name: 'Bank' },
      ]),
      transaction(2, '2026-11-12T10:00:00Z', [
        { accountId: 20, amount: '120000', type: 'EXPENSE', name: 'Food' },
        { accountId: 1, amount: '-120000', type: 'ASSET', name: 'Bank' },
      ]),
    ];
    const incomeEntries = flowEntries(rows, 'income');
    const expenseStats = flowStats(flowEntries(rows, 'expense'), 1, new Date('2026-11-20T12:00:00Z'));
    expect(flowCategories(incomeEntries)[0]?.amount).toBe(500000);
    expect(expenseStats.total).toBe(120000);
    expect(expenseStats.categories[0]?.name).toBe('Food');
  });
});
