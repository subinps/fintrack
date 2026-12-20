const mockFiles = new Map<string, string>();

jest.mock('expo-file-system', () => ({
  documentDirectory: 'file:///mock-docs/',
  getInfoAsync: jest.fn(async (path: string) => ({ exists: mockFiles.has(path) })),
  writeAsStringAsync: jest.fn(async (path: string, content: string) => {
    mockFiles.set(path, content);
  }),
  readAsStringAsync: jest.fn(async (path: string) => {
    const content = mockFiles.get(path);
    if (content === undefined) throw new Error(`File not found: ${path}`);
    return content;
  }),
}));

import { NotificationStore } from '../notificationStore';
import { AutomationHistoryService } from '../automationHistory';

const PENDING_FILE = 'file:///mock-docs/pending_notifications.json';
const LOG_FILE = 'file:///mock-docs/automation_logs.json';

beforeEach(() => {
  mockFiles.clear();
});

describe('NotificationStore.getPending validation', () => {
  it('returns [] when the persisted file is not an array', async () => {
    mockFiles.set(PENDING_FILE, JSON.stringify({ oops: true }));
    await expect(NotificationStore.getPending()).resolves.toEqual([]);
  });

  it('drops malformed entries and coerces missing text fields', async () => {
    mockFiles.set(
      PENDING_FILE,
      JSON.stringify([
        { id: '1', timestamp: '2026-12-20T00:00:00Z', packageName: 'com.bank', appName: 'Bank', title: 'Debit', text: 'Rs 100' },
        { timestamp: '2026-12-20T00:00:00Z' },
        'garbage',
        null,
        { id: '2', timestamp: '2026-12-20T01:00:00Z' },
      ]),
    );
    const pending = await NotificationStore.getPending();
    expect(pending.map((p) => p.id)).toEqual(['1', '2']);
    expect(pending[1]).toMatchObject({ packageName: '', appName: '', title: '', text: '' });
  });
});

describe('AutomationHistoryService.getLogs validation', () => {
  it('returns [] for non-array payloads', async () => {
    mockFiles.set(LOG_FILE, JSON.stringify('nope'));
    await expect(AutomationHistoryService.getLogs()).resolves.toEqual([]);
  });

  it('normalises legacy entries instead of passing them through raw', async () => {
    mockFiles.set(
      LOG_FILE,
      JSON.stringify([
        { id: 'a', timestamp: '2026-12-20T00:00:00Z', notificationText: 'x', status: 'SUCCESS', result: 'ok', transactionIds: [1, '2', 3] },
        { id: 'b', timestamp: '2026-12-20T01:00:00Z', status: 'WEIRD' },
        { timestamp: '2026-12-20T02:00:00Z' },
      ]),
    );
    const logs = await AutomationHistoryService.getLogs();
    expect(logs.map((l) => l.id)).toEqual(['a', 'b']);
    expect(logs[0].transactionIds).toEqual([1, 3]);
    expect(logs[1]).toMatchObject({ notificationText: '', result: '', status: 'IGNORED' });
  });
});
