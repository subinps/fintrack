const mockSecureMap = new Map<string, string>();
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
  deleteAsync: jest.fn(async (path: string) => {
    mockFiles.delete(path);
  }),
}));

jest.mock('expo-notifications', () => ({
  scheduleNotificationAsync: jest.fn(async () => 'notif-1'),
  setNotificationChannelAsync: jest.fn(async () => undefined),
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
}));

jest.mock('../../lib/secureStore', () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecureMap.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureMap.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureMap.delete(key);
  }),
}));

jest.mock('../pushNotifications', () => ({
  ensureNotificationChannelsAsync: jest.fn(async () => undefined),
}));

jest.mock('../aiAgent', () => ({
  runMobileAgentTurn: jest.fn(),
}));

jest.mock('../aiProviders', () => ({
  getActiveAiConfig: jest.fn(),
  getCloudProviderPreset: jest.fn(() => ({
    id: 'gemini',
    label: 'Google Gemini',
    shortLabel: 'Gemini',
    requiresApiKey: true,
    hint: 'Ready',
  })),
  syncAiSettingsFromServer: jest.fn(async () => ({ synced: false })),
}));

import * as Notifications from 'expo-notifications';
import { runMobileAgentTurn } from '../aiAgent';
import { getActiveAiConfig } from '../aiProviders';
import { AutomationHistoryService } from '../automationHistory';
import { runAgenticQueueProcessing, withNetworkRetry } from '../aiParser';
import { headlessNotificationHandler } from '../headlessTask';
import {
  extractNotificationContent,
  saveNotificationFilterSettings,
  shouldCaptureNotification,
} from '../notificationFilter';
import { NotificationStore } from '../notificationStore';

