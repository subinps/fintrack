import React from 'react';
import {
  ColorValue,
  Dimensions,
  PixelRatio,
  StyleProp,
  Text as RNText,
  TextProps,
  TextStyle,
} from 'react-native';
import { useTheme } from './ThemeProvider';
import { figures, typeScale, TextRole } from './tokens';

export type Tone =
  | 'default'
  | 'muted'
  | 'subtle'
  | 'primary'
  | 'strong'
  | 'income'
  | 'expense'
  | 'assets'
  | 'liabilities'
  | 'equity'
  | 'investments'
  | 'savings'
  | 'warning'
  | 'onInverse';

export interface AppTextProps extends TextProps {
  variant?: TextRole;
  tone?: Tone;
  /** JetBrains Mono tabular figures - use for every number. */
  tabular?: boolean;
  monoSize?: keyof typeof figures;
  weight?: TextStyle['fontWeight'];
  align?: TextStyle['textAlign'];
  color?: ColorValue;
}

export function useTextColor(tone: Tone = 'default'): string {
  const { colors } = useTheme();
  switch (tone) {
    case 'muted':
      return colors.mutedForeground;
    case 'subtle':
      return colors.borderStrong;
    case 'primary':
      return colors.primary;
    case 'strong':
      return colors.primaryStrong;
    case 'income':
      return colors.income;
    case 'expense':
      return colors.expense;
    case 'assets':
      return colors.assets;
    case 'liabilities':
      return colors.liabilities;
    case 'equity':
      return colors.equity;
    case 'investments':
      return colors.investments;
    case 'savings':
      return colors.savings;
    case 'warning':
      return colors.warning;
    case 'onInverse':
      return colors.background;
    default:
      return colors.foreground;
  }
}

/**
 * Fluid screen-width factor: keeps typography balanced from compact 320dp phones through
 * standard 390–430dp phones up to tablets/foldables without extreme jumps.
 */
export function screenFontScale(width = Dimensions.get('window').width, baseSize = 14): number {
  const safeWidth = width > 0 ? width : 390;
  if (safeWidth >= 600) {
    const tabletBump = Math.min(0.08, ((safeWidth - 600) / 360) * 0.05 + 0.03);
    return baseSize >= 22 ? 1 + tabletBump * 0.65 : 1 + tabletBump;
  }
  if (safeWidth >= 365) return 1;
  if (baseSize >= 22) return Math.max(0.88, safeWidth / 385);
  return Math.max(0.93, safeWidth / 375);
}

/**
 * Unified font metric calculator with capped combined OS + user text scale and non-linear
 * dampening on large display headings so cards stay calm and balanced.
 */
export function computeScaledFontMetrics(
  scale: { size: number; lineHeight: number; tracking: number },
  options?: {
    maxMultiplier?: number;
    allowFontScaling?: boolean;
    screenWidth?: number;
    userScale?: number;
    minFontSize?: number;
  },
): { fontSize: number; lineHeight: number; letterSpacing: number } {
  const allow = options?.allowFontScaling ?? true;
  const maxMultiplier = Math.min(options?.maxMultiplier ?? 1.28, 1.32);
  const screenWidth = options?.screenWidth ?? Dimensions.get('window').width;
  const userScale = options?.userScale ?? 1;
  const minFontSize = options?.minFontSize ?? 10.5;

  const rawOs = allow ? Math.min(Math.max(PixelRatio.getFontScale(), 0.9), maxMultiplier) : 1;
  const combinedAccess = Math.min(Math.max(rawOs * userScale, 0.88), allow ? maxMultiplier : 1.08);

  // Dampen upward scaling on large titles/hero figures so headlines stay proportional to body text.
  const responsiveAccess =
    combinedAccess > 1
      ? scale.size >= 22
        ? 1 + (combinedAccess - 1) * 0.45
        : scale.size >= 17
          ? 1 + (combinedAccess - 1) * 0.72
          : combinedAccess
      : combinedAccess;

  const factor = responsiveAccess * screenFontScale(screenWidth, scale.size);
  const fontSize = Math.max(minFontSize, Math.round(scale.size * factor * 10) / 10);
  const lineHeight = Math.max(
    Math.round((fontSize + 3) * 10) / 10,
    Math.round(scale.lineHeight * factor * 10) / 10,
  );
  return {
    fontSize,
    lineHeight,
    letterSpacing: Math.round(scale.tracking * factor * 100) / 100,
  };
}

export function useScaledTextMetrics(
  role: TextRole = 'body',
  options?: { tabular?: boolean; maxMultiplier?: number; allowFontScaling?: boolean; minFontSize?: number },
) {
  const { screenWidth, textScale } = useTheme();
  const base = options?.tabular
    ? figures[(role as keyof typeof figures) ?? 'body'] ?? figures.body
    : typeScale[role];
  return computeScaledFontMetrics(base, {
    screenWidth,
    userScale: textScale,
    maxMultiplier: options?.maxMultiplier,
    allowFontScaling: options?.allowFontScaling,
    minFontSize: options?.minFontSize,
  });
}

/** Combined OS + app font scale without dampening, used for layout stacking decisions. */
export function effectiveFontScale(userScale = 1, allowFontScaling = true): number {
  const os = allowFontScaling ? PixelRatio.getFontScale() : 1;
  return Math.max(os * userScale, 0.88);
}

/** The same clamped accessibility scale factor applied safely across inputs and chrome. */
export function fontScaleFactor(maxFontSizeMultiplier = 1.28): number {
  return Math.min(Math.max(PixelRatio.getFontScale(), 0.92), maxFontSizeMultiplier);
}

export const Text = React.forwardRef<RNText, AppTextProps>(function Text(
  {
    variant = 'body',
    tone = 'default',
    tabular = false,
    monoSize,
    weight,
    align,
    color,
    style,
    maxFontSizeMultiplier = 1.28,
    allowFontScaling = true,
    ...rest
  },
  ref,
) {
  const colorValue = useTextColor(tone);
  const { screenWidth, fonts, textScale } = useTheme();
  const useMono = Boolean(tabular || monoSize);
  const token = useMono
    ? figures[(monoSize ?? (variant as keyof typeof figures)) as keyof typeof figures] ?? figures.body
    : typeScale[variant];
  const resolvedFamily = useMono ? fonts[token.weightRole as 'mono' | 'monoSemibold'] : fonts[token.weightRole as 'regular' | 'medium' | 'semibold' | 'bold'];
  const metrics = computeScaledFontMetrics(token, {
    maxMultiplier: maxFontSizeMultiplier ?? 1.28,
    allowFontScaling: allowFontScaling ?? true,
    screenWidth,
    userScale: textScale,
  });

  return (
    <RNText
      ref={ref}
      allowFontScaling={false}
      style={[
        {
          ...(resolvedFamily ? { fontFamily: resolvedFamily } : null),
          fontSize: metrics.fontSize,
          lineHeight: metrics.lineHeight,
          letterSpacing: metrics.letterSpacing,
          color: color ?? colorValue,
          fontWeight: weight ?? (!resolvedFamily && 'weight' in token ? token.weight : undefined),
          fontVariant: useMono ? ['tabular-nums'] : undefined,
          textAlign: align,
        },
        style,
      ]}
      {...rest}
    />
  );
});
