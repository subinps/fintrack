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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardScrollProvider, Text, fontScaleFactor, useKeyboardScrollHost, useTheme } from '../../design-system';
import { fontFamily, radius, space } from '../../design-system/tokens';

export interface AuthScaffoldProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  onBack?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
}

/**
 * Shared shell for the four auth screens. One column, 440px max, phone-first: a brand bar, a
 * headline, the form, then the secondary links. No gradient washes — the ledger look is flat
 * surfaces and a single accent, the same tokens the rest of the app uses.
 */
export function AuthScaffold({ title, subtitle, children, footer, onBack, icon }: AuthScaffoldProps) {
  const { colors, fonts, textScale } = useTheme();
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
            contentContainerStyle={[
              styles.scroll,
              { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.xxl + extraPaddingBottom },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
        <View style={styles.column}>
          <View style={styles.topRow}>
            {onBack ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                hitSlop={8}
                onPress={onBack}
                style={({ pressed }) => [
                  styles.back,
                  { backgroundColor: pressed ? colors.surfaceStrong : colors.card, borderColor: colors.border },
                ]}
              >
                <Ionicons name="arrow-back" size={20} color={colors.foreground} />
              </Pressable>
            ) : (
              <View style={styles.brand}>
                <View style={[styles.mark, { backgroundColor: colors.primarySolid }]}>
                  <Ionicons name="wallet" size={18} color={colors.onPrimary} />
                </View>
                <Text style={[styles.wordmark, { color: colors.foreground, fontFamily: fonts.bold }]}>FinTrack</Text>
              </View>
            )}
          </View>

          <View style={styles.head}>
            {icon ? (
              <View style={[styles.headIcon, { backgroundColor: colors.primarySoft }]}>
                <Ionicons name={icon} size={22} color={colors.primaryStrong} />
              </View>
            ) : null}
            <Text
              style={[
                styles.title,
                {
                  color: colors.foreground,
                  fontFamily: fonts.bold,
                  fontSize: 26 * fontScaleFactor() * textScale,
                  lineHeight: 32 * fontScaleFactor() * textScale,
                },
              ]}
              accessibilityRole="header"
            >
              {title}
            </Text>
            {subtitle ? (
              <Text variant="body" tone="muted">
                {subtitle}
              </Text>
            ) : null}
          </View>

          <View style={styles.form}>{children}</View>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </ScrollView>
        </KeyboardScrollProvider>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: space.xl,
  },
  column: { width: '100%', maxWidth: 440, alignSelf: 'center', gap: space.xl },
  topRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  mark: {
    width: 32,
    height: 32,
    borderRadius: radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmark: { fontFamily: fontFamily.bold, fontSize: 19 * fontScaleFactor(), lineHeight: 24 * fontScaleFactor(), letterSpacing: -0.2 },
  back: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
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
  title: { fontFamily: fontFamily.bold, fontSize: 30 * fontScaleFactor(), lineHeight: 36 * fontScaleFactor(), letterSpacing: -0.8 },
  form: { gap: space.lg },
  footer: { gap: space.md },
});
