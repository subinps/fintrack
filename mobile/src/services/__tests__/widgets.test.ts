import { buildWidgetSnapshot } from '../widgets';

describe('home widgets snapshot builder', () => {
  it('computes net worth, liquid cash, month flow, safe-to-spend and splits summary', () => {
    const snap = buildWidgetSnapshot({
      accounts: [
        { id: 1, name: 'HDFC', type: 'ASSET', subType: 'bank', balance: '5000000' },
        { id: 2, name: 'Loan', type: 'LIABILITY', subType: 'loan', balance: '-1000000' },
      ],
      transactions: [
        {
          id: 1,
          date: new Date().toISOString().slice(0, 10),
          description: 'Salary',
          status: 'COMPLETED',
          splits: [
            { id: 1, accountId: 1, amount: '2000000' },
            { id: 2, accountId: 9, amount: '-2000000' },
          ],
        },
        {
          id: 2,
          date: new Date().toISOString().slice(0, 10),
          description: 'Groceries',
          status: 'COMPLETED',
          splits: [
            { id: 3, accountId: 8, amount: '50000' },
            { id: 4, accountId: 1, amount: '-50000' },
          ],
        },
      ],
      safeToSpend: {
        horizonDays: 15,
        safeToSpendPaise: '1250000',
      } as never,
      splitGroups: [
        {
          id: 'g1',
          name: 'Trip',
          myNetPaise: '350000',
          memberCount: 3,
          expenseCount: 2,
          totalPaise: '700000',
        } as never,
      ],
      privacy: false,
      currency: 'INR',
      locale: 'en-IN',
    });

    expect(snap.netWorth).toContain('40K');
    expect(snap.liquid).toContain('50K');
    expect(snap.safeToSpend).toContain('12.5K');
    expect(snap.safeSubtitle).toBe('15d budget pulse');
    expect(snap.splitsNet).toContain('3.5K');
    expect(snap.splitsStatus).toBe('Owed to you');
  });

  it('masks all monetary fields when privacy mode is enabled', () => {
    const snap = buildWidgetSnapshot({
      accounts: [{ id: 1, name: 'HDFC', type: 'ASSET', subType: 'savings', balance: '5000000' }],
      transactions: [],
      safeToSpend: null,
      splitGroups: [],
      privacy: true,
      currency: 'INR',
      locale: 'en-IN',
    });

    expect(snap.netWorth).toBe('••••');
    expect(snap.liquid).toBe('••••');
    expect(snap.monthIn).toBe('••••');
    expect(snap.monthOut).toBe('••••');
    expect(snap.splitsStatus).toBe('No shared groups');
  });
});
