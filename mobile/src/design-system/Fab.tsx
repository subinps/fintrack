import React, { useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  FadeOutDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { useKeyboardMetrics } from './KeyboardScrollContext';
import { hit, motion, radius, space } from './tokens';
import { impactHaptic, selectionHaptic } from '../lib/haptics';
import { isFloatingActionsSuppressed, subscribeFloatingSuppress } from '../lib/floatingActions';

const EASE_OUT_FN = Easing.out(Easing.cubic);

export interface FabAction {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  tone?: string;
}

/** Extended FAB. Sits above the tab bar, 56px tall, primary filled. Hides while typing or searching. */
export function Fab({
  label,
  icon = 'add',
  onPress,
  style,
  tone,
  hidden = false,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  style?: object;
  tone?: string;
  hidden?: boolean;
}) {
  const { colors, shadow, reduceMotion } = useTheme();
  const { keyboardTopY } = useKeyboardMetrics(true);
  const suppressed = useSyncExternalStore(
    subscribeFloatingSuppress,
    isFloatingActionsSuppressed,
    isFloatingActionsSuppressed,
  );
  const scale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  if (hidden || suppressed || keyboardTopY !== null) return null;

  return (
    <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(200).easing(EASE_OUT_FN)} style={style}>
      <Animated.View style={animStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          unstable_pressDelay={0}
          pressRetentionOffset={8}
          android_ripple={{ color: 'rgba(255,255,255,0.24)', foreground: true }}
          onPressIn={() => {
            if (!reduceMotion) scale.value = withSpring(0.96, motion.pressSpring);
          }}
          onPressOut={() => {
            if (!reduceMotion) scale.value = withSpring(1, motion.pressSpring);
          }}
          onPress={() => {
            void impactHaptic();
            onPress();
          }}
          style={({ pressed }) => [
            styles.fab,
            { backgroundColor: tone ?? colors.primarySolid, opacity: pressed ? 0.94 : 1, ...shadow(2) },
          ]}
        >
          <Ionicons name={icon} size={20} color={colors.onPrimary} />
          <Text variant="label" color={colors.onPrimary}>
            {label}
          </Text>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

/** FAB that fans out into actions - the "quick add" entry point. Hides while typing or searching. */
export function FabMenu({
  label,
  actions,
  style,
  hidden = false,
}: {
  label: string;
  actions: FabAction[];
  style?: object;
  hidden?: boolean;
}) {
  const { colors, shadow, reduceMotion } = useTheme();
  const { keyboardTopY } = useKeyboardMetrics(true);
  const suppressed = useSyncExternalStore(
    subscribeFloatingSuppress,
    isFloatingActionsSuppressed,
    isFloatingActionsSuppressed,
  );
  const [open, setOpen] = useState(false);
  const fabScale = useSharedValue(1);
  const rotateDeg = useSharedValue(0);

  const fabAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: fabScale.value }],
  }));
  const iconRotateStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotateDeg.value}deg` }],
  }));

  if (hidden || suppressed || keyboardTopY !== null) return null;

  const toggleMenu = () => {
    void impactHaptic();
    setOpen((previous) => {
      const next = !previous;
      if (!reduceMotion) {
        rotateDeg.value = withSpring(next ? 45 : 0, { damping: 14, stiffness: 280 });
      }
      return next;
    });
  };

  return (
    <View style={[styles.menuWrap, style]} pointerEvents="box-none">
      {open ? (
        <>
          <Pressable
            accessibilityLabel="Close quick actions"
            onPress={() => {
              setOpen(false);
              if (!reduceMotion) rotateDeg.value = withSpring(0, { damping: 14, stiffness: 280 });
            }}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.actions} pointerEvents="box-none">
            {actions.map((action, index) => (
              <Animated.View
                key={action.label}
                entering={reduceMotion ? undefined : FadeInDown.delay(index * 35).duration(180).easing(EASE_OUT_FN)}
                exiting={reduceMotion ? undefined : FadeOutDown.duration(110).easing(EASE_OUT_FN)}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                  onPress={() => {
                    void selectionHaptic();
                    setOpen(false);
                    if (!reduceMotion) rotateDeg.value = withSpring(0, { damping: 14, stiffness: 280 });
                    action.onPress();
                  }}
                  style={[styles.mini, { backgroundColor: colors.card, ...shadow(1) }]}
                >
                  <Text variant="label" numberOfLines={1}>
                    {action.label}
                  </Text>
                  <View style={[styles.miniIcon, { backgroundColor: action.tone ?? colors.primarySoft }]}>
                    <Ionicons
                      name={action.icon}
                      size={16}
                      color={action.tone ? colors.onPrimary : colors.primaryStrong}
                    />
                  </View>
                </Pressable>
              </Animated.View>
            ))}
          </View>
        </>
      ) : null}
      <Animated.View style={fabAnimStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ expanded: open }}
          android_ripple={{ color: 'rgba(255,255,255,0.24)', foreground: true }}
          onPressIn={() => {
            if (!reduceMotion) fabScale.value = withSpring(0.94, { damping: 18, stiffness: 340 });
          }}
          onPressOut={() => {
            if (!reduceMotion) fabScale.value = withSpring(1, { damping: 18, stiffness: 340 });
          }}
          onPress={toggleMenu}
          style={[
            styles.fab,
            {
              backgroundColor: colors.primarySolid,
              ...shadow(2),
            },
          ]}
        >
          <Animated.View style={iconRotateStyle}>
            <Ionicons name="add" size={22} color={colors.onPrimary} />
          </Animated.View>
          {open ? null : (
            <Text variant="label" color={colors.onPrimary}>
              {label}
            </Text>
          )}
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fab: {
    height: 56,
    minWidth: 56,
    paddingHorizontal: space.xl,
    borderRadius: radius.md,
    borderCurve: 'continuous',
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
