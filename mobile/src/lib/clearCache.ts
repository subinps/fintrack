import * as FileSystem from 'expo-file-system';
import type { QueryClient } from '@tanstack/react-query';
import { Platform } from 'react-native';
import * as SecureStore from './secureStore';
import { clearTokens, setApiBaseUrl } from './api';
import { ALL_AI_SECURE_KEYS } from '../services/aiProviders';
import { clearChatThreads } from '../services/chatHistory';
import { resetActiveAiChatState } from '../services/activeAiChat';
import { clearNativeShare } from '../services/shareIntent';
import { wipeLocalStore } from '../services/local/store';
import { clearHomeWidgets } from '../services/widgets';
import { clearOutbox } from '../services/outbox';
import { clearPersistedQueryCache } from '../services/queryCachePersistence';

const SESSION_KEYS = ['user', 'app_mode', 'expo_push_token', 'fynd_google_pkce_verifier'] as const;
const ACCOUNT_CACHE_KEYS = [
  'biometric_enabled',
  'biometric_only',
  'biometric_grace_seconds',
  'notification_keyword_filter_enabled',
  'modules_onboarded',
  'fynd.ledger_onboarded',
  'start_tab',
  'notification_keywords',
  'notification_ignored_keywords',
  'custom_api_url',
  'resolved_canonical_api_url',
  'pending_local_migration',
  'local_migration_done',
  ...ALL_AI_SECURE_KEYS,
] as const;

const SESSION_DOCUMENT_FILES = [
  'pending_notifications.json',
  'automation_logs.json',
  'account_proposals.json',
  'fynd_claimed_shares.json',
  'fynd_deferred_shares.json',
  'fynd_share_history.json',
  'fynd_chat_threads.json',
] as const;

/**
 * Clear in-memory, persisted, and temporary file caches for the current user session.
 * When `wipePreferences` is true (e.g. account deletion or erase device), also clears
 * per-account device preferences, offline ledger storage, and whitelisted app settings.
 */
export async function clearClientSessionAndCache(
  queryClient: QueryClient,
  options: { wipePreferences?: boolean; clearAiSecrets?: boolean } = {}
): Promise<void> {
  const { wipePreferences = false, clearAiSecrets = true } = options;

  queryClient.clear();
  resetActiveAiChatState();
  await clearTokens().catch(() => undefined);
  // Offline plumbing is account-scoped: queued writes must never replay into
  // a different account, and persisted reads must not outlive the session.
  await Promise.allSettled([clearOutbox(), clearPersistedQueryCache(), clearNativeShare(null)]);

  const keysToDelete: string[] = [...SESSION_KEYS];
  if (clearAiSecrets && !wipePreferences) {
    keysToDelete.push(...ALL_AI_SECURE_KEYS);
  }

  await Promise.allSettled(
    keysToDelete.map((key) => SecureStore.deleteItemAsync(key))
  );

  if (clearAiSecrets || wipePreferences) {
    await Promise.allSettled([
      clearHomeWidgets(),
      clearChatThreads(),
    ]);
    if (Platform.OS !== 'web') {
      const docsDir = FileSystem.documentDirectory;
      if (docsDir) {
        const docFiles = wipePreferences
          ? [...SESSION_DOCUMENT_FILES, 'whitelisted_apps.json']
          : [...SESSION_DOCUMENT_FILES];
        await Promise.allSettled(
          docFiles.map((name) => FileSystem.deleteAsync(`${docsDir}${name}`, { idempotent: true }))
        );
      }

      try {
        const cacheDir = FileSystem.cacheDirectory;
        if (cacheDir) {
          await FileSystem.deleteAsync(`${cacheDir}fynd-share`, { idempotent: true }).catch(() => undefined);
          const entries = await FileSystem.readDirectoryAsync(cacheDir);
          await Promise.allSettled(
            entries
              .filter((name) => name.startsWith('fynd') || name.endsWith('.json') || name.endsWith('.pdf'))
              .map((name) => FileSystem.deleteAsync(`${cacheDir}${name}`, { idempotent: true }))
          );
        }
      } catch {
        // Ignore file-system cache cleanup failures
      }
    }
  }

  if (!wipePreferences) {
    if (clearAiSecrets && Platform.OS === 'web') {
      try {
        const storage = (globalThis as { localStorage?: Storage }).localStorage;
        storage?.removeItem('fynd_ai_agent_config');
        storage?.removeItem('fynd_ai_memories');
        (globalThis as { sessionStorage?: Storage }).sessionStorage?.removeItem('fynd_ai_thread');
      } catch {
        // Ignore browser storage errors
      }
    }
    return;
  }

  await Promise.allSettled([
    wipeLocalStore(),
    setApiBaseUrl(null),
    ...ACCOUNT_CACHE_KEYS.map((key) => SecureStore.deleteItemAsync(key)),
  ]);

  if (Platform.OS === 'web') {
    try {
      const storage = (globalThis as { localStorage?: Storage }).localStorage;
      if (storage) {
        const toRemove: string[] = [];
        for (let i = 0; i < storage.length; i += 1) {
          const key = storage.key(i);
          if (key && (key.startsWith('fynd') || key === 'accessToken' || key === 'refreshToken')) {
            toRemove.push(key);
          }
        }
        toRemove.forEach((key) => storage.removeItem(key));
      }
      (globalThis as { sessionStorage?: Storage }).sessionStorage?.clear();
    } catch {
      // Ignore browser storage errors
    }
  }
}
