import { useEffect } from 'react';

const suppressTokens = new Set<symbol>();
const suppressListeners = new Set<() => void>();

function notifySuppressListeners() {
  suppressListeners.forEach((listener) => listener());
}

export function subscribeFloatingSuppress(listener: () => void): () => void {
  suppressListeners.add(listener);
  return () => {
    suppressListeners.delete(listener);
  };
}

export function isFloatingActionsSuppressed(): boolean {
  return suppressTokens.size > 0;
}

/**
 * Temporarily hides screen-level floating buttons (both Ask AI orb and action FABs)
 * while an inline search bar, overlay banner, or modal filter mode is active.
 */
export function useSuppressFloatingActions(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const token = Symbol('floating-suppress');
    suppressTokens.add(token);
    notifySuppressListeners();
    return () => {
      suppressTokens.delete(token);
      notifySuppressListeners();
    };
  }, [active]);
}
