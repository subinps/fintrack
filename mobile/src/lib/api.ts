import axios, { InternalAxiosRequestConfig, AxiosError } from 'axios';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from './secureStore';
import { mockApi } from '../services/mockApi';

function normalizeApiBaseUrl(rawUrl: string): string {
    const clean = rawUrl.trim().replace(/\/+$/, '');
    if (clean === '/api' || clean.endsWith('/api')) return clean;
    return `${clean}/api`;
}

// Web runs behind Metro's same-origin /api proxy; native talks to the host directly.
// The port matches PORT in backend/.env (see backend/.env.example).
const DEFAULT_API_URL = Platform.OS === 'web' ? '/api' : 'http://localhost:3005/api';
export const API_URL = normalizeApiBaseUrl(process.env.EXPO_PUBLIC_API_URL || DEFAULT_API_URL);

const api = axios.create({
    baseURL: API_URL,
    timeout: 20_000,
});

// Token storage keys
const ACCESS_TOKEN_KEY = 'accessToken';
const REFRESH_TOKEN_KEY = 'refreshToken';
export const CUSTOM_API_URL_KEY = 'custom_api_url';
const RESOLVED_CANONICAL_URL_KEY = 'resolved_canonical_api_url';

/** The server URL in force right now (runtime override wins over the build-time env). */
export async function getApiBaseUrl(): Promise<string> {
    const [custom, storedCanonical] = await Promise.all([
        SecureStore.getItemAsync(CUSTOM_API_URL_KEY),
        canonicalBaseOverride ? Promise.resolve(canonicalBaseOverride) : SecureStore.getItemAsync(RESOLVED_CANONICAL_URL_KEY),
    ]);
    if (!canonicalBaseOverride && storedCanonical) {
        canonicalBaseOverride = storedCanonical;
    }
    const resolved = custom || canonicalBaseOverride || API_URL;
    api.defaults.baseURL = resolved;
    return resolved;
}

