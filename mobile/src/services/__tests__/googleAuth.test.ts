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
import api, { setApiBaseUrl } from '../../lib/api';
import { signInWithGoogleBrowser } from '../googleAuth';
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
        user: { id: 'u-1', name: 'Subin', email: 'subin@example.com' },
      },
    });

    const session = await signInWithGoogleBrowser();
    expect(session.user.email).toBe('subin@example.com');
    expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith(
      'https://finance.example.com/api/auth/google/start?redirect=fyndmoney%3A%2F%2Fauth%2Fgoogle',
      'fyndmoney://auth/google',
    );

    getSpy.mockRestore();
    postSpy.mockRestore();
    await setApiBaseUrl(null);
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
