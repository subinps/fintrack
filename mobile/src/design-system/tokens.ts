/**
 * fynd.money design tokens - the only place colour, type, spacing, radius, motion and elevation
 * are defined. The HSL triples below mirror `frontend/src/index.css` (OLED Void). `theme.test.ts`
 * parses the web token file and fails when the two drift, so change both together.
 *
 * Themes: `light` and `dark` copy the web palettes 1:1. `amoled` is the same dark palette with a
 * true-black canvas and tonal surfaces instead of card fills and hairlines.
 */
export type Hsl = readonly [number, number, number];

const hsl = (h: number, s: number, l: number): Hsl => [h, s, l];

const WEB_LIGHT = {
  background: hsl(220, 20, 94),
  foreground: hsl(222, 47, 8),
  card: hsl(0, 0, 100),
  popover: hsl(0, 0, 100),
  surface: hsl(220, 18, 97),
  surfaceStrong: hsl(220, 16, 90),
  primary: hsl(18, 72, 38),
  onPrimary: hsl(0, 0, 100),
  primarySoft: hsl(20, 80, 94),
  primaryStrong: hsl(18, 76, 28),
  primarySolid: hsl(18, 72, 38),
  secondary: hsl(220, 18, 94),
  muted: hsl(220, 18, 94),
  mutedForeground: hsl(217, 14, 38),
  accent: hsl(220, 22, 93),
  income: hsl(158, 74, 27),
  onIncome: hsl(0, 0, 100),
  expense: hsl(351, 74, 44),
  onExpense: hsl(0, 0, 100),
  assets: hsl(207, 80, 38),
  liabilities: hsl(35, 92, 32),
  equity: hsl(258, 60, 46),
  investments: hsl(188, 90, 26),
  savings: hsl(83, 65, 30),
  info: hsl(199, 85, 32),
  warning: hsl(35, 92, 32),
  onWarning: hsl(0, 0, 100),
  border: hsl(220, 14, 90),
  borderStrong: hsl(220, 14, 80),
  input: hsl(220, 16, 85),
  ring: hsl(18, 72, 38),
  headerIcon: hsl(220, 16, 92),
} as const;

const WEB_DARK = {
  background: hsl(222, 24, 3),
  foreground: hsl(0, 0, 100),
  card: hsl(222, 18, 8),
  popover: hsl(222, 18, 11),
  surface: hsl(222, 20, 5),
  surfaceStrong: hsl(222, 16, 13),
  primary: hsl(20, 100, 74),
  onPrimary: hsl(18, 85, 9),
  primarySoft: hsl(18, 46, 14),
  primaryStrong: hsl(22, 100, 86),
  primarySolid: hsl(18, 72, 40),
  secondary: hsl(222, 16, 11),
  muted: hsl(222, 16, 10),
  mutedForeground: hsl(215, 20, 65),
  accent: hsl(222, 16, 14),
  income: hsl(158, 64, 52),
  onIncome: hsl(160, 100, 6),
  expense: hsl(351, 94, 71),
  onExpense: hsl(350, 100, 8),
  assets: hsl(198, 93, 60),
  liabilities: hsl(43, 96, 56),
  equity: hsl(255, 92, 76),
  investments: hsl(188, 86, 53),
  savings: hsl(83, 78, 55),
  info: hsl(198, 93, 60),
  warning: hsl(43, 96, 56),
  onWarning: hsl(43, 100, 8),
  border: hsl(222, 14, 12),
  borderStrong: hsl(222, 14, 20),
  input: hsl(222, 14, 17),
  ring: hsl(20, 100, 74),
  headerIcon: hsl(222, 18, 10),
} as const;

/** True black, tonal elevation: cards float via deep obsidian tint with zero grey outlines. */
const AMOLED = {
  ...WEB_DARK,
  background: hsl(0, 0, 0),
  card: hsl(220, 22, 6),
  popover: hsl(220, 20, 9),
  surface: hsl(220, 22, 4),
  surfaceStrong: hsl(220, 18, 11),
  secondary: hsl(220, 18, 8),
  muted: hsl(220, 18, 7),
  accent: hsl(220, 18, 12),
  border: hsl(220, 18, 10),
  borderStrong: hsl(220, 16, 18),
  input: hsl(220, 18, 14),
  headerIcon: hsl(220, 18, 9),
} as const;

export type ThemeName = 'light' | 'dark' | 'amoled';

export type Palette = { readonly [K in keyof typeof WEB_DARK]: Hsl } & {
  charts: readonly Hsl[];
  categories: readonly Hsl[];
};

