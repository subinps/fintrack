import { createRecurringRule, getRecurringRule, recurringAction, recurringOccurrences } from '../recurring';
import { mutate, useTestBackend } from '../store';

describe('Group 3: Recurring direction validation and run-now advance', () => {
  beforeEach(async () => {
    useTestBackend();
    const today = '2026-12-01';
    await mutate((db) => {
      db.accounts = [
        { id: 1, name: 'Bank', type: 'ASSET', subType: 'savings', currency: 'INR', isArchived: false, createdAt: today },
        { id: 2, name: 'Rent', type: 'EXPENSE', subType: 'housing', currency: 'INR', isArchived: false, createdAt: today },
        { id: 3, name: 'Salary', type: 'INCOME', subType: 'salary', currency: 'INR', isArchived: false, createdAt: today },
      ];
    });
  });

  test('rejects an expense rule with reversed direction (cash inflow)', async () => {
    await expect(
      createRecurringRule({
        name: 'Bad rent',
        rrule: 'FREQ=MONTHLY',
        startDate: '2027-01-01',
        template: {
          description: 'Rent',
          lines: [
            { accountId: 1, amountPaise: '1500000' },
            { accountId: 2, amountPaise: '-1500000' },
          ],
        },
      }),
    ).rejects.toThrow(/expense rule would add money/i);
  });

  test('rejects an income rule with reversed direction (cash outflow)', async () => {
    await expect(
      createRecurringRule({
        name: 'Bad salary',
        rrule: 'FREQ=MONTHLY',
        startDate: '2027-01-01',
        template: {
          description: 'Salary',
          lines: [
            { accountId: 3, amountPaise: '5000000' },
            { accountId: 1, amountPaise: '-5000000' },
          ],
        },
      }),
    ).rejects.toThrow(/income rule would remove money/i);
  });

  test('run-now advances nextRunAt and records matching occurrence dueDate', async () => {
    const created = await createRecurringRule({
      name: 'Monthly rent',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDate: '2027-01-05',
      template: {
        description: 'Monthly rent',
        lines: [
          { accountId: 2, amountPaise: '1500000' },
          { accountId: 1, amountPaise: '-1500000' },
        ],
      },
    });
    const scheduledBefore = created.nextRunAt;
    const res = await recurringAction(created.id, 'run-now');
    expect(res.transactionId).toBeDefined();

    const after = await getRecurringRule(created.id);
    expect(after.nextRunAt.slice(0, 10)).toBe('2027-02-05');
    expect(after.runCount).toBe(1);

    const occs = await recurringOccurrences(created.id);
    expect(occs).toHaveLength(1);
    expect(occs[0].dueDate).toBe(scheduledBefore);
    expect(occs[0].status).toBe('POSTED');
  });
});
