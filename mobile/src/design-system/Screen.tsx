import React, { useMemo, useRef } from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollViewProps,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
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
import { KeyboardScrollProvider, useKeyboardScrollHost } from './KeyboardScrollContext';
import { SwipeDeck } from './SwipeDeck';
import { useTheme } from './ThemeProvider';
import { useIsInsideTab } from './TabScene';
import { Text, computeScaledFontMetrics, effectiveFontScale } from './Text';
import { InfoButton } from './InfoButton';
import { floatingClearance, fontFamily, space, typeScale } from './tokens';
import type { FeatureHelpItem, FeatureHelpKey } from '../lib/featureHelp';
import { ImpactFeedbackStyle, impactHaptic, selectionHaptic } from '../lib/haptics';
import { fallbackRouteForPath, TAB_ROOT_PATHS, useNativeBackHandler } from '../lib/navigationBack';

export interface ScreenProps {
  title: string;
  /** Small overline above the title. Android rarely uses these, so it is opt-in and quiet. */
  eyebrow?: string;
  /** One line under the title, e.g. the period or a count. */
  subtitle?: string;
  /** Optional "i" button beside the title linking to the feature explanation and user guide. */
  info?: FeatureHelpKey | FeatureHelpItem;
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
  /** Left swipe handler (moving right across screens or sub-tabs). */
  onSwipeLeft?: () => void;
  /** Right swipe handler (moving left across screens, sub-tabs, or stack back). */
  onSwipeRight?: () => void;
  /** Custom back handler for multi-step flows or in-tab drilldowns; also hooks Android hardware back. */
  onBack?: () => void;
  /** Accessibility label for the back button when shown. */
  backLabel?: string;
  /** Disable default right-swipe back navigation on pushed stack screens / in-tab drilldowns. */
  disableSwipeBack?: boolean;
  /** Pin the top app bar while scrolling. Defaults to false so headers scroll naturally with content. */
  stickyHeader?: boolean;
}

const BAR = 64;

/**
 * Shared collapsing-header math: the title starts large in the content and folds into the 64dp app
 * bar as the content scrolls. Both the scrolling shell and the virtualised list shell use it so
 * they behave the same in the hand.
 */
export function useScreenChrome() {
  const { colors, wide, density, screenWidth } = useTheme();
  const insets = useSafeAreaInsets();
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

  return { colors, insets, wide, density, screenWidth, handler, y, largeStyle, pinnedStyle, ruleStyle };
}

