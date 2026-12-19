import { describe, expect, it } from 'vitest';
import { groupAccountsByType } from '../account-match';
import { filterItems, stepIndex } from '../palette-search';
import {
  applyRemainder,
  balanceRemainder,
  describeDraft,
  draftSplitsToSimple,
  parseDateText,
  parseRupeesToPaise,
  paiseToField,
  simpleToDraftSplits,
  splitTotals,
  toDateInputValue,
  type DraftSplit,
} from '../transaction-draft';

const split = (over: Partial<DraftSplit> = {}): DraftSplit => ({
  accountId: 'acc',
  debit: '',
  credit: '',
  units: '',
  ...over,
});

const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;

describe('parseRupeesToPaise', () => {
  it('reads plain, grouped and prefixed rupees', () => {
    expect(parseRupeesToPaise('500')).toBe(50000);
    expect(parseRupeesToPaise('1,250.5')).toBe(125050);
    expect(parseRupeesToPaise('₹1 250')).toBe(125000);
    expect(parseRupeesToPaise('0.75')).toBe(75);
  });

  it('rejects empty, negative, zero and over-precise input', () => {
    expect(parseRupeesToPaise('')).toBeNull();
    expect(parseRupeesToPaise('0')).toBeNull();
    expect(parseRupeesToPaise('-40')).toBeNull();
    expect(parseRupeesToPaise('12.345')).toBeNull();
    expect(parseRupeesToPaise('abc')).toBeNull();
  });
});

describe('splitTotals', () => {
  it('adds both sides and reports the difference', () => {
    const totals = splitTotals([split({ debit: '500' }), split({ credit: '200' })]);
    expect(totals.debitPaise).toBe(50000);
    expect(totals.creditPaise).toBe(20000);
    expect(totals.differencePaise).toBe(30000);
    expect(totals.balanced).toBe(false);
  });

  it('is balanced only when both sides are equal and non-zero', () => {
    expect(splitTotals([split({ debit: '500' }), split({ credit: '500' })]).balanced).toBe(true);
    expect(splitTotals([split(), split()]).balanced).toBe(false);
  });
});

describe('balance helper', () => {
  it('fills the empty credit leg when debits outweigh credits', () => {
    const splits = [split({ accountId: 'bank', debit: '1200' }), split({ accountId: 'food' })];
    expect(balanceRemainder(splits)).toEqual({ index: 1, field: 'credit', paise: 120000, action: 'fill' });
    const balanced = applyRemainder(splits);
    expect(balanced[1].credit).toBe('1200');
    expect(splitTotals(balanced).balanced).toBe(true);
  });

  it('adjusts the largest posting when no empty row exists (P2-11 edit mode)', () => {
    const splits = [split({ accountId: 'bank', credit: '100' }), split({ accountId: 'food', debit: '90' })];
    const remainder = balanceRemainder(splits);
    expect(remainder).toMatchObject({ index: 1, field: 'debit', paise: 10000, action: 'adjust' });
    const balanced = applyRemainder(splits);
    expect(balanced[1].debit).toBe('100');
    expect(splitTotals(balanced).balanced).toBe(true);
  });

  it('adds a posting when no same-side row can absorb the difference', () => {
    const splits = [split({ accountId: 'bank', credit: '100' })];
    const remainder = balanceRemainder(splits);
    expect(remainder).toMatchObject({ index: 1, field: 'debit', paise: 10000, action: 'add' });
    const balanced = applyRemainder(splits);
    expect(balanced).toHaveLength(2);
    expect(splitTotals(balanced).balanced).toBe(true);
  });

  it('fills the empty debit leg when credits outweigh debits', () => {
    const splits = [split({ accountId: 'bank', credit: '300' }), split({ accountId: 'food' })];
    const balanced = applyRemainder(splits);
    expect(balanced[1].debit).toBe('300');
    expect(splitTotals(balanced).balanced).toBe(true);
  });

  it('returns null when already balanced', () => {
    expect(balanceRemainder([split({ debit: '10' }), split({ credit: '10' })])).toBeNull();
  });
});

