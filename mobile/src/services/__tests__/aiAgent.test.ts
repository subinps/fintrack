import { parseLocalAgentStep } from '../localAiParser';
import { describeMobileToolActivity, executeLocalTool } from '../localAiTools';
import { getLocalAiRuntimeStatus, runSafeLlamaCompletion } from '../localAi';
import {
  getAutoProcessNotificationsEnabled,
  processNotificationsWithAgenticAi,
  setAutoProcessNotificationsEnabled,
} from '../aiParser';
import {
  loadNotificationFilterSettings,
  saveNotificationFilterSettings,
  shouldCaptureNotification,
} from '../notificationFilter';
import * as aiProviders from '../aiProviders';
import {
  applyMobileMemoryMutations,
  getActiveAiConfig,
  getAiMemories,
  getProviderCredentials,
  pushAiSettingsToServer,
  saveProviderCredentials,
  setActiveAiEngine,
  setAiAgentPreferences,
  syncAiSettingsFromServer,
} from '../aiProviders';
import api from '../../lib/api';
import { handleRequest } from '../local/router';
import { useTestBackend } from '../local/store';
import { seedLocalData } from '../local/extra';
import {
  approveDraftAccountProposal,
  DraftAccountProposalStore,
  resolveDraftProposalWithExistingAccount,
} from '../draftProposals';

const mockStoreMap = new Map<string, string>();
jest.mock('../../lib/secureStore', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStoreMap.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockStoreMap.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockStoreMap.delete(key);
  }),
}));

