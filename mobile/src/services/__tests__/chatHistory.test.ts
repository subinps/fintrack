const mockFiles = new Map<string, string>();
const mockSecureStore = new Map<string, string>();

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

import { runMobileAgentTurn } from '../aiAgent';
import { getActiveAiConfig } from '../aiProviders';
import {
  clearChatThreads,
  getChatThread,
  getChatThreads,
  resetChatHistoryForTests,
  shareChatId,
  upsertChatThread,
} from '../chatHistory';
import { processSharedPayloadInBackground } from '../headlessShareTask';
import {
  claimShareProcessing,
  consumePendingShare,
  enqueueSharedPayload,
  getShareHistory,
  isShareActiveInFlight,
  resetShareClaim,
  resetShareIntentStateForTests,
} from '../shareIntent';

describe('chatHistory and linked share history behavior', () => {
  beforeEach(async () => {
    mockFiles.clear();
    mockSecureStore.clear();
    resetChatHistoryForTests();
    resetShareIntentStateForTests();
    jest.clearAllMocks();
  });

  it('persists chat threads while stripping heavy base64 payloads from stored images', async () => {
    await upsertChatThread({
      id: 'chat_1',
      title: 'Zomato bill',
      source: 'chat',
      status: 'drafted',
      draftTransactionIds: [99],
      messages: [
        {
          id: 'u1',
          role: 'user',
          content: 'Draft this receipt',
          images: [
            {
              uri: 'file:///mock-docs/r1.jpg',
              mimeType: 'image/jpeg',
              name: 'r1.jpg',
              base64: 'HUGE_BASE64_STRING',
            },
          ],
        },
        {
          id: 'a1',
          role: 'assistant',
          content: 'Drafted ₹349 Zomato.',
        },
      ],
    });

    const loaded = await getChatThread('chat_1');
    expect(loaded).not.toBeNull();
    expect(loaded?.messages).toHaveLength(2);
    expect(loaded?.messages[0].images?.[0].uri).toBe('file:///mock-docs/r1.jpg');
    expect(loaded?.messages[0].images?.[0].base64).toBeUndefined();

    const rawJson = mockFiles.get('file:///mock-docs/fynd_chat_threads.json') ?? '';
    expect(rawJson).not.toContain('HUGE_BASE64_STRING');

    await clearChatThreads();
    expect(await getChatThreads()).toHaveLength(0);
  });

  it('links background share success and failure runs directly to persistent chat threads', async () => {
    mockSecureStore.set('accessToken', 'tok-1');
    mockFiles.set('file:///tmp/upi.jpg', 'YmFzZTY0');
    (getActiveAiConfig as jest.Mock).mockResolvedValue({
      provider: 'openrouter',
      apiKey: 'sk-test',
      model: 'openrouter/free',
      visionModel: 'openrouter/free',
      baseUrl: 'https://openrouter.ai/api/v1',
      writePolicy: 'AUTO',
      writeMode: 'DRAFT',
    });

    (runMobileAgentTurn as jest.Mock).mockRejectedValueOnce(new Error('Provider quota exceeded (429)'));
    const failPayload = {
      id: 'share_fail_chat',
      createdAt: 1734200000000,
      text: 'Paid ₹520 to Swiggy',
      files: [{ uri: 'file:///tmp/upi.jpg', name: 'upi.jpg', mimeType: 'image/jpeg' }],
    };

    const failStatus = await processSharedPayloadInBackground(failPayload);
    expect(failStatus).toBe('error');
    expect(isShareActiveInFlight('share_fail_chat')).toBe(false);

    const historyAfterFail = await getShareHistory();
    expect(historyAfterFail[0].chatId).toBe(shareChatId('share_fail_chat'));
    expect(historyAfterFail[0].status).toBe('error');
    expect(historyAfterFail[0].message).toBe('Provider quota exceeded (429)');

    const failThread = await getChatThread(shareChatId('share_fail_chat'));
    expect(failThread).not.toBeNull();
    expect(failThread?.status).toBe('error');
    expect(failThread?.errorMessage).toBe('Provider quota exceeded (429)');
    expect(failThread?.messages).toHaveLength(2);
    expect(failThread?.messages[0].role).toBe('user');
    expect(failThread?.messages[0].images?.[0].uri).toBe('file:///tmp/upi.jpg');
    expect(failThread?.messages[1]).toMatchObject({
      role: 'assistant',
      isError: true,
      content: 'Provider quota exceeded (429)',
      retryShareId: 'share_fail_chat',
    });

    // Retry from share history bypasses handled/claimed deduplication cleanly
    const forced = enqueueSharedPayload(failPayload, { force: true });
    expect(forced?.id).toBe('share_fail_chat');
    expect(consumePendingShare()?.id).toBe('share_fail_chat');
    await resetShareClaim('share_fail_chat');
    expect(await claimShareProcessing('share_fail_chat')).toBe(true);
  });

  it('recovers stale processing share entries into clear error status and updates linked chat thread', async () => {
    const oldTs = Date.now() - 180_000;
    mockFiles.set(
      'file:///mock-docs/fynd_share_history.json',
      JSON.stringify([
        {
          id: 'share_stuck_1',
          chatId: shareChatId('share_stuck_1'),
          createdAt: oldTs,
          updatedAt: oldTs,
          kind: 'text',
          previewText: 'Paid ₹99 to Metro',
          fileCount: 0,
          fileNames: [],
          status: 'processing',
          source: 'background',
          message: 'Processing in background...',
          retryPayload: {
            id: 'share_stuck_1',
            createdAt: oldTs,
            text: 'Paid ₹99 to Metro',
            files: [],
          },
        },
      ]),
    );
    await upsertChatThread({
      id: shareChatId('share_stuck_1'),
      title: 'Paid ₹99 to Metro',
      source: 'share',
      shareId: 'share_stuck_1',
      status: 'processing',
      messages: [
        {
          id: 'user_share_share_stuck_1',
          role: 'user',
          content: 'Process metro text',
          createdAt: oldTs,
        },
      ],
    });

    const recovered = await getShareHistory();
    expect(recovered[0].status).toBe('error');
    expect(recovered[0].summary).toBe('Processing interrupted');
    expect(recovered[0].message).toContain('interrupted');

    const thread = await getChatThread(shareChatId('share_stuck_1'));
    expect(thread?.status).toBe('error');
    expect(thread?.messages.some((m) => m.isError && m.retryShareId === 'share_stuck_1')).toBe(true);
  });
});
