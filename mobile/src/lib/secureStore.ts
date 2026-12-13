import { Platform } from 'react-native';
import * as ExpoSecureStore from 'expo-secure-store';

// expo-secure-store has no web implementation. On web, keep tokens in ephemeral
// sessionStorage rather than persistent localStorage (and scrub any legacy copies).
const isWeb = Platform.OS === 'web';

function sessionFallbackStorage(): Storage | null {
    try {
        return typeof window !== 'undefined' ? window.sessionStorage : null;
    } catch {
        return null;
    }
}

function legacyLocalStorage(): Storage | null {
    try {
        return typeof window !== 'undefined' ? window.localStorage : null;
    } catch {
        return null;
    }
}

export async function getItemAsync(key: string): Promise<string | null> {
    if (!isWeb) return ExpoSecureStore.getItemAsync(key);
    legacyLocalStorage()?.removeItem(key);
    return sessionFallbackStorage()?.getItem(key) ?? null;
}

export async function setItemAsync(key: string, value: string): Promise<void> {
    if (!isWeb) {
        await ExpoSecureStore.setItemAsync(key, value);
        return;
    }
    legacyLocalStorage()?.removeItem(key);
    sessionFallbackStorage()?.setItem(key, value);
}

export async function deleteItemAsync(key: string): Promise<void> {
    if (!isWeb) {
        await ExpoSecureStore.deleteItemAsync(key);
        return;
    }
    legacyLocalStorage()?.removeItem(key);
    sessionFallbackStorage()?.removeItem(key);
}
