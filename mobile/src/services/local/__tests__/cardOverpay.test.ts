import { balanceSheet } from '../finance';
import { createAccount, createTransaction } from '../ledger';
import { decimalToMinor } from '../../../lib/money';
import { seedLocalData } from '../extra';
import { useTestBackend } from '../store';

describe('Group 9: Credit card overpay reclassified as credit balance', () => {
  beforeEach(async () => {
    useTestBackend();
    await seedLocalData();
  });

  test('negative opening balance on credit card preserves credit balance and reclassifies to Assets in balanceSheet', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await createAccount({ name: 'Bank', type: 'ASSET', subType: 'savings', openingBalance: '34345.00' });
    const card = await createAccount({ name: 'Slice CC', type: 'LIABILITY', subType: 'credit-card', openingBalance: '-1300.00' });
    expect(card.balance).toBe('130000');

    const bs = await balanceSheet(today);
    expect(bs.liabilities.some((l) => l.name.includes('Slice CC'))).toBe(false);
    expect(bs.assets.some((a) => a.name === 'Slice CC (credit balance)' && a.amount === '1300.00')).toBe(true);
    expect(decimalToMinor(bs.totalAssets)).toBe(35645_00n);
    expect(decimalToMinor(bs.totalLiabilities)).toBe(0n);
    expect(decimalToMinor(bs.totalAssets) - decimalToMinor(bs.totalLiabilities)).toBe(35645_00n);
  });

  test('paying more than owed moves credit card into credit balance without negative debt', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const bank = await createAccount({ name: 'Bank', type: 'ASSET', subType: 'savings', openingBalance: '10000.00' });
    const card = await createAccount({ name: 'HDFC CC', type: 'LIABILITY', subType: 'credit-card', openingBalance: '1000.00' });

    await createTransaction({
      description: 'Overpay card',
      date: today,
      splits: [
        { accountId: card.id, amount: '150000' },
        { accountId: bank.id, amount: '-150000' },
      ],
    });

    const bs = await balanceSheet(today);
    expect(bs.liabilities).toHaveLength(0);
    expect(bs.assets.some((a) => a.name === 'HDFC CC (credit balance)' && a.amount === '500.00')).toBe(true);
    expect(decimalToMinor(bs.totalAssets) - decimalToMinor(bs.totalLiabilities)).toBe(9000_00n);
  });
});
