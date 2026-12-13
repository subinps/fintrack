import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as SecureStore from '../lib/secureStore';
import { useRouter, useSegments } from 'expo-router';
import api, { setTokens, clearTokens, getAccessToken, getRefreshToken, setSessionExpiredHandler } from '../lib/api';
import { clearClientSessionAndCache } from '../lib/clearCache';
import { readLocalProfile, startLocalSession } from '../services/local/session';
import { unregisterPushTokenAsync } from '../services/pushNotifications';
import { ALL_AI_SECURE_KEYS, syncAiSettingsFromServer } from '../services/aiProviders';

export interface SignOutOptions {
  /** Wipe local database, cached files, and account-level device preferences. */
  clearCache?: boolean;
  /** Skip hitting /auth/logout when the account/sessions were already deleted server-side. */
  skipServerLogout?: boolean;
}

// Define the shape of the AuthContext
interface AuthContextType {
  user: any | null;
  token: string | null;
  isLoading: boolean;
  /** True when the ledger lives on this device and no fynd.money server is configured. */
  isLocalMode: boolean;
  signIn: (accessToken: string, refreshToken: string, user: any) => Promise<void>;
  signOut: (options?: SignOutOptions) => Promise<void>;
  enterLocalMode: (name: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

// Hook to access the AuthContext
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

// Provider component
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<any | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLocalMode, setIsLocalMode] = useState(false);
  const router = useRouter();
  const segments = useSegments();
  const queryClient = useQueryClient();
  const signOutRef = useRef<(options?: SignOutOptions) => Promise<void>>(async () => {});

  // Load token from storage on startup
  useEffect(() => {
    const loadToken = async () => {
      try {
        const mode = await SecureStore.getItemAsync('app_mode');
        if (mode === 'local') {
          const { name } = await readLocalProfile();

          setUser({ id: 'local', name, email: 'local@device' });
          setToken('local-token');
          setIsLocalMode(true);
        } else {
          const storedAccessToken = await SecureStore.getItemAsync('accessToken');
          const storedUser = await SecureStore.getItemAsync('user');

          if (storedAccessToken && storedUser) {
            setToken(storedAccessToken);
            setUser(JSON.parse(storedUser));
            // Configure api default header
            api.defaults.headers.common['Authorization'] = `Bearer ${storedAccessToken}`;
          }
        }
      } catch (error) {
        console.error('Failed to load token:', error instanceof Error ? error.message : 'unknown');
      } finally {
        setIsLoading(false);
      }
    };

    loadToken();
  }, []);

  // Handle navigation protection
  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === 'auth';
    const onBootSplash = (segments as string[]).length === 0;

    if (!user && !inAuthGroup && !onBootSplash) {
      // Redirect unauthenticated users (or after sign out) to the onboarding showcase
      router.replace('/auth/welcome');
    } else if (user && inAuthGroup) {
      void (async () => {
        const onboarded = await SecureStore.getItemAsync('modules_onboarded');
        if (onboarded !== '1') {
          router.replace('/setup-modules');
          return;
        }
        const storedStart = await SecureStore.getItemAsync('start_tab');
        const routeMap: Record<string, '/(tabs)' | '/(tabs)/transactions' | '/(tabs)/plan' | '/(tabs)/accounts'> = {
          index: '/(tabs)',
          transactions: '/(tabs)/transactions',
          plan: '/(tabs)/plan',
          accounts: '/(tabs)/accounts',
        };
        router.replace(routeMap[storedStart ?? 'index'] ?? '/(tabs)');
      })();
    }
  }, [user, segments, isLoading]);

  useEffect(() => {
    // Axios interceptor for 401 Unauthorized (token refresh is handled in api.ts)
    // This interceptor handles final sign-out when refresh fails
    setSessionExpiredHandler(() => {
      void signOutRef.current();
    });
    const interceptor = api.interceptors.response.use(
      (response) => response,
      async (error) => {
        // Don't auto-logout if in local mode
        const isLocal = await SecureStore.getItemAsync('app_mode') === 'local';

        // If still getting 401 after refresh attempt (refresh endpoint returned 401)
        if (error.response?.status === 401 &&
          !isLocal &&
          error.config?.url?.includes('/auth/refresh')) {
          await signOutRef.current();
        }
        return Promise.reject(error);
      }
    );

    return () => {
      setSessionExpiredHandler(null);
      api.interceptors.response.eject(interceptor);
    };
  }, []);

  const signIn = async (accessToken: string, refreshToken: string, newUser: any) => {
    try {
      const prevRaw = await SecureStore.getItemAsync('user');
      const prevUser = prevRaw ? (JSON.parse(prevRaw) as { id?: string }) : null;
      if (!prevUser?.id || prevUser.id !== newUser?.id) {
        queryClient.clear();
        await Promise.allSettled(ALL_AI_SECURE_KEYS.map((key) => SecureStore.deleteItemAsync(key)));
      }
    } catch {
      queryClient.clear();
    }
    setToken(accessToken);
    setUser(newUser);
    setIsLocalMode(false);
    api.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
    await setTokens(accessToken, refreshToken);
    await SecureStore.setItemAsync('user', JSON.stringify(newUser));
    await SecureStore.setItemAsync('app_mode', 'server');
    void syncAiSettingsFromServer().catch(() => undefined);
  };

  const enterLocalMode = async (name: string) => {
    const displayName = await startLocalSession(name).catch((error) => {
      console.error('Local store init failed', error instanceof Error ? error.message : 'unknown');
      return name || 'Local User';
    });
    const localUser = { id: 'local', name: displayName, email: 'local@device' };
    setUser(localUser);
    setToken('local-token');
    setIsLocalMode(true);
    await SecureStore.setItemAsync('app_mode', 'local');
  };

  const signOut = useCallback(async (options: SignOutOptions = {}) => {
    const { clearCache = false, skipServerLogout = false } = options;
    try {
      // Attempt server-side logout with refresh token and deactivate push token
      if (!skipServerLogout && token && token !== 'local-token') {
        await unregisterPushTokenAsync();
        const refreshToken = await getRefreshToken();
        if (refreshToken) {
          await api.post('/auth/logout', { refreshToken });
        }
      }
    } catch (error) {
      // Ignore logout errors
    }

    const wasLocal = token === 'local-token';
    await clearClientSessionAndCache(queryClient, {
      wipePreferences: clearCache,
      clearAiSecrets: clearCache || !wasLocal,
    });
    delete api.defaults.headers.common['Authorization'];
    setToken(null);
    setUser(null);
    setIsLocalMode(false);
  }, [queryClient, token]);

  useEffect(() => {
    signOutRef.current = signOut;
  }, [signOut]);

  return (
    <AuthContext.Provider value={{ user, token, isLoading, isLocalMode, signIn, signOut, enterLocalMode }}>
      {children}
    </AuthContext.Provider>
  );
}
