const mockSecureMap = new Map<string, string>();
jest.mock('../../lib/secureStore', () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecureMap.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, val: string) => {
    mockSecureMap.set(key, val);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureMap.delete(key);
  }),
}));

jest.mock('expo-crypto', () => ({
  getRandomValues: jest.fn((arr: Uint8Array) => {
    for (let i = 0; i < arr.length; i += 1) arr[i] = (i * 17 + 5) & 0xff;
    return arr;
  }),
  getRandomBytes: jest.fn((n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 17 + 5) & 0xff)),
}));

jest.mock('expo-web-browser', () => ({
  maybeCompleteAuthSession: jest.fn(),
  openAuthSessionAsync: jest.fn(),
}));

jest.mock('expo-linking', () => ({
  createURL: jest.fn((p: string) => `fyndmoney://${p}`),
}));

import { getSecureRandomBytes } from '../../lib/secureRandom';
import { generateGooglePkcePair } from '../googleAuth';
import api, { resolveRedirectedApiBaseUrl, setApiBaseUrl } from '../../lib/api';
import { mockApi } from '../mockApi';
import { load, mutate, replaceBackend, useTestBackend } from '../local/store';
import { startLocalSession } from '../local/session';

describe('mobile login, PKCE CSPRNG, and local mode fixes', () => {
  beforeEach(() => {
    mockSecureMap.clear();
    jest.clearAllMocks();
  });

  it('generates PKCE verifier/challenge and random bytes even when globalThis.crypto is missing (Hermes)', () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
    try {
      const bytes = getSecureRandomBytes(32);
      expect(bytes).toHaveLength(32);

      const pkce = generateGooglePkcePair();
      expect(pkce.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43,}$/);
      expect(pkce.codeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    } finally {
      if (desc) Object.defineProperty(globalThis, 'crypto', desc);
    }
  });

  it('resolves redirected API base URL safely and rejects protocol downgrades or bad paths', () => {
    expect(
      resolveRedirectedApiBaseUrl(
        'https://fynd.money/api',
        '/auth/login',
        'https://www.fynd.money/api/auth/login',
      ),
    ).toBe('https://www.fynd.money/api');

    expect(
      resolveRedirectedApiBaseUrl(
        'https://fynd.money/api',
        '/auth/login',
        'http://www.fynd.money/api/auth/login',
      ),
    ).toBeNull();

    expect(
      resolveRedirectedApiBaseUrl(
        'https://fynd.money/api',
        '/auth/login',
        'https://www.fynd.money/some-unrelated-page',
      ),
    ).toBeNull();
  });

  it('forwards config.params in mockApi and supports push-status, attachments, and drafts in local mode', async () => {
    useTestBackend();
    await startLocalSession('Alex');

    const accRes = await mockApi.handleRequest({
      method: 'get',
      url: '/accounts',
      headers: {} as never,
    });
    expect(accRes.status).toBe(200);
    const accounts = accRes.data as { id: number; name: string; type: string }[];
    const cash = accounts.find((a) => a.type === 'ASSET')!;
    const food = accounts.find((a) => a.type === 'EXPENSE')!;

    await mockApi.handleRequest({
      method: 'post',
      url: '/transactions',
      data: {
        description: 'Draft chai',
        date: '2026-12-14',
        status: 'DRAFT',
        splits: [
          { accountId: food.id, amount: '5000' },
          { accountId: cash.id, amount: '-5000' },
        ],
      },
      headers: {} as never,
    });

    // Ensure status=DRAFT query param in axios `params` is NOT dropped!
    const draftsRes = await mockApi.handleRequest({
      method: 'get',
      url: '/transactions',
      params: { status: 'DRAFT', limit: 20 },
      headers: {} as never,
    });
    const drafts = (draftsRes.data as { data: { description: string; status: string }[] }).data;
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toEqual(expect.objectContaining({ description: 'Draft chai', status: 'DRAFT' }));

    const completedRes = await mockApi.handleRequest({
      method: 'get',
      url: '/transactions',
      params: { status: 'COMPLETED', limit: 20 },
      headers: {} as never,
    });
    expect((completedRes.data as { data: unknown[] }).data).toHaveLength(0);

    const pushStatus = await mockApi.handleRequest({
      method: 'get',
      url: '/notifications/push-status',
      headers: {} as never,
    });
    expect(pushStatus.status).toBe(200);

    const attachments = await mockApi.handleRequest({
      method: 'get',
      url: '/attachments',
      params: { limit: 24 },
      headers: {} as never,
    });
    expect(attachments.data).toEqual([]);
  });

  it('recovers from transient load failures and propagates write failures instead of losing data', async () => {
    let failRead = true;
    let persistedPayload: string | null = null;
    replaceBackend({
      async getItem() {
        if (failRead) throw new Error('Transient sqlite open error');
        return persistedPayload;
      },
      async setItem(_key, value) {
        persistedPayload = value;
      },
    });

    await expect(load()).rejects.toThrow('Transient sqlite open error');
    failRead = false;
    const loaded = await load();
    expect(loaded.accounts).toEqual([]);

    await mutate((db) => {
      db.meta.userName = 'Saved User';
    });
    expect(persistedPayload).toContain('Saved User');

    // Simulate reload from persisted storage
    replaceBackend({
      async getItem() {
        return persistedPayload;
      },
      async setItem() {
        throw new Error('Disk full');
      },
    });
    const reloaded = await load();
    expect(reloaded.meta.userName).toBe('Saved User');

    await expect(
      mutate((db) => {
        db.meta.userName = 'ShouldFail';
      }),
    ).rejects.toThrow('Disk full');

    await setApiBaseUrl(null);
    expect(api.defaults.baseURL).toBeTruthy();
  });

  it('retries POST on canonical redirected host after 302 POST->GET 404 and promotes baseURL', async () => {
    const origAdapter = api.defaults.adapter;
    const origBase = api.defaults.baseURL;
    const calls: Array<{ baseURL?: string; method?: string; url?: string }> = [];

    try {
      await setApiBaseUrl('https://fynd.money/api');
      api.defaults.adapter = jest.fn(async (config) => {
        calls.push({ baseURL: config.baseURL, method: config.method, url: config.url });
        if (config.baseURL === 'https://fynd.money/api') {
          const err = new Error('Request failed with status code 404') as Error & {
            isAxiosError: boolean;
            config: typeof config;
            response: {
              status: number;
              statusText: string;
              data: unknown;
              headers: Record<string, string>;
              config: typeof config;
              request: { responseURL: string };
            };
          };
          err.isAxiosError = true;
          err.config = config;
          err.response = {
            status: 404,
            statusText: 'Not Found',
            data: { error: 'Not found', code: 'NOT_FOUND' },
            headers: {},
            config,
            request: { responseURL: 'https://www.fynd.money/api/auth/login' },
          };
          throw err;
        }
        return {
          status: 200,
          statusText: 'OK',
          data: { token: 'jwt-ok' },
          headers: {},
          config,
        };
      });

      const res = await api.post('/auth/login', { email: 'a@b.com', password: 'secret' });
      expect(res.data).toEqual({ token: 'jwt-ok' });
      expect(calls).toHaveLength(2);
      expect(calls[0].baseURL).toBe('https://fynd.money/api');
      expect(calls[1].baseURL).toBe('https://www.fynd.money/api');
      expect(api.defaults.baseURL).toBe('https://www.fynd.money/api');
    } finally {
      api.defaults.adapter = origAdapter;
      api.defaults.baseURL = origBase;
      await setApiBaseUrl(null);
    }
  });
});
