import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('expo-font', () => ({
  loadAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock('@expo-google-fonts/poppins', () => ({
  Poppins_400Regular: 1,
  Poppins_500Medium: 2,
  Poppins_600SemiBold: 3,
  Poppins_700Bold: 4,
}));
jest.mock('@expo-google-fonts/dm-sans', () => ({
  DMSans_400Regular: 11,
  DMSans_500Medium: 12,
  DMSans_600SemiBold: 13,
  DMSans_700Bold: 14,
}));
jest.mock('@expo-google-fonts/plus-jakarta-sans', () => ({
  PlusJakartaSans_400Regular: 21,
  PlusJakartaSans_500Medium: 22,
  PlusJakartaSans_600SemiBold: 23,
  PlusJakartaSans_700Bold: 24,
}));
jest.mock('@expo-google-fonts/inter', () => ({
  Inter_400Regular: 31,
  Inter_500Medium: 32,
  Inter_600SemiBold: 33,
  Inter_700Bold: 34,
}));
jest.mock('@expo-google-fonts/lexend', () => ({
  Lexend_400Regular: 41,
  Lexend_500Medium: 42,
  Lexend_600SemiBold: 43,
  Lexend_700Bold: 44,
}));
jest.mock('@expo-google-fonts/jetbrains-mono', () => ({
  JetBrainsMono_500Medium: 51,
  JetBrainsMono_600SemiBold: 52,
}));

import { loadAsync } from 'expo-font';
import {
  PRESET_FONT_ASSETS,
  STARTUP_FONTS,
  ensureFontPresetLoaded,
  resetFontLoaderCacheForTest,
} from '../../design-system/fontLoader';

const MOBILE_ROOT = join(__dirname, '..', '..', '..');

describe('PERF-08 mobile startup optimizations', () => {
  beforeEach(() => {
    resetFontLoaderCacheForTest();
    jest.clearAllMocks();
  });

  it('loads only active startup fonts upfront and lazy-loads alternate presets once', async () => {
    expect(Object.keys(STARTUP_FONTS)).toHaveLength(6);

    const skippedDefault = await ensureFontPresetLoaded('poppins');
    expect(skippedDefault).toBe(false);
    expect(loadAsync).not.toHaveBeenCalled();

    const loadedInter = await ensureFontPresetLoaded('inter');
    expect(loadedInter).toBe(true);
    expect(loadAsync).toHaveBeenCalledTimes(1);
    expect(loadAsync).toHaveBeenCalledWith(PRESET_FONT_ASSETS.inter);

    const secondInter = await ensureFontPresetLoaded('inter');
    expect(secondInter).toBe(false);
    expect(loadAsync).toHaveBeenCalledTimes(1);
  });

  it('unifies transaction feed limit, removes artificial splash delay, and gates widget sync', () => {
    const layoutSrc = readFileSync(join(MOBILE_ROOT, 'app', '_layout.tsx'), 'utf8');
    const widgetsSrc = readFileSync(join(MOBILE_ROOT, 'app', 'widgets.tsx'), 'utf8');
    const indexSrc = readFileSync(join(MOBILE_ROOT, 'app', 'index.tsx'), 'utf8');

    expect(layoutSrc).toContain('useFonts(STARTUP_FONTS)');
    expect(layoutSrc).toContain('useTransactionFeed({ limit: 200 })');
    expect(layoutSrc).not.toContain('useTransactionFeed({ limit: 150 })');
    expect(layoutSrc).toContain('getHomeWidgetStatus()');
    expect(layoutSrc).toContain('if (!hasPinnedWidgets) return null;');

    expect(widgetsSrc).toContain('useTransactionFeed({ limit: 200 })');
    expect(widgetsSrc).not.toContain('useTransactionFeed({ limit: 150 })');

    expect(indexSrc).not.toContain('480 - elapsed');
    expect(indexSrc).not.toContain('minWait');
  });
});
