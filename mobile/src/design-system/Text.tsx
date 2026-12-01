import React from 'react';
import {
  ColorValue,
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
    ...rest
  },
  ref,
) {
  const colorValue = useTextColor(tone);
  const scale = tabular || monoSize ? figures[(monoSize ?? (variant as keyof typeof figures)) as keyof typeof figures] ?? figures.body : typeScale[variant];

  return (
    <RNText
      ref={ref}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={[
        {
          fontFamily: scale.family,
          fontSize: scale.size,
          lineHeight: scale.lineHeight,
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