// Plain http is only tolerated for a server on the same phone or the local network.
const LOCAL_HOST = /^(localhost|127(\.\d{1,3}){3}|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|[a-z0-9-]+\.local)$/i;
const FULL_URL = /^(https?):\/\/([^/?#\s]+)(\/[^?#\s]*)?$/i;

/** Point the app at another server at runtime; pass null to fall back to the env URL. */
export async function setApiBaseUrl(url: string | null): Promise<void> {
    if (!url) {
        canonicalBaseOverride = null;
        await Promise.all([
            SecureStore.deleteItemAsync(CUSTOM_API_URL_KEY),
            SecureStore.deleteItemAsync(RESOLVED_CANONICAL_URL_KEY),
        ]);
        api.defaults.baseURL = API_URL;
        return;
    }
    const match = FULL_URL.exec(url.trim());
    if (!match) throw new Error('Enter a full URL starting with http:// or https://');
    const protocol = match[1].toLowerCase();
    const hostWithPort = match[2];
    const hostname = hostWithPort.replace(/:\d+$/, '').toLowerCase();
    if (protocol === 'http' && !LOCAL_HOST.test(hostname)) {
        throw new Error('Use https:// - plain http is only allowed for a local development server');
    }
    const base = `${protocol}://${hostWithPort}${(match[3] || '').replace(/\/+$/, '')}`;
    const resolved = normalizeApiBaseUrl(base);
    canonicalBaseOverride = null;
    await Promise.all([
        SecureStore.setItemAsync(CUSTOM_API_URL_KEY, resolved),
        SecureStore.deleteItemAsync(RESOLVED_CANONICAL_URL_KEY),
    ]);
    api.defaults.baseURL = resolved;
}

const SERVER_AUTH_PATH_RE =
    /^\/?(?:api\/)?auth\/(?:login|register|resend-verification|forgot-password|request-password-setup|google(?:\/|$))/i;

let canonicalBaseOverride: string | null = null;

/**
 * Detect when an HTTP client followed a cross-host redirect (e.g. apex fynd.money -> www.fynd.money).
 * Promoting the redirected origin prevents HTTP 302 from downgrading subsequent POSTs to GET 404.
 */
export function resolveRedirectedApiBaseUrl(
    requestBase: string | undefined,
    reqUrl: string | undefined,
    responseURL: string | undefined,
): string | null {
    if (!responseURL || !/^https?:\/\//i.test(responseURL)) return null;
    if (!requestBase || !/^https?:\/\//i.test(requestBase)) return null;
    try {
        const baseParsed = new URL(normalizeApiBaseUrl(requestBase));
        const respParsed = new URL(responseURL);
        if (baseParsed.protocol === 'https:' && respParsed.protocol !== 'https:') return null;
        if (respParsed.origin === baseParsed.origin) return null;

        // Security: only allow canonical apex <-> www redirects on the exact same host & port.
        // Never follow/promote redirects to arbitrary third-party origins with bearer/refresh tokens.
        const baseHost = baseParsed.hostname.toLowerCase();
        const respHost = respParsed.hostname.toLowerCase();
        const sameApexWww = respHost === `www.${baseHost}` || baseHost === `www.${respHost}`;
        if (!sameApexWww || respParsed.port !== baseParsed.port) return null;

        const cleanReqPath = `/${String(reqUrl ?? '').split('?')[0].replace(/^\/+/, '').replace(/^api\/?/i, '')}`;
        const expectedSuffix = cleanReqPath === '/' ? '' : cleanReqPath;
        if (expectedSuffix && !respParsed.pathname.endsWith(expectedSuffix)) return null;

        const basePrefix = expectedSuffix
            ? respParsed.pathname.slice(0, respParsed.pathname.length - expectedSuffix.length)
            : respParsed.pathname;
        return normalizeApiBaseUrl(`${respParsed.origin}${basePrefix}`);
    } catch {
        return null;
    }
}

async function promoteRedirectedBase(canonicalBase: string): Promise<void> {
    canonicalBaseOverride = canonicalBase;
    api.defaults.baseURL = canonicalBase;
    try {
        await SecureStore.setItemAsync(RESOLVED_CANONICAL_URL_KEY, canonicalBase);
    } catch {
        // Ignore SecureStore update errors; in-memory defaults remain updated.
    }
}

/**
 * Dedicated HTTP client for token refresh. Exported so tests can attach a
 * fake adapter without touching the main client's interceptors.
 */
export const refreshHttp = axios.create({ timeout: 15_000 });

/** Decode a JWT's `exp` (seconds since epoch) without verifying it — expiry checks only. */
export function decodeJwtExp(token: string | null | undefined): number | null {
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    try {
        const payload = JSON.parse(base64UrlDecode(parts[1])) as { exp?: unknown };
        return typeof payload.exp === 'number' ? payload.exp : null;
    } catch {
        return null;
    }
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Minimal base64url decoder (Hermes has no Buffer; atob availability varies). */
function base64UrlDecode(input: string): string {
    const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
    let output = '';
    let buffer = 0;
    let bits = 0;
    for (const char of base64) {
        if (char === '=') break;
        const value = BASE64_ALPHABET.indexOf(char);
        if (value < 0) throw new Error('Invalid base64');
        buffer = (buffer << 6) | value;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            output += String.fromCharCode((buffer >> bits) & 0xff);
        }
    }
    return output;
}

// Token management functions
export const getAccessToken = async () => SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
export const getRefreshToken = async () => SecureStore.getItemAsync(REFRESH_TOKEN_KEY);

/** Build a human-friendly device label for native app session tracking. */
export function getClientDeviceName(): string | null {
    if (Platform.OS === 'web') return null;

    const constants = (Platform.constants ?? {}) as Record<string, unknown>;
    const rawBrand = typeof constants.Brand === 'string' ? constants.Brand.trim() : '';
    const rawManufacturer = typeof constants.Manufacturer === 'string' ? constants.Manufacturer.trim() : '';
    const rawModel = typeof constants.Model === 'string' ? constants.Model.trim() : '';
    const expoName = typeof Constants?.deviceName === 'string' ? Constants.deviceName.trim() : '';

    const osLabel =
        Platform.OS === 'android'
            ? typeof constants.Release === 'string' && constants.Release.trim()
                ? `Android ${constants.Release.trim()}`
                : 'Android'
            : Platform.OS === 'ios'
                ? Platform.Version
                    ? `iOS ${String(Platform.Version).trim()}`
                    : 'iOS'
                : Platform.OS;

    let hardware = expoName || rawModel;
    if (!hardware && (rawManufacturer || rawBrand)) {
        hardware = rawManufacturer || rawBrand;
    } else if (
        hardware &&
        rawManufacturer &&
        !hardware.toLowerCase().startsWith(rawManufacturer.toLowerCase()) &&
        !/generic|sdk|emulator|simulator/i.test(rawManufacturer)
    ) {
        hardware = `${rawManufacturer} ${hardware}`;
    }

    const sanitizeHeaderAscii = (value: string): string =>
        value.replace(/[^\x20-\x7E]/g, '-').replace(/\s+/g, ' ').trim();

    if (hardware && !/sdk_gphone|generic|unknown/i.test(hardware)) {
        return sanitizeHeaderAscii(`${hardware} - ${osLabel} (fynd.money App)`).slice(0, 80);
    }
    return sanitizeHeaderAscii(`${osLabel} (fynd.money App)`).slice(0, 80);
}

export const setTokens = async (accessToken: string, refreshToken: string) => {
    // A fresh session re-arms the one-shot session-expired handler.
    sessionEndInFlight = null;
    await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken);
};

export const clearTokens = async () => {
    await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
};

// The provider registers its sign-out here so an expired session ends the same way
// a manual sign-out does (state cleared, user sent back to the login screen).
let sessionExpiredHandler: (() => void) | null = null;

export function setSessionExpiredHandler(handler: (() => void) | null): void {
    sessionExpiredHandler = handler;
}

let sessionEndInFlight: Promise<void> | null = null;

/** End the session exactly once per session, even when several requests fail together. */
function endSession(): Promise<void> {
    if (sessionEndInFlight) return sessionEndInFlight;
    sessionEndInFlight = (async () => {
        await clearTokens();
        try {
            sessionExpiredHandler?.();
        } catch {
            // Never let the sign-out handler hide the original 401.
        }
    })();
    return sessionEndInFlight;
}

// Request interceptor to add auth token and dynamic baseURL
api.interceptors.request.use(
    async (config) => {
        // Handle dynamic baseURL (resolve persisted canonical apex->www redirect on cold wakes too)
        const customApiUrl = await SecureStore.getItemAsync(CUSTOM_API_URL_KEY);
        if (!canonicalBaseOverride) {
            canonicalBaseOverride = await SecureStore.getItemAsync(RESOLVED_CANONICAL_URL_KEY);
        }
        const configuredBase = customApiUrl ? normalizeApiBaseUrl(customApiUrl) : null;
        if (canonicalBaseOverride && configuredBase) {
            try {
                const cfgParsed = new URL(configuredBase);
                const ovrParsed = new URL(canonicalBaseOverride);
                const cfgHost = cfgParsed.hostname.toLowerCase();
                const ovrHost = ovrParsed.hostname.toLowerCase();
                const sameApexWww = ovrHost === `www.${cfgHost}` || cfgHost === `www.${ovrHost}`;
                const protocolAllowed =
                    cfgParsed.protocol === ovrParsed.protocol ||
                    (cfgParsed.protocol === 'http:' && ovrParsed.protocol === 'https:');
                config.baseURL = sameApexWww && cfgParsed.port === ovrParsed.port && protocolAllowed
                    ? canonicalBaseOverride
                    : configuredBase;
            } catch {
                config.baseURL = configuredBase;
            }
        } else if (configuredBase) {
            config.baseURL = configuredBase;
        } else if (canonicalBaseOverride && (!config.baseURL || config.baseURL === API_URL)) {
            config.baseURL = canonicalBaseOverride;
        }

        const token = await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        }

        const deviceName = getClientDeviceName();
        if (deviceName) {
            config.headers['X-Device-Name'] = deviceName;
            config.headers['X-App-Platform'] = 'mobile';
        } else if (Platform.OS === 'web') {
            config.headers['X-App-Platform'] = 'web';
        }

        // --- MOCK API INTERCEPTION ---
        const mode = await SecureStore.getItemAsync('app_mode');
        const reqPath = String(config.url ?? '').split('?')[0];
        if (mode === 'local' && !SERVER_AUTH_PATH_RE.test(reqPath)) {
            config.adapter = async (config) => {
                const response = await mockApi.handleRequest(config);
                return {
                    data: response.data,
                    status: response.status,
                    statusText: response.status === 200 ? 'OK' : 'Error',
                    headers: {},
                    config: config,
                };
            };
        }

        return config;
    },
    (error) => {
        return Promise.reject(error);
    }
);

// Response interceptor for error handling, redirect canonicalization, and token refresh
api.interceptors.response.use(
    (response) => {
        const responseURL = (response.request as { responseURL?: string } | undefined)?.responseURL;
        const canonical = resolveRedirectedApiBaseUrl(response.config?.baseURL, response.config?.url, responseURL);
        if (canonical) {
            void promoteRedirectedBase(canonical);
        }
        return response;
    },
    async (error: AxiosError) => {
        const originalRequest = (error.config ?? {}) as InternalAxiosRequestConfig & {
            _retry?: boolean;
            _redirectRetried?: boolean;
        };

        // If an HTTP 301/302 apex->www redirect caused XHR/OkHttp to turn POST/PUT/PATCH/DELETE into GET (returning 404),
        // promote the canonical host and retry once with the original HTTP method intact.
        const method = (originalRequest.method ?? 'get').toLowerCase();
        if (error.response?.status === 404 && !originalRequest._redirectRetried && method !== 'get') {
            const responseURL = (error.response.request as { responseURL?: string } | undefined)?.responseURL;
            const canonical = resolveRedirectedApiBaseUrl(originalRequest.baseURL, originalRequest.url, responseURL);
            if (canonical) {
                originalRequest._redirectRetried = true;
                originalRequest.baseURL = canonical;
                await promoteRedirectedBase(canonical);
                return api(originalRequest);
            }
        }

        // access tokens carry a token-version claim; password change/reset,
        // suspension and logout revoke them immediately (401 TOKEN_REVOKED).
        // Treat it like any 401 — one refresh attempt — but if the replayed
        // request is revoked again, the session is over: end it instead of
        // looping or leaving a zombie signed-in UI.
        const errorCodeValue = (error.response?.data as { code?: string } | undefined)?.code;
        if (error.response?.status === 401 && errorCodeValue === 'TOKEN_REVOKED' && originalRequest._retry) {
            await endSession();
            return Promise.reject(error);
        }

        // If error is 401 and we haven't already retried
        if (error.response?.status === 401 && !originalRequest._retry) {
            // Never refresh or wipe an active session when an unauthenticated auth endpoint returns 401.
            if (originalRequest.url?.includes('/auth/refresh') ||
                originalRequest.url?.includes('/auth/login') ||
                originalRequest.url?.includes('/auth/register') ||
                originalRequest.url?.includes('/auth/google')) {
                return Promise.reject(error);
            }

            // Check if in local mode
            const mode = await SecureStore.getItemAsync('app_mode');
            if (mode === 'local') {
                return Promise.reject(error);
            }

            originalRequest._retry = true;
            try {
                // Single-flight: concurrent 401s share one refresh, then each
                // replays its own original request once.
                const accessToken = await refreshAccessToken();
                originalRequest.headers.Authorization = `Bearer ${accessToken}`;
                return api(originalRequest);
            } catch (refreshError) {
                const refreshStatus = (refreshError as AxiosError)?.response?.status;
                if (refreshStatus === 401 || refreshStatus === 403) {
                    // The server explicitly rejected the refresh token; the
                    // session has ended and that is the error worth surfacing.
                    return Promise.reject(refreshError);
                }
                // refresh failed for network/5xx reasons — preserve the
                // ORIGINAL error so the user sees "you're offline"-shaped
                // feedback instead of a confusing refresh failure, and keep
                // the stored tokens (refreshAccessToken only ends the session
                // on explicit 401/403).
                return Promise.reject(error);
            }
        }

        return Promise.reject(error);
    }
);

let refreshInFlight: Promise<string> | null = null;

/**
 * Refresh the access token, single-flight: concurrent callers share one
 * /auth/refresh round trip. Rotated refresh tokens are persisted. The
 * session ends only when the server explicitly rejects the refresh token
 * (401/403) or none is stored; network drops, timeouts and 5xx/429 reject
 * without touching stored tokens.
 */
export function refreshAccessToken(): Promise<string> {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
        const refreshToken = await getRefreshToken();
        if (!refreshToken) {
            await endSession();
            throw new Error('No refresh token stored');
        }
        try {
            let baseUrl = await getApiBaseUrl();
            const deviceName = getClientDeviceName();
            const refreshHeaders = deviceName
                ? { 'X-Device-Name': deviceName, 'X-App-Platform': 'mobile' }
                : undefined;

            let response;
            try {
                response = await refreshHttp.post(`${baseUrl}/auth/refresh`, { refreshToken }, { headers: refreshHeaders });
            } catch (postErr) {
                const postAxiosErr = postErr as AxiosError;
                const respUrl = (postAxiosErr.response?.request as { responseURL?: string } | undefined)?.responseURL;
                const canonical =
                    postAxiosErr.response?.status === 404
                        ? resolveRedirectedApiBaseUrl(baseUrl, '/auth/refresh', respUrl)
                        : null;
                if (!canonical) throw postErr;
                await promoteRedirectedBase(canonical);
                baseUrl = canonical;
                response = await refreshHttp.post(`${baseUrl}/auth/refresh`, { refreshToken }, { headers: refreshHeaders });
            }

            const { accessToken, refreshToken: rotatedRefreshToken } = response.data;
            await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
            // Bearer refresh rotates — every /auth/refresh response carries
            // a NEW refreshToken and the presented one is single-use (30s
            // grace for in-flight retries). Persist the rotated token before
            // any replay so the next refresh presents the current one; the
            // single-flight above keeps concurrent 401s from racing the
            // rotation. Older servers omit the field — keep the stored token.
            if (rotatedRefreshToken) {
                await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, rotatedRefreshToken);
            }
            return accessToken as string;
        } catch (refreshError) {
            const refreshStatus = (refreshError as AxiosError)?.response?.status;
            // 401/403 covers REFRESH_TOKEN_REUSE (rotated-out token replayed
            // past grace — the family is revoked server-side) and
            // TOKEN_REVOKED: the session is over either way.
            if (refreshStatus === 401 || refreshStatus === 403) {
                await endSession();
            }
            throw refreshError;
        }
    })();
    refreshInFlight.catch(() => undefined).finally(() => {
        refreshInFlight = null;
    });
    return refreshInFlight;
}

/**
 * Foreground/startup refresh check: if the stored access token expires
 * within `thresholdSeconds` (or is already gone while a refresh token
 * exists), refresh it now. Offline failures are swallowed — the caller keeps
 * the existing session and the interceptor will retry on the next 401.
 * Returns the usable access token, or null when no refresh happened.
 */
export async function refreshIfExpiringSoon(thresholdSeconds = 60): Promise<string | null> {
    const mode = await SecureStore.getItemAsync('app_mode').catch(() => null);
    if (mode === 'local') return null;
    const accessToken = await getAccessToken().catch(() => null);
    if (accessToken) {
        const exp = decodeJwtExp(accessToken);
        if (exp !== null && exp * 1000 - Date.now() > thresholdSeconds * 1000) {
            return accessToken;
        }
        if (exp === null) return accessToken;
    } else {
        const refreshToken = await getRefreshToken().catch(() => null);
        if (!refreshToken) return null;
    }
    try {
        return await refreshAccessToken();
    } catch {
        // Offline or server hiccup: stay signed in with what we have.
        return null;
    }
}

export default api;
