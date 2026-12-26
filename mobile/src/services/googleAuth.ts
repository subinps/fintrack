import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import api, { getApiBaseUrl } from '../lib/api';
import * as SecureStore from '../lib/secureStore';
import { getSecureRandomBytes } from '../lib/secureRandom';
import { detectDeviceTimeZone } from '../lib/timezone';

WebBrowser.maybeCompleteAuthSession();

const PENDING_GOOGLE_PKCE_KEY = 'fynd_google_pkce_verifier';
const GOOGLE_PKCE_TTL_MS = 10 * 60 * 1000;

let inMemoryPendingPkce: { verifier: string; createdAt: number } | null = null;
const exchangeInFlight = new Map<string, Promise<GoogleSessionResult>>();
const exchangeCompleted = new Map<string, { result: GoogleSessionResult; expiresAt: number }>();

export function formatGoogleAuthError(code: string): string {
  switch (code) {
    case 'email_not_verified':
      return 'Your Google account email is not verified.';
    case 'signup_disabled':
      return 'New registrations are currently disabled on this server.';
    case 'account_suspended':
      return 'This account is suspended. Contact the server administrator if you believe this is a mistake.';
    case 'access_denied':
      return 'Google sign-in was cancelled.';
    case 'token_exchange_failed':
    case 'missing_access_token':
    case 'profile_fetch_failed':
      return 'Could not verify your Google account with Google. Please try again.';
    case 'server_error':
      return 'The server encountered an error during Google sign-in. Please try again.';
    default:
      return `Google sign-in did not finish (${code}).`;
  }
}

async function savePendingGooglePkceVerifier(verifier: string): Promise<void> {
  const record = { verifier, createdAt: Date.now() };
  inMemoryPendingPkce = record;
  try {
    await SecureStore.setItemAsync(PENDING_GOOGLE_PKCE_KEY, JSON.stringify(record));
  } catch {
    // In-memory verifier still handles active flows cleanly if SecureStore fails.
  }
}

async function readPendingGooglePkceVerifier(): Promise<string | undefined> {
  if (inMemoryPendingPkce && Date.now() - inMemoryPendingPkce.createdAt <= GOOGLE_PKCE_TTL_MS) {
    return inMemoryPendingPkce.verifier;
  }
  try {
    const raw = await SecureStore.getItemAsync(PENDING_GOOGLE_PKCE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { verifier?: string; createdAt?: number };
    if (
      typeof parsed?.verifier === 'string' &&
      parsed.verifier.length > 0 &&
      typeof parsed?.createdAt === 'number' &&
      Date.now() - parsed.createdAt <= GOOGLE_PKCE_TTL_MS
    ) {
      inMemoryPendingPkce = { verifier: parsed.verifier, createdAt: parsed.createdAt };
      return parsed.verifier;
    }
  } catch {
    // Ignore parse errors
  }
  return undefined;
}

async function clearPendingGooglePkceVerifier(): Promise<void> {
  inMemoryPendingPkce = null;
  try {
    await SecureStore.deleteItemAsync(PENDING_GOOGLE_PKCE_KEY);
  } catch {
    // Ignore delete failures
  }
}

export interface GoogleSessionResult {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    name: string;
    email: string;
    timezone?: string;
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

function base64UrlEncode(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let base64 = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    base64 += alphabet[(triple >> 18) & 0x3f]!;
    base64 += alphabet[(triple >> 12) & 0x3f]!;
    base64 += i + 1 < bytes.length ? alphabet[(triple >> 6) & 0x3f]! : '';
    base64 += i + 2 < bytes.length ? alphabet[triple & 0x3f]! : '';
  }
  return base64.replace(/\+/g, '-').replace(/\//g, '_');
}

function sha256AsciiBytes(input: string): Uint8Array {
  const k = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const msgBytes = new Uint8Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    msgBytes[i] = input.charCodeAt(i) & 0xff;
  }
  const bitLen = msgBytes.length * 8;
  const totalLen = Math.ceil((msgBytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(msgBytes);
  padded[msgBytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(totalLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + k[i]! + w[i]!) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((word, idx) => outView.setUint32(idx * 4, word, false));
  return out;
}

export function generateGooglePkcePair(): { codeVerifier: string; codeChallenge: string } {
  let randomBytes: Uint8Array;
  try {
    randomBytes = getSecureRandomBytes(32);
  } catch {
    throw new Error('Secure random number generator unavailable for PKCE Google sign-in.');
  }
  const codeVerifier = base64UrlEncode(randomBytes);
  const codeChallenge = base64UrlEncode(sha256AsciiBytes(codeVerifier));
  return { codeVerifier, codeChallenge };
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
  const { codeVerifier, codeChallenge } = generateGooglePkcePair();
  await savePendingGooglePkceVerifier(codeVerifier);
  const startUrl =
    `${baseUrl}/auth/google/start?redirect=${encodeURIComponent(redirectUri)}` +
    `&timezone=${encodeURIComponent(detectDeviceTimeZone())}` +
    `&code_challenge=${encodeURIComponent(codeChallenge)}` +
    '&code_challenge_method=S256';
  const authResult = await WebBrowser.openAuthSessionAsync(startUrl, redirectUri);

  if (authResult.type !== 'success' || !authResult.url) {
    throw new GoogleAuthCancelledError();
  }

  const errCode = queryParam(authResult.url, 'error');
  if (errCode) {
    await clearPendingGooglePkceVerifier();
    throw new Error(formatGoogleAuthError(errCode));
  }

  const exchange = queryParam(authResult.url, 'exchange');
  if (!exchange) {
    throw new Error('Google sign-in did not return an authorization code.');
  }

  return exchangeGoogleCode(exchange, codeVerifier);
}

export async function exchangeGoogleCode(
  exchange: string,
  codeVerifier?: string,
): Promise<GoogleSessionResult> {
  const cached = exchangeCompleted.get(exchange);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.result;
  }
  const existing = exchangeInFlight.get(exchange);
  if (existing) {
    return existing;
  }

  const run = (async () => {
    const resolvedVerifier = codeVerifier || (await readPendingGooglePkceVerifier());
    const res = await api.post<GoogleSessionResult>('/auth/google/exchange', {
      exchange,
      ...(resolvedVerifier ? { code_verifier: resolvedVerifier } : {}),
    });
    if (!res.data?.accessToken || !res.data?.refreshToken || !res.data?.user) {
      throw new Error('Invalid session payload returned after Google sign-in.');
    }
    await clearPendingGooglePkceVerifier();
    exchangeCompleted.set(exchange, { result: res.data, expiresAt: Date.now() + 30_000 });
    return res.data;
  })();

  exchangeInFlight.set(exchange, run);
  try {
    return await run;
  } catch (error) {
    exchangeInFlight.delete(exchange);
    throw error;
  }
}
