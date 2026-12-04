import React from 'react';
import { StyleSheet, View, ViewStyle, StyleProp } from 'react-native';
import { TouchableOpacity } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { radius, space } from './tokens';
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
}: ListItemProps) {
  const { colors } = useTheme();

  const content = (
    <View
      style={[
        styles.row,
        padded ? styles.padded : null,
        divider ? { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth } : null,
        style,
      ]}
    >
      {leading ??
        (icon ? (
          <View
            style={[
              styles.icon,
              iconTone
                ? { backgroundColor: `${iconTone}22` }
                : { backgroundColor: colors.surfaceStrong, borderWidth: 1, borderColor: colors.border },
            ]}
          >
            <Ionicons name={icon} size={18} color={iconTone ?? colors.primaryStrong} />
          </View>
        ) : null)}
      <View style={styles.middle}>
        <View style={styles.titleRow}>
          <Text variant="title" numberOfLines={1} style={styles.title} color={dimmed ? colors.mutedForeground : undefined}>
            {title}
          </Text>
          {badge ? (
            <View
              style={[
                styles.badge,
                { backgroundColor: badgeTone ? `${badgeTone}22` : colors.surfaceStrong },
              ]}
            >
              <Text variant="caption" color={badgeTone ?? colors.mutedForeground} style={{ fontSize: 10, lineHeight: 13 }}>
                {badge}
              </Text>
            </View>
          ) : null}
        </View>
        {subtitle ? (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
        {meta ? (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      {chevron ? <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} /> : null}
    </View>
  );

  if (!onPress) return content;

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `${title}${subtitle ? `, ${subtitle}` : ''}`}
      activeOpacity={0.72}
      onPress={() => {
        void selectionHaptic();
        onPress();
      }}
    >
      {content}
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    minHeight: 56,
  },
  padded: {
    paddingHorizontal: space.lg,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  middle: { flex: 1, gap: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { flexShrink: 1 },
  trailing: { alignItems: 'flex-end' },
  badge: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.pill },
});