function ScreenBackButton({ onBack, backLabel }: { onBack?: () => void; backLabel?: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  const pathname = usePathname() ?? '/';
  const insideTab = useIsInsideTab();
  const isTabRoot = TAB_ROOT_PATHS.has(pathname);

  if (!onBack && (insideTab || isTabRoot)) return null;

  const handlePress = () => {
    void selectionHaptic();
    if (onBack) {
      onBack();
      return;
    }
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(fallbackRouteForPath(pathname) as never);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={backLabel ?? 'Go back'}
      unstable_pressDelay={0}
      onPress={handlePress}
      hitSlop={12}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 22 }}
      style={({ pressed }) => [styles.back, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Ionicons
        name={Platform.OS === 'ios' ? 'chevron-back' : 'arrow-back'}
        size={Platform.OS === 'ios' ? 26 : 24}
        color={colors.foreground}
      />
    </Pressable>
  );
}

export function ScreenBar({
  title,
  right,
  onBack,
  backLabel,
  side,
  maxWidth,
  pinnedStyle,
  ruleStyle,
}: {
  title: string;
  right?: React.ReactNode;
  onBack?: () => void;
  backLabel?: string;
  side: number;
  maxWidth?: number;
  pinnedStyle: StyleProp<ViewStyle>;
  ruleStyle: StyleProp<ViewStyle>;
}) {
  const { colors, screenWidth, fonts, textScale, density } = useTheme();
  const titleMetrics = computeScaledFontMetrics(
    { size: 18, lineHeight: 24, tracking: -0.2 },
    { screenWidth, userScale: textScale },
  );
  const barHeight = screenWidth < 360 || density === 'compact' ? 54 : BAR;
  return (
    <View style={[styles.bar, { height: barHeight }]}>
      <View style={[styles.barRow, { maxWidth, paddingHorizontal: side }]}>
        <ScreenBackButton onBack={onBack} backLabel={backLabel} />
        <Animated.Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.86}
          accessibilityElementsHidden
          style={[
            styles.pinnedTitle,
            {
              color: colors.foreground,
              fontFamily: fonts.semibold,
              fontSize: titleMetrics.fontSize,
              lineHeight: titleMetrics.lineHeight,
              letterSpacing: titleMetrics.letterSpacing,
            },
            pinnedStyle,
          ]}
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
  info,
  headerExtra,
  largeStyle,
  inline = false,
  right,
  onBack,
  backLabel,
}: Pick<ScreenProps, 'title' | 'eyebrow' | 'subtitle' | 'info' | 'headerExtra' | 'right' | 'onBack' | 'backLabel'> & {
  largeStyle?: StyleProp<ViewStyle>;
  inline?: boolean;
}) {
  const { colors, screenWidth, fonts, textScale, density } = useTheme();
  const heroMetrics = computeScaledFontMetrics(typeScale.h1, {
    screenWidth,
    userScale: textScale,
  });
  const isCompactHeader = density === 'compact' || screenWidth < 360;
  const allowTwoLineTitle = effectiveFontScale(textScale) >= 1.5 || screenWidth < 360;

  if (inline) {
    return (
      <View
        style={[
          styles.largeHeader,
          isCompactHeader ? { paddingTop: space.xs, paddingBottom: space.md } : { paddingTop: space.sm, paddingBottom: space.md + 2 },
        ]}
      >
        <View style={styles.inlineRow}>
          <ScreenBackButton onBack={onBack} backLabel={backLabel} />
          <View style={styles.inlineTitleCol}>
            {eyebrow ? (
              <Text variant="eyebrow" tone="muted" style={styles.eyebrow}>
                {eyebrow}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
              <Text
                accessibilityRole="header"
                numberOfLines={allowTwoLineTitle ? 2 : 1}
                adjustsFontSizeToFit={!allowTwoLineTitle}
                minimumFontScale={0.82}
                style={[
                  styles.largeTitle,
                  {
                    flexShrink: 1,
                    color: colors.foreground,
                    fontFamily: fonts.bold,
                    fontSize: heroMetrics.fontSize,
                    lineHeight: heroMetrics.lineHeight,
                    letterSpacing: heroMetrics.letterSpacing,
                  },
                ]}
              >
                {title}
              </Text>
              {info ? <InfoButton topic={info} size="xs" /> : null}
            </View>
          </View>
          {right ? <View style={styles.inlineActions}>{right}</View> : null}
        </View>
        {subtitle ? (
          <Text variant="body" tone="muted" numberOfLines={2} style={styles.subtitle}>
            {subtitle}
          </Text>
        ) : null}
        {headerExtra ? <View style={styles.headerExtra}>{headerExtra}</View> : null}
      </View>
    );
  }

  return (
    <View
      style={[
        styles.largeHeader,
        isCompactHeader ? { paddingTop: space.xs, paddingBottom: space.md } : null,
      ]}
    >
      {eyebrow ? (
        <Text variant="eyebrow" tone="muted" style={styles.eyebrow}>
          {eyebrow}
        </Text>
      ) : null}
      <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }, largeStyle]}>
        <Text
          accessibilityRole="header"
          numberOfLines={allowTwoLineTitle ? 2 : 1}
          adjustsFontSizeToFit={!allowTwoLineTitle}
          minimumFontScale={0.84}
          style={[
            styles.largeTitle,
            {
              flexShrink: 1,
              color: colors.foreground,
              fontFamily: fonts.bold,
              fontSize: heroMetrics.fontSize,
              lineHeight: heroMetrics.lineHeight,
              letterSpacing: heroMetrics.letterSpacing,
            },
          ]}
        >
          {title}
        </Text>
        {info ? <InfoButton topic={info} size="xs" /> : null}
      </Animated.View>
      {subtitle ? (
        <Text variant="body" tone="muted" numberOfLines={2} style={styles.subtitle}>
          {subtitle}
        </Text>
      ) : null}
      {headerExtra ? <View style={styles.headerExtra}>{headerExtra}</View> : null}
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
  info,
  right,
  children,
  scroll = true,
  refreshing = false,
  onRefresh,
  contentStyle,
  headerExtra,
  scrollProps,
  gutter,
  onSwipeLeft,
  onSwipeRight,
  onBack,
  backLabel,
  disableSwipeBack = false,
  stickyHeader = false,
}: ScreenProps) {
  const router = useRouter();
  const pathname = usePathname() ?? '/';
  const insideTab = useIsInsideTab();
  const { colors, insets, wide, density, screenWidth, handler, y, largeStyle, pinnedStyle, ruleStyle } = useScreenChrome();
  const needsDeepLinkFallback =
    !insideTab &&
    !onBack &&
    !disableSwipeBack &&
    !router.canGoBack() &&
    !TAB_ROOT_PATHS.has(pathname) &&
    !pathname.startsWith('/auth');

  useNativeBackHandler(Boolean(onBack) || needsDeepLinkFallback, () => {
    if (onBack) {
      onBack();
      return true;
    }
    router.replace(fallbackRouteForPath(pathname) as never);
    return true;
  });

  // On iOS, native Stack fullScreenGestureEnabled handles interactive pop for normal stack screens;
  // only attach JS swipe-right when an explicit onSwipeRight or an in-screen onBack is used.
  const effectiveSwipeRight =
    onSwipeRight ?? (Platform.OS !== 'android' && onBack && !disableSwipeBack ? onBack : undefined);
  const { contentContainerStyle: scrollContentStyle, ...scrollRest } = scrollProps ?? {};
  const scrollNodeRef = useRef<any>(null);
  const scrollProxyRef = useMemo(
    () => ({
      get current() {
        const node = scrollNodeRef.current;
        const resolved = node?.getNode ? node.getNode() : node;
        if (!resolved || typeof resolved.scrollTo !== 'function') return null;
        return resolved as { scrollTo: (options: { y?: number; x?: number; animated?: boolean }) => void };
      },
    }),
    [],
  );
  const { viewportRef, extraPaddingBottom, contextValue } = useKeyboardScrollHost({
    scrollRef: scrollProxyRef,
    getScrollY: () => y.value,
  });

  const maxWidth = wide ? 880 : undefined;
  const isNarrow = screenWidth < 360;
  const compactScreen = isNarrow || density === 'compact';
  const side = gutter ?? (wide ? space.xxl : isNarrow ? space.md : space.lg);
  const sectionGap = compactScreen ? space.lg : space.xl;

  const showPinnedBar = !scroll || stickyHeader;
  const chrome = showPinnedBar
    ? { title, eyebrow, subtitle, info, headerExtra, largeStyle }
    : { title, eyebrow, subtitle, info, headerExtra, right, onBack, backLabel, inline: true };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      {showPinnedBar ? (
        <ScreenBar
          title={title}
          right={right}
          onBack={onBack}
          backLabel={backLabel}
          side={side}
          maxWidth={maxWidth}
          pinnedStyle={pinnedStyle}
          ruleStyle={ruleStyle}
        />
      ) : null}

      <SwipeDeck onSwipeLeft={onSwipeLeft} onSwipeRight={effectiveSwipeRight}>
        {scroll ? (
          <View ref={viewportRef} collapsable={false} style={{ flex: 1 }}>
            <KeyboardScrollProvider value={contextValue}>
              <Animated.ScrollView
                ref={scrollNodeRef}
                onScroll={handler}
                scrollEventThrottle={16}
                contentInsetAdjustmentBehavior="automatic"
                contentContainerStyle={[
                  {
                    paddingBottom:
                      (insideTab
                        ? Math.max(insets.bottom, space.xs + 2) + floatingClearance.tab
                        : insets.bottom + floatingClearance.stack) +
                      extraPaddingBottom,
                  },
                  scrollContentStyle,
                ]}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
                automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
                showsVerticalScrollIndicator={false}
                refreshControl={
                  onRefresh ? (
                    <RefreshControl
                      refreshing={refreshing}
                      onRefresh={() => {
                        void impactHaptic(ImpactFeedbackStyle.Light);
                        onRefresh();
                      }}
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
                  <View style={[{ gap: sectionGap }, contentStyle]}>{children}</View>
                </View>
              </Animated.ScrollView>
            </KeyboardScrollProvider>
          </View>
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
            <View style={[{ flex: 1, gap: sectionGap }, contentStyle]}>{children}</View>
          </View>
        )}
      </SwipeDeck>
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
    width: 48,
    height: 48,
    marginLeft: -space.sm - 2,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinnedTitle: {
    flex: 1,
    minWidth: 0,
    marginLeft: space.xs,
    fontFamily: fontFamily.semibold,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    marginLeft: space.sm,
    flexShrink: 0,
  },
  rule: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 1 },
  largeHeader: { paddingTop: space.xs + 2, paddingBottom: space.lg, overflow: 'hidden' },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  inlineTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  inlineActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    marginLeft: space.xs,
    flexShrink: 0,
  },
  eyebrow: { textTransform: 'uppercase', letterSpacing: 0.7 },
  largeTitle: {
    fontFamily: fontFamily.bold,
  },
  subtitle: { marginTop: 2 },
  headerExtra: { marginTop: space.md },
});
