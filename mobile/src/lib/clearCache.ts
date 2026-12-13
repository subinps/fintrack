import * as FileSystem from 'expo-file-system';
import type { QueryClient } from '@tanstack/react-query';
import { Platform } from 'react-native';
import * as SecureStore from './secureStore';
import { clearTokens } from './api';
import { ALL_AI_SECURE_KEYS } from '../services/aiProviders';
import { wipeLocalStore } from '../services/local/store';

const SESSION_KEYS = ['user', 'app_mode', 'expo_push_token'] as const;
const ACCOUNT_CACHE_KEYS = [
  'biometric_enabled',
  'modules_onboarded',
  'start_tab',
  'notification_keywords',
  ...ALL_AI_SECURE_KEYS,
] as const;

/**
 * Clear in-memory, persisted, and temporary file caches for the current user session.
 * When `wipePreferences` is true (e.g. account deletion or erase device), also clears
 * per-account device preferences, offline ledger storage, and cached temporary files.
 */
export async function clearClientSessionAndCache(
  queryClient: QueryClient,
  options: { wipePreferences?: boolean; clearAiSecrets?: boolean } = {}
): Promise<void> {
  const { wipePreferences = false, clearAiSecrets = true } = options;

  queryClient.clear();
  await clearTokens().catch(() => undefined);

  const keysToDelete: string[] = [...SESSION_KEYS];
  if (clearAiSecrets && !wipePreferences) {
    keysToDelete.push(...ALL_AI_SECURE_KEYS);
  }

  await Promise.allSettled(
    keysToDelete.map((key) => SecureStore.deleteItemAsync(key))
  );

  if (!wipePreferences) {
    if (clearAiSecrets && Platform.OS === 'web') {
      try {
        const storage = (globalThis as { localStorage?: Storage }).localStorage;
        storage?.removeItem('fintrack_ai_agent_config');
        storage?.removeItem('fintrack_ai_memories');
        (globalThis as { sessionStorage?: Storage }).sessionStorage?.removeItem('fintrack_ai_thread');
      } catch {
        // Ignore browser storage errors
      }
    }
    return;
  }

  await Promise.allSettled([
    wipeLocalStore(),
    ...ACCOUNT_CACHE_KEYS.map((key) => SecureStore.deleteItemAsync(key)),
  ]);

  if (Platform.OS === 'web') {
    try {
      const storage = (globalThis as { localStorage?: Storage }).localStorage;
      if (storage) {
        const toRemove: string[] = [];
        for (let i = 0; i < storage.length; i += 1) {
          const key = storage.key(i);
          if (key && (key.startsWith('fintrack') || key === 'accessToken' || key === 'refreshToken')) {
            toRemove.push(key);
          }
        }
        toRemove.forEach((key) => storage.removeItem(key));
      }
      (globalThis as { sessionStorage?: Storage }).sessionStorage?.clear();
    } catch {
      // Ignore browser storage errors
    }
    return;
  }

  try {
    const cacheDir = FileSystem.cacheDirectory;
    if (cacheDir) {
      const entries = await FileSystem.readDirectoryAsync(cacheDir);
      await Promise.allSettled(
        entries
          .filter((name) => name.startsWith('fintrack') || name.endsWith('.json') || name.endsWith('.pdf'))
          .map((name) => FileSystem.deleteAsync(`${cacheDir}${name}`, { idempotent: true }))
      );
    }
  } catch {
    // Ignore file-system cache cleanup failures
  }
}
