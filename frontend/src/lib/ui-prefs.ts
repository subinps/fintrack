/**
 * Small interface preferences that apply across the app rather than to one screen.
 * Kept free of React so the rules can be read and tested without a browser.
 */

export type MotionPreference = 'system' | 'reduced';

export const MOTION_STORAGE_KEY = 'fintrack:motion';
export const RANGE_STORAGE_KEY = 'fintrack:overview-range';

/**
 * Asks the overview to drop its current arrangement and restore the default one. The hook owns
 * the live state, so a screen that only sees storage (Profile) cannot reset it by deleting the
 * key: the next change would save the old layout straight back.
 */
export const OVERVIEW_LAYOUT_RESET_EVENT = 'fintrack:overview-layout-reset';
export function requestOverviewLayoutReset() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OVERVIEW_LAYOUT_RESET_EVENT));
}
export const CUSTOMISE_OVERVIEW_EVENT = 'fintrack:customise-overview';
export const CUSTOMISE_FLAG_KEY = 'fintrack:overview-customise';

export function readMotionPreference(): MotionPreference {
  if (typeof window === 'undefined') return 'system';
  try {
    return window.localStorage.getItem(MOTION_STORAGE_KEY) === 'reduced' ? 'reduced' : 'system';
  } catch {
    return 'system';
  }
}

export function writeMotionPreference(value: MotionPreference): void {
  if (typeof window === 'undefined') return;
  try {
    if (value === 'system') window.localStorage.removeItem(MOTION_STORAGE_KEY);
    else window.localStorage.setItem(MOTION_STORAGE_KEY, value);
  } catch {
    /* storage disabled: the attribute below still applies for this visit */
  }
  applyMotionPreference(value);
}

/** Mirrors the preference onto <html data-motion> so CSS can honour it before React runs. */
export function applyMotionPreference(value: MotionPreference = readMotionPreference()): void {
  if (typeof document === 'undefined') return;
  if (value === 'reduced') document.documentElement.setAttribute('data-motion', 'reduced');
  else document.documentElement.removeAttribute('data-motion');
}

/** True when either the person or their operating system asked for less motion. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  if (readMotionPreference() === 'reduced') return true;
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const OVERVIEW_RANGES = ['1M', '3M', '6M', '1Y'] as const;

/** The reporting range last chosen on the overview, remembered for the next visit. */
export function readStoredRange(fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  try {
    const stored = window.localStorage.getItem(RANGE_STORAGE_KEY);
    return stored && (OVERVIEW_RANGES as readonly string[]).includes(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

export function writeStoredRange(value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RANGE_STORAGE_KEY, value);
  } catch {
    /* storage disabled: the range still applies for this visit */
  }
}

/** Asks the overview to open in customise mode from anywhere else in the app. */
export function requestOverviewCustomise(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(CUSTOMISE_FLAG_KEY, '1');
  } catch {
    /* storage disabled: the event below still works when the overview is already open */
  }
  window.dispatchEvent(new CustomEvent(CUSTOMISE_OVERVIEW_EVENT));
}

/**
 * Whether another screen asked for customise mode. Reading is idempotent so a double-invoked
 * state initializer cannot lose the request; the overview clears it once it is mounted.
 */
export function customiseRequested(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(CUSTOMISE_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearCustomiseRequest(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(CUSTOMISE_FLAG_KEY);
  } catch {
    /* storage disabled: nothing was stored */
  }
}
