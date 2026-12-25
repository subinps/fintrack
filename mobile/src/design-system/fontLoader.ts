import { loadAsync } from 'expo-font';
import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
} from '@expo-google-fonts/poppins';
import {
  DMSans_400Regular,
  DMSans_500Medium,
  DMSans_600SemiBold,
  DMSans_700Bold,
} from '@expo-google-fonts/dm-sans';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  Lexend_400Regular,
  Lexend_500Medium,
  Lexend_600SemiBold,
  Lexend_700Bold,
} from '@expo-google-fonts/lexend';
import {
  JetBrainsMono_500Medium,
  JetBrainsMono_600SemiBold,
} from '@expo-google-fonts/jetbrains-mono';
import type { FontPreset } from './tokens';

/** Only the default sans family + tabular mono numerals block first render. */
export const STARTUP_FONTS: Record<string, number> = {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
  JetBrainsMono_500Medium,
  JetBrainsMono_600SemiBold,
};

export const PRESET_FONT_ASSETS: Record<FontPreset, Record<string, number>> = {
  poppins: {},
  system: {},
  dmsans: {
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
    DMSans_700Bold,
  },
  jakarta: {
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  },
  inter: {
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  },
  lexend: {
    Lexend_400Regular,
    Lexend_500Medium,
    Lexend_600SemiBold,
    Lexend_700Bold,
  },
};

const loadedPresets = new Set<FontPreset>(['poppins', 'system']);
const inflightPresets = new Map<FontPreset, Promise<boolean>>();

export function resetFontLoaderCacheForTest() {
  loadedPresets.clear();
  loadedPresets.add('poppins');
  loadedPresets.add('system');
  inflightPresets.clear();
}

export function ensureFontPresetLoaded(preset: FontPreset): Promise<boolean> {
  if (loadedPresets.has(preset)) return Promise.resolve(false);
  const existing = inflightPresets.get(preset);
  if (existing) return existing;

  const assets = PRESET_FONT_ASSETS[preset];
  if (!assets || Object.keys(assets).length === 0) {
    loadedPresets.add(preset);
    return Promise.resolve(false);
  }

  const job = loadAsync(assets)
    .then(() => {
      loadedPresets.add(preset);
      return true;
    })
    .finally(() => {
      inflightPresets.delete(preset);
    });
  inflightPresets.set(preset, job);
  return job;
}

export async function ensureAllFontPresetsLoaded(): Promise<void> {
  await Promise.all(
    (Object.keys(PRESET_FONT_ASSETS) as FontPreset[]).map((preset) =>
      ensureFontPresetLoaded(preset).catch(() => false),
    ),
  );
}
