import { Platform } from 'react-native';
import * as ExpoSecureStore from 'expo-secure-store';

// expo-secure-store has no web implementation. On web, keep tokens in ephemeral
// sessionStorage rather than persistent localStorage (and scrub any legacy copies).
//
// SECURITY CAVEAT: the web fallback is NOT equivalent to the native
// Keychain/Keystore. sessionStorage is readable by any script running in the
// page, so an XSS flaw in the Expo-web bundle could exfiltrate both tokens.
// sessionStorage at least scopes them to the tab session and clears on tab
// close. The native apps keep the strong guarantee; treat the web target as
// a convenience surface, not the secure one. See README "Mobile app".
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

/**
 * Non-secret UI preferences (theme, font, currency, navigation layout).
 * On web, persist across browser tabs and restarts via `localStorage`, while
 * still checking `sessionStorage` so earlier tab-only values migrate seamlessly.
 */
export async function getPrefItemAsync(key: string): Promise<string | null> {
    if (!isWeb) return ExpoSecureStore.getItemAsync(key);
    const local = legacyLocalStorage()?.getItem(key);
    if (local !== null && local !== undefined) return local;
    const sessionVal = sessionFallbackStorage()?.getItem(key) ?? null;
    if (sessionVal !== null) {
        legacyLocalStorage()?.setItem(key, sessionVal);
        return sessionVal;
    }
    return null;
}

export async function setPrefItemAsync(key: string, value: string): Promise<void> {
    if (!isWeb) {
        await ExpoSecureStore.setItemAsync(key, value);
        return;
    }
    legacyLocalStorage()?.setItem(key, value);
}

export async function deletePrefItemAsync(key: string): Promise<void> {
    if (!isWeb) {
        await ExpoSecureStore.deleteItemAsync(key);
        return;
    }
    legacyLocalStorage()?.removeItem(key);
    sessionFallbackStorage()?.removeItem(key);
}
