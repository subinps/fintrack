import { describeMobileToolActivity, executeLocalTool } from '../localAiTools';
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
  deleteCustomProvider,
  getActiveAiConfig,
  getAiMemories,
  getCustomProviders,
  getProviderCredentials,
  listProviderModels,
  pushAiSettingsToServer,
  saveProviderCredentials,
  setActiveAiEngine,
  setActiveCustomProviderId,
  setAiAgentPreferences,
  syncAiSettingsFromServer,
  upsertCustomProvider,
} from '../aiProviders';
import { runMobileAgentTurn } from '../aiAgent';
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

  it('stores and switches BYOK provider credentials and preferences independently', async () => {
    await saveProviderCredentials('openai', { apiKey: 'sk-openai-1', model: 'gpt-4.1-mini' });
    await saveProviderCredentials('openai_compatible', {
      apiKey: 'gsk-1',
      model: 'llama-3.3-70b-versatile',
      visionModel: 'google/gemini-2.5-flash',
      baseUrl: 'https://api.groq.com/openai/v1',
    });
    await setActiveAiEngine('openai_compatible');
    await setAiAgentPreferences({ writePolicy: 'AUTO', writeMode: 'DIRECT' });

    const cfg = await getActiveAiConfig();
    expect(cfg).toEqual({
      provider: 'openai_compatible',
      customProviderId: 'custom_default',
      providerLabel: 'Custom API',
      apiKey: 'gsk-1',
      hasServerKey: false,
      maskedApiKey: '',
      model: 'llama-3.3-70b-versatile',
      visionModel: 'google/gemini-2.5-flash',
      baseUrl: 'https://api.groq.com/openai/v1',
      writePolicy: 'AUTO',
      writeMode: 'DIRECT',
    });

    await upsertCustomProvider(
      {
        id: 'groq_fast',
        name: 'Groq Fast',
        apiKey: 'gsk-fast',
        model: 'llama-3.3-70b-versatile',
        visionModel: 'llama-3.2-90b-vision-preview',
        baseUrl: 'https://api.groq.com/openai/v1',
      },
      { makeActive: true, skipSync: true },
    );
    await upsertCustomProvider(
      {
        id: 'ollama_home',
        name: 'Home Ollama',
        apiKey: '',
        model: 'qwen2.5:7b',
        visionModel: 'llava:latest',
        baseUrl: 'http://localhost:11434/v1',
      },
      { skipSync: true },
    );
    expect((await getCustomProviders()).map((c) => c.name)).toEqual([
      'Custom API',
      'Groq Fast',
      'Home Ollama',
    ]);
    expect((await getActiveAiConfig()).providerLabel).toBe('Groq Fast');

    await setActiveCustomProviderId('ollama_home', { skipSync: true });
    const ollamaCfg = await getActiveAiConfig();
    expect(ollamaCfg.customProviderId).toBe('ollama_home');
    expect(ollamaCfg.providerLabel).toBe('Home Ollama');
    expect(ollamaCfg.baseUrl).toBe('http://localhost:11434/v1');

    const deleted = await deleteCustomProvider('ollama_home', { skipSync: true });
    expect(deleted.list.map((c) => c.id)).toEqual(['custom_default', 'groq_fast']);
    expect((await getActiveAiConfig()).customProviderId).toBe('custom_default');

    const oa = await getProviderCredentials('openai');
    expect(oa.apiKey).toBe('sk-openai-1');
    expect(oa.model).toBe('gpt-4.1-mini');
    expect(oa.visionModel).toBe('gpt-4.1-mini');

    await saveProviderCredentials('openrouter', {
      apiKey: 'sk-or-1',
      model: 'openrouter/free',
      visionModel: 'openrouter/free',
    });
    const orCreds = await getProviderCredentials('openrouter');
    expect(orCreds.apiKey).toBe('sk-or-1');
    expect(orCreds.model).toBe('openrouter/free');
    expect(orCreds.visionModel).toBe('openrouter/free');

    const orPreset = aiProviders.getCloudProviderPreset('openrouter');
    expect(orPreset.defaultModel).toBe('openrouter/free');
    expect(orPreset.defaultVisionModel).toBe('openrouter/free');

    const nvPreset = aiProviders.getCloudProviderPreset('nvidia');
    expect(nvPreset.id).toBe('nvidia');
    await saveProviderCredentials('nvidia', {
      apiKey: 'nvapi-test-1',
    });
    const nvCreds = await getProviderCredentials('nvidia');
    expect(nvCreds.apiKey).toBe('nvapi-test-1');
    expect(nvCreds.model).toBe(nvPreset.defaultModel);
    expect(nvCreds.visionModel).toBe(nvPreset.defaultVisionModel);
  });

  it('executes local SQLite ledger tools for offline fynd.money AI', async () => {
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

    // Rejects OTP alerts for safety even before keyword matching
    expect(
      shouldCaptureNotification({
        packageName: 'com.google.android.apps.nbu.paisa.user',
        title: 'Security Alert',
        text: 'Your OTP code is 849210',
        whitelistedPackages: ['com.google.android.apps.nbu.paisa.user'],
        keywords: ['debited', 'spent', 'paid'],
        keywordFilterEnabled: true,
      }),
    ).toEqual({ capture: false, reason: 'safety_ignored', matchedIgnoredKeyword: 'otp' });

    // Rejects selected app when keyword filter is enabled and no keyword matches
    expect(
      shouldCaptureNotification({
        packageName: 'com.google.android.apps.nbu.paisa.user',
        title: 'App Update',
        text: 'A new theme is available in settings',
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
    ).toEqual({ capture: true, matchedKeyword: 'debited' });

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
    expect(await loadNotificationFilterSettings()).toMatchObject({
      keywords: ['debited', 'upi'],
      keywordFilterEnabled: true,
    });
    await saveNotificationFilterSettings({ keywords: [], keywordFilterEnabled: false });
    expect(await loadNotificationFilterSettings()).toMatchObject({
      keywords: [],
      keywordFilterEnabled: false,
    });
  });

  it('syncs AI keys, provider, preferences, and memories from server', async () => {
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
      await setActiveAiEngine('gemini', { skipSync: true });
      const pulled = await syncAiSettingsFromServer();
      expect(pulled).toEqual({ synced: true });

      const activeCfg = await getActiveAiConfig();
      expect(activeCfg.provider).toBe('openai');
      expect(activeCfg.apiKey).toBe('sk-synced-key');
      expect(activeCfg.writePolicy).toBe('AUTO');
      expect(activeCfg.writeMode).toBe('DRAFT');
      expect(await getProviderCredentials('gemini')).toEqual({
        apiKey: 'gm-synced-key',
        model: 'gemini-3.8-flash',
        visionModel: 'gemini-3.8-flash',
        baseUrl: '',
      });
      expect(await getAiMemories()).toEqual(['Use HDFC Savings for UPI']);
      expect(putSpy).not.toHaveBeenCalled();
    } finally {
      getSpy.mockRestore();
      putSpy.mockRestore();
    }
  });

  it('tracks redacted server-synced keys via hasServerKey and sends __KEEP__ instead of wiping them', async () => {
    mockStoreMap.set('accessToken', 'jwt-token-redacted');
    mockStoreMap.delete('app_mode');
    const getSpy = jest.spyOn(api, 'get').mockResolvedValueOnce({
      data: {
        data: {
          provider: 'gemini',
          writePolicy: 'AUTO',
          writeMode: 'DRAFT',
          memories: [],
          entries: {
            gemini: {
              apiKey: '',
              hasApiKey: true,
              maskedApiKey: 'AIza••••9x2k',
              model: 'gemini-3.8-flash',
              baseUrl: '',
            },
          },
          updatedAt: '2026-12-25T10:00:00.000Z',
        },
      },
    } as never);
    const putSpy = jest.spyOn(api, 'put').mockResolvedValue({ data: { data: {} } } as never);

    try {
      const pulled = await syncAiSettingsFromServer();
      expect(pulled).toEqual({ synced: true });

      const activeCfg = await getActiveAiConfig();
      expect(activeCfg.provider).toBe('gemini');
      expect(activeCfg.apiKey).toBe('');
      expect(activeCfg.hasServerKey).toBe(true);
      expect(activeCfg.maskedApiKey).toBe('AIza••••9x2k');

      // Updating model or pushing settings must send __KEEP__ so the server key is preserved
      await saveProviderCredentials('gemini', { model: 'gemini-flash-latest' }, { skipSync: true });
      await pushAiSettingsToServer();
      expect(putSpy).toHaveBeenCalledWith(
        '/ai/settings',
        expect.objectContaining({
          provider: 'gemini',
          entries: expect.objectContaining({
            gemini: expect.objectContaining({
              apiKey: '__KEEP__',
              model: 'gemini-flash-latest',
            }),
          }),
        }),
      );
    } finally {
      getSpy.mockRestore();
      putSpy.mockRestore();
    }
  });

  it('pushes existing local AI settings when server has none yet and skips sync in offline local ledger mode', async () => {
    mockStoreMap.set('accessToken', 'jwt-token-2');
    await saveProviderCredentials('gemini', { apiKey: 'gm-local-only', model: 'gemini-3.8-flash' }, { skipSync: true });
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
            gemini: {
              apiKey: 'gm-local-only',
              model: 'gemini-3.8-flash',
              visionModel: 'gemini-3.8-flash',
              baseUrl: '',
            },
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

  it('fetches live models from OpenRouter & Gemini APIs and tags vision/free capability', async () => {
    const originalFetch = global.fetch;
    const mockFetch = jest.fn();
    global.fetch = mockFetch as any;

    try {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            {
              id: 'qwen/qwen2.5-vl-72b-instruct:free',
              name: 'Qwen 2.5 VL Free',
              architecture: { input_modalities: ['text', 'image'] },
              supported_parameters: ['tools'],
              pricing: { prompt: '0' },
            },
            {
              id: 'deepseek/deepseek-chat',
              name: 'DeepSeek Chat',
              architecture: { input_modalities: ['text'] },
              supported_parameters: ['tools'],
              pricing: { prompt: '0.00014' },
            },
          ],
        }),
      });

      const orRes = await listProviderModels({
        provider: 'openai_compatible',
        apiKey: 'or-key',
        baseUrl: 'https://openrouter.ai/api/v1',
      });
      expect(orRes.source).toBe('live');
      const qwen = orRes.models.find((m) => m.id === 'qwen/qwen2.5-vl-72b-instruct:free');
      const ds = orRes.models.find((m) => m.id === 'deepseek/deepseek-chat');
      expect(qwen?.supportsImage).toBe(true);
      expect(qwen?.isFree).toBe(true);
      expect(qwen?.supportsTools).toBe(true);
      expect(ds?.supportsImage).toBe(false);

      mockFetch.mockRejectedValueOnce(new Error('Network offline'));
      const fallbackRes = await listProviderModels({
        provider: 'gemini',
        apiKey: 'gem-key',
      });
      expect(fallbackRes.source).toBe('preset');
      expect(fallbackRes.models.some((m) => m.id === 'gemini-3.8-flash')).toBe(true);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('routes text-only turns to model and image-attached turns to visionModel', async () => {
    await saveProviderCredentials('openai_compatible', {
      apiKey: 'or-key',
      model: 'deepseek-chat',
      visionModel: 'google/gemini-2.5-flash',
      baseUrl: 'https://openrouter.ai/api/v1',
    });
    await setActiveAiEngine('openai_compatible');
    mockStoreMap.set('app_mode', 'local');

    const spy = jest
      .spyOn(aiProviders, 'callCloudProviderDirect')
      .mockResolvedValueOnce({ text: 'Text ok', toolCalls: [], model: 'deepseek-chat' })
      .mockResolvedValueOnce({ text: 'Receipt ok', toolCalls: [], model: 'google/gemini-2.5-flash' });

    try {
      await runMobileAgentTurn([{ role: 'user', content: 'What is my net worth?' }]);
      expect(spy.mock.calls[0][0].model).toBe('deepseek-chat');

      await runMobileAgentTurn([
        {
          role: 'user',
          content: 'Read receipt',
          images: [{ uri: 'file:///r.jpg', mimeType: 'image/jpeg', base64: 'YWJj' }],
        },
      ]);
      expect(spy.mock.calls[1][0].model).toBe('google/gemini-2.5-flash');
    } finally {
      spy.mockRestore();
    }
  });

  it('uses server MCP tools and aliases list_transactions -> search_transactions in online multimodal turns', async () => {
    await saveProviderCredentials('openai', {
      apiKey: 'sk-online',
      model: 'gpt-4o-mini',
      visionModel: 'gpt-4o-mini',
    });
    await setActiveAiEngine('openai');
    mockStoreMap.delete('app_mode');

    const getSpy = jest.spyOn(api, 'get').mockResolvedValueOnce({
      data: {
        data: [
          {
            name: 'list_accounts',
            description: 'List accounts',
            access: 'read',
            inputSchema: { type: 'object', properties: {} },
          },
          {
            name: 'search_transactions',
            description: 'Search transactions',
            access: 'read',
            inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
          },
        ],
      },
    } as never);

    const postSpy = jest
      .spyOn(api, 'post')
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockResolvedValueOnce({
        data: {
          data: {
            id: 'exec-1',
            tool: 'search_transactions',
            access: 'read',
            arguments: { query: 'coffee' },
            result: { count: 0, transactions: [] },
            isError: false,
          },
        },
      } as never);

    const providerSpy = jest
      .spyOn(aiProviders, 'callCloudProviderDirect')
      .mockResolvedValueOnce({
        text: '',
        model: 'gpt-4o-mini',
        toolCalls: [{ id: 'tc1', name: 'list_transactions', arguments: { q: 'coffee', limit: 5 } }],
      })
      .mockResolvedValueOnce({
        text: 'No duplicate coffee entry found.',
        model: 'gpt-4o-mini',
        toolCalls: [],
      });

    try {
      const result = await runMobileAgentTurn([
        {
          role: 'user',
          content: 'Log this coffee receipt',
          images: [{ uri: 'file:///coffee.jpg', mimeType: 'image/jpeg', base64: 'YWJj' }],
        },
      ]);
      expect(postSpy).toHaveBeenNthCalledWith(
        1,
        '/ai/agent',
        expect.objectContaining({
          provider: 'openai',
          model: 'gpt-4o-mini',
          messages: [
            {
              role: 'user',
              content: 'Log this coffee receipt',
              images: [{ mimeType: 'image/jpeg', base64: 'YWJj' }],
            },
          ],
        }),
        expect.objectContaining({ timeout: 200_000 }),
      );
      expect(getSpy).toHaveBeenCalledWith('/ai/tools');
      expect(postSpy).toHaveBeenNthCalledWith(2, '/ai/tools/execute', {
        tool: 'search_transactions',
        arguments: { query: 'coffee', limit: 5 },
        writeMode: 'DRAFT',
      });
      expect(result.reply).toBe('No duplicate coffee entry found.');
    } finally {
      getSpy.mockRestore();
      postSpy.mockRestore();
      providerSpy.mockRestore();
    }
  });

  it('defaults AI agent preferences to DRAFT mode with AUTO approval policy', async () => {
    const prefs = await aiProviders.getAiAgentPreferences();
    expect(prefs).toEqual({
      writePolicy: 'AUTO',
      writeMode: 'DRAFT',
    });
  });
});
