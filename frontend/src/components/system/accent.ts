export const ACCENT_STORAGE_KEY = 'fintrack.accent';
export const CUSTOM_ACCENT_STORAGE_KEY = 'fintrack.accent.custom';
export const PALETTE_STORAGE_KEY = 'fintrack.palette';

export const ACCENTS = [
  { id: 'azure', label: 'Azure (default)' },
  { id: 'copper', label: 'Copper (Vessa)' },
  { id: 'cobalt', label: 'Cobalt' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'pine', label: 'Pine' },
  { id: 'violet', label: 'Violet' },
  { id: 'cyan', label: 'Cyan' },
  { id: 'emerald', label: 'Emerald' },
  { id: 'rose', label: 'Rose' },
] as const;

export type PresetAccentId = (typeof ACCENTS)[number]['id'];
export type AccentId = PresetAccentId | 'custom';

export const PALETTES = [
  { id: 'void', label: 'Void', hint: 'True black, the house theme' },
  { id: 'graphite', label: 'Graphite', hint: 'Black canvas, lighter cards' },
  { id: 'navy', label: 'Navy', hint: 'Black with a blue cast' },
  { id: 'violet', label: 'Violet', hint: 'Black with a violet cast' },
] as const;

export type PaletteId = (typeof PALETTES)[number]['id'];

const CUSTOM_ACCENT_VARS = [
  '--primary',
  '--primary-foreground',
  '--primary-soft',
  '--primary-strong',
  '--primary-solid',
  '--ring',
  '--feature-blue-from',
  '--feature-blue-to',
];

export function isAccentId(value: string | null): value is AccentId {
  return value === 'custom' || ACCENTS.some((accent) => accent.id === value);
}

export function isPaletteId(value: string | null): value is PaletteId {
  return PALETTES.some((palette) => palette.id === value);
}

export function readStoredAccent(): AccentId {
  try {
    const stored = localStorage.getItem(ACCENT_STORAGE_KEY);
    return isAccentId(stored) ? stored : 'azure';
  } catch {
    return 'azure';
  }
}

export function readStoredCustomHex(): string {
  try {
    return localStorage.getItem(CUSTOM_ACCENT_STORAGE_KEY) ?? '#1A8CF0';
  } catch {
    return '#1A8CF0';
  }
}

export function readStoredPalette(): PaletteId {
  try {
    const stored = localStorage.getItem(PALETTE_STORAGE_KEY);
    return isPaletteId(stored) ? stored : 'void';
  } catch {
    return 'void';
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const int = parseInt(match[1], 16);
  const r = ((int >> 16) & 255) / 255;
  const g = ((int >> 8) & 255) / 255;
  const b = (int & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;
  let h = 0;
  if (delta !== 0) {
    if (max === r) h = 60 * (((g - b) / delta) % 6);
    else if (max === g) h = 60 * ((b - r) / delta + 2);
    else h = 60 * ((r - g) / delta + 4);
  }
  if (h < 0) h += 360;
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  return { h, s: s * 100, l: l * 100 };
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let rgb: [number, number, number];
  if (hp < 1) rgb = [c, x, 0];
  else if (hp < 2) rgb = [x, c, 0];
  else if (hp < 3) rgb = [0, c, x];
  else if (hp < 4) rgb = [0, x, c];
  else if (hp < 5) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  const m = ln - c / 2;
  return [rgb[0] + m, rgb[1] + m, rgb[2] + m];
}

function relativeLuminance(rgb: [number, number, number]) {
  const [r, g, b] = rgb.map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: number, b: number) {
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Move lightness until the accent clears 4.5:1 against the theme's card surface. */
function accessibleLightness(h: number, s: number, l: number, isDark: boolean) {
  const surface = isDark ? 0.003 : 1;
  let candidate = clamp(l, isDark ? 48 : 24, isDark ? 88 : 58);
  for (let step = 0; step < 64; step += 1) {
    const lum = relativeLuminance(hslToRgb(h, s, candidate));
    if (contrastRatio(lum, surface) >= 4.5) break;
    candidate = clamp(candidate + (isDark ? 1 : -1), isDark ? 20 : 14, 92);
  }
  return candidate;
}

/** Filled CTAs carry a white label, so their fill must clear 4.5:1 against white. */
function solidLightness(h: number, s: number, l: number) {
  let candidate = clamp(l, 8, 54);
  for (let step = 0; step < 64; step += 1) {
    const lum = relativeLuminance(hslToRgb(h, s, candidate));
    if (contrastRatio(lum, 1) >= 4.5) break;
    candidate = clamp(candidate - 1, 6, 60);
  }
  return candidate;
}

function persist(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: the choice simply does not persist */
  }
}

/** Applies one accent token set to <html>; everything reads --primary from there. */
export function applyAccent(id: AccentId, customHex?: string, darkOverride?: boolean) {
  const root = document.documentElement;
  CUSTOM_ACCENT_VARS.forEach((name) => root.style.removeProperty(name));
  root.removeAttribute('data-accent');
  const isDark = darkOverride ?? root.classList.contains('dark');

  if (id === 'custom') {
    const hex = customHex ?? readStoredCustomHex();
    const hsl = hexToHsl(hex);
    if (!hsl) {
      applyAccent('azure');
      return;
    }
    const lightness = accessibleLightness(hsl.h, hsl.s, hsl.l, isDark);
    const primaryLum = relativeLuminance(hslToRgb(hsl.h, hsl.s, lightness));
    const onLight = contrastRatio(primaryLum, 1) >= contrastRatio(primaryLum, 0.01);
    const h = hsl.h.toFixed(0);
    const s = hsl.s.toFixed(0);
    const solid = solidLightness(hsl.h, hsl.s, hsl.l);
    root.dataset.accent = 'custom';
    root.style.setProperty('--primary', `${h} ${s}% ${lightness.toFixed(0)}%`);
    root.style.setProperty('--ring', `${h} ${s}% ${lightness.toFixed(0)}%`);
    root.style.setProperty('--primary-foreground', onLight ? '0 0% 100%' : `${h} 100% 8%`);
    root.style.setProperty('--primary-soft', isDark ? `${h} 45% 14%` : `${h} 85% 94%`);
    root.style.setProperty('--primary-strong', isDark ? `${h} 100% 84%` : `${h} 65% 30%`);
    root.style.setProperty('--primary-solid', `${h} ${s}% ${solid.toFixed(0)}%`);
    root.style.setProperty('--feature-blue-from', `${h} ${s}% ${isDark ? 50 : 42}%`);
    root.style.setProperty('--feature-blue-to', `${h} ${s}% ${isDark ? 41 : 32}%`);
    persist(ACCENT_STORAGE_KEY, 'custom');
    persist(CUSTOM_ACCENT_STORAGE_KEY, `#${hex.replace('#', '').toUpperCase()}`);
    return;
  }

  if (id !== 'azure') root.dataset.accent = id;
  persist(ACCENT_STORAGE_KEY, id);
}

/** Applies one surface palette; void is the default true-black canvas and needs no attribute. */
export function applyPalette(id: PaletteId) {
  const root = document.documentElement;
  if (id === 'void') delete root.dataset.palette;
  else root.dataset.palette = id;
  persist(PALETTE_STORAGE_KEY, id);
}

/** Called on boot and whenever the theme flips so a custom accent stays readable. */
export function applyStoredAppearance() {
  const accent = readStoredAccent();
  applyPalette(readStoredPalette());
  if (accent === 'custom') applyAccent('custom', readStoredCustomHex());
  else applyAccent(accent);
}
