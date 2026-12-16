const mockMemFiles = new Map<string, string>();
const mockMemDirs = new Set<string>(['file:///doc/']);

jest.mock('expo-file-system', () => ({
  documentDirectory: 'file:///doc/',
  cacheDirectory: 'file:///cache/',
  EncodingType: { UTF8: 'utf8', Base64: 'base64' },
  getInfoAsync: jest.fn(async (uri: string) => {
    if (mockMemDirs.has(uri)) return { exists: true, isDirectory: true };
    const data = mockMemFiles.get(uri);
    if (data !== undefined) return { exists: true, isDirectory: false, size: Buffer.byteLength(data, 'utf8') };
    return { exists: false };
  }),
  makeDirectoryAsync: jest.fn(async (uri: string) => {
    mockMemDirs.add(uri);
  }),
  copyAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    const content = mockMemFiles.get(from) ?? 'mock-binary-receipt';
    mockMemFiles.set(to, content);
  }),
  writeAsStringAsync: jest.fn(async (uri: string, content: string) => {
    mockMemFiles.set(uri, content);
  }),
  readAsStringAsync: jest.fn(async (uri: string) => {
    const content = mockMemFiles.get(uri);
    if (content === undefined) throw new Error(`ENOENT: ${uri}`);
    return content;
  }),
  deleteAsync: jest.fn(async (uri: string) => {
    mockMemFiles.delete(uri);
    for (const key of Array.from(mockMemFiles.keys())) {
      if (key.startsWith(uri)) mockMemFiles.delete(key);
    }
  }),
}));

import { handleRequest } from '../router';
import { seedLocalData } from '../extra';
import { useTestBackend } from '../store';
import { getLocalAttachmentFileUri } from '../attachments';

const call = (method: string, url: string, data?: unknown) => handleRequest(method, url, data);

function ok<T>(response: { status: number; data: unknown }): T {
  if (response.status !== 200) {
    throw new Error(`Expected 200, got ${response.status}: ${JSON.stringify(response.data)}`);
  }
  return response.data as T;
}