const CHART_DARK: readonly Hsl[] = [
  hsl(208, 88, 52),
  hsl(188, 86, 53),
  hsl(255, 92, 76),
  hsl(330, 81, 70),
  hsl(43, 96, 56),
  hsl(158, 64, 52),
  hsl(25, 95, 61),
  hsl(234, 89, 74),
];

const CHART_LIGHT: readonly Hsl[] = [
  hsl(208, 85, 43),
  hsl(188, 90, 30),
  hsl(258, 60, 46),
  hsl(351, 74, 44),
  hsl(35, 92, 32),
  hsl(158, 74, 27),
  hsl(25, 90, 42),
  hsl(234, 60, 48),
];

const CATEGORIES_DARK: readonly Hsl[] = [
  hsl(208, 88, 52),
  hsl(258, 88, 66),
  hsl(188, 86, 53),
  hsl(330, 81, 70),
  hsl(43, 96, 56),
  hsl(158, 64, 52),
  hsl(25, 95, 61),
  hsl(234, 89, 74),
  hsl(350, 89, 60),
  hsl(291, 93, 71),
  hsl(83, 78, 55),
  hsl(172, 66, 50),
];

const CATEGORIES_LIGHT: readonly Hsl[] = [
  hsl(208, 85, 43),
  hsl(258, 60, 46),
  hsl(188, 90, 30),
  hsl(351, 74, 44),
  hsl(35, 92, 32),
  hsl(158, 74, 27),
  hsl(25, 90, 42),
  hsl(234, 60, 48),
  hsl(340, 70, 40),
  hsl(291, 60, 40),
  hsl(83, 65, 30),
  hsl(172, 66, 30),
];

export const RAW_PALETTES: Record<ThemeName, Palette> = {
  light: { ...WEB_LIGHT, charts: CHART_LIGHT, categories: CATEGORIES_LIGHT },
  dark: { ...WEB_DARK, charts: CHART_DARK, categories: CATEGORIES_DARK },
  amoled: { ...AMOLED, charts: CHART_DARK, categories: CATEGORIES_DARK },
};

function channel(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/** HSL triple -> `#rrggbb`. React Native styles need concrete strings, not CSS variables. */
export function hex(pair: Hsl): string {
  const [h, s, l] = pair;
  const sat = s / 100;
  const light = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) =>
    light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x: number) => channel(f(x) * 255).toString(16).padStart(2, '0');
  return `#${to(0)}${to(8)}${to(4)}`;
}

