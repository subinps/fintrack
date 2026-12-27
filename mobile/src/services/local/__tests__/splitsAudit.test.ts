import { balanceSheet } from '../finance';
import { createAccount } from '../ledger';
import { addExpense, addMember, addSettlement, createGroup, personBalances } from '../splits';
import { decimalToMinor } from '../../../lib/money';
import { seedLocalData } from '../extra';
import { useTestBackend } from '../store';

describe('Group 7: Splits unsettled share treatment and settle clarity', () => {
  beforeEach(async () => {
    useTestBackend();
    await seedLocalData();
  });

  test('when someone else pays, my unsettled share shows as Liability (payable), never negative receivable', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const bank = await createAccount({ name: 'Bank', type: 'ASSET', subType: 'savings', openingBalance: '10000.00' });
    const food = await createAccount({ name: 'Food', type: 'EXPENSE', subType: 'food' });

    const group = await createGroup({ name: 'Trip' });
    const afterAdd = await addMember(group.id, { name: 'Asha' });
    const me = afterAdd.members.find((m) => m.isMe)!;
    const friend = afterAdd.members.find((m) => m.name === 'Asha')!;

    await addExpense(group.id, {
      description: 'Dinner',
      amountPaise: '100000',
      date: today,
      paidById: friend.id,
      accountId: bank.id,
      categoryAccountId: food.id,
      postMine: true,
      shares: [
        { memberId: me.id, amountPaise: '50000' },
        { memberId: friend.id, amountPaise: '50000' },
      ],
    });

    const bs = await balanceSheet(today);
    expect(bs.assets.some((a) => Number(a.amount) < 0)).toBe(false);
    expect(bs.liabilities.some((l) => l.name === 'Asha' && l.amount === '500.00')).toBe(true);
    expect(decimalToMinor(bs.totalAssets) - decimalToMinor(bs.totalLiabilities)).toBe(9500_00n);

    const people = await personBalances();
    const asha = people.find((p) => p.name === 'Asha')!;
    expect(asha.nature).toBe('PAYABLE');

    await addSettlement(group.id, {
      fromId: me.id,
      toId: friend.id,
      amountPaise: '50000',
      date: today,
      accountId: bank.id,
      post: true,
    });

    const bsSettled = await balanceSheet(today);
    expect(bsSettled.liabilities.some((l) => l.name === 'Asha')).toBe(false);
    expect(decimalToMinor(bsSettled.totalAssets)).toBe(9500_00n);
  });
});
