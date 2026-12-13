export type InstallPlatform = 'ios-safari' | 'ios-browser' | 'chromium' | 'other';

const DISMISS_STORAGE_KEY = 'fynd:pwa-install-dismissed-at';
const DISMISS_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export function isIosDevice(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
  platform = typeof navigator !== 'undefined' ? navigator.platform : ''
): boolean {
  if (/iPad|iPhone|iPod/i.test(userAgent)) return true;
  if ((platform === 'MacIntel' || /Macintosh/i.test(userAgent)) && maxTouchPoints > 1) {
    return true;
  }
  return false;
}

export function detectInstallPlatform(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
  platform = typeof navigator !== 'undefined' ? navigator.platform : ''
): InstallPlatform {
  if (isIosDevice(userAgent, maxTouchPoints, platform)) {
    // Chrome/Firefox/Edge/Opera on iOS support Add to Home Screen from iOS 16.4+, though Safari works everywhere.
    if (/CriOS|FxiOS|EdgiOS|OPiOS/i.test(userAgent)) {
      return 'ios-browser';
    }
    return 'ios-safari';
  }
  if (/Chrome|Chromium|Edg|Android/i.test(userAgent)) {
    return 'chromium';
  }
  return 'other';
}

export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(display-mode: standalone)').matches;
  }
  return false;
}

export function isInstallBannerDismissed(now = Date.now()): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const at = Number(raw);
    if (!Number.isFinite(at)) return false;
    return now - at < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function dismissInstallBanner(now = Date.now()): void {
  try {
    window.localStorage.setItem(DISMISS_STORAGE_KEY, String(now));
  } catch {
    /* ignore quota/private mode errors */
  }
}
