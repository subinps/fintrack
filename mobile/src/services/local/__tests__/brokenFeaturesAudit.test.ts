import { AUTOMATION_TEMPLATES, rehearseLocalFinScript } from '../automations';
import { search } from '../finance';
import { createAccount, createTransaction } from '../ledger';
import { seedLocalData } from '../extra';
import { useTestBackend } from '../store';

describe('Group 8: FinScript templates dry-run & global search amount matching', () => {
  beforeEach(async () => {
    useTestBackend();
    await seedLocalData();
  });

  test('every FinScript template dry-runs without error', async () => {
    await createAccount({ name: 'Checking', type: 'ASSET', subType: 'savings', openingBalance: '100000.00' });
    await createAccount({ name: 'Savings', type: 'ASSET', subType: 'savings', openingBalance: '50000.00' });
    await createAccount({ name: 'Food', type: 'EXPENSE', subType: 'food' });
    await createAccount({ name: 'Salary', type: 'INCOME', subType: 'salary' });
    expect(AUTOMATION_TEMPLATES.length).toBeGreaterThan(0);
    for (const template of AUTOMATION_TEMPLATES) {
      const result = await rehearseLocalFinScript(template.script, {
        variables: Object.fromEntries(
          Object.entries(template.variables as unknown as Record<string, string | number | undefined>).filter(
            (entry): entry is [string, string | number] => entry[1] !== undefined,
          ),
        ),
      });
      if (result.error) {
        throw new Error(`Template "${template.id}" failed dry-run: ${result.error}`);
      }
      expect(result.dryRun).toBe(true);
    }
  });

  test('search matches amounts with sign, commas, and decimals', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const bank = await createAccount({ name: 'Bank', type: 'ASSET', subType: 'savings', openingBalance: '10000.00' });
    const food = await createAccount({ name: 'Food', type: 'EXPENSE', subType: 'food' });
    const salary = await createAccount({ name: 'Salary', type: 'INCOME', subType: 'salary' });

    await createTransaction({
      description: 'Groceries',
      date: today,
      splits: [
        { accountId: food.id, amount: '85050' },
        { accountId: bank.id, amount: '-85050' },
      ],
    });
    await createTransaction({
      description: 'Freelance payout',
      date: today,
      splits: [
        { accountId: bank.id, amount: '150000' },
        { accountId: salary.id, amount: '-150000' },
      ],
    });

    const negExp = await search('-850.50');
    expect(negExp.transactions.map((t) => t.description)).toContain('Groceries');
    expect(negExp.transactions.find((t) => t.description === 'Groceries')?.amount).toBe('-85050');

    const posInc = await search('+1,500.00');
    expect(posInc.transactions.map((t) => t.description)).toContain('Freelance payout');
    expect(posInc.transactions.find((t) => t.description === 'Freelance payout')?.amount).toBe('150000');

    const wrongSign = await search('+850.50');
    expect(wrongSign.transactions.map((t) => t.description)).not.toContain('Groceries');
  });
});
