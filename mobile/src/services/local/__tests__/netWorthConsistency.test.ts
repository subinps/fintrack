import { netWorthTotals } from '../../../lib/finance';
import { decimalToMinor, minor } from '../../../lib/money';
import type { Account } from '../../../hooks/useQueries';
import { balanceSheet, netWorthBreakdown, netWorthSnapshots, netWorthTimeline } from '../finance';
import { netWorthHistory } from '../ledger';
import { mutate, useTestBackend } from '../store';

describe('Group 1: One net worth and consistent liability sign', () => {
  beforeEach(() => {
    useTestBackend();
  });

  test('audit case: assets 34,345 and liabilities owed 1,300 yields net worth 33,045 everywhere', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await mutate((db) => {
      db.accounts = [
        { id: 1, name: 'Bank', type: 'ASSET', subType: 'savings', currency: 'INR', isArchived: false, createdAt: today },
        { id: 2, name: 'Card', type: 'LIABILITY', subType: 'credit-card', currency: 'INR', isArchived: false, createdAt: today },
        { id: 3, name: 'Opening Balances', type: 'EQUITY', subType: 'opening-balance', currency: 'INR', isArchived: false, createdAt: today },
      ];
      db.transactions = [
        { id: 1, description: 'Opening balance', date: `${today}T00:00:00.000Z`, status: 'COMPLETED', source: 'OPENING', tags: [], createdAt: today, updatedAt: today },
        { id: 2, description: 'Card opening', date: `${today}T00:00:00.000Z`, status: 'COMPLETED', source: 'OPENING', tags: [], createdAt: today, updatedAt: today },
      ];
      db.splits = [
        { id: 1, transactionId: 1, accountId: 1, amount: 34345_00 },
        { id: 2, transactionId: 1, accountId: 3, amount: -34345_00 },
        { id: 3, transactionId: 2, accountId: 2, amount: -1300_00 },
        { id: 4, transactionId: 2, accountId: 3, amount: 1300_00 },
      ];
    });

    const uiTotals = netWorthTotals([
      { id: 1, name: 'Bank', type: 'ASSET', subType: 'savings', currency: 'INR', balance: '3434500' } as Account,
      { id: 2, name: 'Card', type: 'LIABILITY', subType: 'credit-card', currency: 'INR', balance: '-130000' } as Account,
    ]);
    expect(uiTotals.assets).toBe(34345_00n);
    expect(uiTotals.liabilities).toBe(1300_00n);
    expect(uiTotals.netWorth).toBe(33045_00n);

    const bs = await balanceSheet(today);
    expect(decimalToMinor(bs.totalAssets)).toBe(34345_00n);
    expect(decimalToMinor(bs.totalLiabilities)).toBe(1300_00n);
    expect(decimalToMinor(bs.totalAssets) - decimalToMinor(bs.totalLiabilities)).toBe(33045_00n);

    const bd = await netWorthBreakdown();
    expect(bd.assets).toBe(34345_00);
    expect(bd.liabilities).toBe(1300_00);
    expect(bd.netWorth).toBe(33045_00);

    const tl = await netWorthTimeline(3);
    const latestTl = tl.points[tl.points.length - 1];
    expect(latestTl.assets).toBe(34345_00);
    expect(latestTl.liabilities).toBe(1300_00);
    expect(latestTl.netWorth).toBe(33045_00);

    const snaps = await netWorthSnapshots();
    const latestSnap = snaps[snaps.length - 1];
    expect(minor(latestSnap.assets)).toBe(34345_00n);
    expect(minor(latestSnap.liabilities)).toBe(1300_00n);
    expect(minor(latestSnap.netWorth)).toBe(33045_00n);

    const hist = await netWorthHistory();
    const latestHist = hist[hist.length - 1];
    expect(latestHist.assets).toBe(34345_00);
    expect(latestHist.liabilities).toBe(1300_00);
    expect(latestHist.netWorth).toBe(33045_00);
  });

  test('overpaid credit card (+1,300) increases net worth to 35,645 everywhere', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await mutate((db) => {
      db.accounts = [
        { id: 1, name: 'Bank', type: 'ASSET', subType: 'savings', currency: 'INR', isArchived: false, createdAt: today },
        { id: 2, name: 'Card', type: 'LIABILITY', subType: 'credit-card', currency: 'INR', isArchived: false, createdAt: today },
        { id: 3, name: 'Opening Balances', type: 'EQUITY', subType: 'opening-balance', currency: 'INR', isArchived: false, createdAt: today },
      ];
      db.transactions = [
        { id: 1, description: 'Opening balance', date: `${today}T00:00:00.000Z`, status: 'COMPLETED', source: 'OPENING', tags: [], createdAt: today, updatedAt: today },
        { id: 2, description: 'Card overpayment', date: `${today}T00:00:00.000Z`, status: 'COMPLETED', source: 'MANUAL', tags: [], createdAt: today, updatedAt: today },
      ];
      db.splits = [
        { id: 1, transactionId: 1, accountId: 1, amount: 34345_00 },
        { id: 2, transactionId: 1, accountId: 3, amount: -34345_00 },
        { id: 3, transactionId: 2, accountId: 2, amount: 1300_00 },
        { id: 4, transactionId: 2, accountId: 3, amount: -1300_00 },
      ];
    });

    const uiTotals = netWorthTotals([
      { id: 1, name: 'Bank', type: 'ASSET', subType: 'savings', currency: 'INR', balance: '3434500' } as Account,
      { id: 2, name: 'Card', type: 'LIABILITY', subType: 'credit-card', currency: 'INR', balance: '130000' } as Account,
    ]);
    expect(uiTotals.netWorth).toBe(35645_00n);

    const bs = await balanceSheet(today);
    expect(decimalToMinor(bs.totalAssets) - decimalToMinor(bs.totalLiabilities)).toBe(35645_00n);

    const bd = await netWorthBreakdown();
    expect(bd.netWorth).toBe(35645_00);

    const tl = await netWorthTimeline(3);
    expect(tl.points[tl.points.length - 1].netWorth).toBe(35645_00);

    const snaps = await netWorthSnapshots();
    expect(minor(snaps[snaps.length - 1].netWorth)).toBe(35645_00n);

    const hist = await netWorthHistory();
    expect(hist[hist.length - 1].netWorth).toBe(35645_00);
  });

  test('archived accounts are excluded from net worth everywhere', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await mutate((db) => {
      db.accounts = [
        { id: 1, name: 'Bank', type: 'ASSET', subType: 'savings', currency: 'INR', isArchived: false, createdAt: today },
        { id: 2, name: 'Old Vault', type: 'ASSET', subType: 'savings', currency: 'INR', isArchived: true, createdAt: today },
        { id: 3, name: 'Opening Balances', type: 'EQUITY', subType: 'opening-balance', currency: 'INR', isArchived: false, createdAt: today },
      ];
      db.transactions = [
        { id: 1, description: 'Opening balance', date: `${today}T00:00:00.000Z`, status: 'COMPLETED', source: 'OPENING', tags: [], createdAt: today, updatedAt: today },
        { id: 2, description: 'Old opening', date: `${today}T00:00:00.000Z`, status: 'COMPLETED', source: 'OPENING', tags: [], createdAt: today, updatedAt: today },
      ];
      db.splits = [
        { id: 1, transactionId: 1, accountId: 1, amount: 10000_00 },
        { id: 2, transactionId: 1, accountId: 3, amount: -10000_00 },
        { id: 3, transactionId: 2, accountId: 2, amount: 5000_00 },
        { id: 4, transactionId: 2, accountId: 3, amount: -5000_00 },
      ];
    });

    const uiTotals = netWorthTotals([
      { id: 1, name: 'Bank', type: 'ASSET', subType: 'savings', currency: 'INR', balance: '1000000' } as Account,
      { id: 2, name: 'Old Vault', type: 'ASSET', subType: 'savings', currency: 'INR', balance: '500000', isArchived: true } as Account,
    ]);
    expect(uiTotals.netWorth).toBe(10000_00n);
    expect((await netWorthBreakdown()).netWorth).toBe(10000_00);
    expect((await netWorthTimeline(3)).points.slice(-1)[0].netWorth).toBe(10000_00);
    expect((await netWorthHistory()).slice(-1)[0].netWorth).toBe(10000_00);
  });
});
