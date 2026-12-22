import {
  DEFAULT_CUSTOM_IGNORED_KEYWORDS,
  DEFAULT_NOTIFICATION_KEYWORDS,
  isNonTransactionNotification,
  shouldCaptureNotification,
} from '../notificationFilter';
import { formatRunResultPreview, parseRunDetailRows } from '../automationHistory';
import { buildDraftNotificationMessage } from '../aiParser';
import {
  approveDraftAccountProposal,
  type DraftAccountProposal,
} from '../draftProposals';

describe('AI notification parser improvements', () => {
  test('shouldCaptureNotification ignores non-matching alerts and reports matchedKeyword when matched', () => {
    const blocked = shouldCaptureNotification({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Friends update',
      text: 'Your friend shared a sticker in chat',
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

  test('blocks non-transactional junk alerts from screenshot even with default keywords', () => {
    const junkAlerts: Array<[string, string]> = [
      ['IDFC FIRST Bank', 'eStatement, due ₹400.04 on 01-Jan-2027'],
      ['Whatsmark', 'Receipt 758080, info received'],
      ['GPay', '2 scratch cards are waiting'],
      ['HDFC Bank', 'Activate card 6426 in 15 days'],
      ['Zerodha Broking', 'Fund & Securities balances'],
      ['slice', 'HDFC Credit-Card bill ₹5,123 due in 3 days'],
      ['GPay', 'IDFC FIRST Bank Credit-Card bill ₹400.04 due 01-Jan-2027'],
      ['IDFC FIRST Bank', 'UPI handle ready'],
      ['slice', 'UPI AutoPay for Google paused'],
      ['slice', 'UPI AutoPay created ₹399'],
    ];

    for (const [title, text] of junkAlerts) {
      expect(isNonTransactionNotification(`${title} ${text}`)).toBe(true);
      const check = shouldCaptureNotification({
        packageName: 'com.google.android.apps.messaging',
        title,
        text,
        whitelistedPackages: ['com.google.android.apps.messaging'],
        keywords: [...DEFAULT_NOTIFICATION_KEYWORDS],
        keywordFilterEnabled: true,
      });
      expect(check).toEqual({ capture: false, reason: 'non_transaction' });
    }
  });

  test('retains real transaction alerts including refunds, autopay debits, and omitted paying account', () => {
    const realAlerts: Array<[string, string]> = [
      ['slice', 'Refund ₹2 to RuPay card xxxx8052'],
      ['slice', 'Paid ₹2 to Playstore via UPI AutoPay (18-Dec-26)'],
      ['IDFC FIRST Bank', 'Insurance premium ₹0.45 (policy PNR 3010192603)'],
      ['Google Pay', 'Paid ₹450 to Swiggy via UPI'],
      ['HDFC Bank', 'Debited ₹500 at Blue Tokai'],
    ];

    for (const [title, text] of realAlerts) {
      expect(isNonTransactionNotification(`${title} ${text}`)).toBe(false);
      const check = shouldCaptureNotification({
        packageName: 'com.google.android.apps.messaging',
        title,
        text,
        whitelistedPackages: ['com.google.android.apps.messaging'],
        keywords: [...DEFAULT_NOTIFICATION_KEYWORDS],
        keywordFilterEnabled: true,
      });
      expect(check.capture).toBe(true);
    }
  });

  test('parseRunDetailRows converts legacy Markdown tables into clean structured rows without pipes or bold', () => {
    const rawTable = [
      '**Processing the 4 captured notifications**',
      '| # | App / Source | Key details | Action taken |',
      '|---|---|---|---|',
      '| 1 | Messages - IDFC FIRST Bank | eStatement, due ₹400.04 on 01-Jan-2027 | **Skipped** - reminder only. |',
      '| 5 | Messages - IDFC FIRST Bank | **Insurance premium ₹0.45** (policy PNR 3010192603) | **Needs account** - paid-from account not mentioned. |',
      '| 11 | Messages - slice | Refund ₹2 to RuPay card xxxx8052 | **Already drafted** - draft #42 "Playstore refund". |',
      '| 12 | Messages - slice | Paid ₹2 to Playstore via UPI AutoPay | **Already drafted** - draft #41 "Playstore UPI AutoPay". |',
    ].join('\n');

    const parsed = parseRunDetailRows(rawTable);
    expect(parsed.isTable).toBe(true);
    expect(parsed.headline).toBe('Processing the 4 captured notifications');
    expect(parsed.rows).toHaveLength(4);

    expect(parsed.rows[0].statusTone).toBe('skipped');
    expect(parsed.rows[1].statusTone).toBe('needs_account');
    expect(parsed.rows[1].detail).not.toContain('**');
    expect(parsed.rows[2].statusTone).toBe('already_drafted');
    expect(parsed.rows[2].draftId).toBe(42);
    expect(parsed.rows[3].statusTone).toBe('already_drafted');
    expect(parsed.rows[3].draftId).toBe(41);

    const preview = formatRunResultPreview(rawTable);
    expect(preview).toBe('2 already drafted · 1 needs account · 1 skipped');
    expect(preview).not.toContain('|');
    expect(preview).not.toContain('**');

    const plain = formatRunResultPreview('**Drafted:** Rs 450 Swiggy\nSkipped: 2 promos');
    expect(plain).toBe('Drafted: Rs 450 Swiggy · Skipped: 2 promos');
  });

  test('always blocks safety keywords (OTP/CVV/PIN/2FA) even when payment words appear or include filter is off', () => {
    const sensitiveAlerts = [
      ['HDFC Bank', '829104 is your OTP for purchase of Rs 2,500 at Swiggy. Do not share.'],
      ['Axis Bank', 'Your MPIN for mobile banking has been reset.'],
      ['ICICI Bank', 'Never share your CVV or card PIN with anyone. Paid Rs 100 test.'],
      ['Google', 'Your 2FA sign-in code is 492011. Don’t share this code.'],
      ['Bank Alert', 'Use passcode 991822 to approve UPI payment of ₹1,200.'],
    ];

    for (const [title, text] of sensitiveAlerts) {
      const check = shouldCaptureNotification({
        packageName: 'com.google.android.apps.messaging',
        title,
        text,
        whitelistedPackages: ['com.google.android.apps.messaging'],
        keywords: [...DEFAULT_NOTIFICATION_KEYWORDS],
        keywordFilterEnabled: false,
        ignoredKeywords: [],
      });
      expect(check.capture).toBe(false);
      expect(check.reason).toBe('safety_ignored');
      expect(check.matchedIgnoredKeyword).toBeTruthy();
    }
  });

  test('uses word boundaries for safety keywords so normal words like hotspot pass', () => {
    const check = shouldCaptureNotification({
      packageName: 'com.google.android.apps.messaging',
      title: 'Airtel',
      text: 'Paid ₹299 for hotspot pack via UPI',
      whitelistedPackages: ['com.google.android.apps.messaging'],
      keywords: [...DEFAULT_NOTIFICATION_KEYWORDS],
      keywordFilterEnabled: true,
      ignoredKeywords: [...DEFAULT_CUSTOM_IGNORED_KEYWORDS],
    });
    expect(check.capture).toBe(true);
  });

  test('blocks user-configured ignored keywords even when an include keyword matches', () => {
    const check = shouldCaptureNotification({
      packageName: 'com.google.android.apps.messaging',
      title: 'HDFC Bank',
      text: 'Paid promo cashback offer alert: Rs 500 bonus via UPI',
      whitelistedPackages: ['com.google.android.apps.messaging'],
      keywords: [...DEFAULT_NOTIFICATION_KEYWORDS],
      keywordFilterEnabled: true,
      ignoredKeywords: ['cashback offer', 'promo'],
    });
    expect(check).toEqual({
      capture: false,
      reason: 'ignored_keyword',
      matchedIgnoredKeyword: 'cashback offer',
    });
  });
});
