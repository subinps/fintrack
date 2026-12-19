import { describe, expect, it, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import {
  clearStoredAiState,
  getAiChatSnapshot,
  resetAiChatSession,
  runAiAgentTurnInBackground,
  setAiChatDraft,
  subscribeAiChat,
} from '../useAiAgent';

vi.mock('@/lib/api', () => ({
  default: {
    defaults: { baseURL: '/api' },
    post: vi.fn(),
  },
  getAccessToken: () => 'test-token',
}));

describe('web AI chat background session persistence', () => {
  beforeEach(() => {
    clearStoredAiState();
    vi.restoreAllMocks();
  });

  it('completes streaming turns in module scope even with no mounted UI subscribers', async () => {
    const qc = new QueryClient();
    const statuses: string[] = [];
    const unsub = subscribeAiChat(() => {
      statuses.push(getAiChatSnapshot().liveStatus);
    });

    // Simulate closing/minimizing drawer mid-flight
    let resolveFetch!: (res: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise<Response>((resolve) => { resolveFetch = resolve; }),
    );

    setAiChatDraft('Check my balance');
    const turnPromise = runAiAgentTurnInBackground({
      queryClient: qc,
      userItem: { id: 'u1', role: 'user', content: 'Check my balance' },
      initialStatus: 'Asking AI…',
      clearComposer: true,
      payload: {
        provider: 'openrouter',
        writePolicy: 'CONFIRM',
        writeMode: 'DRAFT',
      },
    });

    // Immediately marked in-flight, user message saved, composer cleared
    expect(getAiChatSnapshot().inFlight).toBe(true);
    expect(getAiChatSnapshot().draft).toBe('');
    expect(getAiChatSnapshot().messages.some((m) => m.id === 'u1')).toBe(true);

    // Unmount subscriber (minimize drawer)
    unsub();

    // Stream completes while drawer is closed
    const ndjson = [
      JSON.stringify({ type: 'status', text: 'Checking accounts…' }),
      JSON.stringify({
        type: 'result',
        data: {
          reply: 'Your balance is ₹12,500.',
          provider: 'openrouter',
          model: 'openrouter/free',
          executedTools: [],
          pendingActions: [],
        },
      }),
    ].join('\n');

    resolveFetch(
      new Response(ndjson, {
        status: 200,
        headers: { 'Content-Type': 'application/x-ndjson' },
      }),
    );

    const outcome = await turnPromise;
    expect(outcome.ok).toBe(true);

    // Reopening drawer sees complete conversation & idle status
    const reopened = getAiChatSnapshot();
    expect(reopened.inFlight).toBe(false);
    expect(reopened.messages.some((m) => m.id === 'u1')).toBe(true);
    expect(reopened.messages.some((m) => m.content === 'Your balance is ₹12,500.')).toBe(true);

    resetAiChatSession();
    expect(getAiChatSnapshot().messages).toHaveLength(1);
    expect(statuses.length).toBeGreaterThan(0);
  });
});
