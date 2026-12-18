import { describe, expect, it } from 'vitest';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Bar, ComposedChart, Line, XAxis, YAxis } from 'recharts';
import { balanceSheetAccounts, buildSignals, detectRecurring, flowCategories, flowEntries, flowStats, flowWindow, summarizeAccounts, trendBarHeight, type AccountSummary, type CashflowPoint, type HealthScore, type RecurringPayment, type SignalTab } from '../finance';
import { rootPercentTotal, toPlanLinesPayload, type EditableBudgetLine } from '../budget-lines';
import { categoryKey, categoryLabel, defaultCategoryNames, featureFor, isSystemCategory } from '../categories';
import { calendarDay, dayKey } from '../utils';
import type { Account, Transaction } from '../../hooks/useQueries';
import { barProps, barGradientDefs } from '../../components/charts/bars';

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

  it('includes negative asset balances in assets and netWorth instead of clamping to zero', () => {
    const summary = summarizeAccounts([account('-50000')], []);
    expect(summary.assets).toBe(-50_000);
    expect(summary.liabilities).toBe(0);
    expect(summary.netWorth).toBe(-50_000);
    expect(summary.liquid).toBe(-50_000);
  });

  it('subtracts negative asset balances when combined with positive assets and liabilities', () => {
    const accounts: Account[] = [
      { id: 1, name: 'Bank', type: 'ASSET', subType: 'bank', balance: '100000' },
      { id: 2, name: 'Shared Friend', type: 'ASSET', subType: 'bank', balance: '-40000' },
      { id: 3, name: 'Card', type: 'LIABILITY', subType: 'credit-card', balance: '-10000' },
    ];
    const summary = summarizeAccounts(accounts, []);
    expect(summary.assets).toBe(60_000);
    expect(summary.liabilities).toBe(10_000);
    expect(summary.netWorth).toBe(50_000);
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

describe('buildSignals navigation', () => {
  const subscriptions: RecurringPayment = {
    id: 'netflix',
    merchant: 'Netflix',
    category: 'Subscriptions',
    amount: 649_00,
    previousAmount: 649_00,
    occurrences: 4,
    lastDate: '2026-11-28',
    nextDate: '2026-12-28',
    cadence: 'monthly',
  };
  const summary: AccountSummary = {
    assets: 0,
    liabilities: 0,
    netWorth: 0,
    liquid: 0,
    invested: 0,
    monthlyBurn: 0,
    bufferMonths: 0,
  };
  const health: HealthScore = {
    score: 50,
    band: 'Steady',
    savingsRate: 0.2,
    debtRatio: 0.1,
    bufferMonths: 3,
    parts: [],
  };
  const movement: Transaction = {
    id: 1,
    date: new Date().toISOString(),
    description: 'Big purchase',
    splits: [
      { id: 1, amount: '500000', accountId: 2, account: { id: 2, name: 'Shopping', type: 'EXPENSE', subType: 'shopping', balance: '0' } },
      { id: 2, amount: '-500000', accountId: 1, account: { id: 1, name: 'Savings', type: 'ASSET', subType: 'bank', balance: '9000000' } },
    ],
  };
  const signals = buildSignals({
    accounts: [account('9000000')],
    transactions: [movement],
    cashflow: [point('2026-12', 500_000)],
    recurring: [subscriptions],
    categories: [],
    summary,
    health,
  });

  it('links every signal to a tab that exists and is not the current one', () => {
    const valid: SignalTab[] = ['transactions', 'income-expense', 'recurring', 'debts', 'accounts'];
    for (const signal of signals) {
      expect(valid, signal.id).toContain(signal.action.tab);
    }
  });

  it('sends the recurring-spend signal to the recurring tab', () => {
    const recurringSignal = signals.find((signal) => signal.icon === 'repeat');
    expect(recurringSignal?.action.tab).toBe('recurring');
  });
});

describe('flow drill-downs', () => {
  const bank = { id: 1, name: 'HDFC Savings', type: 'ASSET', subType: 'bank', balance: '10000000' };
  const salary = { id: 10, name: 'Salary', type: 'INCOME', subType: 'salary', balance: '0' };
  const food = { id: 20, name: 'Food', type: 'EXPENSE', subType: 'food', balance: '0' };
  const refund = { id: 21, name: 'Refunds', type: 'EXPENSE', subType: 'refund', balance: '0' };

  const postings: Transaction[] = [
    {
      id: 1,
      date: '2026-11-01T04:00:00.000Z',
      description: 'October salary',
      splits: [
        { id: 1, amount: '9000000', accountId: 1, account: bank },
        { id: 2, amount: '-9000000', accountId: 10, account: salary },
      ],
    },
    {
      id: 2,
      date: '2026-11-04T04:00:00.000Z',
      description: 'Groceries',
      splits: [
        { id: 3, amount: '250000', accountId: 20, account: food },
        { id: 4, amount: '-250000', accountId: 1, account: bank },
      ],
    },
    {
      id: 3,
      date: '2026-11-09T04:00:00.000Z',
      description: 'Dinner out',
      splits: [
        { id: 5, amount: '150000', accountId: 20, account: food },
        { id: 6, amount: '-150000', accountId: 1, account: bank },
      ],
    },
    {
      id: 4,
      date: '2026-11-12T04:00:00.000Z',
      description: 'Refund from grocer',
      splits: [
        { id: 7, amount: '-50000', accountId: 21, account: refund },
        { id: 8, amount: '50000', accountId: 1, account: bank },
      ],
    },
  ];

  it('reads income from the income leg and expenses from the expense leg', () => {
    const income = flowEntries(postings, 'income');
    const expense = flowEntries(postings, 'expense');

    expect(income).toHaveLength(1);
    expect(income[0]).toMatchObject({ category: 'Salary', counterpart: 'HDFC Savings', amount: 9_000_000 });
    // Food 2,500 + 1,500 spends against a 500 refund.
    expect(expense).toHaveLength(3);
    expect(expense.reduce((sum, entry) => sum + entry.amount, 0)).toBe(350_000);
  });

  it('nets refunds inside their category and totals the shares to 100', () => {
    const categories = flowCategories(flowEntries(postings, 'expense'));
    expect(categories.map((row) => [row.name, row.amount])).toEqual([
      ['Food', 400_000],
      ['Refunds', -50_000],
    ]);
    const shares = categories.reduce((sum, row) => sum + row.share, 0);
    expect(Math.round(shares)).toBe(100);
  });

  it('reports average ticket, largest spend and the top-three share', () => {
    const stats = flowStats(flowEntries(postings, 'expense'), 12, new Date('2026-11-20T12:00:00.000Z'));
    expect(stats.count).toBe(2);
    expect(stats.total).toBe(400_000);
    expect(stats.averageTicket).toBe(200_000);
    expect(stats.largest?.description).toBe('Groceries');
    expect(stats.topThreeShare).toBe(100);
  });

  it('keeps only the last month when the window is one month', () => {
    const expense = flowEntries(postings, 'expense');
    const windowed = flowWindow(expense, 1, new Date('2026-12-03T12:00:00.000Z'));
    expect(windowed).toHaveLength(0);
    expect(flowWindow(expense, 2, new Date('2026-12-03T12:00:00.000Z'))).toHaveLength(3);
  });
});

describe('category catalog', () => {
  it('labels a stored key the way people read it', () => {
    expect(categoryLabel('mutual-fund')).toBe('Mutual Fund');
    expect(categoryLabel('credit-card')).toBe('Credit Card');
    // Custom categories display as entered (P3): no silent title-casing.
    expect(categoryLabel('peer-to-peer')).toBe('peer-to-peer');
    expect(categoryLabel(null)).toBe('Uncategorised');
  });

  it('matches a feature on the canonical key, not on whatever spelling was typed', () => {
    expect(categoryKey('Mutual Fund')).toBe('mutual-fund');
    expect(featureFor('ASSET', 'Mutual Fund')).toBe('Investments');
    expect(featureFor('ASSET', 'mutual-fund')).toBe('Investments');
    expect(isSystemCategory('LIABILITY', 'Credit Card')).toBe(true);
    expect(isSystemCategory('EXPENSE', 'Food')).toBe(false);
  });

  it('offers one picker entry per catalog row', () => {
    const names = defaultCategoryNames('ASSET');
    expect(names.filter((name) => name.toLowerCase() === 'mutual fund')).toHaveLength(1);
  });
});

describe('bar chart gradients', () => {
  const scope = 'income-expense-r1';
  const color = 'hsl(152 60% 52%)';

  it('paints real bars whose fill points at a gradient that reaches the SVG', () => {
    // Recharts only renders its own chart parts inside a chart, so a <BarSeries />
    // wrapper and a <GradientDefs /> component were both dropped: no bar and no
    // gradient ever reached the DOM. This renders the chart the app builds.
    const chart = (component: unknown) => component as ComponentType<Record<string, any>>;
    const markup = renderToStaticMarkup(
      createElement(
        chart(ComposedChart),
        {
          width: 600,
          height: 300,
          data: [
            { label: 'Jul', income: 100000, net: 50000 },
            { label: 'Aug', income: 120000, net: 60000 },
          ],
        },
        barGradientDefs({ scope, series: [{ key: 'income', color }] }),
        createElement(chart(XAxis), { dataKey: 'label' }),
        createElement(chart(YAxis), {}),
        createElement(chart(Bar), barProps({ scope, dataKey: 'income', name: 'Income', color })),
        createElement(chart(Line), { dataKey: 'net' }),
      ),
    );

    expect(markup).toContain('recharts-bar-rectangle');
    expect(markup).toContain(`<linearGradient id="bar-${scope}-income"`);
    expect(markup).toContain(`fill="url(#bar-${scope}-income)"`);
  });
});
