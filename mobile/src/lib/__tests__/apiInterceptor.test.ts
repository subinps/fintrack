import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

const mockStore = new Map<string, string>();

jest.mock('../secureStore', () => ({
    getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
        mockStore.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
        mockStore.delete(key);
    }),
}));

import api, {
    decodeJwtExp,
    refreshHttp,
    refreshIfExpiringSoon,
    setSessionExpiredHandler,
    setTokens,
} from '../api';

function makeJwt(expSeconds: number): string {
    const encode = (obj: unknown) =>
        Buffer.from(JSON.stringify(obj)).toString('base64url');
    return `${encode({ alg: 'HS256' })}.${encode({ exp: expSeconds })}.signature`;
}

function axiosErrorWithStatus(config: InternalAxiosRequestConfig, status: number): AxiosError {
    const response = {
        data: { error: `status ${status}` },
        status,
        statusText: 'Error',
        headers: {},
        config,
    } as AxiosResponse;
    return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, null, response);
}

let refreshCalls = 0;
let refreshBehaviour: 'ok' | '500' | '401' | 'network' | 'reuse' = 'ok';
let sessionExpiredCalls = 0;
let apiAlwaysRevoked = false;
const refreshBodies: string[] = [];

function installAdapters() {
    api.defaults.adapter = async (config) => {
        const auth = (config.headers as Record<string, string> | undefined)?.Authorization;
        if (apiAlwaysRevoked) {
            const err = axiosErrorWithStatus(config, 401);
            (err.response!.data as { code?: string }).code = 'TOKEN_REVOKED';
            throw err;
        }
        if (auth === 'Bearer new-token') {
            return { data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config };
        }
        throw axiosErrorWithStatus(config, 401);
    };
    refreshHttp.defaults.adapter = async (config) => {
        refreshCalls += 1;
        refreshBodies.push(typeof config.data === 'string' ? config.data : JSON.stringify(config.data ?? {}));
        if (refreshBehaviour === 'ok') {
            // M1 rotation: each refresh returns a new refresh token.
            return {
                data: { accessToken: 'new-token', refreshToken: `refresh-${refreshCalls + 1}`, expiresIn: 900 },
                status: 200,
                statusText: 'OK',
                headers: {},
                config,
            };
        }
        if (refreshBehaviour === 'network') {
            throw new AxiosError('Network Error', 'ERR_NETWORK', config, null, undefined);
        }
        if (refreshBehaviour === 'reuse') {
            const err = axiosErrorWithStatus(config, 401);
            (err.response!.data as { code?: string }).code = 'REFRESH_TOKEN_REUSE';
            throw err;
        }
        throw axiosErrorWithStatus(config, refreshBehaviour === '401' ? 401 : 500);
    };
}

