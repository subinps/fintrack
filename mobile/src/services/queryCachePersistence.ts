import type { QueryClient } from '@tanstack/react-query';
import * as SecureStore from '../lib/secureStore';
import { persistentKv } from './persistentKv';

/**
 * Persisted React Query cache for server mode (H13): the ledger stays
 * readable offline instead of every screen going blank without a network.
 * Hydrated entries are immediately invalidated, so online launches refetch
 * in the background while offline launches show the last good data.
 */

const CACHE_KEY = 'fynd.queryCache.v1';
const MAX_BYTES = 1_500_000;

interface PersistedQuery {
    key: unknown[];
    data: unknown;
}

export async function hydrateQueryCache(queryClient: QueryClient): Promise<void> {
    try {
        const mode = await SecureStore.getItemAsync('app_mode');
        if (mode === 'local') return;
        const raw = await persistentKv().getItem(CACHE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { queries?: PersistedQuery[] };
        const setData = queryClient.setQueryData.bind(queryClient) as (key: unknown, data: unknown) => void;
        for (const entry of parsed.queries ?? []) {
            if (Array.isArray(entry.key) && entry.data !== undefined) {
                setData(entry.key, entry.data);
            }
        }
        // Show cached data instantly, refresh it as soon as the network allows.
        void queryClient.invalidateQueries();
    } catch {
        // A corrupt cache must never block startup.
    }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let persistenceEpoch = 0;

const SENSITIVE_QUERY_PREFIXES = new Set([
    'ai',
    'mcp',
    'sessions',
    'auth',
    'storage',
    'storage-connections',
    'admin',
]);

function isPersistableQueryKey(queryKey: readonly unknown[]): boolean {
    const head = String(queryKey[0] ?? '').toLowerCase();
    if (!head || SENSITIVE_QUERY_PREFIXES.has(head)) return false;
    return true;
}

export function startQueryCachePersistence(queryClient: QueryClient): void {
    queryClient.getQueryCache().subscribe(() => {
        if (saveTimer) clearTimeout(saveTimer);
        const capturedEpoch = persistenceEpoch;
        saveTimer = setTimeout(() => {
            saveTimer = null;
            void (async () => {
                try {
                    if (capturedEpoch !== persistenceEpoch) return;
                    const mode = await SecureStore.getItemAsync('app_mode');
                    if (mode === 'local' || capturedEpoch !== persistenceEpoch) return;
                    const queries: PersistedQuery[] = [];
                    let bytes = 0;
                    for (const query of queryClient.getQueryCache().getAll()) {
                        if (query.state.status !== 'success' || query.state.data === undefined) continue;
                        if (!isPersistableQueryKey(query.queryKey)) continue;
                        const entry: PersistedQuery = { key: query.queryKey as unknown[], data: query.state.data };
                        const size = JSON.stringify(entry)?.length ?? 0;
                        if (bytes + size > MAX_BYTES) continue;
                        bytes += size;
                        queries.push(entry);
                    }
                    if (capturedEpoch !== persistenceEpoch) return;
                    await persistentKv().setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), queries }));
                } catch {
                    // Persistence is best-effort; the live cache still works.
                }
            })();
        }, 1000);
    });
}

export async function clearPersistedQueryCache(): Promise<void> {
    persistenceEpoch += 1;
    if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
    }
    await persistentKv().removeItem(CACHE_KEY).catch(() => undefined);
}
