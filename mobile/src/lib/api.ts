import axios, { InternalAxiosRequestConfig, AxiosError } from 'axios';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from './secureStore';
import { mockApi } from '../services/mockApi';

// Web runs behind Metro's same-origin /api proxy; native talks to the host directly.
// The port matches PORT in backend/.env (see backend/.env.example).
const DEFAULT_API_URL = Platform.OS === 'web' ? '/api' : 'http://localhost:3005/api';
export const API_URL = process.env.EXPO_PUBLIC_API_URL || DEFAULT_API_URL;

const api = axios.create({
    baseURL: API_URL,
    timeout: 20_000,
});

// Token storage keys
const ACCESS_TOKEN_KEY = 'accessToken';
const REFRESH_TOKEN_KEY = 'refreshToken';
export const CUSTOM_API_URL_KEY = 'custom_api_url';

/** The server URL in force right now (runtime override wins over the build-time env). */
export async function getApiBaseUrl(): Promise<string> {
    const resolved = (await SecureStore.getItemAsync(CUSTOM_API_URL_KEY)) || API_URL;
    api.defaults.baseURL = resolved;
    return resolved;
}

// Plain http is only tolerated for a server on the same phone or the local network.
const LOCAL_HOST = /^(localhost|127(\.\d{1,3}){3}|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|[a-z0-9-]+\.local)$/i;
const FULL_URL = /^(https?):\/\/([^/?#\s]+)(\/[^?#\s]*)?$/i;

/** Point the app at another server at runtime; pass null to fall back to the env URL. */
export async function setApiBaseUrl(url: string | null): Promise<void> {
    if (!url) {
        await SecureStore.deleteItemAsync(CUSTOM_API_URL_KEY);
        api.defaults.baseURL = API_URL;
        return;
    }
    const match = FULL_URL.exec(url.trim());
    if (!match) throw new Error('Enter a full URL starting with http:// or https://');
    const protocol = match[1].toLowerCase();
    const hostWithPort = match[2];
    const hostname = hostWithPort.replace(/:\d+$/, '').toLowerCase();
    if (protocol === 'http' && !LOCAL_HOST.test(hostname)) {
        throw new Error('Use https:// — plain http is only allowed for a local development server');
    }
    const base = `${protocol}://${hostWithPort}${(match[3] || '').replace(/\/+$/, '')}`;
    const resolved = base.endsWith('/api') ? base : `${base}/api`;
    await SecureStore.setItemAsync(CUSTOM_API_URL_KEY, resolved);
    api.defaults.baseURL = resolved;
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
        return `${hardware} · ${osLabel} (Fynd Money App)`.slice(0, 80);
    }
    return `${osLabel} (Fynd Money App)`.slice(0, 80);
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
        // Handle dynamic baseURL
        const customApiUrl = await SecureStore.getItemAsync('custom_api_url');
        if (customApiUrl) {
            config.baseURL = customApiUrl;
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
        if (mode === 'local') {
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

// Response interceptor for error handling and token refresh
api.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
        const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

        // If error is 401 and we haven't already retried
        if (error.response?.status === 401 && !originalRequest._retry) {
            // Don't try to refresh on auth/refresh or auth/login endpoints
            if (originalRequest.url?.includes('/auth/refresh') ||
                originalRequest.url?.includes('/auth/login')) {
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
                const baseUrl = await getApiBaseUrl();
                const deviceName = getClientDeviceName();

                const response = await axios.post(
                    `${baseUrl}/auth/refresh`,
                    { refreshToken },
                    {
                        timeout: 15_000,
                        headers: deviceName
                            ? { 'X-Device-Name': deviceName, 'X-App-Platform': 'mobile' }
                            : undefined,
                    }
                );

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
                processQueue(refreshError as Error, null);
                await endSession();
                return Promise.reject(refreshError);
            } finally {
                isRefreshing = false;
            }
        }

        return Promise.reject(error);
    }
);

export default api;
