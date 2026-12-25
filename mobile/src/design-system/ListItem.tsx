import React from 'react';
import { Platform, Pressable, StyleSheet, TextStyle, View, ViewStyle, StyleProp } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text, effectiveFontScale } from './Text';
import { alpha, radius, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

export interface ListItemProps {
  title: string;
  subtitle?: string;
  /** Right-hand content: amount, chip, switch. */
  trailing?: React.ReactNode;
  leading?: React.ReactNode;
  icon?: keyof typeof Ionicons.glyphMap;
  iconTone?: string;
  onPress?: () => void;
  chevron?: boolean;
  divider?: boolean;
  /** Secondary caption under the subtitle, muted. */
  meta?: string;
  badge?: string;
  badgeTone?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  dimmed?: boolean;
  /** Standard horizontal row padding (16dp). Set false when inside a padded container or ScreenList. */
  padded?: boolean;
  /** Max lines for title/subtitle/meta; defaults to 2 so narrow phones never lose text. */
  titleNumberOfLines?: number;
  subtitleNumberOfLines?: number;
  metaNumberOfLines?: number;
  /** Optional style override for the title text (e.g. font previews). */
  titleStyle?: StyleProp<TextStyle>;
  /** Optional footer row placed cleanly below the main row (great for action chips/buttons). */
  footer?: React.ReactNode;
}

export const ListItem = React.memo(function ListItem({
  title,
  subtitle,
  trailing,
  leading,
  icon,
  iconTone,
  onPress,
  chevron,
  divider,
  meta,
  badge,
  badgeTone,
  style,
  accessibilityLabel,
  dimmed,
  padded = true,
  titleNumberOfLines = 2,
  subtitleNumberOfLines = 2,
  metaNumberOfLines = 2,
  titleStyle,
  footer,
}: ListItemProps) {
  const { colors, screenWidth, density, wide, textScale } = useTheme();
  const compact = screenWidth < 360 || density === 'compact';
  const stackTrailing = (effectiveFontScale(textScale) >= 1.5 || textScale >= 1.3) && Boolean(trailing);
  const iconBoxSize = compact ? 36 : wide ? 44 : 40;
  const iconGlyphSize = compact ? 17 : wide ? 20 : 18;

  const content = (
    <View
      style={[
        styles.outer,
        {
          paddingVertical: compact ? space.sm + 2 : space.md + 2,
          minHeight: compact ? 54 : wide ? 64 : 60,
        },
        padded ? { paddingHorizontal: compact ? space.md : space.lg } : null,
        divider ? { borderBottomColor: alpha(colors.foreground, 0.08), borderBottomWidth: StyleSheet.hairlineWidth } : null,
        style,
      ]}
    >
      <View
        style={[
          styles.row,
          { gap: compact ? space.sm + 2 : space.md },
          stackTrailing ? styles.rowStacked : null,
        ]}
      >
        {leading ??
          (icon ? (
            <View
                style={[
                  styles.icon,
                  {
                    width: iconBoxSize,
                    height: iconBoxSize,
                    borderRadius: Math.round(iconBoxSize * 0.34),
                  },
                  iconTone
                    ? {
                        backgroundColor: alpha(iconTone, 0.13),
                        borderColor: alpha(iconTone, 0.22),
                        borderWidth: StyleSheet.hairlineWidth,
                      }
                    : { backgroundColor: colors.surfaceStrong },
                ]}
            >
              <Ionicons name={icon} size={iconGlyphSize} color={iconTone ?? colors.primaryStrong} />
            </View>
          ) : null)}
        <View style={styles.middle}>
          <View style={styles.titleRow}>
            <Text
              variant="title"
              numberOfLines={titleNumberOfLines}
              style={[styles.title, titleStyle]}
              color={dimmed ? colors.mutedForeground : undefined}
            >
              {title}
            </Text>
            {badge ? (
              <View
                style={[
                  styles.badge,
                  { backgroundColor: badgeTone ? `${badgeTone}22` : colors.surfaceStrong },
                ]}
              >
                <Text variant="eyebrow" color={badgeTone ?? colors.mutedForeground} style={{ letterSpacing: 0.2 }}>
                  {badge}
                </Text>
              </View>
            ) : null}
          </View>
          {subtitle ? (
            <Text variant="caption" tone="muted" numberOfLines={subtitleNumberOfLines}>
              {subtitle}
            </Text>
          ) : null}
          {meta ? (
            <Text variant="caption" tone="muted" numberOfLines={metaNumberOfLines}>
              {meta}
            </Text>
          ) : null}
        </View>
        {trailing ? (
          <View
            style={[
              styles.trailing,
              stackTrailing
                ? {
                    alignSelf: 'stretch',
                    alignItems: 'flex-start',
                    maxWidth: '100%',
                    paddingLeft: leading || icon ? (compact ? 46 : 54) : 0,
                  }
                : null,
            ]}
          >
            {trailing}
          </View>
        ) : null}
        {chevron ? <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} /> : null}
      </View>
      {footer ? <View style={[styles.footer, { paddingLeft: leading || icon ? (compact ? 46 : 54) : 0 }]}>{footer}</View> : null}
    </View>
  );

  if (!onPress) return content;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `${title}${subtitle ? `, ${subtitle}` : ''}`}
      unstable_pressDelay={0}
      pressRetentionOffset={8}
      android_ripple={{ color: alpha(colors.foreground, 0.08) }}
      onPress={() => {
        void selectionHaptic();
        onPress();
      }}
      style={({ pressed }) => [
        pressed
          ? { backgroundColor: alpha(colors.foreground, 0.04) }
          : null,
        Platform.OS !== 'android' && pressed ? { opacity: 0.78 } : null,
      ]}
    >
      {content}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  outer: {
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md + 2,
  },
  footer: {
    marginTop: space.sm,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.sm,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  middle: { flex: 1, minWidth: 0, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xs + 2 },
  title: { flexShrink: 1, minWidth: 0 },
  trailing: { alignItems: 'flex-end', flexShrink: 1, maxWidth: '52%', minWidth: 0 },
  rowStacked: { flexWrap: 'wrap' },
  badge: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.pill },
});