describe('local API: offline parity additions', () => {
  beforeEach(async () => {
    mockMemFiles.clear();
    mockMemDirs.clear();
    mockMemDirs.add('file:///doc/');
    useTestBackend();
    await seedLocalData();
  });

  it('handles React Native FormData uploads for /import/accounts, /import/preview, and /user/import', async () => {
    const accountsCsv = 'Name,Group,Type,Opening balance\nHDFC Bank,Asset,Savings,1500\nGroceries,Expense,Food,0\n';
    mockMemFiles.set('file:///cache/accounts.csv', accountsCsv);

    const accForm = {
      _parts: [['file', { uri: 'file:///cache/accounts.csv', name: 'accounts.csv', type: 'text/csv' }]],
    };
    const importedAccounts = ok<{ created: { id: number; name: string }[]; errors: unknown[] }>(
      await call('post', '/import/accounts', accForm),
    );
    expect(importedAccounts.created).toHaveLength(2);
    expect(importedAccounts.errors).toHaveLength(0);

    const bankId = importedAccounts.created.find((a) => a.name === 'HDFC Bank')!.id;
    const stmtCsv = 'Date,Description,Amount\n2026-11-10,Supermarket,-250.00\n';
    mockMemFiles.set('file:///cache/stmt.csv', stmtCsv);

    const previewForm = {
      _parts: [
        ['accountId', String(bankId)],
        ['mode', 'ledger'],
        ['file', { uri: 'file:///cache/stmt.csv', name: 'stmt.csv', type: 'text/csv' }],
      ],
    };
    const preview = ok<{ rows: { description: string; amount: string }[] }>(
      await call('post', '/import/preview', previewForm),
    );
    expect(preview.rows).toHaveLength(1);
    expect(preview.rows[0].description).toBe('Supermarket');

    const exported = ok<unknown>(await call('get', '/user/export'));
    mockMemFiles.set('file:///cache/backup.json', JSON.stringify(exported));
    const restoreForm = {
      _parts: [['file', { uri: 'file:///cache/backup.json', name: 'backup.json', type: 'application/json' }]],
    };
    const restored = ok<{ success: boolean; accounts: number }>(await call('post', '/user/import', restoreForm));
    expect(restored.success).toBe(true);
    expect(restored.accounts).toBeGreaterThanOrEqual(2);
  });

  it('supports local attachments lifecycle and split expense receipt linking', async () => {
    const bank = ok<{ id: number }>(
      await call('post', '/accounts', { name: 'Bank', type: 'ASSET', subType: 'Savings', openingBalance: '5000' }),
    );
    const food = ok<{ id: number }>(
      await call('post', '/accounts', { name: 'Food', type: 'EXPENSE', subType: 'Food' }),
    );
    const tx = ok<{ id: number }>(
      await call('post', '/transactions', {
        description: 'Cafe',
        date: '2026-11-12',
        splits: [
          { accountId: food.id, amount: '35000' },
          { accountId: bank.id, amount: '-35000' },
        ],
      }),
    );

    mockMemFiles.set('file:///cache/cafe.jpg', 'jpeg-bytes-here');
    const uploadForm = {
      _parts: [['file', { uri: 'file:///cache/cafe.jpg', name: 'cafe.jpg', type: 'image/jpeg', size: 15 }]],
    };
    const uploaded = ok<{ id: string; filename: string; transactionId: number | null }>(
      await call('post', '/attachments', uploadForm),
    );
    expect(uploaded.filename).toBe('cafe.jpg');
    expect(uploaded.transactionId).toBeNull();
    expect(await getLocalAttachmentFileUri(uploaded.id)).toBeTruthy();

    const unlinked = ok<{ id: string }[]>(await call('get', '/attachments?unlinked=1'));
    expect(unlinked.map((a) => a.id)).toContain(uploaded.id);

    const linked = ok<{ id: string; filename: string; transactionId: number | null }>(
      await call('patch', `/attachments/${uploaded.id}`, { filename: 'cafe-bill.jpg', transactionId: tx.id }),
    );
    expect(linked.filename).toBe('cafe-bill.jpg');
    expect(linked.transactionId).toBe(tx.id);

    const usage = ok<{ count: number; usedBytes: number; provider: string }>(
      await call('get', '/attachments/usage'),
    );
    expect(usage.count).toBe(1);
    expect(usage.usedBytes).toBeGreaterThan(0);
    expect(usage.provider).toBe('local');

    const group = ok<{ data: { id: string; members: { id: string; isMe: boolean }[] } }>(
      await call('post', '/splits/groups', {
        name: 'Weekend',
        postingMode: 'APPROVE',
        members: [{ name: 'Asha' }],
      }),
    ).data;
    const me = group.members.find((m) => m.isMe)!;
    const asha = group.members.find((m) => !m.isMe)!;
    const addedGroup = ok<{ data: { expenses: { id: string }[] } }>(
      await call('post', `/splits/groups/${group.id}/expenses`, {
        description: 'Dinner',
        amountPaise: '10000',
        paidById: me.id,
        memberIds: [me.id, asha.id],
      }),
    ).data;
    const expId = addedGroup.expenses[0].id;

    ok(
      await call('post', `/splits/groups/${group.id}/expenses/${expId}/attachments`, {
        attachmentIds: [uploaded.id],
      }),
    );

    const detail = ok<{ data: { postingMode: string; isOwner: boolean; expenses: { id: string; attachments: { id: string }[] }[] } }>(
      await call('get', `/splits/groups/${group.id}`),
    ).data;
    expect(detail.postingMode).toBe('DRAFT');
    expect(detail.isOwner).toBe(true);
    expect(detail.expenses.find((e) => e.id === expId)?.attachments.map((a) => a.id)).toContain(uploaded.id);

    ok(await call('delete', `/splits/groups/${group.id}/expenses/${expId}/attachments/${uploaded.id}`));
    const afterDetach = ok<{ data: { expenses: { id: string; attachments: { id: string }[] }[] } }>(
      await call('get', `/splits/groups/${group.id}`),
    ).data;
    expect(afterDetach.expenses.find((e) => e.id === expId)?.attachments).toHaveLength(0);

    ok(await call('delete', `/attachments/${uploaded.id}`));
    expect(await getLocalAttachmentFileUri(uploaded.id)).toBeNull();
  });

  it('wraps recurring rule create/update in { data }, exposes settlement posting, and voids deleted split expenses', async () => {
    const bank = ok<{ id: number }>(
      await call('post', '/accounts', { name: 'Bank', type: 'ASSET', subType: 'Savings', openingBalance: '2000' }),
    );
    const rent = ok<{ id: number }>(
      await call('post', '/accounts', { name: 'Rent', type: 'EXPENSE', subType: 'Housing' }),
    );

    const createdRec = ok<{ data: { id: string; name: string } }>(
      await call('post', '/recurring', {
        name: 'Monthly Rent',
        rrule: 'FREQ=MONTHLY',
        startDate: '2026-12-01',
        template: {
          description: 'Rent',
          lines: [
            { accountId: rent.id, amountPaise: '150000' },
            { accountId: bank.id, amountPaise: '-150000' },
          ],
        },
      }),
    );
    expect(createdRec.data.name).toBe('Monthly Rent');

    const updatedRec = ok<{ data: { id: string; name: string } }>(
      await call('patch', `/recurring/${createdRec.data.id}`, { name: 'Flat Rent' }),
    );
    expect(updatedRec.data.name).toBe('Flat Rent');

    const group = ok<{ data: { id: string; members: { id: string; isMe: boolean }[] } }>(
      await call('post', '/splits/groups', {
        name: 'Flat',
        postingMode: 'DRAFT',
        members: [{ name: 'Ravi', createAccount: true }],
      }),
    ).data;
    const me = group.members.find((m) => m.isMe)!;
    const ravi = group.members.find((m) => !m.isMe)!;

    const added = ok<{ data: { expenses: { id: string; myShareTransactionId: number | null; transactionId: number | null }[] } }>(
      await call('post', `/splits/groups/${group.id}/expenses`, {
        description: 'Internet',
        amountPaise: '100000',
        paidById: me.id,
        memberIds: [me.id, ravi.id],
        postMine: true,
        accountId: bank.id,
        categoryAccountId: rent.id,
      }),
    ).data;
    const exp = added.expenses[0];
    expect(exp.transactionId).toBeTruthy();
    expect(exp.myShareTransactionId).toBe(exp.transactionId);

    ok(await call('delete', `/splits/groups/${group.id}/expenses/${exp.id}`));
    const txsAfterDelete = ok<{ data: { id: number }[] }>(await call('get', '/transactions')).data;
    expect(txsAfterDelete.some((t) => t.id === exp.transactionId)).toBe(false);

    ok(
      await call('post', `/splits/groups/${group.id}/expenses`, {
        description: 'Snacks',
        amountPaise: '40000',
        paidById: me.id,
        memberIds: [me.id, ravi.id],
      }),
    );
    const settled = ok<{
      data: {
        settlements: { id: string; myTransactionId: number | null; canPostToBooks: boolean }[];
      };
    }>(
      await call('post', `/splits/groups/${group.id}/settlements`, {
        fromId: ravi.id,
        toId: me.id,
        amountPaise: '20000',
        post: false,
      }),
    ).data;
    expect(settled.settlements[0].canPostToBooks).toBe(true);
    expect(settled.settlements[0].myTransactionId).toBeNull();

    const postedSettlement = ok<{
      data: {
        settlements: { id: string; myTransactionId: number | null; canPostToBooks: boolean }[];
      };
    }>(
      await call('post', `/splits/groups/${group.id}/settlements/${settled.settlements[0].id}/post`, {
        accountId: bank.id,
      }),
    ).data;
    expect(postedSettlement.settlements[0].myTransactionId).toBeTruthy();
    expect(postedSettlement.settlements[0].canPostToBooks).toBe(false);

    const pushStatus = ok<{
      enabled: boolean;
      tokenCount: number;
      activeTokenCount: number;
      latestError: string | null;
      lastSentAt: string | null;
    }>(await call('get', '/notifications/push-status'));
    expect(pushStatus.tokenCount).toBe(0);
    expect(pushStatus.activeTokenCount).toBe(0);
    expect(pushStatus.latestError).toBeNull();
    expect(pushStatus.lastSentAt).toBeNull();
  });

  it('computes weighted-average purchase price offline across buys, sells, and portfolio analytics', async () => {
    const bank = ok<{ id: number }>(
      await call('post', '/accounts', { name: 'HDFC Savings', type: 'ASSET', subType: 'bank', openingBalance: '50000' }),
    );
    const mf = ok<{ id: number; units: number | null; averageBuyPrice: number | null }>(
      await call('post', '/accounts', {
        name: 'Nifty 50 Index',
        type: 'ASSET',
        subType: 'mutual-fund',
        units: 10,
        openingBalance: '1000',
        lastMarketPrice: 150,
      }),
    );
    expect(mf.units).toBe(10);
    // averageBuyPrice is stored in paise per unit: ₹1000 / 10 units = ₹100 = 10000 paise
    expect(mf.averageBuyPrice).toBe(10000);

    // Buy 10 more units at ₹200/unit (₹2000 = 200000 paise) after opening date
    ok(
      await call('post', '/transactions', {
        description: 'SIP #2',
        date: '2027-01-10',
        splits: [
          { accountId: bank.id, amount: '-200000' },
          { accountId: mf.id, amount: '200000', units: '10' },
        ],
      }),
    );

    let accounts = ok<{ id: number; units: number | null; averageBuyPrice: number | null }[]>(await call('get', '/accounts'));
    let updatedMf = accounts.find((a) => a.id === mf.id)!;
    expect(updatedMf.units).toBe(20);
    // New weighted average: (100000 + 200000) / 20 = 15000 paise (₹150/unit)
    expect(updatedMf.averageBuyPrice).toBe(15000);

    // Partial sell of 5 units at ₹220/unit (proceeds ₹1100 = 110000 paise)
    ok(
      await call('post', '/transactions', {
        description: 'Redeem 5 units',
        date: '2027-01-12',
        splits: [
          { accountId: mf.id, amount: '-110000', units: '-5' },
          { accountId: bank.id, amount: '110000' },
        ],
      }),
    );

    accounts = ok<{ id: number; units: number | null; averageBuyPrice: number | null }[]>(await call('get', '/accounts'));
    updatedMf = accounts.find((a) => a.id === mf.id)!;
    expect(updatedMf.units).toBe(15);
    // Remaining cost basis preserves avg buy price of 15000 paise/unit (₹150/unit)
    expect(updatedMf.averageBuyPrice).toBe(15000);

    const analytics = ok<{
      holdings: { accountId: number; units: number; averageCost: string; invested: string; realised: string }[];
    }>(await call('get', '/investments/analytics'));
    const holding = analytics.holdings.find((h) => h.accountId === mf.id)!;
    expect(holding.units).toBe(15);
    expect(holding.averageCost).toBe('150.00');
    expect(holding.invested).toBe('2250.00');
    // Sold 5 units bought at avg ₹150 (₹750 cost) for ₹1100 -> realised gain ₹350.00
    expect(holding.realised).toBe('350.00');
  });

  it('records field-level before/after diffs in offline transaction history', async () => {
    const bank = ok<{ id: number }>(
      await call('post', '/accounts', { name: 'Bank', type: 'ASSET', subType: 'bank', openingBalance: '5000' }),
    );
    const food = ok<{ id: number }>(
      await call('post', '/accounts', { name: 'Food', type: 'EXPENSE', subType: 'Food' }),
    );
    const created = ok<{ id: number }>(
      await call('post', '/transactions', {
        description: 'Coffee',
        date: '2026-12-10',
        tags: ['cafe'],
        splits: [
          { accountId: bank.id, amount: '-12000' },
          { accountId: food.id, amount: '12000' },
        ],
      }),
    );

    ok(
      await call('put', `/transactions/${created.id}`, {
        description: 'Team lunch',
        date: '2026-12-11',
        tags: ['office', 'food'],
        splits: [
          { accountId: bank.id, amount: '-45000' },
          { accountId: food.id, amount: '45000' },
        ],
      }),
    );

    const history = ok<
      {
        id: number;
        action: string;
        actor: string;
        before: Record<string, unknown> | null;
        after: Record<string, unknown> | null;
      }[]
    >(await call('get', `/transactions/${created.id}/history`));

    expect(history.length).toBe(2);
    expect(history[0].action).toBe('UPDATE');
    expect(history[0].actor).toBe('USER');
    expect(history[0].before).toMatchObject({ description: 'Coffee', date: '2026-12-10', tags: ['cafe'] });
    expect(history[0].after).toMatchObject({ description: 'Team lunch', date: '2026-12-11', tags: ['office', 'food'] });
    expect(Array.isArray(history[0].before?.splits)).toBe(true);
    expect(history[1].action).toBe('CREATE');
  });
});