describe('simple and advanced stay in sync', () => {
  it('builds the two legs from a simple transfer', () => {
    const splits = simpleToDraftSplits('bank', 'food', 50000);
    expect(splits).toHaveLength(2);
    expect(splits[0]).toMatchObject({ accountId: 'bank', credit: '500', debit: '' });
    expect(splits[1]).toMatchObject({ accountId: 'food', debit: '500', credit: '' });
  });

  it('reads a two-leg split back as a simple transfer, in either row order', () => {
    const forwards = simpleToDraftSplits('bank', 'food', 123450);
    expect(draftSplitsToSimple(forwards)).toEqual({
      fromAccountId: 'bank',
      toAccountId: 'food',
      amountPaise: 123450,
    });
    expect(draftSplitsToSimple([forwards[1], forwards[0]])?.fromAccountId).toBe('bank');
  });

  it('refuses to reduce a real split or an unequal pair', () => {
    const three = [...simpleToDraftSplits('bank', 'food', 50000), split({ accountId: 'travel', debit: '0' })];
    expect(draftSplitsToSimple(three)).toBeNull();
    expect(draftSplitsToSimple([split({ accountId: 'a', credit: '500' }), split({ accountId: 'b', debit: '400' })])).toBeNull();
  });
});

describe('parseDateText', () => {
  const today = new Date(2026, 10, 29); // Sunday 29 November 2026

  it('handles the relative words', () => {
    expect(toDateInputValue(parseDateText('today', today)!)).toBe('2026-11-29');
    expect(toDateInputValue(parseDateText('Yesterday', today)!)).toBe('2026-11-28');
    expect(toDateInputValue(parseDateText('tomorrow', today)!)).toBe('2026-11-30');
  });

  it('resolves weekdays backwards from today', () => {
    expect(toDateInputValue(parseDateText('friday', today)!)).toBe('2026-11-27');
    expect(toDateInputValue(parseDateText('sunday', today)!)).toBe('2026-11-29');
    expect(toDateInputValue(parseDateText('last friday', today)!)).toBe('2026-11-20');
  });

  it('reads day-month, month-day, numeric and ISO forms', () => {
    expect(toDateInputValue(parseDateText('15 nov', today)!)).toBe('2026-11-15');
    expect(toDateInputValue(parseDateText('nov 15', today)!)).toBe('2026-11-15');
    expect(toDateInputValue(parseDateText('15 november 2025', today)!)).toBe('2025-11-15');
    expect(toDateInputValue(parseDateText('15/11', today)!)).toBe('2026-11-15');
    expect(toDateInputValue(parseDateText('15-11-2026', today)!)).toBe('2026-11-15');
    expect(toDateInputValue(parseDateText('2026-11-15', today)!)).toBe('2026-11-15');
  });

  it('rejects impossible dates and nonsense', () => {
    expect(parseDateText('31 feb', today)).toBeNull();
    expect(parseDateText('2026-02-30', today)).toBeNull();
    expect(parseDateText('someday', today)).toBeNull();
    expect(parseDateText('', today)).toBeNull();
  });
});

describe('describeDraft', () => {
  it('writes the preview line from the parts', () => {
    expect(describeDraft({ amountPaise: 50000, fromName: 'HDFC', toName: 'Food & Dining', format: inr })).toBe(
      '₹500 from HDFC → Food & Dining',
    );
    expect(describeDraft({ amountPaise: null, format: inr })).toBe('Enter an amount to see the entry');
    expect(describeDraft({ amountPaise: 50000, splitCount: 3, format: inr })).toBe('₹500 split across 3 accounts');
    expect(describeDraft({ amountPaise: 50000, fromName: 'HDFC', format: inr })).toBe('₹500 out of HDFC');
    expect(describeDraft({ amountPaise: 50000, toName: 'Food', format: inr })).toBe('₹500 into Food');
  });

  it('formats paise back to a field value', () => {
    expect(paiseToField(50000)).toBe('500');
    expect(paiseToField(125050)).toBe('1250.50');
    expect(paiseToField(0)).toBe('');
  });
});

