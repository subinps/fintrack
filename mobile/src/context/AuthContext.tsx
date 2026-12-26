import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import * as FileSystem from 'expo-file-system';
import * as SecureStore from '../lib/secureStore';
import { useRouter, useSegments } from 'expo-router';
import api, {
  setTokens,
  clearTokens,
  getAccessToken,
  getRefreshToken,
  refreshAccessToken,
  refreshIfExpiringSoon,
  setSessionExpiredHandler,
} from '../lib/api';
import { buildServerImportPayload, hasLocalLedgerData } from '../services/localMigration';
import { clearClientSessionAndCache } from '../lib/clearCache';
import { hasLocalAccounts, readLocalProfile, startLocalSession } from '../services/local/session';
import { readLedgerOnboarded, writeLedgerOnboarded } from '../features/onboarding/starterData';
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
  /** True when a non-empty on-device ledger was detected at server sign-in (H13/L31). */
  localMigrationOffer: boolean;
  /** Import the on-device ledger into the signed-in server account. Keeps the local copy. */
  importLocalLedgerToServer: () => Promise<void>;
  dismissLocalMigration: () => Promise<void>;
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

export function useOptionalAuth() {
  return useContext(AuthContext);
}

// Provider component
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<any | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLocalMode, setIsLocalMode] = useState(false);
  const [localMigrationOffer, setLocalMigrationOffer] = useState(false);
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
          const { sweepDueLocalAutomations } = require('../services/local/automations');
          void sweepDueLocalAutomations().catch(() => undefined);

          setUser({ id: 'local', name, email: 'local@device' });
          setToken('local-token');
          setIsLocalMode(true);
        } else {
          const [storedAccessToken, storedRefreshToken, storedUser] = await Promise.all([
            SecureStore.getItemAsync('accessToken'),
            SecureStore.getItemAsync('refreshToken'),
            SecureStore.getItemAsync('user'),
          ]);

          const effectiveToken = storedAccessToken || storedRefreshToken;
          if (effectiveToken && storedUser) {
            setUser(JSON.parse(storedUser));
            if (storedAccessToken) {
              setToken(storedAccessToken);
              api.defaults.headers.common['Authorization'] = `Bearer ${storedAccessToken}`;
              // refresh proactively when the stored token is about to
              // expire; offline failures are swallowed inside.
              void refreshIfExpiringSoon().then((fresh) => {
                if (fresh && fresh !== storedAccessToken) {
                  api.defaults.headers.common['Authorization'] = `Bearer ${fresh}`;
                  setToken(fresh);
                }
              });
            } else {
              // Refresh-only session: try to mint an access token now. If the
              // device is offline, keep the sentinel so persisted reads still
              // work; the interceptor refreshes on the first 401.
              const fresh = await refreshAccessToken().catch(() => null);
              if (fresh) {
                api.defaults.headers.common['Authorization'] = `Bearer ${fresh}`;
                setToken(fresh);
              } else {
                setToken('pending-refresh');
              }
            }
          }
          const migrationPending = await SecureStore.getItemAsync('pending_local_migration');
          if (migrationPending === '1') setLocalMigrationOffer(true);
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
        const [userOnboarded, legacyOnboarded] = await Promise.all([
          SecureStore.getItemAsync(`modules_onboarded_${user.id}`),
          SecureStore.getItemAsync('modules_onboarded'),
        ]);
        const onboarded = userOnboarded ?? legacyOnboarded;
        if (onboarded !== '1') {
          router.replace('/setup-modules');
          return;
        }
        if (user.id === 'local') {
          const [ledgerOnboarded, hasAccounts] = await Promise.all([
            readLedgerOnboarded(),
            hasLocalAccounts(),
          ]);
          if (!ledgerOnboarded && !hasAccounts) {
            router.replace('/onboarding-ledger');
            return;
          }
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

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      void (async () => {
        const mode = await SecureStore.getItemAsync('app_mode').catch(() => null);
        if (mode === 'local') {
          const { sweepDueLocalAutomations } = require('../services/local/automations');
          await sweepDueLocalAutomations().catch(() => undefined);
          return;
        }
        // on foreground, decode exp and refresh when <60s remain.
        // Offline failures are swallowed - no sign-out, no toast storm.
        const refreshed = await refreshIfExpiringSoon().catch(() => null);
        const freshToken = refreshed ?? (await getAccessToken().catch(() => null));
        if (freshToken) {
          api.defaults.headers.common['Authorization'] = `Bearer ${freshToken}`;
          setToken((prev) => (prev && prev !== freshToken ? freshToken : prev));
        }
      })();
    });

    return () => {
      setSessionExpiredHandler(null);
      api.interceptors.response.eject(interceptor);
      subscription.remove();
    };
  }, []);

  const signIn = useCallback(async (accessToken: string, refreshToken: string, newUser: any) => {
    if (token === accessToken && user?.id && user.id === newUser?.id) {
      return;
    }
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
    // H13/L31: signing into a server account must not silently abandon a
    // ledger that lives on this device. Detect it before the mode flip and
    // offer the import (the local copy is kept either way).
    let offerMigration = false;
    try {
      const previousMode = await SecureStore.getItemAsync('app_mode');
      const alreadyMigrated = await SecureStore.getItemAsync('local_migration_done');
      if (previousMode === 'local' && alreadyMigrated !== '1') {
        offerMigration = await hasLocalLedgerData();
      }
    } catch {
      offerMigration = false;
    }
    api.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
    await setTokens(accessToken, refreshToken);
    await SecureStore.setItemAsync('user', JSON.stringify(newUser));
    await SecureStore.setItemAsync('app_mode', 'server');
    if (newUser?.id) {
      const userDone = await SecureStore.getItemAsync(`modules_onboarded_${newUser.id}`);
      if (userDone === '1') {
        await SecureStore.setItemAsync('modules_onboarded', '1');
      } else {
        await SecureStore.deleteItemAsync('modules_onboarded');
      }
    }
    if (offerMigration) {
      await SecureStore.setItemAsync('pending_local_migration', '1');
      setLocalMigrationOffer(true);
    }
    setIsLocalMode(false);
    setToken(accessToken);
    setUser(newUser);
    void syncAiSettingsFromServer().catch(() => undefined);
  }, [queryClient, token, user?.id]);

  const importLocalLedgerToServer = useCallback(async () => {
    const payload = await buildServerImportPayload();
    const formData = new FormData();
    const json = JSON.stringify(payload);
    // React Native FormData file parts use { uri, name, type }; write the
    // payload to a cache file so the multipart upload matches the server's
    // file-based import endpoint.
    if (FileSystem.documentDirectory) {
      const uri = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory}fynd_local_migration.json`;
      await FileSystem.writeAsStringAsync(uri, json);
      formData.append('file', {
        uri,
        name: 'fynd_local_migration.json',
        type: 'application/json',
      } as unknown as Blob);
    } else if (typeof Blob !== 'undefined') {
      formData.append('file', new Blob([json], { type: 'application/json' }), 'fynd_local_migration.json');
    }
    await api.post('/user/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120_000,
    });
    await SecureStore.setItemAsync('local_migration_done', '1');
    await SecureStore.deleteItemAsync('pending_local_migration');
    setLocalMigrationOffer(false);
    queryClient.clear();
  }, [queryClient]);

  const dismissLocalMigration = useCallback(async () => {
    await SecureStore.deleteItemAsync('pending_local_migration');
    setLocalMigrationOffer(false);
  }, []);

  const enterLocalMode = useCallback(async (name: string) => {
    const displayName = await startLocalSession(name, { seedStarterAccounts: false });
    if (!(await hasLocalAccounts())) {
      await writeLedgerOnboarded(false);
    }
    queryClient.clear();
    const localUser = { id: 'local', name: displayName, email: 'local@device' };
    await SecureStore.setItemAsync('app_mode', 'local');
    setToken('local-token');
    setIsLocalMode(true);
    setUser(localUser);
  }, [queryClient]);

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
    await SecureStore.deleteItemAsync('modules_onboarded').catch(() => undefined);
    await clearClientSessionAndCache(queryClient, {
      wipePreferences: clearCache,
      clearAiSecrets: clearCache || !wasLocal,
    });
    delete api.defaults.headers.common['Authorization'];
    setToken(null);
    setUser(null);
    setIsLocalMode(false);
    setLocalMigrationOffer(false);
  }, [queryClient, token]);

  useEffect(() => {
    signOutRef.current = signOut;
  }, [signOut]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isLocalMode,
        signIn,
        signOut,
        enterLocalMode,
        localMigrationOffer,
        importLocalLedgerToServer,
        dismissLocalMigration,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
