import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { hit, radius, space } from './tokens';
import { impactHaptic, selectionHaptic } from '../lib/haptics';

export interface FabAction {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  tone?: string;
}

/** Extended FAB. Sits above the tab bar, 56px tall, primary filled. */
export function Fab({
  label,
  icon = 'add',
  onPress,
  style,
  tone,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  style?: object;
  tone?: string;
}) {
  const { colors, shadow } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: 'rgba(255,255,255,0.24)', foreground: true }}
      onPress={() => {
        void impactHaptic();
        onPress();
      }}
      style={({ pressed }) => [
        styles.fab,
        { backgroundColor: tone ?? colors.primarySolid, opacity: pressed ? 0.9 : 1, ...shadow(2) },
        pressed ? { transform: [{ scale: 0.98 }] } : null,
        style,
      ]}
    >
      <Ionicons name={icon} size={20} color={colors.onPrimary} />
      <Text variant="label" color={colors.onPrimary}>
        {label}
      </Text>
    </Pressable>
  );
}

/** FAB that fans out into actions — the "quick add" entry point on Home. */
export function FabMenu({
  label,
  actions,
  style,
}: {
  label: string;
  actions: FabAction[];
  style?: object;
}) {
  const { colors, shadow } = useTheme();
  const [open, setOpen] = useState(false);

  return (
    <View style={[styles.menuWrap, style]} pointerEvents="box-none">
      {open ? (
        <>
          <Pressable
            accessibilityLabel="Close quick actions"
            onPress={() => setOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.actions} pointerEvents="box-none">
            {actions.map((action, index) => (
              <Animated.View
                key={action.label}
                entering={FadeInDown.delay(index * 40).duration(180)}
                exiting={FadeOutDown.duration(120)}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                  onPress={() => {
                    void selectionHaptic();
                    setOpen(false);
                    action.onPress();
                  }}
                  style={[styles.mini, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <Text variant="label" numberOfLines={1}>
                    {action.label}
                  </Text>
                  <View style={[styles.miniIcon, { backgroundColor: action.tone ?? colors.primarySoft }]}>
                    <Ionicons name={action.icon} size={16} color={colors.onPrimary} />
                  </View>
                </Pressable>
              </Animated.View>
            ))}
          </View>
        </>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        android_ripple={{ color: 'rgba(255,255,255,0.24)', foreground: true }}
        onPress={() => {
          void impactHaptic();
          setOpen((previous) => !previous);
        }}
        style={[
          styles.fab,
          {
            backgroundColor: colors.primarySolid,
            ...shadow(2),
          },
        ]}
      >
        <Ionicons name={open ? 'close' : 'add'} size={22} color={colors.onPrimary} />
        {open ? null : (
          <Text variant="label" color={colors.onPrimary}>
            {label}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  fab: {
    height: 56,
    minWidth: 56,
    paddingHorizontal: space.xl,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    overflow: 'hidden',
  },
  menuWrap: { alignItems: 'flex-end', gap: space.sm },
  actions: { alignItems: 'flex-end', gap: space.sm, marginBottom: space.xs },
  mini: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingLeft: space.lg,
    paddingRight: space.xs,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    borderWidth: 1,
    minHeight: hit.icon,
  },
  miniIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
