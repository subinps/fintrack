import React, { useRef } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FyndMark } from '../../components/FyndLogo';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardScrollProvider, Text, useKeyboardScrollHost, useTheme } from '../../design-system';
import { radius, space } from '../../design-system/tokens';
import { FloatingSphereOrb } from './LiquidOrbStage';

export interface AuthScaffoldProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  onBack?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  hero?: React.ReactNode;
  overlay?: React.ReactNode;
}

/**
 * Shared shell for auth screens. Supports either a minimal headline bar (used by Forgot Password /
 * Offline Setup) or a full curved liquid-orb hero banner with wave overlay transitions.
 */
export function AuthScaffold({
  title,
  subtitle,
  children,
  footer,
  onBack,
  icon,
  hero,
  overlay,
}: AuthScaffoldProps) {
  const { colors, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const { viewportRef, extraPaddingBottom, onScrollTrack, contextValue } = useKeyboardScrollHost({
    scrollRef,
  });

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View ref={viewportRef} collapsable={false} style={{ flex: 1 }}>
        <KeyboardScrollProvider value={contextValue}>
          <ScrollView
            ref={scrollRef}
            onScroll={onScrollTrack}
            scrollEventThrottle={16}
            automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
            contentContainerStyle={[
              hero ? styles.heroScroll : styles.scroll,
              {
                paddingTop: hero ? 0 : Math.max(insets.top, space.lg) + space.md,
                paddingBottom: footer
                  ? space.lg + extraPaddingBottom
                  : Math.max(insets.bottom, space.md) + space.xxl + extraPaddingBottom,
              },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {hero ?? null}
            <View style={[styles.column, hero ? styles.heroColumn : null]}>
              {!hero ? (
                <>
                  <FloatingSphereOrb
                    size={90}
                    variant="subtle"
                    durationMs={4200}
                    style={styles.cornerOrb}
                  />
                  <View style={styles.topRow}>
                    {onBack ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Back"
                        hitSlop={6}
                        onPress={onBack}
                        style={({ pressed }) => [
                          styles.back,
                          { backgroundColor: pressed ? colors.surfaceStrong : colors.card, borderColor: colors.border },
                        ]}
                      >
                        <Ionicons
                          name={Platform.OS === 'ios' ? 'chevron-back' : 'arrow-back'}
                          size={Platform.OS === 'ios' ? 24 : 22}
                          color={colors.foreground}
                        />
                      </Pressable>
                    ) : (
                      <View style={styles.brand}>
                        <View style={[styles.mark, { backgroundColor: colors.primarySolid }]}>
                          <FyndMark size={18} color={colors.onPrimary} />
                        </View>
                        <Text variant="h2" weight="700" color={colors.foreground}>
                          fynd.money
                        </Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.head}>
                    {icon ? (
                      <View style={[styles.headIcon, { backgroundColor: colors.primarySoft }]}>
                        <Ionicons name={icon} size={22} color={colors.primaryStrong} />
                      </View>
                    ) : null}
                    <Text variant="h1" color={colors.foreground} accessibilityRole="header">
                      {title}
                    </Text>
                    {subtitle ? (
                      <Text variant="body" tone="muted">
                        {subtitle}
                      </Text>
                    ) : null}
                  </View>
                </>
              ) : null}

              <Animated.View
                entering={reduceMotion ? undefined : FadeInDown.duration(260)}
                style={styles.form}
              >
                {children}
              </Animated.View>
            </View>
          </ScrollView>
          {footer ? (
            <View
              style={[
                styles.footer,
                {
                  paddingBottom: Math.max(insets.bottom, space.md),
                  borderTopColor: colors.border,
                  backgroundColor: colors.background,
                },
              ]}
            >
              <View style={styles.footerInner}>{footer}</View>
            </View>
          ) : null}
        </KeyboardScrollProvider>
        {overlay ?? null}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingHorizontal: space.xl,
  },
  heroScroll: {
    flexGrow: 1,
  },
  column: { width: '100%', maxWidth: 440, alignSelf: 'center', gap: space.xl, position: 'relative' },
  heroColumn: { paddingHorizontal: space.xl, paddingTop: space.lg },
  cornerOrb: { position: 'absolute', top: -18, right: -16, opacity: 0.45 },
  topRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  mark: {
    width: 32,
    height: 32,
    borderRadius: radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  back: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  head: { gap: space.sm },
  headIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  form: { gap: space.lg },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.md,
    paddingHorizontal: space.xl,
  },
  footerInner: { width: '100%', maxWidth: 440, alignSelf: 'center', gap: space.md },
});