describe('background notification parser & keyword filter', () => {
  beforeEach(async () => {
    mockSecureMap.clear();
    mockFiles.clear();
    jest.clearAllMocks();
    mockSecureMap.set('app_mode', 'local');
    (getActiveAiConfig as jest.Mock).mockResolvedValue({
      provider: 'gemini',
      apiKey: 'gm-test-key',
      model: 'gemini-2.5-flash',
      visionModel: 'gemini-2.5-flash',
      baseUrl: '',
      writePolicy: 'AUTO',
      writeMode: 'DRAFT',
    });
    await NotificationStore.addWhitelistedApp({
      packageName: 'com.google.android.apps.messaging',
      appName: 'Messages',
      lastSeen: new Date().toISOString(),
    });
    await saveNotificationFilterSettings({
      keywords: ['debited', 'upi', 'spent'],
      keywordFilterEnabled: true,
    });
  });

  it('extracts full bigText, groupedMessages, and normalizes invisible characters', () => {
    const content = extractNotificationContent({
      app: 'com.google.android.apps.messaging',
      appName: 'Messages',
      title: 'HDFC\u200B Bank',
      text: '2 new alerts',
      bigText: 'INR 450.00 debited\u00A0from A/C XX1234 via UPI at Blue Tokai',
      groupedMessages: [{ title: 'HDFC', text: 'INR 450.00 debited from A/C XX1234 via UPI at Blue Tokai' }],
      summaryText: 'SMS Alert',
    });

    expect(content.packageName).toBe('com.google.android.apps.messaging');
    expect(content.title).toBe('HDFC Bank');
    expect(content.text).toContain('INR 450.00 debited from A/C XX1234 via UPI at Blue Tokai');
    expect(content.subText).toBe('SMS Alert');
  });

  it('never captures fynd.money self-notifications', () => {
    expect(
      shouldCaptureNotification({
        packageName: 'money.fynd.app',
        title: '1 Transaction Draft Ready',
        text: 'Debited ₹500 via UPI',
        whitelistedPackages: ['money.fynd.app'],
        keywords: ['debited'],
        keywordFilterEnabled: true,
      }),
    ).toEqual({ capture: false, reason: 'ignored' });
  });

  it('skips notifications that fail keyword filter without sending any notification', async () => {
    await headlessNotificationHandler({
      notification: JSON.stringify({
        app: 'com.google.android.apps.messaging',
        appName: 'Messages',
        title: 'HDFC Security',
        text: 'Your one-time verification code is 123456.',
      }),
    });

    expect(await NotificationStore.getPending()).toHaveLength(0);
    expect(runMobileAgentTurn).not.toHaveBeenCalled();
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('captures bigText keyword matches, retries transient Network Error, and notifies only after drafting', async () => {
    const netErr = Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' });
    (runMobileAgentTurn as jest.Mock)
      .mockRejectedValueOnce(netErr)
      .mockResolvedValueOnce({
        reply: 'Drafted ₹450 expense.',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        pendingActions: [],
        executedTools: [
          {
            id: 't1',
            tool: 'quick_add_expense',
            access: 'write:transactions',
            isError: false,
            arguments: { amount: 450, description: 'Blue Tokai' },
            result: { id: 91, status: 'DRAFT' },
          },
        ],
      });

    await headlessNotificationHandler({
      notification: JSON.stringify({
        app: 'com.google.android.apps.messaging',
        appName: 'Messages',
        title: 'VM-HDFCBK',
        text: 'New SMS',
        bigText: 'Rs 450.00 debited from A/c XX4321 via UPI to Blue Tokai',
      }),
    });

    expect(runMobileAgentTurn).toHaveBeenCalledTimes(2);
    expect(await NotificationStore.getPending()).toHaveLength(0);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          title: 'Entry drafted: ₹450 · Blue Tokai',
          body: expect.stringContaining('Approve to post the entry.'),
        }),
      }),
    );
  });

  it('does not send a premature notification when background network retries fail or auto-process is off', async () => {
    const err = Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' });
    (runMobileAgentTurn as jest.Mock).mockRejectedValue(err);

    await expect(withNetworkRetry(() => Promise.reject(err), [1, 1])).rejects.toThrow('Network Error');

    await headlessNotificationHandler({
      notification: JSON.stringify({
        app: 'com.google.android.apps.messaging',
        appName: 'Messages',
        title: 'VM-HDFCBK',
        text: 'Spent ₹300 via UPI at Cafe',
      }),
    });

    // Queued safely for later retry without firing an unhelpful "Transaction Alert Captured" notification
    expect(await NotificationStore.getPending()).toHaveLength(1);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    const logs = await AutomationHistoryService.getLogs();
    expect(logs[0]?.status).toBe('FAILED');
    expect(logs[0]?.result).toMatch(/Network unavailable during background capture/i);
  });

  it('prunes stale pending alerts that fail current keyword rules when respectFilter is true', async () => {
    await NotificationStore.addPending({
      packageName: 'com.google.android.apps.messaging',
      appName: 'Messages',
      title: 'Promo',
      text: 'Pre-approved personal loan offer!',
      fullData: {
        app: 'com.google.android.apps.messaging',
        title: 'Promo',
        text: 'Pre-approved personal loan offer!',
      },
    });

    const out = await runAgenticQueueProcessing({ respectFilter: true });
    expect(out.processedCount).toBe(0);
    expect(await NotificationStore.getPending()).toHaveLength(0);
    expect(runMobileAgentTurn).not.toHaveBeenCalled();
  });

  it('never queues, logs, or sends OTP / 3DS payment OTP messages to AI even if manual IDs are passed', async () => {
    await headlessNotificationHandler({
      notification: JSON.stringify({
        app: 'com.google.android.apps.messaging',
        appName: 'Messages',
        title: 'HDFC Bank',
        text: '829104 is your OTP for purchase of Rs 2,500 at Swiggy. Do not share.',
      }),
    });

    expect(await NotificationStore.getPending()).toHaveLength(0);
    expect(await AutomationHistoryService.getLogs()).toHaveLength(0);
    expect(runMobileAgentTurn).not.toHaveBeenCalled();
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    // Even if a sensitive alert was somehow already persisted in queue, manual run drops it without logging.
    await NotificationStore.addPending({
      packageName: 'com.google.android.apps.messaging',
      appName: 'Messages',
      title: 'Bank',
      text: 'Your CVV reset verification code is 112233.',
      fullData: {
        app: 'com.google.android.apps.messaging',
        title: 'Bank',
        text: 'Your CVV reset verification code is 112233.',
      },
    });
    const pending = await NotificationStore.getPending();
    const out = await runAgenticQueueProcessing({ notificationIds: [pending[0].id] });
    expect(out.processedCount).toBe(0);
    expect(await NotificationStore.getPending()).toHaveLength(0);
    expect(await AutomationHistoryService.getLogs()).toHaveLength(0);
    expect(runMobileAgentTurn).not.toHaveBeenCalled();
  });

  it('drops custom user-ignored keywords without queueing or logging them', async () => {
    await saveNotificationFilterSettings({
      keywords: ['debited', 'upi', 'spent'],
      keywordFilterEnabled: true,
      ignoredKeywords: ['mutual fund', 'digest'],
    });

    await headlessNotificationHandler({
      notification: JSON.stringify({
        app: 'com.google.android.apps.messaging',
        appName: 'Messages',
        title: 'Broker',
        text: 'Weekly mutual fund digest: Rs 500 spent last week via UPI',
      }),
    });

    expect(await NotificationStore.getPending()).toHaveLength(0);
    expect(await AutomationHistoryService.getLogs()).toHaveLength(0);
    expect(runMobileAgentTurn).not.toHaveBeenCalled();
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});
