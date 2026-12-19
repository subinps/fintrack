import { shouldCaptureNotification } from '../notificationFilter';
import { buildDraftNotificationMessage } from '../aiParser';
import {
  approveDraftAccountProposal,
  type DraftAccountProposal,
} from '../draftProposals';

describe('AI notification parser improvements', () => {
  test('shouldCaptureNotification ignores non-matching alerts and reports matchedKeyword when matched', () => {
    const blocked = shouldCaptureNotification({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Rewards unlocked!',
      text: 'Scratch your card to win points next week',
      whitelistedPackages: ['com.google.android.apps.nbu.paisa.user'],
      keywords: ['debited', 'upi', 'paid'],
      keywordFilterEnabled: true,
    });
    expect(blocked).toEqual({ capture: false, reason: 'keyword_mismatch' });

    const matched = shouldCaptureNotification({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Google Pay',
      text: 'Paid ₹450 to Swiggy via UPI',
      whitelistedPackages: ['com.google.android.apps.nbu.paisa.user'],
      keywords: ['debited', 'upi', 'paid'],
      keywordFilterEnabled: true,
    });
    expect(matched.capture).toBe(true);
    expect(matched.matchedKeyword).toBe('upi');
  });

  test('buildDraftNotificationMessage produces detailed messages and direct routes', () => {
    const single = buildDraftNotificationMessage([
      {
        transactionId: 42,
        description: 'Swiggy',
        amount: 450,
        kind: 'EXPENSE',
        category: 'Food',
        paidFrom: 'HDFC Savings',
      },
    ]);
    expect(single.title).toBe('Entry drafted: ₹450 · Swiggy');
    expect(single.body).toContain('Food ← HDFC Savings');
    expect(single.body).toContain('Approve to post the entry.');
    expect(single.route).toBe('/edit-transaction/42');

    const withDraftAccount = buildDraftNotificationMessage([
      {
        description: 'Slice Bill',
        amount: 1200,
        kind: 'EXPENSE',
        draftAccountNames: ['Slice Card'],
      },
    ]);
    expect(withDraftAccount.title).toBe('Entry drafted: ₹1,200 · Slice Bill');
    expect(withDraftAccount.body).toContain('Slice Card');
    expect(withDraftAccount.body).toContain('Approve to create & post the entry.');
    expect(withDraftAccount.route).toBe('/(tabs)/transactions?view=drafts');

    const multi = buildDraftNotificationMessage([
      { transactionId: 1, description: 'Swiggy', amount: 450 },
      { transactionId: 2, description: 'Metro', amount: 60 },
      { transactionId: 3, description: 'Coffee', amount: 180 },
    ]);
    expect(multi.title).toBe('3 entries drafted · Approve to post');
    expect(multi.body).toContain('₹450 Swiggy, ₹60 Metro +1 more');
    expect(multi.route).toBe('/(tabs)/transactions?view=drafts');
  });

  test('approveDraftAccountProposal creates draft accounts and posts entry as COMPLETED in one approval', async () => {
    const proposal: DraftAccountProposal = {
      id: 'prop-1',
      createdAt: '2026-12-19T08:00:00.000Z',
      accounts: [
        {
          name: 'Slice Card',
          type: 'LIABILITY',
          subType: 'Credit Card',
          reason: 'Detected in alert',
        },
      ],
      pendingTransaction: {
        kind: 'EXPENSE',
        amount: 550,
        description: 'Blinkit Order',
        paidFrom: 'Slice Card',
        category: 'Groceries',
      },
    };

    const createdAccounts: Array<Record<string, unknown>> = [];
    const createdTxs: Array<Record<string, unknown>> = [];

    const result = await approveDraftAccountProposal({
      proposal,
      existingAccounts: [{ id: 10, name: 'Groceries', type: 'EXPENSE', subType: 'Food' }],
      transactionStatus: 'COMPLETED',
      createAccount: async (payload) => {
        createdAccounts.push(payload);
        return { id: 99, name: String(payload.name), type: String(payload.type) };
      },
      createDraftTransaction: async (txPayload) => {
        createdTxs.push(txPayload as unknown as Record<string, unknown>);
        return { id: 777 };
      },
    });

    expect(createdAccounts).toHaveLength(1);
    expect(createdAccounts[0].name).toBe('Slice Card');
    expect(createdTxs).toHaveLength(1);
    expect(createdTxs[0].status).toBe('COMPLETED');
    expect(result.draftedTransactionId).toBe(777);
  });
});
