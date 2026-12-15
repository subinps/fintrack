import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearStoredAiState,
  defaultStoredAiConfig,
  loadAiThread,
  loadStoredAiConfig,
  loadStoredMemories,
  saveAiThread,
  saveStoredAiConfig,
  saveStoredMemories,
} from '../useAiAgent';

describe('web AI storage cleanup on signout', () => {
  const localMap = new Map<string, string>();
  const sessionMap = new Map<string, string>();
  const prevLocal = (globalThis as { localStorage?: unknown }).localStorage;
  const prevSession = (globalThis as { sessionStorage?: unknown }).sessionStorage;

  beforeEach(() => {
    localMap.clear();
    sessionMap.clear();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => localMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        localMap.set(k, String(v));
      },
      removeItem: (k: string) => {
        localMap.delete(k);
      },
      clear: () => {
        localMap.clear();
      },
    };
    (globalThis as { sessionStorage?: unknown }).sessionStorage = {
      getItem: (k: string) => sessionMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        sessionMap.set(k, String(v));
      },
      removeItem: (k: string) => {
        sessionMap.delete(k);
      },
      clear: () => {
        sessionMap.clear();
      },
    };
  });

  afterEach(() => {
    if (prevLocal === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = prevLocal;

    if (prevSession === undefined) delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
    else (globalThis as { sessionStorage?: unknown }).sessionStorage = prevSession;
  });

  it('keeps plaintext API keys, memories, and chat threads out of browser storage and clears state on signout', () => {
    const cfg = defaultStoredAiConfig();
    cfg.entries.openrouter.apiKey = 'sk-or-user-a';
    saveStoredAiConfig(cfg);
    saveStoredMemories(['Default paying account: HDFC Savings']);
    saveAiThread([{ id: 'u1', role: 'user', content: 'Coffee 120' }]);

    expect(loadStoredAiConfig().entries.openrouter.apiKey).toBe('');
    expect(loadStoredAiConfig().entries.openrouter.hasApiKey).toBe(true);
    expect(loadStoredMemories()).toHaveLength(1);
    expect(loadAiThread()).toHaveLength(1);

    clearStoredAiState();

    expect(loadStoredAiConfig().entries.openrouter.apiKey).toBe('');
    expect(loadStoredAiConfig().entries.openrouter.hasApiKey).toBe(false);
    expect(loadStoredMemories()).toEqual([]);
    expect(loadAiThread().map((m) => m.id)).toEqual(['welcome']);
  });

  it('defaults writePolicy to AUTO when writeMode is DRAFT', () => {
    const cfg = defaultStoredAiConfig();
    expect(cfg.writeMode).toBe('DRAFT');
    expect(cfg.writePolicy).toBe('AUTO');

    localMap.set('fynd_ai_agent_config', JSON.stringify({ writeMode: 'DRAFT' }));
    expect(loadStoredAiConfig().writePolicy).toBe('AUTO');

    localMap.set('fynd_ai_agent_config', JSON.stringify({ writeMode: 'DIRECT' }));
    expect(loadStoredAiConfig().writePolicy).toBe('CONFIRM');
  });
});
