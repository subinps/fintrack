import { describe, expect, it } from 'vitest';
import { balanceSheetAccounts, detectRecurring, summarizeAccounts, trendBarHeight, type CashflowPoint } from '../finance';
import { rootPercentTotal, toPlanLinesPayload, type EditableBudgetLine } from '../budget-lines';
import { calendarDay, dayKey } from '../utils';
import type { Account } from '../../hooks/useQueries';

const point = (key: string, expense: number): CashflowPoint => ({
  key,
  label: key,
  fullLabel: key,
  income: 0,
  expense,
  net: -expense,
});

const account = (balance: string): Account => ({
  id: 1,
  name: 'Savings',
  type: 'ASSET',
  subType: 'bank',
  balance,
});

describe('summarizeAccounts', () => {
  it('averages burn over complete months, not the running month', () => {
    const cashflow = [
      point('2026-09', 30_000_00),
      point('2026-10', 30_000_00),
      point('2026-11', 30_000_00),
      point('2026-12', 3_000_00),
    ];
    const summary = summarizeAccounts([account('9000000')], cashflow);
    expect(summary.monthlyBurn).toBe(30_000_00);
    expect(summary.bufferMonths).toBeCloseTo(3, 5);
  });

  it('falls back to the running month when no complete month has spending', () => {
    const summary = summarizeAccounts([account('6000000')], [point('2026-12', 3_000_000)]);
    expect(summary.monthlyBurn).toBe(3_000_000);
    expect(summary.bufferMonths).toBeCloseTo(2, 5);
  });
});

describe('balanceSheetAccounts', () => {
  const row = (id: number, name: string, type: Account['type'], balance: string): Account => ({
    id,
    name,
    type,
    balance,
  });

  it('never lists income, expense or equity accounts under assets or liabilities', () => {
    const accounts = [
      row(1, 'HDFC Savings', 'ASSET', '250000'),
      row(2, 'Salary', 'INCOME', '-900000'),
      row(3, 'Refunds', 'INCOME', '0'),
      row(4, 'Food', 'EXPENSE', '12000'),
      row(5, 'Opening balance', 'EQUITY', '-100000'),
      row(6, 'HDFC Card', 'LIABILITY', '-40000'),
    ];
    const { assets, liabilities } = balanceSheetAccounts(accounts);
    expect(assets.map((account) => account.name)).toEqual(['HDFC Savings']);
    expect(liabilities.map((account) => account.name)).toEqual(['HDFC Card']);
  });

  it('keeps a liability even when its balance reads positive, and drops an overdrawn asset', () => {
    const accounts = [
      row(1, 'HDFC Card', 'LIABILITY', '40000'),
      row(2, 'Savings', 'ASSET', '-5000'),
      row(3, 'Zero', 'ASSET', '0'),
    ];
    const { assets, liabilities } = balanceSheetAccounts(accounts);
    expect(assets).toHaveLength(0);
    expect(liabilities.map((account) => account.name)).toEqual(['HDFC Card']);
  });
});

describe('detectRecurring', () => {
  const category = { id: 2, name: 'Subscriptions', type: 'EXPENSE', subType: 'subscriptions', balance: '0' };
  const spend = (id: number, date: string, splitCount = 1) => ({
    id,
    date,
    description: 'Netflix',
    splits: Array.from({ length: splitCount }, (_, index) => ({
      id: id * 10 + index,
      amount: '49900',
      accountId: 2,
      account: category,
    })),
  });

  it('counts a split transaction once, not once per split', () => {
    const found = detectRecurring([
      spend(1, '2026-01-05T00:00:00.000Z', 2),
      spend(2, '2026-02-05T00:00:00.000Z'),
      spend(3, '2026-03-05T00:00:00.000Z'),
    ] as never);
    expect(found).toHaveLength(1);
    expect(found[0].occurrences).toBe(3);
  });

  it('clamps a month-end next date instead of overflowing', () => {
    const found = detectRecurring([
      spend(1, '2026-01-31T00:00:00.000Z'),
      spend(2, '2026-02-28T00:00:00.000Z'),
      spend(3, '2026-03-31T00:00:00.000Z'),
    ] as never);
    expect(found).toHaveLength(1);
    expect(found[0].nextDate.slice(0, 10)).toBe('2026-04-30');
  });
});

