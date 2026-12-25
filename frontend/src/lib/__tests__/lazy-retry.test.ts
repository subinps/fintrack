import { describe, expect, it } from 'vitest';
import { clearChunkReloadMarker, isChunkLoadError, reloadOnceForChunkError } from '../lazy-retry';

describe('lazy-retry (B1)', () => {
  it('recognizes stale chunk and dynamic import errors across browsers', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://fynd.money/assets/GoalsTab-abc.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk 42 failed.'))).toBe(true);
    expect(isChunkLoadError(Object.assign(new Error('boom'), { name: 'ChunkLoadError' }))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/x.css'))).toBe(true);
    expect(isChunkLoadError(new Error('Network timeout'))).toBe(false);
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('guards reloadOnceForChunkError with a cooldown to prevent reload loops', () => {
    const store = new Map<string, string>();
    let reloads = 0;
    const origWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        sessionStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => { store.set(k, v); },
          removeItem: (k: string) => { store.delete(k); },
        },
        location: {
          reload: () => { reloads += 1; },
        },
      },
    });
    try {
      expect(reloadOnceForChunkError(100_000)).toBe(true);
      expect(reloads).toBe(1);
      // Immediate second failure inside cooldown must not reload again.
      expect(reloadOnceForChunkError(105_000)).toBe(false);
      expect(reloads).toBe(1);
      // After cooldown expires, a fresh reload is allowed.
      expect(reloadOnceForChunkError(120_000)).toBe(true);
      expect(reloads).toBe(2);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: origWindow,
      });
    }
  });

  it('does not clear the reload marker inside the cooldown, so a healthy chunk cannot re-arm the loop', () => {
    const store = new Map<string, string>();
    let reloads = 0;
    const origWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        sessionStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => { store.set(k, v); },
          removeItem: (k: string) => { store.delete(k); },
        },
        location: {
          reload: () => { reloads += 1; },
        },
      },
    });
    try {
      expect(reloadOnceForChunkError(100_000)).toBe(true);
      // A successful import right after the recovery reload tries to clear.
      clearChunkReloadMarker(101_000);
      // The still-broken chunk must not trigger a second reload.
      expect(reloadOnceForChunkError(102_000)).toBe(false);
      expect(reloads).toBe(1);
      // Once the cooldown has passed, clearing works again.
      clearChunkReloadMarker(120_000);
      expect(store.size).toBe(0);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: origWindow,
      });
    }
  });
});
