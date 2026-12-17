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
    await SecureStore.setItemAsync(CUSTOM_API_URL_KEY, resolved);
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
        const existingCustom = await SecureStore.getItemAsync(CUSTOM_API_URL_KEY);
        if (existingCustom) {
            await SecureStore.setItemAsync(CUSTOM_API_URL_KEY, canonicalBase);
        }
    } catch {
        // Ignore SecureStore update errors; in-memory defaults remain updated.
    }
}

// Flag to prevent multiple refresh attempts
let isRefreshing = false;
let failedQueue: { resolve: (token: string) => void; reject: (error: Error) => void }[] = [];

const processQueue = (error: Error | null, token: string | null = null) => {
    failedQueue.forEach((prom) => {
        if (error) {
            prom.reject(error);
        } else {
            prom.resolve(token!);
        }
    });
    failedQueue = [];
};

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

    if (hardware && !/sdk_gphone|generic|unknown/i.test(hardware)) {
        return `${hardware} · ${osLabel} (fynd.money App)`.slice(0, 80);
    }
    return `${osLabel} (fynd.money App)`.slice(0, 80);
}

export const setTokens = async (accessToken: string, refreshToken: string) => {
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

async function endSession(): Promise<void> {
    await clearTokens();
    try {
        sessionExpiredHandler?.();
    } catch {
        // Never let the sign-out handler hide the original 401.
    }
}

// Request interceptor to add auth token and dynamic baseURL
api.interceptors.request.use(
    async (config) => {
        // Handle dynamic baseURL (resolve persisted canonical apex->www redirect on cold wakes too)
        const customApiUrl = await SecureStore.getItemAsync(CUSTOM_API_URL_KEY);
        if (customApiUrl) {
            config.baseURL = normalizeApiBaseUrl(customApiUrl);
        } else {
            if (!canonicalBaseOverride) {
                canonicalBaseOverride = await SecureStore.getItemAsync(RESOLVED_CANONICAL_URL_KEY);
            }
            if (canonicalBaseOverride && (!config.baseURL || config.baseURL === API_URL)) {
                config.baseURL = canonicalBaseOverride;
            }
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

            if (isRefreshing) {
                // Wait for the refresh to complete
                return new Promise((resolve, reject) => {
                    failedQueue.push({ resolve, reject });
                })
                    .then((token) => {
                        originalRequest.headers.Authorization = `Bearer ${token}`;
                        return api(originalRequest);
                    })
                    .catch((err) => Promise.reject(err));
            }

            originalRequest._retry = true;
            isRefreshing = true;

            const refreshToken = await getRefreshToken();
            if (!refreshToken) {
                await endSession();
                isRefreshing = false;
                return Promise.reject(error);
            }

            try {
                let baseUrl = await getApiBaseUrl();
                const deviceName = getClientDeviceName();
                const refreshHeaders = deviceName
                    ? { 'X-Device-Name': deviceName, 'X-App-Platform': 'mobile' }
                    : undefined;

                let response;
                try {
                    response = await axios.post(
                        `${baseUrl}/auth/refresh`,
                        { refreshToken },
                        {
                            timeout: 15_000,
                            headers: refreshHeaders,
                        }
                    );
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
                    response = await axios.post(
                        `${baseUrl}/auth/refresh`,
                        { refreshToken },
                        {
                            timeout: 15_000,
                            headers: refreshHeaders,
                        }
                    );
                }

                const { accessToken, refreshToken: rotatedRefreshToken } = response.data;
                await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
                // The backend may rotate refresh tokens; persist it when it does.
                if (rotatedRefreshToken) {
                    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, rotatedRefreshToken);
                }

                processQueue(null, accessToken);
                originalRequest.headers.Authorization = `Bearer ${accessToken}`;
                return api(originalRequest);
            } catch (refreshError) {
                const refreshStatus = (refreshError as AxiosError)?.response?.status;
                processQueue(refreshError as Error, null);
                // Only end the session when the server explicitly rejects the refresh token (401/403).
                // Network drops, timeouts, or 5xx/429 during background wake/share must never wipe tokens.
                if (refreshStatus === 401 || refreshStatus === 403) {
                    await endSession();
                }
                return Promise.reject(refreshError);
            } finally {
                isRefreshing = false;
            }
        }

        return Promise.reject(error);
    }
);

export default api;