describe('M50: api interceptor refresh behaviour', () => {
    beforeEach(async () => {
        mockStore.clear();
        // setTokens re-arms the one-shot session-expired handler between tests.
        await setTokens('old-token', 'refresh-1');
        mockStore.set('app_mode', 'server');
        refreshCalls = 0;
        refreshBehaviour = 'ok';
        sessionExpiredCalls = 0;
        apiAlwaysRevoked = false;
        refreshBodies.length = 0;
        setSessionExpiredHandler(() => {
            sessionExpiredCalls += 1;
        });
        installAdapters();
    });

    afterAll(() => {
        setSessionExpiredHandler(null);
    });

    it('two concurrent 401s trigger exactly one refresh and both replay once', async () => {
        const [a, b] = await Promise.all([api.get('/transactions'), api.get('/accounts')]);
        expect(a.data).toEqual({ ok: true });
        expect(b.data).toEqual({ ok: true });
        expect(refreshCalls).toBe(1);
        expect(mockStore.get('accessToken')).toBe('new-token');
        expect(mockStore.get('refreshToken')).toBe('refresh-2');
        expect(sessionExpiredCalls).toBe(0);
    });

    it('M1: persists the rotated refresh token and presents it on the next refresh', async () => {
        await api.get('/transactions');
        expect(mockStore.get('refreshToken')).toBe('refresh-2');
        // Expire again: the next refresh must present refresh-2, never the
        // single-use refresh-1 (presenting it past grace revokes the family).
        mockStore.set('accessToken', 'old-token');
        await api.get('/transactions');
        expect(refreshCalls).toBe(2);
        expect(refreshBodies[0]).toContain('refresh-1');
        expect(refreshBodies[1]).toContain('refresh-2');
        expect(mockStore.get('refreshToken')).toBe('refresh-3');
    });

    it('M1: REFRESH_TOKEN_REUSE on refresh ends the session and clears tokens', async () => {
        refreshBehaviour = 'reuse';
        await expect(api.get('/transactions')).rejects.toMatchObject({ response: { status: 401 } });
        expect(sessionExpiredCalls).toBe(1);
        expect(mockStore.get('accessToken')).toBeUndefined();
        expect(mockStore.get('refreshToken')).toBeUndefined();
    });

    it('M2: TOKEN_REVOKED refreshes once, then ends the session when the replay is revoked again', async () => {
        apiAlwaysRevoked = true;
        await expect(api.get('/transactions')).rejects.toMatchObject({
            response: { status: 401, data: { code: 'TOKEN_REVOKED' } },
        });
        expect(refreshCalls).toBe(1);
        expect(sessionExpiredCalls).toBe(1);
        expect(mockStore.get('accessToken')).toBeUndefined();
    });

    it('refresh 500 preserves the original error and keeps tokens', async () => {
        refreshBehaviour = '500';
        await expect(api.get('/transactions')).rejects.toMatchObject({
            response: { status: 401 },
        });
        expect(mockStore.get('accessToken')).toBe('old-token');
        expect(mockStore.get('refreshToken')).toBe('refresh-1');
        expect(sessionExpiredCalls).toBe(0);
    });

    it('refresh network failure preserves the original error and keeps tokens', async () => {
        refreshBehaviour = 'network';
        await expect(api.get('/transactions')).rejects.toMatchObject({
            response: { status: 401 },
        });
        expect(mockStore.get('refreshToken')).toBe('refresh-1');
        expect(sessionExpiredCalls).toBe(0);
    });

    it('refresh 401 ends the session exactly once and clears tokens', async () => {
        refreshBehaviour = '401';
        await expect(api.get('/transactions')).rejects.toMatchObject({
            response: { status: 401 },
        });
        expect(sessionExpiredCalls).toBe(1);
        expect(mockStore.get('accessToken')).toBeUndefined();
        expect(mockStore.get('refreshToken')).toBeUndefined();
    });
});

describe('M50: foreground refresh check', () => {
    beforeEach(() => {
        mockStore.clear();
        mockStore.set('refreshToken', 'refresh-1');
        mockStore.set('app_mode', 'server');
        refreshCalls = 0;
        refreshBehaviour = 'ok';
        sessionExpiredCalls = 0;
        apiAlwaysRevoked = false;
        refreshBodies.length = 0;
        setSessionExpiredHandler(() => {
            sessionExpiredCalls += 1;
        });
        installAdapters();
    });

    it('decodes exp from a JWT payload', () => {
        expect(decodeJwtExp(makeJwt(1_900_000_000))).toBe(1_900_000_000);
        expect(decodeJwtExp('not-a-jwt')).toBeNull();
        expect(decodeJwtExp(null)).toBeNull();
    });

    it('refreshes when fewer than 60s remain', async () => {
        mockStore.set('accessToken', makeJwt(Math.floor(Date.now() / 1000) + 30));
        const result = await refreshIfExpiringSoon();
        expect(result).toBe('new-token');
        expect(refreshCalls).toBe(1);
    });

    it('does not refresh a token with plenty of life left', async () => {
        const token = makeJwt(Math.floor(Date.now() / 1000) + 3600);
        mockStore.set('accessToken', token);
        const result = await refreshIfExpiringSoon();
        expect(result).toBe(token);
        expect(refreshCalls).toBe(0);
    });

    it('swallows offline refresh failures without signing out', async () => {
        mockStore.set('accessToken', makeJwt(Math.floor(Date.now() / 1000) - 10));
        refreshBehaviour = 'network';
        const result = await refreshIfExpiringSoon();
        expect(result).toBeNull();
        expect(mockStore.get('refreshToken')).toBe('refresh-1');
        expect(sessionExpiredCalls).toBe(0);
    });
});
