import { safeToSpend } from '../budgets';
import { listCards, localLastStatementDateFor } from '../finance';
import { createAccount, createTransaction } from '../ledger';
import { seedLocalData } from '../extra';
import { useTestBackend } from '../store';

function shiftIsoDay(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

describe('credit card statement-cutoff bill calculation (local mode)', () => {
  beforeEach(async () => {
    useTestBackend();
    await seedLocalData();
  });

  test('localLastStatementDateFor handles current month, exact day, previous month, and Feb clamps', () => {
    expect(localLastStatementDateFor(20, '2026-12-28').toISOString().slice(0, 10)).toBe('2026-12-20');
    expect(localLastStatementDateFor(20, '2026-12-20').toISOString().slice(0, 10)).toBe('2026-12-20');
    expect(localLastStatementDateFor(20, '2026-12-10').toISOString().slice(0, 10)).toBe('2026-11-20');
    expect(localLastStatementDateFor(31, '2026-03-10').toISOString().slice(0, 10)).toBe('2026-02-28');
    expect(localLastStatementDateFor(31, '2024-03-10').toISOString().slice(0, 10)).toBe('2024-02-29');
  });

  test('listCards and safeToSpend exclude unbilled spends posted after statementDay', async () => {
    const today = localToday();
    const statementDate = shiftIsoDay(today, -5);
    const statementDay = Number(statementDate.slice(8, 10));
    const beforeStatement = shiftIsoDay(statementDate, -2);
    const afterStatement = shiftIsoDay(statementDate, 2);
    const dueDate = shiftIsoDay(today, 5);

    const bank = await createAccount({ name: 'HDFC Bank', type: 'ASSET', subType: 'savings', openingBalance: '50000.00' });
    const food = await createAccount({ name: 'Dining', type: 'EXPENSE', subType: 'food' });
    const card = await createAccount({
      name: 'Regalia CC',
      type: 'LIABILITY',
      subType: 'credit-card',
      statementDay,
      dueDay: Number(dueDate.slice(8, 10)),
      dueDate,
      creditLimit: '100000.00',
    });

    // 8,000 before statement + 2,000 on statement generation day => 10,000 bill generated
    await createTransaction({
      description: 'Pre-statement spend',
      date: beforeStatement,
      splits: [
        { accountId: food.id, amount: '800000' },
        { accountId: card.id, amount: '-800000' },
      ],
    });
    await createTransaction({
      description: 'Generation day spend',
      date: statementDate,
      splits: [
        { accountId: food.id, amount: '200000' },
        { accountId: card.id, amount: '-200000' },
      ],
    });
    // 7,000 unbilled after statement
    await createTransaction({
      description: 'Unbilled spend',
      date: afterStatement,
      splits: [
        { accountId: food.id, amount: '700000' },
        { accountId: card.id, amount: '-700000' },
      ],
    });
    // 2,000 partial payment after statement
    await createTransaction({
      description: 'Partial bill payment',
      date: afterStatement,
      splits: [
        { accountId: card.id, amount: '200000' },
        { accountId: bank.id, amount: '-200000' },
      ],
    });

    const cards = await listCards();
    const regalia = cards.find((c) => c.accountId === card.id);
    expect(regalia).toBeDefined();
    expect(regalia?.statementDate).toBe(statementDate);
    expect(regalia?.statementBalance).toBe('10000.00');
    expect(regalia?.statementDue).toBe('8000.00');
    expect(regalia?.unbilled).toBe('7000.00');
    expect(regalia?.outstanding).toBe('15000.00');

    const safe = await safeToSpend(30);
    expect(safe.debtDuesPaise).toBe('800000');

    // Pay the remaining 8,000 so the generated bill is fully settled while 7,000 unbilled stays
    await createTransaction({
      description: 'Final bill payment',
      date: today,
      splits: [
        { accountId: card.id, amount: '800000' },
        { accountId: bank.id, amount: '-800000' },
      ],
    });

    const updatedCards = await listCards();
    const updatedRegalia = updatedCards.find((c) => c.accountId === card.id);
    expect(updatedRegalia?.statementDue).toBe('0.00');
    expect(updatedRegalia?.unbilled).toBe('7000.00');
    expect(updatedRegalia?.minimumDue).toBe('0.00');

    const updatedSafe = await safeToSpend(30);
    expect(updatedSafe.debtDuesPaise).toBe('0');
  });

  test('falls back to full outstanding when statementDay is not set', async () => {
    const today = localToday();
    const dueDate = shiftIsoDay(today, 5);
    const food = await createAccount({ name: 'Groceries', type: 'EXPENSE', subType: 'food' });
    const card = await createAccount({
      name: 'No Statement CC',
      type: 'LIABILITY',
      subType: 'credit-card',
      dueDate,
    });

    await createTransaction({
      description: 'Card spend',
      date: today,
      splits: [
        { accountId: food.id, amount: '450000' },
        { accountId: card.id, amount: '-450000' },
      ],
    });

    const cards = await listCards();
    const item = cards.find((c) => c.accountId === card.id);
    expect(item?.statementDate).toBeNull();
    expect(item?.statementBalance).toBeNull();
    expect(item?.statementDue).toBe('4500.00');
    expect(item?.unbilled).toBe('0.00');

    const safe = await safeToSpend(30);
    expect(safe.debtDuesPaise).toBe('450000');
  });
});
