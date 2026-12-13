import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import api, { getApiBaseUrl } from '../lib/api';

WebBrowser.maybeCompleteAuthSession();

export interface GoogleSessionResult {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    name: string;
    email: string;
  };
}

export class GoogleAuthCancelledError extends Error {
  constructor() {
    super('Google sign-in was cancelled.');
    this.name = 'GoogleAuthCancelledError';
  }
}

function queryParam(url: string, key: string): string | null {
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return null;
  const search = url.slice(queryStart + 1).split('#')[0] ?? '';
  const params = new URLSearchParams(search);
  return params.get(key);
}

/**
 * Checks whether the configured fynd.money API server has Google OAuth credentials enabled.
 */
export async function checkGoogleAuthAvailable(): Promise<boolean> {
  try {
    const res = await api.get<{ enabled?: boolean }>('/auth/google/status', { timeout: 4000 });
    return Boolean(res.data?.enabled);
  } catch {
    return false;
  }
}

/**
 * Launches the system browser OAuth session against the configured fynd.money backend,
 * exchanges the short-lived callback token for access + refresh tokens, and returns the session.
 */
export async function signInWithGoogleBrowser(): Promise<GoogleSessionResult> {
  const statusRes = await api.get<{ enabled?: boolean }>('/auth/google/status', { timeout: 6000 });
  if (!statusRes.data?.enabled) {
    throw new Error(
      'Google sign-in is not configured on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server, or sign in with email / offline mode.',
    );
  }

  const rawBaseUrl = await getApiBaseUrl();
  const trimmedBase = rawBaseUrl.replace(/\/+$/, '');
  const baseUrl =
    trimmedBase.startsWith('/') && typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${trimmedBase}`
      : trimmedBase;
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    throw new Error('Set your server URL first in Server settings before signing in with Google.');
  }

  const redirectUri = Linking.createURL('auth/google');
  const startUrl = `${baseUrl}/auth/google/start?redirect=${encodeURIComponent(redirectUri)}`;
  const authResult = await WebBrowser.openAuthSessionAsync(startUrl, redirectUri);

  if (authResult.type !== 'success' || !authResult.url) {
    throw new GoogleAuthCancelledError();
  }

  const errCode = queryParam(authResult.url, 'error');
  if (errCode) {
    throw new Error(
      errCode === 'email_not_verified'
        ? 'Your Google account email is not verified.'
        : errCode === 'signup_disabled'
          ? 'New registrations are disabled on this server.'
          : `Google sign-in did not finish (${errCode}).`,
    );
  }

  const exchange = queryParam(authResult.url, 'exchange');
  if (!exchange) {
    throw new Error('Google sign-in did not return an authorization code.');
  }

  return exchangeGoogleCode(exchange);
}

export async function exchangeGoogleCode(exchange: string): Promise<GoogleSessionResult> {
  const res = await api.post<GoogleSessionResult>('/auth/google/exchange', { exchange });
  if (!res.data?.accessToken || !res.data?.refreshToken || !res.data?.user) {
    throw new Error('Invalid session payload returned after Google sign-in.');
  }
  return res.data;
}
