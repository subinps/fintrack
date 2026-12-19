const mockStore = new Map<string, string>();

jest.mock('../../lib/secureStore', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockStore.delete(key);
  }),
}));

import { AxiosError } from 'axios';
import api, { refreshHttp, setSessionExpiredHandler } from '../../lib/api';

describe('mobile api session preservation on transient refresh failure', () => {
  beforeEach(() => {
    mockStore.clear();
    mockStore.set('accessToken', 'expired-access');
    mockStore.set('refreshToken', 'valid-refresh');
    mockStore.set('app_mode', 'server');
    jest.restoreAllMocks();
  });

  afterEach(() => {
    setSessionExpiredHandler(null);
  });

  it('does not wipe tokens or log user out when /auth/refresh fails with a background network error', async () => {
    const expiredSpy = jest.fn();
    setSessionExpiredHandler(expiredSpy);

    const adapterSpy = jest.fn(async (config) => {
      throw {
        isAxiosError: true,
        config,
        response: { status: 401, data: { error: 'Expired' }, request: {} },
      } as unknown as AxiosError;
    });
    api.defaults.adapter = adapterSpy as never;

    const postSpy = jest.spyOn(refreshHttp, 'post').mockRejectedValueOnce(new Error('Network Error'));

    // M50: a network-failed refresh preserves the ORIGINAL 401 error (the
    // refresh error no longer masks it), while tokens/session stay intact.
    await expect(api.get('/ai/settings')).rejects.toMatchObject({ response: { status: 401 } });
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(expiredSpy).not.toHaveBeenCalled();
    expect(mockStore.get('refreshToken')).toBe('valid-refresh');
    expect(mockStore.get('accessToken')).toBe('expired-access');
  });

  it('ends session cleanly when /auth/refresh returns 401', async () => {
    const expiredSpy = jest.fn();
    setSessionExpiredHandler(expiredSpy);

    const adapterSpy = jest.fn(async (config) => {
      throw {
        isAxiosError: true,
        config,
        response: { status: 401, data: { error: 'Expired' }, request: {} },
      } as unknown as AxiosError;
    });
    api.defaults.adapter = adapterSpy as never;

    jest.spyOn(refreshHttp, 'post').mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 401, data: { error: 'Session revoked' } },
    });

    await expect(api.get('/ai/settings')).rejects.toBeDefined();
    expect(expiredSpy).toHaveBeenCalledTimes(1);
    expect(mockStore.get('refreshToken')).toBeUndefined();
    expect(mockStore.get('accessToken')).toBeUndefined();
  });
});
