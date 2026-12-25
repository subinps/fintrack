import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, useTheme } from '../design-system';
import { alpha, radius, space } from '../design-system/tokens';
import { claimUpdatePrompt, releaseUpdatePrompt } from '../lib/updatePromptLock';
import { applyOtaUpdate, checkAndFetchOtaUpdate, getOtaDiagnostics } from '../services/otaUpdates';

const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const STARTUP_DELAY_MS = 2_500;

/**
 * Quiet background OTA updater: checks once shortly after startup and on
 * foreground resume (throttled to 30m). When a newer JS bundle finishes
 * downloading, shows a sleek floating prompt so the user can restart
 * immediately instead of waiting for a manual force-close.
 */
export function OtaUpdatePrompt() {
  const { colors, dark, shadow, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const lastCheckRef = useRef(0);
  const diag = getOtaDiagnostics();
  const versionLabel = diag.shortUpdateId
    ? `v${diag.appVersion} (${diag.shortUpdateId})`
    : `v${diag.appVersion}`;

  const runCheck = useCallback(async (force = false) => {
    const diag = getOtaDiagnostics();
    if (!diag.isEnabled) return;
    const now = Date.now();
    if (!force && now - lastCheckRef.current < CHECK_INTERVAL_MS) return;
    lastCheckRef.current = now;

    const result = await checkAndFetchOtaUpdate();
    if (result.status === 'downloaded' && claimUpdatePrompt('ota')) {
      setDismissed(false);
      setUpdateReady(true);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void runCheck(true);
    }, STARTUP_DELAY_MS);

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void runCheck(false);
      }
    });

    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [runCheck]);

  if (!updateReady || dismissed) return null;

  const handleRestart = async () => {
    if (restarting) return;
    setRestarting(true);
    try {
      await applyOtaUpdate();
    } catch {
      setRestarting(false);
    }
  };

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInUp.duration(220).easing(Easing.out(Easing.cubic))}
      exiting={reduceMotion ? undefined : FadeOutUp.duration(160)}
      pointerEvents="box-none"
      style={[
        styles.container,
        { top: Math.max(insets.top, space.sm) + space.xs },
      ]}
    >
      <View
        style={[
          styles.banner,
          {
            backgroundColor: colors.card,
            borderColor: alpha(colors.primary, dark ? 0.42 : 0.3),
          },
          shadow(2),
        ]}
      >
        <View style={[styles.iconBadge, { backgroundColor: alpha(colors.primary, 0.14) }]}>
          <Ionicons name="sparkles-outline" size={16} color={colors.primaryStrong} />
        </View>
        <View style={styles.textWrap}>
          <Text variant="label" numberOfLines={3}>
            Update ready · {versionLabel}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={3}>
            Restart to apply the latest changes
          </Text>
        </View>
        <View style={styles.actionsWrap}>
          <Pressable
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Dismiss update prompt"
            onPress={() => {
              releaseUpdatePrompt('ota');
              setDismissed(true);
            }}
            style={styles.laterBtn}
          >
            <Text variant="caption" tone="muted" style={{ fontWeight: '600' }}>
              Later
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Restart app to apply update"
            disabled={restarting}
            onPress={() => void handleRestart()}
            style={({ pressed }) => [
              styles.restartBtn,
              {
                backgroundColor: colors.primarySolid,
                opacity: restarting ? 0.7 : pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text variant="caption" color={colors.onPrimary} style={{ fontWeight: '700' }}>
              {restarting ? 'Restarting…' : 'Restart'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: space.md,
    right: space.md,
    zIndex: 40,
  },
  banner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: 1,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    paddingHorizontal: space.sm + 4,
    paddingVertical: space.sm + 2,
  },
  iconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  textWrap: {
    flex: 1,
    minWidth: 120,
    gap: 1,
  },
  actionsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    marginLeft: 'auto',
    flexShrink: 0,
  },
  laterBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.sm,
  },
  restartBtn: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    paddingHorizontal: space.md,
  },
});