/** `#rrggbb` + alpha -> `rgba()`. Used for scrims, chart gradients and wash fills. */
export function alpha(color: string, opacity: number): string {
  const value = color.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, opacity))})`;
}

export type Colors = { readonly [K in keyof Palette]: Palette[K] extends Hsl ? string : readonly string[] } & {
  readonly name: ThemeName;
};

export function buildColors(name: ThemeName): Colors {
  const palette = RAW_PALETTES[name];
  const out: Record<string, unknown> = { name };
  for (const key of Object.keys(palette) as (keyof Palette)[]) {
    const value = palette[key] as Hsl | readonly Hsl[];
    // A colour is a triple `[h, s, l]`; chart and category palettes are arrays of triples.
    // Only the second shape may be mapped, so test the first element rather than the outer array.
    out[key] = Array.isArray(value[0])
      ? (value as readonly Hsl[]).map((triple) => hex(triple))
      : hex(value as Hsl);
  }
  return out as Colors;
}

export const COLORS: Record<ThemeName, Colors> = {
  light: buildColors('light'),
  dark: buildColors('dark'),
  amoled: buildColors('amoled'),
};

export type AccentId = 'copper' | 'cobalt' | 'emerald' | 'violet' | 'amber' | 'rose' | 'teal';

export interface AccentPreset {
  id: AccentId;
  label: string;
  swatch: string;
  light: {
    primary: Hsl;
    primaryStrong: Hsl;
    primarySoft: Hsl;
    primarySolid: Hsl;
    ring: Hsl;
  };
  dark: {
    primary: Hsl;
    primaryStrong: Hsl;
    primarySoft: Hsl;
    primarySolid: Hsl;
    ring: Hsl;
  };
}

export const ACCENT_PRESETS: readonly AccentPreset[] = [
  {
    id: 'copper',
    label: 'Copper',
    swatch: '#C2592B',
    light: {
      primary: hsl(18, 72, 38),
      primaryStrong: hsl(18, 76, 28),
      primarySoft: hsl(20, 80, 94),
      primarySolid: hsl(18, 72, 38),
      ring: hsl(18, 72, 38),
    },
    dark: {
      primary: hsl(20, 100, 74),
      primaryStrong: hsl(22, 100, 86),
      primarySoft: hsl(18, 46, 14),
      primarySolid: hsl(18, 72, 40),
      ring: hsl(20, 100, 74),
    },
  },
  {
    id: 'cobalt',
    label: 'Cobalt',
    swatch: '#1674D6',
    light: {
      primary: hsl(208, 85, 43),
      primaryStrong: hsl(208, 90, 30),
      primarySoft: hsl(208, 100, 95),
      primarySolid: hsl(208, 76, 43),
      ring: hsl(18, 72, 38),
    },
    dark: {
      primary: hsl(208, 88, 52),
      primaryStrong: hsl(207, 89, 73),
      primarySoft: hsl(210, 62, 10),
      primarySolid: hsl(208, 76, 43),
      ring: hsl(20, 100, 74),
    },
  },
  {
    id: 'emerald',
    label: 'Emerald',
    swatch: '#10B981',
    light: {
      primary: hsl(160, 78, 34),
      primaryStrong: hsl(160, 84, 24),
      primarySoft: hsl(156, 70, 93),
      primarySolid: hsl(160, 78, 34),
      ring: hsl(160, 78, 34),
    },
    dark: {
      primary: hsl(158, 72, 48),
      primaryStrong: hsl(156, 78, 68),
      primarySoft: hsl(162, 58, 11),
      primarySolid: hsl(160, 72, 38),
      ring: hsl(158, 72, 48),
    },
  },
  {
    id: 'violet',
    label: 'Indigo',
    swatch: '#7C5CFF',
    light: {
      primary: hsl(252, 78, 54),
      primaryStrong: hsl(252, 82, 38),
      primarySoft: hsl(252, 95, 95),
      primarySolid: hsl(252, 75, 52),
      ring: hsl(252, 78, 54),
    },
    dark: {
      primary: hsl(252, 88, 66),
      primaryStrong: hsl(252, 92, 78),
      primarySoft: hsl(252, 50, 14),
      primarySolid: hsl(252, 74, 56),
      ring: hsl(252, 88, 66),
    },
  },
  {
    id: 'teal',
    label: 'Ocean',
    swatch: '#06B6D4',
    light: {
      primary: hsl(188, 86, 34),
      primaryStrong: hsl(188, 90, 24),
      primarySoft: hsl(188, 92, 93),
      primarySolid: hsl(188, 82, 36),
      ring: hsl(188, 86, 34),
    },
    dark: {
      primary: hsl(188, 86, 52),
      primaryStrong: hsl(188, 90, 72),
      primarySoft: hsl(190, 62, 11),
      primarySolid: hsl(188, 78, 42),
      ring: hsl(188, 86, 52),
    },
  },
  {
    id: 'amber',
    label: 'Gold',
    swatch: '#F59E0B',
    light: {
      primary: hsl(34, 92, 38),
      primaryStrong: hsl(32, 96, 26),
      primarySoft: hsl(40, 100, 93),
      primarySolid: hsl(34, 88, 40),
      ring: hsl(34, 92, 38),
    },
    dark: {
      primary: hsl(38, 95, 54),
      primaryStrong: hsl(42, 96, 72),
      primarySoft: hsl(36, 58, 12),
      primarySolid: hsl(36, 86, 44),
      ring: hsl(38, 95, 54),
    },
  },
  {
    id: 'rose',
    label: 'Coral',
    swatch: '#F43F5E',
    light: {
      primary: hsl(346, 78, 46),
      primaryStrong: hsl(346, 84, 34),
      primarySoft: hsl(346, 95, 95),
      primarySolid: hsl(346, 76, 46),
      ring: hsl(346, 78, 46),
    },
    dark: {
      primary: hsl(346, 86, 62),
      primaryStrong: hsl(346, 92, 76),
      primarySoft: hsl(346, 52, 13),
      primarySolid: hsl(346, 74, 52),
      ring: hsl(346, 86, 62),
    },
  },
] as const;

export function applyAccent(base: Colors, accentId: AccentId, themeName: ThemeName): Colors {
  if (accentId === 'copper') return base;
  const preset = ACCENT_PRESETS.find((item) => item.id === accentId);
  if (!preset) return base;
  const variant = themeName === 'light' ? preset.light : preset.dark;
  return {
    ...base,
    primary: hex(variant.primary),
    primaryStrong: hex(variant.primaryStrong),
    primarySoft: hex(variant.primarySoft),
    primarySolid: hex(variant.primarySolid),
    ring: hex(variant.ring),
  };
}

/** Poppins carries UI text & crisp KPI figures by default. */
export const fontFamily = {
  regular: 'Poppins_400Regular',
  medium: 'Poppins_500Medium',
  semibold: 'Poppins_600SemiBold',
  bold: 'Poppins_700Bold',
  mono: 'Poppins_600SemiBold',
  monoSemibold: 'Poppins_700Bold',
} as const;

export type FontPreset = 'poppins' | 'dmsans' | 'jakarta' | 'inter' | 'lexend' | 'system';

export interface FontSet {
  regular?: string;
  medium?: string;
  semibold?: string;
  bold?: string;
  mono: string;
  monoSemibold: string;
}

export const FONT_PRESETS: readonly {
  id: FontPreset;
  label: string;
  tagline: string;
  set: FontSet;
}[] = [
  {
    id: 'poppins',
    label: 'Poppins',
    tagline: 'Friendly geometric sans with crisp rounded figures',
    set: {
      regular: 'Poppins_400Regular',
      medium: 'Poppins_500Medium',
      semibold: 'Poppins_600SemiBold',
      bold: 'Poppins_700Bold',
      mono: 'Poppins_600SemiBold',
      monoSemibold: 'Poppins_700Bold',
    },
  },
  {
    id: 'dmsans',
    label: 'DM Sans',
    tagline: 'Clean geometric card sans with tabular figures',
    set: {
      regular: 'DMSans_400Regular',
      medium: 'DMSans_500Medium',
      semibold: 'DMSans_600SemiBold',
      bold: 'DMSans_700Bold',
      mono: 'DMSans_600SemiBold',
      monoSemibold: 'DMSans_700Bold',
    },
  },
  {
    id: 'jakarta',
    label: 'Jakarta',
    tagline: 'Sharp modern fintech sans',
    set: {
      regular: 'PlusJakartaSans_400Regular',
      medium: 'PlusJakartaSans_500Medium',
      semibold: 'PlusJakartaSans_600SemiBold',
      bold: 'PlusJakartaSans_700Bold',
      mono: 'JetBrainsMono_500Medium',
      monoSemibold: 'JetBrainsMono_600SemiBold',
    },
  },
  {
    id: 'inter',
    label: 'Inter',
    tagline: 'Crisp high-density UI face',
    set: {
      regular: 'Inter_400Regular',
      medium: 'Inter_500Medium',
      semibold: 'Inter_600SemiBold',
      bold: 'Inter_700Bold',
      mono: 'JetBrainsMono_500Medium',
      monoSemibold: 'JetBrainsMono_600SemiBold',
    },
  },
  {
    id: 'lexend',
    label: 'Lexend',
    tagline: 'Wide effortless reading',
    set: {
      regular: 'Lexend_400Regular',
      medium: 'Lexend_500Medium',
      semibold: 'Lexend_600SemiBold',
      bold: 'Lexend_700Bold',
      mono: 'JetBrainsMono_500Medium',
      monoSemibold: 'JetBrainsMono_600SemiBold',
    },
  },
  {
    id: 'system',
    label: 'System',
    tagline: 'Native device font',
    set: {
      regular: undefined,
      medium: undefined,
      semibold: undefined,
      bold: undefined,
      mono: 'JetBrainsMono_500Medium',
      monoSemibold: 'JetBrainsMono_600SemiBold',
    },
  },
] as const;

export function resolveFontSet(preset: FontPreset): FontSet {
  return FONT_PRESETS.find((item) => item.id === preset)?.set ?? FONT_PRESETS[0].set;
}

export type TextRole = 'display' | 'h1' | 'h2' | 'h3' | 'title' | 'body' | 'label' | 'caption' | 'eyebrow';

/** Material-calibrated fintech type ramp (`11 -> 12 -> 13 -> 14 -> 15 -> 17 -> 20 -> 24 -> 30`). */
export const typeScale: Record<
  TextRole,
  {
    size: number;
    lineHeight: number;
    tracking: number;
    family: string;
    weightRole: 'regular' | 'medium' | 'semibold' | 'bold';
    weight?: '400' | '500' | '600' | '700';
  }
> = {
  display: { size: 30, lineHeight: 36, tracking: -0.8, family: fontFamily.bold, weightRole: 'bold', weight: '700' },
  h1: { size: 24, lineHeight: 30, tracking: -0.5, family: fontFamily.bold, weightRole: 'bold', weight: '700' },
  h2: { size: 20, lineHeight: 26, tracking: -0.3, family: fontFamily.semibold, weightRole: 'semibold', weight: '600' },
  h3: { size: 17, lineHeight: 23, tracking: -0.15, family: fontFamily.semibold, weightRole: 'semibold', weight: '600' },
  title: { size: 15, lineHeight: 21, tracking: -0.05, family: fontFamily.semibold, weightRole: 'semibold', weight: '600' },
  body: { size: 14, lineHeight: 20, tracking: 0, family: fontFamily.regular, weightRole: 'regular', weight: '400' },
  label: { size: 13, lineHeight: 18, tracking: 0.1, family: fontFamily.medium, weightRole: 'medium', weight: '500' },
  caption: { size: 12, lineHeight: 16, tracking: 0.15, family: fontFamily.medium, weightRole: 'medium', weight: '500' },
  eyebrow: { size: 11, lineHeight: 15, tracking: 0.6, family: fontFamily.semibold, weightRole: 'semibold', weight: '600' },
};

export const figures = {
  display: { size: 30, lineHeight: 36, tracking: -0.8, family: fontFamily.monoSemibold, weightRole: 'monoSemibold' as const },
  h1: { size: 24, lineHeight: 30, tracking: -0.5, family: fontFamily.monoSemibold, weightRole: 'monoSemibold' as const },
  h2: { size: 20, lineHeight: 26, tracking: -0.3, family: fontFamily.monoSemibold, weightRole: 'monoSemibold' as const },
  title: { size: 15, lineHeight: 21, tracking: -0.05, family: fontFamily.mono, weightRole: 'mono' as const },
  body: { size: 14, lineHeight: 20, tracking: 0, family: fontFamily.mono, weightRole: 'mono' as const },
  caption: { size: 12, lineHeight: 16, tracking: 0.1, family: fontFamily.mono, weightRole: 'mono' as const },
} as const;

/** 4px base grid. */
export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 40,
  giant: 56,
} as const;

/** Modal scrim. Kept outside `Palette` because it is theme-independent and the web token
 *  parity test only knows about palette keys. */
export const scrim = 'rgba(0, 0, 0, 1)';

export const radius = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 22,
  xl: 28,
  pill: 999,
} as const;

export const motion = {
  quick: 120,
  base: 220,
  layout: 280,
  easeOut: [0.22, 1, 0.36, 1] as const,
  easeEmphasized: [0.2, 0, 0, 1] as const,
  spring: { damping: 22, stiffness: 290, mass: 0.85 },
  softSpring: { damping: 25, stiffness: 210, mass: 0.9 },
  pressSpring: { damping: 20, stiffness: 520, mass: 0.6 },
  navSpring: { damping: 29, stiffness: 390, mass: 0.78 },
  sheetSpring: { damping: 28, stiffness: 330, mass: 0.82 },
  dialogSpring: { damping: 24, stiffness: 360, mass: 0.8 },
} as const;

export const hit = {
  min: 48,
  icon: 48,
} as const;

export function switchColors(colors: Colors, dark: boolean, value: boolean) {
  return {
    trackColor: { false: colors.surfaceStrong, true: colors.primarySolid },
    thumbColor: value ? colors.onPrimary : dark ? colors.foreground : colors.card,
  };
}

/**
 * Bottom scroll clearance so the last row can scroll clear of the floating
 * controls. Tab scenes stack the Add FAB (16 offset + 56 tall) and the
 * floating AI button above it (about 150 top edge); stack screens only carry
 * the AI button (about 92 top edge plus safe area). Tester evidence: rows,
 * figures and Delete buttons sat under both buttons on every main tab.
 */
export const floatingClearance = {
  tab: 168,
  stack: 112,
} as const;

export function elevation(name: ThemeName, level: 1 | 2): {
  shadowColor: string;
  shadowOpacity: number;
  shadowRadius: number;
  shadowOffset: { width: number; height: number };
  elevation: number;
} {
  const dark = name !== 'light';
  return {
    shadowColor: '#000000',
    shadowOpacity: dark ? (level === 1 ? 0.5 : 0.65) : level === 1 ? 0.08 : 0.14,
    shadowRadius: level === 1 ? 4 : 18,
    shadowOffset: { width: 0, height: level === 1 ? 2 : 10 },
    elevation: dark ? (level === 1 ? 3 : 10) : level === 1 ? 2 : 8,
  };
}

/**
 * Resolves an Ionicons `-outline` icon name to its solid filled counterpart when active/selected,
 * safely keeping the original icon if no filled variant exists in glyphMap.
 */
export function resolveSelectedIcon(
  name: string,
  selected: boolean,
  glyphMap?: Record<string, unknown>,
): string {
  if (!selected || !name.endsWith('-outline')) return name;
  const filled = name.slice(0, -8);
  if (glyphMap && !(filled in glyphMap)) return name;
  return filled;
}
