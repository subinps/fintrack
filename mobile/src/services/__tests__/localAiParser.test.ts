import {
  buildNotificationExtractionMessages,
  formatBytes,
  LOCAL_MODEL_CATALOG,
  mergeLocalBatchTransactions,
  parseLocalModelJson,
  type NotificationInput,
} from '../localAiParser';

const sampleNotification: NotificationInput = {
  id: 'n1',
  appName: 'com.phonepe.app',
  title: 'HDFC Bank',
  text: 'Rs. 450.00 debited from HDFC Savings for Swiggy order.',
  timestamp: '2026-12-05T10:00:00.000Z',
};

describe('localAiParser', () => {
  it('lists verified compact GGUF model presets', () => {
    expect(LOCAL_MODEL_CATALOG.length).toBeGreaterThanOrEqual(3);
    expect(LOCAL_MODEL_CATALOG.some((m) => m.recommended)).toBe(true);
    expect(formatBytes(LOCAL_MODEL_CATALOG[0].sizeBytes)).toMatch(/MB$/);
  });

  it('builds structured extraction messages including existing accounts', () => {
    const messages = buildNotificationExtractionMessages(sampleNotification, ['HDFC Savings', 'Food']);
    expect(messages).toHaveLength(2);
    expect(messages[1].content).toContain('HDFC Savings, Food');
    expect(messages[1].content).toContain('Title: HDFC Bank');
    expect(messages[1].content).toContain('Swiggy order');
  });

  it('parses fenced or think-wrapped JSON and constrains accounts to known list', () => {
    const raw = `<think>checking fields</think>\n\`\`\`json\n{
      "isTransaction": true,
      "description": "Swiggy order",
      "amount": 450,
      "type": "EXPENSE",
      "sourceAccount": "hdfc savings",
      "destinationAccount": "Swiggy Restaurant",
      "confidence": "HIGH"
    }\n\`\`\``;

    const parsed = parseLocalModelJson(raw, sampleNotification, ['HDFC Savings', 'Food']);
    expect(parsed).toEqual({
      notificationIds: ['n1'],
      date: '2026-12-05T10:00:00.000Z',
      description: 'Swiggy order',
      amount: 450,
      type: 'EXPENSE',
      sourceAccount: 'HDFC Savings',
      destinationAccount: null,
      confidence: 'HIGH',
    });
  });

  it('rejects OTPs or non-transactions cleanly', () => {
    const otpRaw = JSON.stringify({
      isTransaction: false,
      description: 'OTP',
      amount: 0,
      type: 'EXPENSE',
      sourceAccount: null,
      destinationAccount: null,
      confidence: 'HIGH',
    });
    expect(parseLocalModelJson(otpRaw, sampleNotification, ['HDFC Savings'])).toBeNull();
  });

  it('merges duplicate notifications and pairs debit+credit legs into TRANSFER', () => {
    const drafts = mergeLocalBatchTransactions([
      {
        notificationIds: ['n1'],
        date: '2026-12-05T10:00:00.000Z',
        description: 'GPay payment',
        amount: 250,
        type: 'EXPENSE',
        sourceAccount: 'HDFC Savings',
        destinationAccount: null,
        confidence: 'HIGH',
      },
      {
        notificationIds: ['n2'],
        date: '2026-12-05T10:01:00.000Z',
        description: 'Bank SMS debit',
        amount: 250,
        type: 'EXPENSE',
        sourceAccount: 'HDFC Savings',
        destinationAccount: null,
        confidence: 'HIGH',
      },
      {
        notificationIds: ['n3'],
        date: '2026-12-05T11:00:00.000Z',
        description: 'Transfer out',
        amount: 5000,
        type: 'EXPENSE',
        sourceAccount: 'HDFC Savings',
        destinationAccount: null,
        confidence: 'HIGH',
      },
      {
        notificationIds: ['n4'],
        date: '2026-12-05T11:02:00.000Z',
        description: 'Transfer in',
        amount: 5000,
        type: 'INCOME',
        sourceAccount: null,
        destinationAccount: 'Cash Wallet',
        confidence: 'HIGH',
      },
    ]);

    expect(drafts).toHaveLength(2);
    expect(drafts[0].type).toBe('EXPENSE');
    expect(drafts[0].notificationIds).toEqual(['n1', 'n2']);
    expect(drafts[1].type).toBe('TRANSFER');
    expect(drafts[1].sourceAccount).toBe('HDFC Savings');
    expect(drafts[1].destinationAccount).toBe('Cash Wallet');
    expect(drafts[1].notificationIds).toEqual(['n3', 'n4']);
  });
});
