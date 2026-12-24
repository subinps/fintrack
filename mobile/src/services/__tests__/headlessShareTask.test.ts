const mockSecureStore = new Map<string, string>();
const mockFiles = new Map<string, string>();

jest.mock('expo-file-system', () => ({
  documentDirectory: 'file:///mock-docs/',
  EncodingType: { Base64: 'base64', UTF8: 'utf8' },
  getInfoAsync: jest.fn(async (path: string) => ({ exists: mockFiles.has(path) })),
  makeDirectoryAsync: jest.fn(async () => undefined),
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
  dismissNotificationAsync: jest.fn(async () => undefined),
  getPresentedNotificationsAsync: jest.fn(async () => []),
  AndroidNotificationPriority: { LOW: 'low', DEFAULT: 'default' },
}));

jest.mock('../../lib/secureStore', () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecureStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureStore.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureStore.delete(key);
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
  getCloudProviderPreset: jest.fn(() => ({ shortLabel: 'OpenRouter', requiresApiKey: true })),
  syncAiSettingsFromServer: jest.fn(async () => ({ synced: false })),
}));

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { runMobileAgentTurn } from '../aiAgent';
import { getActiveAiConfig } from '../aiProviders';
import { processSharedPayloadInBackground } from '../headlessShareTask';
import {
  resetShareLiveStatusCacheForTests,
  updateShareLiveNotification,
} from '../shareStatusNotifications';
import { getChatThread, shareChatId } from '../chatHistory';
import {
  consumeDeferredSharePayload,
  getShareHistory,
  getShareOutcome,
  resetShareIntentStateForTests,
} from '../shareIntent';

