import { describe, expect, it } from 'vitest';
import { formatHistoryChanges, historyActionLabel, historyActorLabel } from '../transactionHistory';

describe('transactionHistory formatting', () => {
  it('maps actions and actors cleanly', () => {
    expect(historyActionLabel('CREATE')).toBe('Created');
    expect(historyActionLabel('UPDATE')).toBe('Edited');
    expect(historyActionLabel('VOID')).toBe('Moved to trash');
    expect(historyActionLabel('RESTORE')).toBe('Restored');

    expect(historyActorLabel({ id: 1, action: 'UPDATE', actor: 'AUTOMATION', createdAt: '' })).toBe('Automation');
    expect(historyActorLabel({ id: 2, action: 'UPDATE', actor: 'USER', user: { name: 'Subin' }, createdAt: '' })).toBe('Subin');
  });

  it('formats before/after diffs including resolved account names on splits', () => {
    const accounts = new Map<number, string>([
      [1, 'HDFC Bank'],
      [2, 'Groceries'],
    ]);
    const rows = formatHistoryChanges(
      {
        id: 5,
        action: 'UPDATE',
        createdAt: '2026-12-12T10:00:00Z',
        before: {
          description: 'Snacks',
          date: '2026-12-10',
          tags: ['daily'],
          splits: [
            { accountId: 1, amount: '-15000', units: null },
            { accountId: 2, amount: '15000', units: null },
          ],
        },
        after: {
          description: 'Weekly groceries',
          date: '2026-12-12',
          tags: ['home', 'food'],
          splits: [
            { accountId: 1, amount: '-45000', units: null },
            { accountId: 2, amount: '45000', units: null },
          ],
        },
      },
      accounts,
    );

    expect(rows).toEqual([
      { field: 'Note', before: 'Snacks', after: 'Weekly groceries' },
      { field: 'Date', before: '2026-12-10', after: '2026-12-12' },
      { field: 'Tags', before: '#daily', after: '#home, #food' },
      {
        field: 'Postings',
        before: 'HDFC Bank: -₹150\nGroceries: +₹150',
        after: 'HDFC Bank: -₹450\nGroceries: +₹450',
      },
    ]);
  });
});