describe('account picker grouping', () => {
  const accounts = [
    { name: 'HDFC Bank', type: 'ASSET', subType: 'bank' },
    { name: 'Bank', type: 'ASSET', subType: 'bank' },
    { name: 'Credit Card', type: 'LIABILITY', subType: 'card' },
    { name: 'Salary', type: 'INCOME', subType: 'salary' },
    { name: 'Groceries', type: 'EXPENSE', subType: 'category' },
    { name: 'Opening Balance', type: 'EQUITY', subType: 'equity' },
    { name: 'Mutual Funds', type: 'ASSET', subType: 'investment' },
  ];

  it('lists groups in accounting order: assets, liabilities, income, expenses, equity', () => {
    expect(groupAccountsByType(accounts, '').map((group) => group.label)).toEqual([
      'Assets',
      'Liabilities',
      'Income',
      'Expenses',
      'Equity',
    ]);
  });

  it('ranks a prefix above a later word and moves the best group first', () => {
    const groups = groupAccountsByType(accounts, 'b');
    expect(groups[0].label).toBe('Assets');
    expect(groups[0].accounts.map((account) => account.name)).toEqual(['Bank', 'HDFC Bank']);
    // "b" also matches "Opening Balance" in Equity, which must stay behind the stronger hit.
    expect(groups.map((group) => group.label)).toEqual(['Assets', 'Equity']);
  });

  it('drops every group when nothing matches, so the sheet can offer create', () => {
    expect(groupAccountsByType(accounts, 'zzz')).toHaveLength(0);
  });

  it('falls back to the group name so typing a type still finds accounts', () => {
    const groups = groupAccountsByType(accounts, 'equity');
    expect(groups[0].label).toBe('Equity');
  });

  it('ranks an account kind above a word inside a name, so "b" opens on a bank', () => {
    const withKind = [
      { name: 'NRE Savings', type: 'ASSET', subType: 'bank' },
      { name: 'Opening Balance', type: 'EQUITY', subType: 'equity' },
    ];
    const groups = groupAccountsByType(withKind, 'b');
    expect(groups[0].label).toBe('Assets');
    expect(groups[0].accounts[0].name).toBe('NRE Savings');
  });
});

describe('workspace search', () => {
  const items = [
    { label: 'Transactions', hint: 'Every entry' },
    { label: 'Profit and loss', hint: 'Income against expenses' },
    { label: 'Balance sheet', hint: 'What you own and owe' },
  ];

  it('puts a label prefix above a description hit', () => {
    const results = filterItems([...items, { label: 'Reports', hint: 'Profit and loss, cash flow' }], 'profit');
    expect(results[0].label).toBe('Profit and loss');
    expect(results.map((item) => item.label)).toContain('Reports');
  });

  it('matches on the description and drops everything else', () => {
    expect(filterItems(items, 'own').map((item) => item.label)).toEqual(['Balance sheet']);
    expect(filterItems(items, 'payroll')).toEqual([]);
  });

  it('caps a group so one kind of result cannot flood the list', () => {
    const many = Array.from({ length: 12 }, (_, index) => ({ label: `Account ${index}` }));
    expect(filterItems(many, 'account', { limit: 6 })).toHaveLength(6);
  });

  it('keeps a page out of the way when only its description mentions the words', () => {
    const page = { label: 'Reports', hint: 'Profit and loss, balance sheet, cash flow, trial balance' };
    expect(filterItems([page], 'balance sheet', { includeHint: false })).toEqual([]);
    expect(filterItems([page], 'balance sheet')).toEqual([page]);
  });

  it('moves the selection with the arrow keys and wraps at both ends', () => {
    expect(stepIndex(0, 3, 1)).toBe(1);
    expect(stepIndex(2, 3, 1)).toBe(0);
    expect(stepIndex(0, 3, -1)).toBe(2);
    expect(stepIndex(0, 0, 1)).toBe(0);
  });
});