describe('calendarDay', () => {
  it('reads a day string as that local day, not UTC midnight', () => {
    const day = calendarDay('2026-12-01');
    expect(day.getFullYear()).toBe(2026);
    expect(day.getMonth()).toBe(11);
    expect(day.getDate()).toBe(1);
    expect(day.getHours()).toBe(0);
  });

  it('keeps the month of a first-of-month transaction', () => {
    const day = calendarDay('2026-03-01');
    expect(`${day.getFullYear()}-${day.getMonth() + 1}`).toBe('2026-3');
  });

  it('leaves a Date untouched and falls back for a full timestamp', () => {
    const date = new Date(2026, 5, 9);
    expect(calendarDay(date)).toBe(date);
    expect(calendarDay('2026-06-09T18:30:00.000Z').getDate()).toBe(9);
  });
});

describe('dayKey', () => {
  it('returns the day string unchanged', () => {
    expect(dayKey('2026-12-01')).toBe('2026-12-01');
    expect(dayKey('2026-12-01T00:00:00.000Z')).toBe('2026-12-01');
  });

  it('formats a Date in local time', () => {
    expect(dayKey(new Date(2026, 2, 7))).toBe('2026-03-07');
  });
});

describe('budget plan line editor', () => {
  const line = (over: Partial<EditableBudgetLine>): EditableBudgetLine => ({
    parentId: null,
    accountIds: [],
    label: '',
    percent: '',
    target: '',
    rollover: false,
    cap: '',
    ...over,
  });

  it('keeps a child line attached to its group when saving', () => {
    const group = line({ id: 'g1', label: 'Food', percent: '14', accountIds: [1, 2] });
    const child = line({ id: 'c1', parentId: 'g1', label: 'Groceries', percent: '8', accountIds: [1] });
    const payload = toPlanLinesPayload([group, child], 'PERCENT');
    expect(payload.find((entry) => entry.id === 'c1')?.parentId).toBe('g1');
    expect(payload.find((entry) => entry.id === 'g1')?.parentId).toBeNull();
  });

  it('counts only top-level lines toward the 100% check', () => {
    const group = line({ id: 'g1', label: 'Food', percent: '14' });
    const child = line({ id: 'c1', parentId: 'g1', label: 'Groceries', percent: '8' });
    expect(rootPercentTotal([group, child])).toBe(14);
  });

  it('sends every grouped account of a line, not just the first', () => {
    const payload = toPlanLinesPayload([line({ label: 'Food', accountIds: [3, 7, 9] })], 'PERCENT');
    expect(payload[0].accountIds).toEqual([3, 7, 9]);
  });

  it('drops the percent on fixed-mode lines', () => {
    const payload = toPlanLinesPayload([line({ label: 'Rent', percent: '30' })], 'FIXED');
    expect(payload[0].percent).toBeNull();
  });
});

describe('trendBarHeight', () => {
  // The trend chart draws bars in pixels of a fixed 122px track. Percentage
  // heights used to collapse to zero inside a column sized by its own content,
  // so every bar of the "Assets over time" panel was invisible.
  const track = 122;

  it('gives the tallest point the full track', () => {
    expect(trendBarHeight(3_340_000, 3_340_000, track)).toBe(track);
  });

  it('scales the rest against the tallest point', () => {
    expect(trendBarHeight(50, 100, track)).toBe(61);
    expect(trendBarHeight(25, 100, track)).toBeCloseTo(30.5, 5);
  });

  it('draws a 4px stub for a zero or missing value instead of nothing', () => {
    expect(trendBarHeight(0, 100, track)).toBe(4);
    expect(trendBarHeight(Number.NaN, 100, track)).toBe(4);
  });

  it('stays visible when every point is zero', () => {
    expect(trendBarHeight(0, 0, track)).toBe(4);
    expect(trendBarHeight(0, 1, track)).toBe(4);
  });

  it('never exceeds the track', () => {
    expect(trendBarHeight(1_000, 10, track)).toBe(track);
    expect(trendBarHeight(-400, 100, track)).toBe(track);
  });

  it('handles a track that has not been measured yet', () => {
    expect(trendBarHeight(50, 100, 0)).toBe(0);
    expect(trendBarHeight(50, 100, Number.NaN)).toBe(0);
  });
});
