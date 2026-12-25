import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const RELOAD_STORAGE_KEY = 'fynd.chunk_reload_at';
const RELOAD_COOLDOWN_MS = 15_000;

const CHUNK_ERROR_RE =
  /failed to fetch dynamically imported module|loading (?:css )?chunk [\d\w-]+ failed|chunkloaderror|importing a module script failed|error loading dynamically imported module|unable to preload css/i;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof Error) {
    if (error.name === 'ChunkLoadError') return true;
    return CHUNK_ERROR_RE.test(error.message);
  }
  return CHUNK_ERROR_RE.test(String(error));
}

/**
 * Reload the page at most once per cooldown window after a stale lazy-chunk
 * 404 following a deploy. Returns true if a reload was initiated.
 */
export function reloadOnceForChunkError(now = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(RELOAD_STORAGE_KEY);
    const last = raw ? Number(raw) : 0;
    if (Number.isFinite(last) && last > 0 && now - last < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_STORAGE_KEY, String(now));
  } catch {
    // sessionStorage unavailable (e.g. private mode); still avoid blind loops
    // by using an in-memory guard on the window object.
    const w = window as unknown as { __fyndChunkReloaded?: boolean };
    if (w.__fyndChunkReloaded) return false;
    w.__fyndChunkReloaded = true;
  }
  window.location.reload();
  return true;
}

/**
 * Clear the reload marker only once the cooldown has passed. Clearing it on
 * the first successful import after a recovery reload would defeat the loop
 * guard: on a broken deploy, one healthy chunk would clear the marker and a
 * persistently 404ing chunk would then reload the page again, forever.
 */
export function clearChunkReloadMarker(now = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(RELOAD_STORAGE_KEY);
    const last = raw ? Number(raw) : 0;
    if (Number.isFinite(last) && last > 0 && now - last < RELOAD_COOLDOWN_MS) {
      return;
    }
    window.sessionStorage.removeItem(RELOAD_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Drop-in replacement for React.lazy that retries a transient dynamic-import
 * failure once, and triggers a single guarded page reload on stale deploy
 * chunk 404s so open tabs recover without a reload loop.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      const mod = await importer();
      clearChunkReloadMarker();
      return mod;
    } catch (firstErr) {
      if (!isChunkLoadError(firstErr)) throw firstErr;
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        const mod = await importer();
        clearChunkReloadMarker();
        return mod;
      } catch (secondErr) {
        if (isChunkLoadError(secondErr)) {
          const reloaded = reloadOnceForChunkError();
          if (reloaded) {
            // Keep Suspense pending while the browser reloads cleanly.
            return await new Promise<{ default: T }>(() => undefined);
          }
        }
        throw secondErr;
      }
    }
  });
}

let preloadListenerRegistered = false;

/** Catch Vite CSS/module preload errors fired before React renders. */
export function installChunkErrorRecovery(): void {
  if (typeof window === 'undefined' || preloadListenerRegistered) return;
  preloadListenerRegistered = true;
  window.addEventListener('vite:preloadError', (event) => {
    const payload = (event as { payload?: unknown }).payload;
    if (reloadOnceForChunkError()) {
      event.preventDefault();
    } else if (payload) {
      console.error('Repeated preload error after reload', payload);
    }
  });
}
