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
 * Responsive screen-width factor so display figures and titles scale smoothly on narrower phones
 * (~320-380dp) without clipping or overflowing cards, while keeping >=400dp screens crisp.
 */
export function screenFontScale(width = Dimensions.get('window').width, baseSize = 15): number {
  const safeWidth = width > 0 ? width : 390;
  if (safeWidth >= 400) return 1;
  if (baseSize >= 26) return Math.max(0.78, safeWidth / 412);
  return Math.max(0.88, safeWidth / 390);
}

/**
 * React Native scales `fontSize` by the Android font scale but stops at `maxFontSizeMultiplier`,
 * while `lineHeight` keeps the uncapped factor. At 200% that leaves 44dp line boxes around 24dp
 * glyphs, so every row and button gains phantom height. Scaling both metrics here instead keeps
 * the type proportional at every system setting and adapts to narrower device widths.
 */
function scaledMetrics(
  scale: { size: number; lineHeight: number },
  multiplier: number,
  allow: boolean,
  screenWidth: number,
): { fontSize: number; lineHeight: number } {
  const factor = (allow ? fontScaleFactor(multiplier) : 1) * screenFontScale(screenWidth, scale.size);
  return { fontSize: scale.size * factor, lineHeight: scale.lineHeight * factor };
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
  const { screenWidth } = useTheme();
  const scale = tabular || monoSize ? figures[(monoSize ?? (variant as keyof typeof figures)) as keyof typeof figures] ?? figures.body : typeScale[variant];
  const metrics = scaledMetrics(scale, maxFontSizeMultiplier ?? 1.6, allowFontScaling ?? true, screenWidth);

  return (
    <RNText
      ref={ref}
      allowFontScaling={false}
      style={[
        {
          fontFamily: scale.family,
          fontSize: metrics.fontSize,
          lineHeight: metrics.lineHeight,
          letterSpacing: scale.tracking,
          color: color ?? colorValue,
          fontWeight: weight,
          textAlign: align,
        },
        style,
      ]}
      {...rest}
    />
  );
});
