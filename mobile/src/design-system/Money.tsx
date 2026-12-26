import React, { useEffect, useRef, useState } from 'react';
import { StyleProp, TextStyle, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { AppTextProps, Text } from './Text';
import { figures, radius, space } from './tokens';
import { formatPaise, Paise } from '../lib/money';

export interface MoneyProps extends Omit<AppTextProps, 'children'> {
  value: Paise | string | number;
  /** JetBrains Mono size step. Defaults to body. */
  size?: keyof typeof figures;
  currency?: string;
  locale?: string;
  signed?: boolean;
  compact?: boolean;
  decimals?: number;
  /** Count up from the previous value on change (balances, totals). */
  animate?: boolean;
  style?: StyleProp<TextStyle>;
}

export function toBigInt(value: Paise | string | number): Paise {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return BigInt(Math.trunc(value));
  const cleaned = String(value).trim();
  if (!/^[-+]?\d+/.test(cleaned)) return 0n;
  try {
    return BigInt(cleaned.split('.')[0]);
  } catch {
    return 0n;
  }
}

/**
 * Every currency figure in the app goes through here: mono tabular digits, exact BigInt paise,
 * optional count-up, privacy masking, auto-fit single-line scaling, and the currency/numbering
 * system chosen in settings.
 */
export const Money = React.memo(function Money({
  value,
  size = 'body',
  currency,
  locale,
  signed,
  compact,
  decimals,
  animate = false,
  style,
  numberOfLines = 1,
  adjustsFontSizeToFit = numberOfLines === 1,
  minimumFontScale = 0.62,
  ...rest
}: MoneyProps) {
  const theme = useTheme();
  const target = toBigInt(value);
  const [shown, setShown] = useState<Paise>(target);
  const shownRef = useRef<Paise>(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!animate || theme.reduceMotion || theme.privacy) {
      shownRef.current = target;
      setShown(target);
      return;
    }
    const from = shownRef.current;
    if (from === target) return;
    const delta = target - from;
    const started = Date.now();
    let lastDrawnAt = started;
    const duration = 380;
    const step = () => {
      const now = Date.now();
      const progress = Math.min(1, (now - started) / duration);
      if (progress < 1 && now - lastDrawnAt < 28) {
        rafRef.current = requestAnimationFrame(step);
        return;
      }
      lastDrawnAt = now;
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = from + (delta * BigInt(Math.round(eased * 1000))) / 1000n;
      shownRef.current = next;
      setShown(next);
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        shownRef.current = target;
        setShown(target);
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [target, animate, theme.reduceMotion, theme.privacy]);

  const text = formatPaise(theme.privacy ? 0n : shown, {
    currency: currency ?? theme.currency,
    locale: locale ?? theme.locale,
    numberSystem: theme.numberSystem,
    signed,
    compact,
    decimals,
    privacy: theme.privacy,
  });

  return (
    <Text
      tabular
      monoSize={size}
      numberOfLines={numberOfLines}
      adjustsFontSizeToFit={adjustsFontSizeToFit}
      minimumFontScale={minimumFontScale}
      style={[{ flexShrink: 1 }, style]}
      {...rest}
    >
      {text}
    </Text>
  );
});

export type DeltaTone = 'income' | 'expense' | 'muted' | 'assets' | 'liabilities';

/** Small tonal pill for a change: `+2.4%` in green, `-1.1%` in rose, flat in muted grey. */
export function DeltaChip({
  label,
  tone,
  icon,
}: {
  label: string;
  tone?: DeltaTone;
  icon?: 'arrow-up' | 'arrow-down' | 'remove' | 'trending-up' | 'trending-down';
}) {
  const { colors } = useTheme();
  const resolved =
    tone === 'income'
      ? colors.income
      : tone === 'expense'
        ? colors.expense
        : tone === 'assets'
          ? colors.assets
          : tone === 'liabilities'
            ? colors.liabilities
            : colors.mutedForeground;
  const glyph = icon ?? (tone === 'income' ? 'arrow-up' : tone === 'expense' ? 'arrow-down' : 'remove');

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 1,
        maxWidth: '100%',
        gap: 3,
        paddingHorizontal: space.sm,
        paddingVertical: 3,
        borderRadius: radius.pill,
        backgroundColor: `${resolved}1F`,
      }}
    >
      <Ionicons name={glyph} size={11} color={resolved} />
      <Text
        variant="caption"
        color={resolved}
        tabular
        monoSize="caption"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.78}
        style={{ flexShrink: 1 }}
      >
        {label}
      </Text>
    </View>
  );
}

/** Signed percent from a computed delta, ready for `<DeltaChip>`. */
export function deltaChipFor(
  percent: number | null,
  format: (value: number | null) => string,
): { label: string; tone: DeltaTone } {
  if (percent === null) return { label: format(null), tone: 'muted' };
  if (percent > 0.05) return { label: format(percent), tone: 'income' };
  if (percent < -0.05) return { label: format(percent), tone: 'expense' };
  return { label: format(percent), tone: 'muted' };
}
