jest.mock('../../lib/secureStore', () => {
  const store: Record<string, string> = {};
  return {
    getItemAsync: jest.fn(async (key: string) => store[key] ?? null),
    setItemAsync: jest.fn(async (key: string, val: string) => {
      store[key] = val;
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      delete store[key];
    }),
  };
});

jest.mock('expo-web-browser', () => ({
  maybeCompleteAuthSession: jest.fn(),
  openAuthSessionAsync: jest.fn(async (startUrl: string) => ({
    type: 'success',
    url: `fyndmoney://auth/google?exchange=ex-tok-123&from=${encodeURIComponent(startUrl)}`,
  })),
}));

jest.mock('expo-linking', () => ({
  createURL: jest.fn((path: string) => `fyndmoney://${path}`),
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));

jest.mock('expo-file-system', () => ({
  cacheDirectory: 'file:///cache/',
  documentDirectory: 'file:///docs/',
  downloadAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));

import * as WebBrowser from 'expo-web-browser';
import api, { setApiBaseUrl, setSessionExpiredHandler } from '../../lib/api';
import { exchangeGoogleCode, GoogleAuthCancelledError, signInWithGoogleBrowser } from '../googleAuth';
import {
  filenameToDescription,
  formatFileBytes,
  inferMimeType,
  isImageAttachment,
  isPdfAttachment,
} from '../../lib/attachments';

describe('mobile googleAuth custom server URL & attachment helpers', () => {
  it('uses the saved custom server URL instead of localhost when starting Google Sign-In', async () => {
    await setApiBaseUrl('https://finance.example.com');

    const getSpy = jest.spyOn(api, 'get').mockResolvedValueOnce({ data: { enabled: true } });
    const postSpy = jest.spyOn(api, 'post').mockResolvedValueOnce({
      data: {
        accessToken: 'acc-1',
        refreshToken: 'ref-1',
        user: { id: 'u-1', name: 'Alex', email: 'alex@example.com' },
      },
    });

    const session = await signInWithGoogleBrowser();
    expect(session.user.email).toBe('alex@example.com');
    const [calledStartUrl, calledRedirectUri] = (WebBrowser.openAuthSessionAsync as jest.Mock).mock.calls[0];
    expect(calledRedirectUri).toBe('fyndmoney://auth/google');
    const parsedUrl = new URL(calledStartUrl);
    expect(`${parsedUrl.origin}${parsedUrl.pathname}`).toBe('https://finance.example.com/api/auth/google/start');
    expect(parsedUrl.searchParams.get('redirect')).toBe('fyndmoney://auth/google');
    expect(parsedUrl.searchParams.get('code_challenge_method')).toBe('S256');
    const challenge = parsedUrl.searchParams.get('code_challenge') ?? '';
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const [, exchangeBody] = postSpy.mock.calls[0] as [string, { exchange: string; code_verifier?: string }];
    expect(exchangeBody.code_verifier).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    const expectedChallenge = require('crypto')
      .createHash('sha256')
      .update(exchangeBody.code_verifier)
      .digest('base64url');
    expect(challenge).toBe(expectedChallenge);

    getSpy.mockRestore();
    postSpy.mockRestore();
    await setApiBaseUrl(null);
  });

  it('preserves PKCE verifier across deep-link fallback when openAuthSessionAsync dismisses and deduplicates concurrent exchange calls', async () => {
    await setApiBaseUrl('https://finance.example.com');
    const getSpy = jest.spyOn(api, 'get').mockResolvedValueOnce({ data: { enabled: true } });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValueOnce({ type: 'dismiss' });

    await expect(signInWithGoogleBrowser()).rejects.toBeInstanceOf(GoogleAuthCancelledError);
    const [calledStartUrl] = (WebBrowser.openAuthSessionAsync as jest.Mock).mock.calls.at(-1) as [string, string];
    const challenge = new URL(calledStartUrl).searchParams.get('code_challenge') ?? '';

    const postSpy = jest.spyOn(api, 'post').mockResolvedValueOnce({
      data: {
        accessToken: 'acc-deep',
        refreshToken: 'ref-deep',
        user: { id: 'u-deep', name: 'Deep', email: 'deep@example.com' },
      },
    });

    const [first, second] = await Promise.all([
      exchangeGoogleCode('ex-deep-123'),
      exchangeGoogleCode('ex-deep-123'),
    ]);

    expect(first).toBe(second);
    expect(first.user.email).toBe('deep@example.com');
    expect(postSpy).toHaveBeenCalledTimes(1);

    const [, exchangeBody] = postSpy.mock.calls[0] as [string, { exchange: string; code_verifier?: string }];
    expect(exchangeBody.code_verifier).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    const expectedChallenge = require('crypto')
      .createHash('sha256')
      .update(exchangeBody.code_verifier)
      .digest('base64url');
    expect(challenge).toBe(expectedChallenge);

    getSpy.mockRestore();
    postSpy.mockRestore();
    await setApiBaseUrl(null);
  });

  it('does not trigger sessionExpiredHandler when an /auth/google endpoint returns 401', async () => {
    const expiredSpy = jest.fn();
    setSessionExpiredHandler(expiredSpy);
    const responseHandlers = (api.interceptors.response as unknown as { handlers: Array<{ rejected?: (err: unknown) => Promise<unknown> }> }).handlers;
    const rejectedHandler = responseHandlers[0]?.rejected;
    expect(typeof rejectedHandler).toBe('function');

    await expect(
      rejectedHandler!({
        config: { url: '/auth/google/exchange', headers: {} },
        response: { status: 401, data: { error: 'Invalid or missing PKCE code verifier' } },
      }),
    ).rejects.toBeTruthy();

    expect(expiredSpy).not.toHaveBeenCalled();
    setSessionExpiredHandler(null);
  });

  it('detects image and PDF receipt formats and formats descriptions & byte sizes', () => {
    expect(isImageAttachment('image/jpeg', 'photo.jpg')).toBe(true);
    expect(isImageAttachment('application/octet-stream', 'receipt.HEIC')).toBe(true);
    expect(isPdfAttachment('application/pdf', 'invoice.pdf')).toBe(true);
    expect(isPdfAttachment('image/png', 'photo.png')).toBe(false);
    expect(inferMimeType('bill.pdf', 'application/octet-stream')).toBe('application/pdf');
    expect(filenameToDescription('coffee_receipt-2026.pdf')).toBe('coffee receipt 2026');
    expect(formatFileBytes(1536)).toBe('1.5 KB');
  });
});
