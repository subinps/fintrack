import { contributeToGoal, createGoal, getGoal } from '../budgets';
import { accountBalance } from '../ledger';
import { load, mutate, useTestBackend } from '../store';

describe('Group 4: Goals transfers, tracking labels, capping, and withdraw', () => {
  beforeEach(async () => {
    useTestBackend();
    const today = new Date().toISOString().slice(0, 10);
    await mutate((db) => {
      db.accounts = [
        { id: 1, name: 'Checking', type: 'ASSET', subType: 'savings', currency: 'INR', isArchived: false, createdAt: today },
        { id: 2, name: 'Vacation Fund', type: 'ASSET', subType: 'savings', currency: 'INR', isArchived: false, createdAt: today },
        { id: 3, name: 'Opening Balances', type: 'EQUITY', subType: 'opening-balance', currency: 'INR', isArchived: false, createdAt: today },
      ];
      db.transactions = [
        { id: 1, description: 'Opening', date: `${today}T00:00:00.000Z`, status: 'COMPLETED', source: 'OPENING', tags: [], createdAt: today, updatedAt: today },
      ];
      db.splits = [
        { id: 1, transactionId: 1, accountId: 1, amount: 50000_00 },
        { id: 2, transactionId: 1, accountId: 3, amount: -50000_00 },
      ];
    });
  });

  test('linked goal contribution creates real transfer and history entry, and withdraw returns funds', async () => {
    const goal = await createGoal({ name: 'Trip', targetAmountPaise: '2000000', linkedAccountId: 2 });
    expect(goal.trackingMode).toBe('LINKED');

    await contributeToGoal(goal.id, { amountPaise: '500000', fromAccountId: 1 });
    const dbAfterAdd = await load();
    expect(accountBalance(dbAfterAdd, 1)).toBe(45000_00);
    expect(accountBalance(dbAfterAdd, 2)).toBe(5000_00);

    const detail = await getGoal(goal.id);
    expect(detail.savedPaise).toBe('500000');
    expect(detail.history).toHaveLength(1);
    expect(detail.history[0].label).toBe('Transfer to goal');

    await contributeToGoal(goal.id, { amountPaise: '200000', direction: 'withdraw', toAccountId: 1 });
    const dbAfterWithdraw = await load();
    expect(accountBalance(dbAfterWithdraw, 1)).toBe(47000_00);
    expect(accountBalance(dbAfterWithdraw, 2)).toBe(3000_00);

    const detailAfter = await getGoal(goal.id);
    expect(detailAfter.savedPaise).toBe('300000');
    expect(detailAfter.history.some((h) => h.label === 'Withdrawn from goal')).toBe(true);
  });

  test('manual goal is marked MANUAL with tracking-only history copy', async () => {
    const goal = await createGoal({ name: 'Phone', targetAmountPaise: '1000000' });
    expect(goal.trackingMode).toBe('MANUAL');

    await contributeToGoal(goal.id, { amountPaise: '250000' });
    const detail = await getGoal(goal.id);
    expect(detail.savedPaise).toBe('250000');
    expect(detail.history[0].source).toBe('manual');
    expect(detail.history[0].label).toMatch(/no account moved/i);

    await contributeToGoal(goal.id, { amountPaise: '100000', direction: 'withdraw' });
    const afterWithdraw = await getGoal(goal.id);
    expect(afterWithdraw.savedPaise).toBe('150000');
  });

  test('linked account balance above target caps displaySavedPaise and reports exceedsTargetPaise', async () => {
    await mutate((db) => {
      db.transactions.push({
        id: 2,
        description: 'Existing savings',
        date: `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`,
        status: 'COMPLETED',
        source: 'OPENING',
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      db.splits.push(
        { id: 3, transactionId: 2, accountId: 2, amount: 30000_00 },
        { id: 4, transactionId: 2, accountId: 3, amount: -30000_00 },
      );
    });
    const goal = await createGoal({ name: 'Emergency', targetAmountPaise: '2000000', linkedAccountId: 2 });
    expect(goal.percentComplete).toBe(100);
    expect(goal.savedPaise).toBe('3000000');
    expect(goal.displaySavedPaise).toBe('2000000');
    expect(goal.exceedsTargetPaise).toBe('1000000');
  });

  test('openingSavedPaise sets baseline so 1L goal on a 50k account starts at 4,000 saved', async () => {
    const goal = await createGoal({
      name: 'Bike',
      targetAmountPaise: '10000000',
      openingSavedPaise: '400000',
      linkedAccountId: 1,
    });
    expect(goal.progressPaise).toBe('400000');
    expect(goal.remainingPaise).toBe('9600000');
    expect(goal.percentComplete).toBe(4);

    await contributeToGoal(goal.id, { amountPaise: '600000', fromAccountId: 2 });
    const after = await getGoal(goal.id);
    expect(after.progressPaise).toBe('1000000');
    expect(after.remainingPaise).toBe('9000000');
    expect(after.percentComplete).toBe(10);
  });

  test('openingSavedPaise seeds manual goal tracker at 4,000', async () => {
    const goal = await createGoal({
      name: 'Laptop',
      targetAmountPaise: '10000000',
      openingSavedPaise: '400000',
    });
    expect(goal.trackingMode).toBe('MANUAL');
    expect(goal.progressPaise).toBe('400000');
    expect(goal.remainingPaise).toBe('9600000');
    expect(goal.percentComplete).toBe(4);
  });
});
