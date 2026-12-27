import {
  archiveAccount,
  createAccount,
  createTransaction,
  getAccount,
  listAccounts,
} from '../ledger';
import { seedLocalData } from '../extra';
import { load, useTestBackend } from '../store';

describe('Group 10: Persistence and edge cases', () => {
  beforeEach(async () => {
    useTestBackend();
    await seedLocalData();
  });

  test('exact paise arithmetic, huge amount guard, and zero rejection', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const bank = await createAccount({ name: 'Bank', type: 'ASSET', subType: 'savings', openingBalance: '123.45' });
    const food = await createAccount({ name: 'Food', type: 'EXPENSE', subType: 'food' });

    await createTransaction({
      description: 'Snack',
      date: today,
      splits: [
        { accountId: food.id, amount: '2345' },
        { accountId: bank.id, amount: '-2345' },
      ],
    });
    expect((await getAccount(bank.id)).balance).toBe('10000');

    await expect(
      createTransaction({
        description: 'Zero',
        date: today,
        splits: [
          { accountId: food.id, amount: '0' },
          { accountId: bank.id, amount: '0' },
        ],
      }),
    ).rejects.toThrow();

    await expect(
      createTransaction({
        description: 'Huge unconfirmed',
        date: today,
        splits: [
          { accountId: food.id, amount: '100000000' },
          { accountId: bank.id, amount: '-100000000' },
        ],
      }),
    ).rejects.toThrow(/10 lakh/i);

    await createTransaction({
      description: 'Huge confirmed',
      date: today,
      confirmLargeAmount: true,
      splits: [
        { accountId: food.id, amount: '100000000' },
        { accountId: bank.id, amount: '-100000000' },
      ],
    });
    expect((await getAccount(bank.id)).balance).toBe('-99990000');
  });

  test('future manual entry excluded from current balance, and archiving removes from active list', async () => {
    const d = new Date();
    d.setDate(d.getDate() + 10);
    const future = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    const bank = await createAccount({ name: 'Savings', type: 'ASSET', subType: 'savings', openingBalance: '5000.00' });
    const food = await createAccount({ name: 'Groceries', type: 'EXPENSE', subType: 'groceries' });

    await createTransaction({
      description: 'Planned future shop',
      date: future,
      splits: [
        { accountId: food.id, amount: '50000' },
        { accountId: bank.id, amount: '-50000' },
      ],
    });

    expect((await getAccount(bank.id)).balance).toBe('500000');

    await archiveAccount(bank.id);
    const active = await listAccounts();
    expect(active.some((a) => a.id === bank.id)).toBe(false);

    const db = await load();
    expect(db.accounts.find((a) => a.id === bank.id)?.isArchived).toBe(true);
    expect(db.transactions.length).toBeGreaterThanOrEqual(2);
  });

  test('negative opening balance on credit card persists alongside active accounts', async () => {
    const card = await createAccount({
      name: 'Travel CC',
      type: 'LIABILITY',
      subType: 'credit-card',
      openingBalance: '-250.75',
    });
    expect(card.balance).toBe('25075');
    expect((await getAccount(card.id)).balance).toBe('25075');
  });
});
