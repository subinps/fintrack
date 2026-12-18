import { Platform } from 'react-native';

/**
 * Small durable key/value store for offline plumbing (outbox, entry drafts,
 * persisted query cache). SecureStore values are size-limited on iOS, so
 * these live in app-private files on native and localStorage on web.
 * Nothing here is a credential — tokens stay in SecureStore.
 */
export interface PersistentKv {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
}

function fileNameFor(key: string): string {
    return `${key.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`;
}

function nativeKv(): PersistentKv {
    const fs = () =>
        require('expo-file-system') as {
            documentDirectory?: string | null;
            readAsStringAsync(uri: string): Promise<string>;
            writeAsStringAsync(uri: string, contents: string): Promise<void>;
            deleteAsync(uri: string, opts?: { idempotent?: boolean }): Promise<void>;
            getInfoAsync(uri: string): Promise<{ exists: boolean }>;
        };
    const uriFor = (key: string) => {
        const dir = fs().documentDirectory;
        return dir ? `${dir}${fileNameFor(key)}` : null;
    };
    return {
        async getItem(key) {
            const uri = uriFor(key);
            if (!uri) return null;
            try {
                const info = await fs().getInfoAsync(uri);
                if (!info.exists) return null;
                return await fs().readAsStringAsync(uri);
            } catch {
                return null;
            }
        },
        async setItem(key, value) {
            const uri = uriFor(key);
            if (!uri) return;
            await fs().writeAsStringAsync(uri, value);
        },
        async removeItem(key) {
            const uri = uriFor(key);
            if (!uri) return;
            await fs().deleteAsync(uri, { idempotent: true }).catch(() => undefined);
        },
    };
}

function webKv(): PersistentKv {
    const storage = () => {
        try {
            return typeof window !== 'undefined' ? window.localStorage : null;
        } catch {
            return null;
        }
    };
    return {
        async getItem(key) {
            try {
                return storage()?.getItem(key) ?? null;
            } catch {
                return null;
            }
        },
        async setItem(key, value) {
            storage()?.setItem(key, value);
        },
        async removeItem(key) {
            try {
                storage()?.removeItem(key);
            } catch {
                // Ignore storage access errors.
            }
        },
    };
}

let override: PersistentKv | null = null;
let cached: PersistentKv | null = null;

export function persistentKv(): PersistentKv {
    if (override) return override;
    if (!cached) cached = Platform.OS === 'web' ? webKv() : nativeKv();
    return cached;
}

/** Test seam. */
export function setPersistentKvForTests(next: PersistentKv | null): void {
    override = next;
}

export function memoryKv(initial: Record<string, string> = {}): PersistentKv & { store: Map<string, string> } {
    const store = new Map<string, string>(Object.entries(initial));
    return {
        store,
        getItem: async (key) => store.get(key) ?? null,
        setItem: async (key, value) => {
            store.set(key, value);
        },
        removeItem: async (key) => {
            store.delete(key);
        },
    };
}
