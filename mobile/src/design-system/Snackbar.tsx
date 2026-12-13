import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { radius, space } from './tokens';
import { errorHaptic, selectionHaptic, successHaptic } from '../lib/haptics';
import { setNotifyListener } from '../lib/notify';

export interface SnackOptions {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: 'default' | 'income' | 'expense';
  icon?: keyof typeof Ionicons.glyphMap;
  duration?: number;
}

interface SnackContextValue {
  show: (options: SnackOptions) => void;
  hide: () => void;
}

const SnackContext = createContext<SnackContextValue | null>(null);

/** Undo snackbars: destructive actions call this instead of asking for confirmation. */
export function SnackbarProvider({ children }: { children: React.ReactNode }) {
  const { colors, shadow, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState<SnackOptions | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setCurrent(null);
  }, []);

  const show = useCallback(
    (options: SnackOptions) => {
      if (timer.current) clearTimeout(timer.current);
      if (options.tone === 'expense') void errorHaptic();
      else if (options.tone === 'income') void successHaptic();
      else void selectionHaptic();
      setCurrent(options);
      timer.current = setTimeout(() => setCurrent(null), options.duration ?? 4200);
    },
    [],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Mutation errors from any hook land here without importing UI.
  useEffect(() => {
    setNotifyListener((message, tone) => {
      show({
        message,
        tone: tone === 'error' ? 'expense' : tone === 'success' ? 'income' : 'default',
        icon: tone === 'error' ? 'alert-circle' : tone === 'success' ? 'checkmark-circle' : 'information-circle',
      });
    });
    return () => setNotifyListener(null);
  }, [show]);

  const value = useMemo(() => ({ show, hide }), [show, hide]);
  const accent =
    current?.tone === 'income' ? colors.income : current?.tone === 'expense' ? colors.expense : colors.primary;

  return (
    <SnackContext.Provider value={value}>
      {children}
      {current ? (
        <Animated.View
          entering={reduceMotion ? undefined : FadeInDown.springify().damping(22).stiffness(280).mass(0.85)}
          exiting={reduceMotion ? undefined : FadeOutDown.duration(180).easing(Easing.out(Easing.poly(4)))}
          style={[
            styles.snack,
            {
              bottom: insets.bottom + 80,
              backgroundColor: colors.card,
              ...shadow(2),
              ...(current.tone === 'expense'
                ? { borderLeftWidth: 3, borderLeftColor: colors.expense }
                : current.tone === 'income'
                  ? { borderLeftWidth: 3, borderLeftColor: colors.income }
                  : null),
            },
          ]}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          <View style={styles.row}>
            {current.icon || current.tone ? (
              <Ionicons name={current.icon ?? 'information-circle'} size={18} color={accent} />
            ) : null}
            <Text variant="body" style={styles.message} numberOfLines={2}>
              {current.message}
            </Text>
            {current.actionLabel ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={current.actionLabel}
                hitSlop={10}
                onPress={() => {
                  void selectionHaptic();
                  current.onAction?.();
                  hide();
                }}
                style={({ pressed }) => [styles.action, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Text variant="label" color={colors.primaryStrong}>
                  {current.actionLabel}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </Animated.View>
      ) : null}
    </SnackContext.Provider>
  );
}

export function useSnackbar(): SnackContextValue {
  const value = useContext(SnackContext);
  if (!value) throw new Error('useSnackbar must be used inside <SnackbarProvider>');
  return value;
}

const styles = StyleSheet.create({
  snack: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    zIndex: 50,
    elevation: 24,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  message: { flex: 1 },
  action: { paddingVertical: space.xs, paddingHorizontal: space.xs },
});
