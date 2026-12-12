import { parseLocalAgentStep } from '../localAiParser';
import { describeMobileToolActivity, executeLocalTool } from '../localAiTools';
import {
  applyMobileMemoryMutations,
  getActiveAiConfig,
  getAiMemories,
  getProviderCredentials,
  saveProviderCredentials,
  setActiveAiEngine,
  setAiAgentPreferences,
} from '../aiProviders';
import { handleRequest } from '../local/router';
import { useTestBackend } from '../local/store';
import { seedLocalData } from '../local/extra';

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
});