describe('Mobile AI agent & BYOK providers', () => {
  beforeEach(() => {
    mockStoreMap.clear();
    jest.clearAllMocks();
  });

  it('parses local LLM tool_call and final JSON responses cleanly', () => {
    const step = parseLocalAgentStep(
      '<think>checking</think>```json\n{"action":"tool_call","tool":"quick_add_expense","argumentsJson":"{\\"amount\\":240,\\"description\\":\\"Coffee\\"}","reply":""}\n```',
    );
    expect(step).toEqual({
      action: 'tool_call',
      tool: 'quick_add_expense',
      arguments: { amount: 240, description: 'Coffee' },
      reply: '',
    });

    const finalStep = parseLocalAgentStep(
      '{"action":"final","tool":null,"argumentsJson":null,"reply":"Recorded Rs 240 for Coffee."}',
    );
    expect(finalStep).toEqual({
      action: 'final',
      tool: null,
      arguments: {},
      reply: 'Recorded Rs 240 for Coffee.',
    });
  });

  it('stores and switches BYOK provider credentials and preferences independently', async () => {
    await saveProviderCredentials('openai', { apiKey: 'sk-openai-1', model: 'gpt-4.1-mini' });
    await saveProviderCredentials('openai_compatible', {
      apiKey: 'gsk-1',
      model: 'llama-3.3-70b-versatile',
      baseUrl: 'https://api.groq.com/openai/v1',
    });
    await setActiveAiEngine('openai_compatible');
    await setAiAgentPreferences({ writePolicy: 'AUTO', writeMode: 'DIRECT' });

    const cfg = await getActiveAiConfig();
    expect(cfg).toEqual({
      provider: 'openai_compatible',
      apiKey: 'gsk-1',
      model: 'llama-3.3-70b-versatile',
      baseUrl: 'https://api.groq.com/openai/v1',
      writePolicy: 'AUTO',
      writeMode: 'DIRECT',
    });

    const oa = await getProviderCredentials('openai');
    expect(oa.apiKey).toBe('sk-openai-1');
    expect(oa.model).toBe('gpt-4.1-mini');
  });

  it('executes local SQLite ledger tools for offline FinTrack AI', async () => {
    useTestBackend();
    await seedLocalData();
    await handleRequest('post', '/accounts', {
      name: 'HDFC Savings',
      type: 'ASSET',
      subType: 'Bank',
      openingBalance: '2500.00',
    });
    await handleRequest('post', '/accounts', {
      name: 'Food & Dining',
      type: 'EXPENSE',
      subType: 'Food',
    });

    const listed = await executeLocalTool('list_accounts', {}, 'DRAFT');
    expect(listed.isError).toBe(false);
    expect(Array.isArray(listed.result)).toBe(true);

    const added = await executeLocalTool(
      'quick_add_expense',
      { amount: 240, description: 'Blue Tokai Coffee', paidFrom: 'HDFC', category: 'Food' },
      'DIRECT',
    );
    expect(added.isError).toBe(false);
    expect((added.result as { status: string; paidFrom: string }).status).toBe('COMPLETED');
    expect((added.result as { paidFrom: string }).paidFrom).toBe('HDFC Savings');

    const txs = await executeLocalTool('list_transactions', { q: 'Blue Tokai' }, 'DIRECT');
    expect(txs.isError).toBe(false);
    expect((txs.result as { data: Array<{ description: string }> }).data[0].description).toBe(
      'Blue Tokai Coffee',
    );

    const snakeAdded = await executeLocalTool(
      'quick_add_expense',
      { amount: 90, description: 'Metro', paid_from: 'HDFC', category: 'Food' },
      'DRAFT',
    );
    expect(snakeAdded.isError).toBe(false);
    expect((snakeAdded.result as { paidFrom: string }).paidFrom).toBe('HDFC Savings');
    expect((snakeAdded.result as { status: string }).status).toBe('DRAFT');
    expect(typeof (snakeAdded.result as { id: number }).id).toBe('number');

    const missingCategory = await executeLocalTool(
      'quick_add_expense',
      { amount: 90, description: 'Dog treats', paid_from: 'HDFC', category: 'Pet Care' },
      'DRAFT',
    );
    expect(missingCategory.isError).toBe(true);

    const missingAccount = await executeLocalTool(
      'quick_add_expense',
      { amount: 90, description: 'Metro' },
      'DIRECT',
    );
    expect(missingAccount.isError).toBe(true);
  });

  it('persists, replaces default paying account, and deletes AI memories', async () => {
    await applyMobileMemoryMutations([
      { action: 'save', text: 'Default paying account: HDFC Savings' },
      { action: 'save', text: 'Categorize Swiggy as Food & Dining' },
    ]);
    expect(await getAiMemories()).toEqual([
      'Default paying account: HDFC Savings',
      'Categorize Swiggy as Food & Dining',
    ]);

    await applyMobileMemoryMutations([
      { action: 'save', text: 'Default paying account: ICICI Credit' },
      { action: 'delete', text: 'Swiggy' },
    ]);
    expect(await getAiMemories()).toEqual(['Default paying account: ICICI Credit']);

    expect(
      describeMobileToolActivity('quick_add_expense', { amount: 240, description: 'Coffee' }, false),
    ).toBe('Preparing ₹240 Coffee expense…');
    expect(describeMobileToolActivity('suggest_create_account', {}, true)).toBe(
      'Suggested creating missing account',
    );
  });

  it('safely handles frozen native bridge objects in Local AI completion without throwing cannot add new property', async () => {
    const runtime = getLocalAiRuntimeStatus();
    expect(typeof runtime.available).toBe('boolean');

    // Simulate an unpatched native runtime rejecting property mutation during Jinja formatting
    const mockCtx = {
      completion: jest.fn(async (params: { jinja?: boolean }) => {
        if (params.jinja !== false) {
          throw new TypeError("Cannot add new property 'type'");
        }
        return { text: '{"action":"final","tool":null,"argumentsJson":null,"reply":"OK"}' } as never;
      }),
    };

    const res = await runSafeLlamaCompletion(mockCtx, {
      messages: Object.freeze([{ role: 'user', content: 'hi' }]) as never,
      stop: Object.freeze(['<|im_end|>']) as never,
    });
    expect(res.text).toContain('"reply":"OK"');
    expect(mockCtx.completion).toHaveBeenCalledTimes(2);
    expect(mockCtx.completion.mock.calls[1][0].jinja).toBe(false);
  });

  it('patched llama.rn getFormattedChat clones frozen native maps cleanly', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const nativeMod = require('llama.rn/lib/commonjs/NativeRNLlama');
    const prevDefault = nativeMod.default;
    nativeMod.default = {
      getFormattedChat: jest.fn(async () =>
        Object.freeze({
          prompt: '<|im_start|>user\nhi<|im_end|>',
          chat_format: 0,
          additional_stops: Object.freeze(['<|im_end|>']),
        }),
      ),
    };
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { LlamaContext } = require('llama.rn/lib/commonjs/index');
      const ctx = new LlamaContext({
        contextId: 1,
        gpu: false,
        devices: [],
        reasonNoGPU: '',
        model: {
          chatTemplates: {
            llamaChat: true,
            minja: { default: true, toolUse: true },
          },
        },
        androidLib: '',
        systemInfo: '',
      });
      const formatted = await ctx.getFormattedChat([{ role: 'user', content: 'hi' }]);
      expect(formatted.type).toBe('jinja');
      expect(formatted.prompt).toContain('<|im_start|>');
      expect(formatted.has_media).toBe(false);
    } finally {
      nativeMod.default = prevDefault;
    }
  });

  it('auto-drafts captured notifications via agentic AI + MCP/local tools', async () => {
    useTestBackend();
    await seedLocalData();
    await handleRequest('post', '/accounts', {
      name: 'HDFC Savings',
      type: 'ASSET',
      subType: 'Bank',
      openingBalance: '5000.00',
    });
    await handleRequest('post', '/accounts', {
      name: 'Food & Dining',
      type: 'EXPENSE',
      subType: 'Food',
    });

    // Fallback account resolution allows autonomous notification drafting even if bank name is vague
    const fallbackRes = await executeLocalTool(
      'quick_add_expense',
      { amount: 180, description: 'UPI tea stall' },
      'DRAFT',
      { allowFallbackAccounts: true },
    );
    expect(fallbackRes.isError).toBe(false);
    expect((fallbackRes.result as { status: string }).status).toBe('DRAFT');

    expect(await getAutoProcessNotificationsEnabled()).toBe(true);
    await setAutoProcessNotificationsEnabled(false);
    expect(await getAutoProcessNotificationsEnabled()).toBe(false);
    await setAutoProcessNotificationsEnabled(true);

    // Offline local mode + Cloud BYOK end-to-end tool loop drafting a bank notification
    await saveProviderCredentials('openai', { apiKey: 'sk-test-123', model: 'gpt-4o-mini' });
    await setActiveAiEngine('openai');
    mockStoreMap.set('app_mode', 'local');

    const providerSpy = jest
      .spyOn(aiProviders, 'callCloudProviderDirect')
      .mockResolvedValueOnce({
        text: '',
        model: 'gpt-4o-mini',
        toolCalls: [{ id: 'tc1', name: 'list_accounts', arguments: {} }],
      })
      .mockResolvedValueOnce({
        text: '',
        model: 'gpt-4o-mini',
        toolCalls: [
          {
            id: 'tc2',
            name: 'quick_add_expense',
            arguments: {
              amount: 349,
              description: 'Zomato order',
              paid_from: 'HDFC Savings',
              category: 'Food & Dining',
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: 'Drafted ₹349 Zomato order from HDFC Savings under Food & Dining.',
        model: 'gpt-4o-mini',
        toolCalls: [],
      });

    try {
      const result = await processNotificationsWithAgenticAi([
        {
          id: 'notif-1',
          appName: 'Google Pay',
          title: 'Paid ₹349',
          text: 'Debited ₹349 from HDFC Bank towards Zomato',
          timestamp: '2026-12-12T10:30:00.000Z',
        },
      ]);
      expect(result.draftedCount).toBe(1);
      expect(result.createdTransactionIds.length).toBe(1);
      expect(result.mode).toBe('openai');
    } finally {
      providerSpy.mockRestore();
    }
  });

  it('captures notifications strictly from selected apps and honors keyword filtering', async () => {
    // Rejects unselected apps even with bank debit wording
    expect(
      shouldCaptureNotification({
        packageName: 'com.whatsapp',
        title: 'Message',
        text: 'Debited ₹500 from HDFC Bank',
        whitelistedPackages: ['com.google.android.apps.nbu.paisa.user'],
        keywords: ['debited', 'spent'],
        keywordFilterEnabled: true,
      }),
    ).toEqual({ capture: false, reason: 'app_not_selected' });

    // Rejects all apps when none selected
    expect(
      shouldCaptureNotification({
        packageName: 'com.google.android.apps.nbu.paisa.user',
        title: 'Paid ₹500',
        text: 'Debited via UPI',
        whitelistedPackages: [],
        keywords: ['debited'],
        keywordFilterEnabled: true,
      }),
    ).toEqual({ capture: false, reason: 'app_not_selected' });

    // Rejects selected app when keyword filter is enabled and no keyword matches
    expect(
      shouldCaptureNotification({
        packageName: 'com.google.android.apps.nbu.paisa.user',
        title: 'Security Alert',
        text: 'Your OTP code is 849210',
        whitelistedPackages: ['com.google.android.apps.nbu.paisa.user'],
        keywords: ['debited', 'spent', 'paid'],
        keywordFilterEnabled: true,
      }),
    ).toEqual({ capture: false, reason: 'keyword_mismatch' });

    // Captures selected app when keyword matches
    expect(
      shouldCaptureNotification({
        packageName: 'com.google.android.apps.nbu.paisa.user',
        title: 'Payment alert',
        text: 'Debited ₹500 at Blue Tokai',
        whitelistedPackages: ['com.google.android.apps.nbu.paisa.user'],
        keywords: ['debited', 'spent'],
        keywordFilterEnabled: true,
      }),
    ).toEqual({ capture: true });

    // Captures any non-empty notification from selected app when keyword filter is off or empty
    expect(
      shouldCaptureNotification({
        packageName: 'com.hdfc.bank',
        title: 'Card alert',
        text: 'Transaction completed at store',
        whitelistedPackages: ['com.hdfc.bank'],
        keywords: [],
        keywordFilterEnabled: true,
      }),
    ).toEqual({ capture: true });

    expect(
      shouldCaptureNotification({
        packageName: 'com.hdfc.bank',
        title: 'Card alert',
        text: 'Transaction completed at store',
        whitelistedPackages: ['com.hdfc.bank'],
        keywords: ['debited'],
        keywordFilterEnabled: false,
      }),
    ).toEqual({ capture: true });

    // Persisting empty keyword list keeps it empty rather than reviving hidden defaults
    await saveNotificationFilterSettings({ keywords: ['Debited', 'upi', 'debited'], keywordFilterEnabled: true });
    expect(await loadNotificationFilterSettings()).toEqual({
      keywords: ['debited', 'upi'],
      keywordFilterEnabled: true,
    });
    await saveNotificationFilterSettings({ keywords: [], keywordFilterEnabled: false });
    expect(await loadNotificationFilterSettings()).toEqual({
      keywords: [],
      keywordFilterEnabled: false,
    });
  });

  it('syncs AI keys, provider, preferences, and memories from server while preserving local GGUF engine', async () => {
    mockStoreMap.set('accessToken', 'jwt-token-1');
    const getSpy = jest.spyOn(api, 'get').mockResolvedValueOnce({
      data: {
        data: {
          provider: 'openai',
          writePolicy: 'AUTO',
          writeMode: 'DRAFT',
          memories: ['Use HDFC Savings for UPI'],
          entries: {
            openai: { apiKey: 'sk-synced-key', model: 'gpt-4o-mini', baseUrl: '' },
            gemini: { apiKey: 'gm-synced-key', model: 'gemini-2.5-flash', baseUrl: '' },
          },
          updatedAt: '2026-12-12T10:00:00.000Z',
        },
      },
    } as never);
    const putSpy = jest.spyOn(api, 'put').mockResolvedValue({ data: { data: {} } } as never);

    try {
      // Simulate device already preferring on-device local LLM before sync runs
      await setActiveAiEngine('local', { skipSync: true });
      const pulled = await syncAiSettingsFromServer();
      expect(pulled).toEqual({ synced: true });

      // Device stays on local GGUF engine, while cloud creds/prefs/memories hydrate from server
      const activeCfg = await getActiveAiConfig();
      expect(activeCfg.provider).toBe('local');
      expect(activeCfg.writePolicy).toBe('AUTO');
      expect(activeCfg.writeMode).toBe('DRAFT');
      expect(await getProviderCredentials('openai')).toEqual({
        apiKey: 'sk-synced-key',
        model: 'gpt-4o-mini',
        baseUrl: '',
      });
      expect(await getAiMemories()).toEqual(['Use HDFC Savings for UPI']);

      // Switching away from local switches to synced cloud provider
      await setActiveAiEngine('openai', { skipSync: true });
      expect((await getActiveAiConfig()).provider).toBe('openai');
      expect(putSpy).not.toHaveBeenCalled();
    } finally {
      getSpy.mockRestore();
      putSpy.mockRestore();
    }
  });

  it('pushes existing local AI settings when server has none yet and skips sync in offline local ledger mode', async () => {
    mockStoreMap.set('accessToken', 'jwt-token-2');
    await saveProviderCredentials('gemini', { apiKey: 'gm-local-only', model: 'gemini-2.5-flash' }, { skipSync: true });
    await setActiveAiEngine('gemini', { skipSync: true });

    const getSpy = jest.spyOn(api, 'get').mockResolvedValueOnce({ data: { data: null } } as never);
    const putSpy = jest.spyOn(api, 'put').mockResolvedValue({ data: { data: {} } } as never);

    try {
      const result = await syncAiSettingsFromServer();
      expect(result).toEqual({ synced: false });
      expect(putSpy).toHaveBeenCalledWith(
        '/ai/settings',
        expect.objectContaining({
          provider: 'gemini',
          entries: expect.objectContaining({
            gemini: { apiKey: 'gm-local-only', model: 'gemini-2.5-flash', baseUrl: '' },
          }),
        }),
      );

      // When app_mode === 'local', neither pull nor push calls the server
      getSpy.mockClear();
      putSpy.mockClear();
      mockStoreMap.set('app_mode', 'local');
      expect(await syncAiSettingsFromServer()).toEqual({ synced: false });
      await pushAiSettingsToServer();
      expect(getSpy).not.toHaveBeenCalled();
      expect(putSpy).not.toHaveBeenCalled();
    } finally {
      getSpy.mockRestore();
      putSpy.mockRestore();
    }
  });

  it('stages missing account proposals from notifications and approves them into accounts plus draft transactions', async () => {
    useTestBackend();
    await seedLocalData();
    await DraftAccountProposalStore.clearAll();
    const existingFood = await handleRequest('post', '/accounts', {
      name: 'Food & Dining',
      type: 'EXPENSE',
      subType: 'Food',
    });
    const existingBank = await handleRequest('post', '/accounts', {
      name: 'HDFC Savings',
      type: 'ASSET',
      subType: 'Bank',
      openingBalance: '5000.00',
    });

    await saveProviderCredentials('openai', { apiKey: 'sk-test-prop', model: 'gpt-4o-mini' });
    await setActiveAiEngine('openai');
    mockStoreMap.set('app_mode', 'local');

    const providerSpy = jest
      .spyOn(aiProviders, 'callCloudProviderDirect')
      .mockResolvedValueOnce({
        text: '',
        model: 'gpt-4o-mini',
        toolCalls: [
          { id: 'tc1', name: 'list_accounts', arguments: {} },
          { id: 'tc2', name: 'list_drafts', arguments: {} },
        ],
      })
      .mockResolvedValueOnce({
        text: '',
        model: 'gpt-4o-mini',
        toolCalls: [
          {
            id: 'tc3',
            name: 'suggest_create_account',
            arguments: {
              accounts: [
                {
                  name: 'Kotak Bank',
                  type: 'ASSET',
                  subType: 'Bank',
                  reason: 'Detected debit alert from Kotak Bank not yet in ledger.',
                },
              ],
              pendingTransaction: {
                kind: 'EXPENSE',
                amount: 640,
                description: 'FreshMart order',
                paid_from: 'Kotak Bank',
                category: 'Food & Dining',
                date: '2026-12-12',
              },
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: 'Staged Kotak Bank creation proposal and ₹640 FreshMart waiting draft.',
        model: 'gpt-4o-mini',
        toolCalls: [],
      });

    try {
      const result = await processNotificationsWithAgenticAi([
        {
          id: 'notif-kotak-1',
          appName: 'Kotak Bank',
          title: 'Kotak Debit Alert',
          text: 'Debited ₹640 from Kotak Bank A/c at FreshMart',
          timestamp: '2026-12-12T12:15:00.000Z',
        },
      ]);

      expect(result.accountProposalCount).toBe(1);
      const proposals = await DraftAccountProposalStore.getProposals();
      expect(proposals).toHaveLength(1);
      expect(proposals[0].accounts[0].name).toBe('Kotak Bank');
      expect(proposals[0].pendingTransaction?.amount).toBe(640);
      expect(proposals[0].notificationText).toContain('Kotak Bank');

      // Approve proposal: creates Kotak Bank + stages the ₹640 DRAFT transaction automatically
      const existingFoodAcc = existingFood.data as { id: number; name: string; type: string };
      const existingBankAcc = existingBank.data as { id: number; name: string; type: string };
      const approved = await approveDraftAccountProposal({
        proposal: proposals[0],
        existingAccounts: [existingFoodAcc, existingBankAcc],
        createAccount: async (payload) =>
          ((await handleRequest('post', '/accounts', payload)).data as {
            id: number;
            name: string;
            type: string;
          }),
        createDraftTransaction: async (txPayload) =>
          ((await handleRequest('post', '/transactions', txPayload as unknown as Record<string, unknown>))
            .data as { id?: number }),
      });

      expect(approved.createdAccounts.map((a) => a.name)).toEqual(['Kotak Bank']);
      expect(typeof approved.draftedTransactionId).toBe('number');
      expect(await DraftAccountProposalStore.getProposals()).toHaveLength(0);

      // Verify drafted tx appears in list_drafts
      const draftsOut = await executeLocalTool('list_drafts', { limit: 10 }, 'DRAFT');
      expect(draftsOut.isError).toBe(false);
      const draftItems = (draftsOut.result as { data: Array<{ id: number; description: string }> }).data;
      expect(draftItems.some((d) => d.id === approved.draftedTransactionId && d.description === 'FreshMart order')).toBe(true);

      // Staging another proposal and resolving with an existing account skips account creation
      const extraProposals = await DraftAccountProposalStore.addProposals([
        {
          accounts: [{ name: 'Alt Wallet', type: 'ASSET', subType: 'Cash' }],
          pendingTransaction: {
            kind: 'EXPENSE',
            amount: 120,
            description: 'Coffee Shop',
            paidFrom: 'Alt Wallet',
            category: 'Food & Dining',
          },
        },
      ]);
      const linked = await resolveDraftProposalWithExistingAccount({
        proposal: extraProposals[0],
        selectedAccount: existingBankAcc,
        existingAccounts: [existingFoodAcc, existingBankAcc],
        createDraftTransaction: async (txPayload) =>
          ((await handleRequest('post', '/transactions', txPayload as unknown as Record<string, unknown>))
            .data as { id?: number }),
      });
      expect(typeof linked.draftedTransactionId).toBe('number');
      expect(await DraftAccountProposalStore.getProposals()).toHaveLength(0);
    } finally {
      providerSpy.mockRestore();
      await DraftAccountProposalStore.clearAll();
    }
  });
});