describe('headlessShareTask background drafting', () => {
  beforeEach(() => {
    mockSecureStore.clear();
    mockFiles.clear();
    resetShareIntentStateForTests();
    resetShareLiveStatusCacheForTests();
    jest.clearAllMocks();
  });

  it('auto-drafts shared receipt in DRAFT + AUTO mode, notifies user, and skips duplicate claim', async () => {
    mockSecureStore.set('accessToken', 'token-123');
    mockFiles.set('file:///tmp/upi.jpg', 'YmFzZTY0LWltYWdl');
    (getActiveAiConfig as jest.Mock).mockResolvedValue({
      provider: 'openrouter',
      apiKey: 'sk-or-test',
      model: 'openrouter/free',
      visionModel: 'openrouter/free',
      baseUrl: 'https://openrouter.ai/api/v1',
      writePolicy: 'AUTO',
      writeMode: 'DRAFT',
    });
    (runMobileAgentTurn as jest.Mock).mockResolvedValue({
      reply: 'Drafted ₹240 coffee expense.',
      providerLabel: 'OpenRouter',
      model: 'openrouter/free',
      pendingActions: [],
      executedTools: [
        {
          tool: 'record_expense',
          access: 'write:transactions',
          isError: false,
          arguments: {
            amount: 240,
            description: 'Blue Tokai Coffee',
            paid_from: 'HDFC Savings',
          },
          result: { id: 'tx-1', status: 'DRAFT' },
        },
      ],
    });

    const payload = {
      id: 'share_bg_1',
      createdAt: 1734100000000,
      text: 'Paid ₹240 to Blue Tokai',
      files: [{ uri: 'file:///tmp/upi.jpg', name: 'upi.jpg', mimeType: 'image/jpeg' }],
    };

    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    let first: Awaited<ReturnType<typeof processSharedPayloadInBackground>>;
    try {
      first = await processSharedPayloadInBackground(payload);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    }
    expect(first).toBe('drafted');
    expect(runMobileAgentTurn).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          role: 'user',
          images: [expect.objectContaining({ uri: 'file:///tmp/upi.jpg', base64: 'YmFzZTY0LWltYWdl' })],
        }),
      ],
      expect.any(Function),
      {
        writePolicy: 'AUTO',
        writeMode: 'DRAFT',
        autonomous: true,
      },
    );
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: 'share-live-share_bg_1',
        content: expect.objectContaining({
          title: 'Processing shared receipt…',
          sound: false,
          vibrate: [],
        }),
        trigger: { channelId: 'share-progress' },
      }),
    );
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: 'share-live-share_bg_1',
        content: expect.objectContaining({
          title: 'Draft saved · ₹240',
          data: expect.objectContaining({
            route: '/(tabs)/transactions?view=drafts',
            shareId: 'share_bg_1',
          }),
        }),
        trigger: { channelId: 'general' },
      }),
    );
    const outcome = await getShareOutcome('share_bg_1');
    expect(outcome?.status).toBe('drafted');

    // Second invocation for the same share ID skips cleanly without calling AI again
    const second = await processSharedPayloadInBackground(payload);
    expect(second).toBe('skipped');
    expect(runMobileAgentTurn).toHaveBeenCalledTimes(1);

    const history = await getShareHistory();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      id: 'share_bg_1',
      status: 'drafted',
      summary: 'Draft saved · ₹240',
      source: 'background',
      fileCount: 1,
    });
    expect(history[0].retryPayload).toBeUndefined();
  });

  it('keeps processing when refreshToken exists even without accessToken, and records failure with retry payload', async () => {
    mockSecureStore.set('refreshToken', 'refresh-only-123');
    (getActiveAiConfig as jest.Mock).mockResolvedValue({
      provider: 'openrouter',
      apiKey: 'sk-or-test',
      model: 'openrouter/free',
      visionModel: 'openrouter/free',
      baseUrl: 'https://openrouter.ai/api/v1',
      writePolicy: 'AUTO',
      writeMode: 'DRAFT',
    });
    const err = new Error('Network offline') as Error & { errorDetails?: string };
    err.errorDetails = 'Route: Server proxy -> Direct fallback\nProxy error: Network Error';
    (runMobileAgentTurn as jest.Mock).mockRejectedValueOnce(err);

    const payload = {
      id: 'share_retry_1',
      createdAt: 1734100000002,
      text: 'Paid ₹180 to Metro',
      files: [],
    };

    const status = await processSharedPayloadInBackground(payload);
    expect(status).toBe('error');
    const history = await getShareHistory();
    expect(history[0]).toMatchObject({
      id: 'share_retry_1',
      status: 'error',
      message: 'Network offline',
    });
    expect(history[0].retryPayload?.id).toBe('share_retry_1');
    const thread = await getChatThread(shareChatId('share_retry_1'));
    const errBubble = thread?.messages.find((m) => m.isError);
    expect(errBubble?.errorDetails).toContain('Proxy error: Network Error');
  });

  it('defers shared receipt cleanly when user is not authenticated', async () => {
    const payload = {
      id: 'share_auth_1',
      createdAt: 1734100000001,
      text: 'Paid ₹500 to Swiggy',
      files: [],
    };

    const status = await processSharedPayloadInBackground(payload);
    expect(status).toBe('needs_auth');
    expect(runMobileAgentTurn).not.toHaveBeenCalled();

    const outcome = await getShareOutcome('share_auth_1');
    expect(outcome?.status).toBe('needs_auth');

    const deferred = await consumeDeferredSharePayload();
    expect(deferred?.id).toBe('share_auth_1');
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          title: 'Sign in to draft shared receipt',
          data: expect.objectContaining({
            route: '/auth/login',
            shareId: 'share_auth_1',
          }),
        }),
      }),
    );
  });

  it('drops stale progress notifications queued right before done and dismisses lingering progress alerts', async () => {
    (Notifications.getPresentedNotificationsAsync as jest.Mock).mockResolvedValueOnce([
      {
        request: {
          identifier: 'share-live-orphan-1',
          content: { data: { shareId: 'share_race_1', type: 'share_progress' } },
        },
      },
    ]);

    const p1 = updateShareLiveNotification({
      shareId: 'share_race_1',
      title: 'Processing shared receipt…',
      body: 'Checking accounts…',
      route: '/ai-agent?chatId=chat_share_race_1',
      phase: 'progress',
    });
    const p2 = updateShareLiveNotification({
      shareId: 'share_race_1',
      title: 'Draft saved · ₹240',
      body: 'Tap to review in Drafts',
      route: '/edit-transaction/1',
      phase: 'done',
      type: 'share_draft',
      transactionId: 1,
    });

    await Promise.all([p1, p2]);

    // Progress call was superseded and skipped before posting
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: 'share-live-share_race_1',
        content: expect.objectContaining({ title: 'Draft saved · ₹240' }),
      }),
    );
    // Both the primary identifier and any orphaned share_progress notification are dismissed
    expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('share-live-share_race_1');
    expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('share-live-orphan-1');
  });
});
