jest.mock('../aiAgent', () => ({
  runMobileAgentTurn: jest.fn(),
}));

import { runMobileAgentTurn } from '../aiAgent';
import {
  getActiveChatSnapshot,
  getLiveMessagesForChat,
  runMobileChatTurnInBackground,
  setActiveChatDraft,
  setLastActiveChatId,
} from '../activeAiChat';
import { getChatThread } from '../chatHistory';

describe('mobile active AI chat background persistence', () => {
  test('keeps running when screen unmounts, persists reply, and remembers lastActiveChatId', async () => {
    let resolveTurn!: (val: any) => void;
    (runMobileAgentTurn as jest.Mock).mockImplementation(
      (_msgs: any, onStatus?: (s: string) => void) => {
        onStatus?.('Reading accounts…');
        return new Promise((resolve) => {
          resolveTurn = resolve;
        });
      },
    );

    setActiveChatDraft('Where did I spend most?');
    const chatId = `chat_persist_${Date.now()}`;
    const promise = runMobileChatTurnInBackground({
      targetChatId: chatId,
      history: [
        { id: 'welcome', role: 'assistant', content: 'Hi', createdAt: 1 },
        { id: 'u1', role: 'user', content: 'Where did I spend most?', createdAt: 2 },
      ],
      hydratedImages: [],
      clearComposer: true,
      initialStatus: 'Understanding your request…',
    });

    // Wait for initial upsertChatThread microtask so runMobileAgentTurn starts
    await new Promise((resolve) => setTimeout(resolve, 10));

    // While user navigates away, state stays live in module store
    const mid = getActiveChatSnapshot();
    expect(mid.lastActiveChatId).toBe(chatId);
    expect(mid.inFlightChatId).toBe(chatId);
    expect(mid.liveStatus).toBe('Reading accounts…');
    expect(mid.draft).toBe('');

    // Complete turn while unmounted
    resolveTurn({
      reply: 'You spent most on Food (₹4,200).',
      provider: 'openrouter',
      model: 'openrouter/free',
      executedTools: [],
      pendingActions: [],
    });

    const outcome = await promise;
    expect(outcome.ok).toBe(true);
    expect(getActiveChatSnapshot().inFlightChatId).toBeNull();
    expect(getActiveChatSnapshot().lastActiveChatId).toBe(chatId);

    const live = getLiveMessagesForChat(chatId);
    expect(live?.some((m) => m.content === 'You spent most on Food (₹4,200).')).toBe(true);

    const persisted = await getChatThread(chatId);
    expect(persisted?.messages.some((m) => m.content === 'You spent most on Food (₹4,200).')).toBe(true);

    setLastActiveChatId(null);
  });
});
