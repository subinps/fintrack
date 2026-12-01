import React from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollViewProps,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { fontFamily, space } from './tokens';

const AnimatedScroll = Animated.createAnimatedComponent(Animated.ScrollView);

export interface ScreenProps {
  title: string;
  /** Small overline above the title. Android rarely uses these, so it is opt-in and quiet. */
  eyebrow?: string;
  /** One line under the title, e.g. the period or a count. */
  subtitle?: string;
  /** Header action row, right aligned (search, filters, privacy). */
  right?: React.ReactNode;
  children: React.ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  headerExtra?: React.ReactNode;
  scrollProps?: ScrollViewProps;
  /** Horizontal padding override for edge-to-edge rows. */
  gutter?: number;
}

const BAR = 64;
const TAB_ROOTS = ['/', '/transactions', '/plan', '/investments', '/settings'];

/**
 * Shared collapsing-header math: the title starts large in the content and folds into the 64dp app
 * bar as the content scrolls. Both the scrolling shell and the virtualised list shell use it so
 * they behave the same in the hand.
 */
export function useScreenChrome() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const y = useSharedValue(0);

  const handler = useAnimatedScrollHandler({
    onScroll: (event) => {
      'worklet';
      y.value = event.contentOffset.y;
    },
  });

  const largeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [0, 48], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(y.value, [0, 48], [0, -10], Extrapolation.CLAMP) }],
  }));
  const pinnedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [32, 56], [0, 1], Extrapolation.CLAMP),
  }));
  const ruleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [0, 8], [0, 1], Extrapolation.CLAMP),
  }));

  return { colors, insets, wide, handler, largeStyle, pinnedStyle, ruleStyle };
}

export function ScreenBar({
  title,
  right,
  side,
  maxWidth,
  pinnedStyle,
  ruleStyle,
}: {
  title: string;
  right?: React.ReactNode;
  side: number;
  maxWidth?: number;
  pinnedStyle: StyleProp<ViewStyle>;
  ruleStyle: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  // Only pushed screens get a back arrow; tab roots keep the plain Material bar.
  const pathname = usePathname();
  const canGoBack = !TAB_ROOTS.includes(pathname) && router.canGoBack();
  return (
    <View style={styles.bar}>
      <View style={[styles.barRow, { maxWidth, paddingHorizontal: side }]}>
        {canGoBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            hitSlop={12}
            android_ripple={{ color: colors.borderStrong, borderless: true, radius: 22 }}
            style={({ pressed }) => [styles.back, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Ionicons name="arrow-back" size={24} color={colors.foreground} />
          </Pressable>
        ) : null}
        <Animated.Text
          numberOfLines={1}
          accessibilityElementsHidden
          style={[styles.pinnedTitle, { color: colors.foreground }, pinnedStyle]}
        >
          {title}
        </Animated.Text>
        <View style={styles.actions}>{right}</View>
        <Animated.View style={[styles.rule, { backgroundColor: colors.border }, ruleStyle]} />
      </View>
    </View>
  );
}

export function ScreenHeader({
  title,
  eyebrow,
  subtitle,
  headerExtra,
  largeStyle,
}: Pick<ScreenProps, 'title' | 'eyebrow' | 'subtitle' | 'headerExtra'> & {
  largeStyle: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.largeHeader}>
      {eyebrow ? (
        <Text variant="eyebrow" tone="muted" style={styles.eyebrow}>
          {eyebrow}
        </Text>
      ) : null}
      <Animated.Text
        accessibilityRole="header"
        numberOfLines={1}
        style={[styles.largeTitle, { color: colors.foreground }, largeStyle]}
      >
        {title}
      </Animated.Text>
      {subtitle ? (
        <Text variant="body" tone="muted" numberOfLines={2} style={styles.subtitle}>
          {subtitle}
        </Text>
      ) : null}
      {headerExtra}
    </View>
  );
}

/**
 * Every screen sits on this shell: a Material top app bar (64dp) whose title starts large in the
 * content and collapses into the bar, phone gutters of 16dp, a tablet max width, pull-to-refresh
 * and a top safe area. Android convention rather than an iOS large-title header.
 */
export function Screen({
  title,
  eyebrow,
  subtitle,
  right,
  children,
  scroll = true,
  refreshing = false,
  onRefresh,
  contentStyle,
  headerExtra,
  scrollProps,
  gutter,
}: ScreenProps) {
  const { colors, insets, wide, handler, largeStyle, pinnedStyle, ruleStyle } = useScreenChrome();
  const { contentContainerStyle: scrollContentStyle, ...scrollRest } = scrollProps ?? {};

  const maxWidth = wide ? 760 : undefined;
  const side = gutter ?? (wide ? space.xxl : space.lg);

  const chrome = { title, eyebrow, subtitle, headerExtra, largeStyle };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      <ScreenBar
        title={title}
        right={right}
        side={side}
        maxWidth={maxWidth}
        pinnedStyle={pinnedStyle}
        ruleStyle={ruleStyle}
      />

      {scroll ? (
        <AnimatedScroll
          onScroll={handler}
          scrollEventThrottle={16}
          contentContainerStyle={[{ paddingBottom: insets.bottom + space.xxl }, scrollContentStyle]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          showsVerticalScrollIndicator={false}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={colors.primary}
                colors={[colors.primary]}
                progressBackgroundColor={colors.card}
              />
            ) : undefined
          }
          {...scrollRest}
        >
          <View style={{ width: '100%', maxWidth, alignSelf: 'center', paddingHorizontal: side }}>
            <ScreenHeader {...chrome} />
            <View style={[{ gap: space.md }, contentStyle]}>{children}</View>
          </View>
        </AnimatedScroll>
      ) : (
        <View
          style={{
            flex: 1,
            width: '100%',
            maxWidth,
            alignSelf: 'center',
            paddingHorizontal: side,
          }}
        >
          <ScreenHeader {...chrome} />
          <View style={[{ flex: 1, gap: space.md }, contentStyle]}>{children}</View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: BAR, justifyContent: 'center' },
  barRow: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
  },
  back: {
    width: 44,
    height: 44,
    marginLeft: -space.sm,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinnedTitle: {
    flex: 1,
    minWidth: 0,
    marginLeft: space.xs,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.2,
    fontFamily: fontFamily.semibold,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    marginLeft: space.sm,
    flexShrink: 0,
  },
  rule: { position: 'absolute', bottom: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth },
  largeHeader: { paddingTop: space.xs, paddingBottom: space.sm, overflow: 'hidden' },
  eyebrow: { textTransform: 'uppercase', letterSpacing: 1.2 },
  largeTitle: {
    fontFamily: fontFamily.bold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.8,
  },
  subtitle: { marginTop: 2 },
});
