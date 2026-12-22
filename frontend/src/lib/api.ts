import axios, { InternalAxiosRequestConfig, AxiosError } from 'axios';

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || '/api',
    timeout: 30_000,
    // The refresh token lives in an HttpOnly cookie, so every request carries cookies.
    withCredentials: true,
});

function isTrustedApiRequestUrl(config: InternalAxiosRequestConfig): boolean {
    const rawUrl = config.url ?? '';
    if (!rawUrl || (rawUrl.startsWith('/') && !rawUrl.startsWith('//'))) return true;
    try {
        const base = config.baseURL || api.defaults.baseURL || '/api';
        const resolvedBase = new URL(base, window.location.origin);
        const resolvedTarget = new URL(rawUrl, resolvedBase);
        return resolvedTarget.origin === resolvedBase.origin;
    } catch {
        return false;
    }
}

// The short-lived access token lives strictly in JS memory (never localStorage),
// while the refresh token stays in an HttpOnly cookie.
const ACCESS_TOKEN_KEY = 'accessToken';
const LEGACY_REFRESH_TOKEN_KEY = 'refreshToken';
const SESSION_HINT_KEY = 'sessionHint';

let inMemoryAccessToken: string | null = null;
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

export const getAccessToken = () => inMemoryAccessToken;

// A hint that this browser had a session, so the app only tries a cookie refresh
// when one could exist (avoids a 400 on every signed-out page load).
export const hasSessionHint = () => {
    try {
        return localStorage.getItem(SESSION_HINT_KEY) === '1';
    } catch {
        return false;
    }
};

// Recorded as soon as the sign-in form is submitted, so a page load that follows the
// submit at once (the browser moving on before the reply arrives) still asks the server
// for the session cookie instead of treating this browser as signed out.
export const setSessionHint = () => {
    try {
        localStorage.setItem(SESSION_HINT_KEY, '1');
    } catch {
        // ignore storage errors
    }
};

export const setAccessToken = (accessToken: string) => {    inMemoryAccessToken = accessToken;
    try {
        localStorage.removeItem(ACCESS_TOKEN_KEY);
        localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
        localStorage.setItem(SESSION_HINT_KEY, '1');
    } catch {
        // ignore storage errors
    }
};

/** Kept for call sites that still pass a refresh token; it is deliberately ignored. */
export const setTokens = (accessToken: string, refreshToken?: string) => {
    void refreshToken;
    setAccessToken(accessToken);
};

export const clearTokens = () => {
    inMemoryAccessToken = null;
    try {
        localStorage.removeItem(ACCESS_TOKEN_KEY);
        localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
        localStorage.removeItem(SESSION_HINT_KEY);
    } catch {
        // ignore storage errors
    }
};

let refreshInFlight: Promise<string> | null = null;

/**
 * Exchanges the HttpOnly refresh cookie for a new access token.
 *
 * The server rotates the session on every refresh, so a second request sent in
 * parallel with the same cookie presents an already-revoked token and fails.
 * Every caller shares one in-flight request instead (React StrictMode mounts the
 * auth bootstrap twice, and a 401 retry can race the bootstrap as well).
 */
export const refreshAccessToken = (): Promise<string> => {
    if (!refreshInFlight) {
        refreshInFlight = axios
            .post(`${api.defaults.baseURL}/auth/refresh`, {}, { withCredentials: true, timeout: 15_000 })
            .then((response) => {
                const { accessToken } = response.data as { accessToken: string };
                setAccessToken(accessToken);
                return accessToken;
            })
            .finally(() => {
                refreshInFlight = null;
            });
    }
    return refreshInFlight;
};

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
    const token = getAccessToken();
    if (token && config.headers && isTrustedApiRequestUrl(config)) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

api.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
        const originalRequest = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
        if (!originalRequest) {
            return Promise.reject(error);
        }

        if (error.response?.status === 401 && !originalRequest._retry) {
            if (originalRequest.url?.includes('/auth/refresh') ||
                originalRequest.url?.includes('/auth/login')) {
                return Promise.reject(error);
            }

            if (isRefreshing) {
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

            try {
                // No token in the body: the browser sends the HttpOnly cookie instead.
                const accessToken = await refreshAccessToken();

                processQueue(null, accessToken);
                originalRequest.headers.Authorization = `Bearer ${accessToken}`;
                return api(originalRequest);
            } catch (refreshError) {
                processQueue(refreshError as Error, null);
                clearTokens();
                window.dispatchEvent(new CustomEvent('auth:logout'));
                return Promise.reject(refreshError);
            } finally {
                isRefreshing = false;
            }
        }

        return Promise.reject(error);
    }
);

export default api;
