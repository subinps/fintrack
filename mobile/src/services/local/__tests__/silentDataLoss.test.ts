import { createAccount, getAccount, updateAccount } from '../ledger';
import { seedLocalData } from '../extra';
import { useTestBackend } from '../store';

describe('Group 5: Opening balance edits save or error loudly', () => {
  beforeEach(async () => {
    useTestBackend();
    await seedLocalData();
  });

  test('editing openingBalance updates the opening transaction and persists', async () => {
    const created = await createAccount({
      name: 'Savings',
      type: 'ASSET',
      subType: 'savings',
      openingBalance: '1000.00',
    });
    expect(created.balance).toBe('100000');

    const updated = await updateAccount(created.id, { openingBalance: '2500.50' });
    expect(updated.balance).toBe('250050');

    const reloaded = await getAccount(created.id);
    expect(reloaded.balance).toBe('250050');
  });

  test('editing openingBalance on an account without one posts a balanced opening entry', async () => {
    const created = await createAccount({
      name: 'Wallet',
      type: 'ASSET',
      subType: 'wallet',
    });
    expect(created.balance).toBe('0');

    const updated = await updateAccount(created.id, { openingBalance: '750' });
    expect(updated.balance).toBe('75000');
  });

  test('invalid openingBalance fails loudly with 400', async () => {
    const created = await createAccount({
      name: 'Checking',
      type: 'ASSET',
      subType: 'savings',
      openingBalance: '500',
    });
    await expect(updateAccount(created.id, { openingBalance: 'abc' })).rejects.toThrow(/valid opening balance/i);
  });
});
