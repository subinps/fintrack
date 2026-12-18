import { useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';

/**
 * Connectivity signal for server mode (H13): NetInfo drives React Query's
 * onlineManager (so queries pause/resume correctly) and the outbox replay
 * trigger. Falls back to browser online/offline events on web and to
 * "assume online" when NetInfo is unavailable, so a missing native module
 * can never wedge the app offline.
 */

let online = true;
let initialised = false;
const listeners = new Set<() => void>();

function setOnline(next: boolean): void {
    if (online === next) return;
    online = next;
    onlineManager.setOnline(next);
    listeners.forEach((listener) => {
        try {
            listener();
        } catch {
            // Listener errors must not break connectivity tracking.
        }
    });
}

export function isOnline(): boolean {
    return online;
}

export function subscribeOnline(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useIsOnline(): boolean {
    return useSyncExternalStore(subscribeOnline, isOnline, isOnline);
}

export function initConnectivity(): void {
    if (initialised) return;
    initialised = true;
    try {
        const NetInfo = require('@react-native-community/netinfo').default as {
            addEventListener(listener: (state: { isConnected: boolean | null; isInternetReachable: boolean | null }) => void): () => void;
            fetch(): Promise<{ isConnected: boolean | null; isInternetReachable: boolean | null }>;
        };
        const apply = (state: { isConnected: boolean | null; isInternetReachable: boolean | null }) => {
            setOnline(state.isConnected !== false && state.isInternetReachable !== false);
        };
        NetInfo.addEventListener(apply);
        void NetInfo.fetch().then(apply).catch(() => undefined);
        return;
    } catch {
        // NetInfo unavailable (test harness / missing native module): fall through.
    }
    if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
        setOnline(navigator.onLine !== false);
        window.addEventListener('online', () => setOnline(true));
        window.addEventListener('offline', () => setOnline(false));
    }
}

/** Test seam. */
export function setOnlineForTests(next: boolean): void {
    setOnline(next);
}
