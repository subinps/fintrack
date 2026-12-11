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
  /** JetBrains Mono tabular figures — use for every number. */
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
 * Fluid screen-width factor: adapts smoothly from compact phones (320dp) through
 * standard phones (390-430dp) up to tablets & foldables (600-900dp) without clipping.
 */
export function screenFontScale(width = Dimensions.get('window').width, baseSize = 15): number {
  const safeWidth = width > 0 ? width : 390;
  if (safeWidth >= 600) {
    const tabletBump = Math.min(0.12, ((safeWidth - 600) / 300) * 0.08 + 0.04);
    return baseSize >= 24 ? 1 + tabletBump : 1 + tabletBump * 0.7;
  }
  if (safeWidth >= 385) return 1;
  if (baseSize >= 28) return Math.max(0.76, safeWidth / 405);
  if (baseSize >= 20) return Math.max(0.82, safeWidth / 395);
  return Math.max(0.88, safeWidth / 385);
}

/**
 * Scales fontSize, lineHeight, and tracking proportionally using device width,
 * user's dynamic text size choice, and clamped OS font scale.
 */
function scaledMetrics(
  scale: { size: number; lineHeight: number; tracking: number },
  multiplier: number,
  allow: boolean,
  screenWidth: number,
  userScale: number,
): { fontSize: number; lineHeight: number; letterSpacing: number } {
  const factor = (allow ? fontScaleFactor(multiplier) : 1) * screenFontScale(screenWidth, scale.size) * userScale;
  return {
    fontSize: Math.round(scale.size * factor * 10) / 10,
    lineHeight: Math.round(scale.lineHeight * factor * 10) / 10,
    letterSpacing: Math.round(scale.tracking * factor * 100) / 100,
  };
}

/** The same clamp `Text` applies, so inputs and labels grow together. */
export function fontScaleFactor(maxFontSizeMultiplier = 1.6): number {
  return Math.min(Math.max(PixelRatio.getFontScale(), 1), maxFontSizeMultiplier);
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
    maxFontSizeMultiplier = 1.6,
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
  const metrics = scaledMetrics(token, maxFontSizeMultiplier ?? 1.6, allowFontScaling ?? true, screenWidth, textScale);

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
