import { describe, expect, it } from 'vitest';
import { detectInstallPlatform, isIosDevice } from '../pwa';

describe('PWA install detection', () => {
  it('recognizes iPhone and iPad Safari as ios-safari', () => {
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
    expect(isIosDevice(ua, 5, 'iPhone')).toBe(true);
    expect(detectInstallPlatform(ua, 5, 'iPhone')).toBe('ios-safari');
  });

  it('recognizes iPadOS desktop UA with touch points as iOS', () => {
    const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    expect(isIosDevice(ua, 5, 'MacIntel')).toBe(true);
    expect(isIosDevice(ua, 0, 'MacIntel')).toBe(false);
  });

  it('distinguishes Chrome on iOS from iOS Safari and Android Chrome', () => {
    const iosChrome = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1';
    const androidChrome = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
    expect(detectInstallPlatform(iosChrome, 5, 'iPhone')).toBe('ios-browser');
    expect(detectInstallPlatform(androidChrome, 5, 'Linux armv8l')).toBe('chromium');
  });
});
