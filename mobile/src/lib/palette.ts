import { useTheme } from '../design-system/ThemeProvider';
import { COLORS } from '../design-system/tokens';

/**
 * Legacy adapter: older screens import `usePalette()` for props that cannot take a className
 * (icon colours, switch tracks, chart series). Values now come from the single token file, so
 * there is no second palette to drift.
 */
export type Palette = {
  background: string;
  surface: string;
  surfaceVariant: string;
  onSurface: string;
  onBackground: string;
  onSurfaceVariant: string;
  outline: string;
  primary: string;
  primaryForeground: string;
  primarySoft: string;
  success: string;
  error: string;
  warning: string;
  info: string;
  income: string;
  expense: string;
  assets: string;
  liabilities: string;
  equity: string;
  investments: string;
  savings: string;
  charts: readonly string[];
  categories: readonly string[];
  isDark: boolean;
};

function build(theme: 'light' | 'dark' | 'amoled'): Palette {
  const colors = COLORS[theme];
  return {
    background: colors.background,
    surface: colors.card,
    surfaceVariant: colors.surfaceStrong,
    onSurface: colors.foreground,
    onBackground: colors.foreground,
    onSurfaceVariant: colors.mutedForeground,
    outline: colors.border,
    primary: colors.primary,
    primaryForeground: colors.onPrimary,
    primarySoft: colors.primarySoft,
    success: colors.income,
    error: colors.expense,
    warning: colors.warning,
    info: colors.info,
    income: colors.income,
    expense: colors.expense,
    assets: colors.assets,
    liabilities: colors.liabilities,
    equity: colors.equity,
    investments: colors.investments,
    savings: colors.savings,
    charts: colors.charts,
    categories: colors.categories,
    isDark: theme !== 'light',
  };
}

const PALETTES = { light: build('light'), dark: build('dark'), amoled: build('amoled') } as const;

export function usePalette(): Palette {
  const { theme } = useTheme();
  return PALETTES[theme];
}
