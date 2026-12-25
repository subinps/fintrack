import React from 'react';
import { Platform, RefreshControl, View, useWindowDimensions } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import Animated from 'react-native-reanimated';
import { FlashList } from '@shopify/flash-list';
import { useTheme } from './ThemeProvider';
import { useIsInsideTab } from './TabScene';
import { SwipeDeck } from './SwipeDeck';
import { ScreenBar, ScreenHeader, useScreenChrome, type ScreenProps } from './Screen';
import { floatingClearance, space } from './tokens';
import { ImpactFeedbackStyle, impactHaptic } from '../lib/haptics';
import { fallbackRouteForPath, TAB_ROOT_PATHS, useNativeBackHandler } from '../lib/navigationBack';

// FlashList owns its own scroll view; wrapping it lets the collapsing bar track the same offset.
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as unknown as React.ComponentType<
  Record<string, unknown>
>;

export interface ScreenListProps<T>
  extends Omit<ScreenProps, 'children' | 'scroll' | 'scrollProps' | 'contentStyle'> {
  data: readonly T[];
  renderItem: (item: T, index: number) => React.ReactElement | null;
  keyExtractor: (item: T, index: number) => string;
  /** Average row height in dp; 64 matches a two-line list row. */
  estimatedItemSize?: number;
  /** Cards and summaries above the rows; they scroll away with the list like any native list. */
  header?: React.ReactNode;
  footer?: React.ReactNode;
  empty?: React.ReactNode;
  extraData?: unknown;
  getItemType?: (item: T) => string | undefined;
  overrideItemLayout?: (layout: { span?: number; size?: number }, item: T, index: number) => void;
  itemGap?: number;
  onEndReached?: () => void;
}

/**
 * Native list shell: the same collapsed app bar and gutters as {@link Screen}, but rows render in a
 * recycled FlashList so a thousand-entry ledger scrolls on the UI thread instead of mounting every
 * row at once. Long screens use this; short settings pages can stay on Screen.
 */
export function ScreenList<T>({
  title,
  eyebrow,
  subtitle,
  info,
  right,
  headerExtra,
  gutter,
  data,
  renderItem,
  keyExtractor,
  estimatedItemSize = 64,
  header,
  footer,
  empty,
  extraData,
  getItemType,
  overrideItemLayout,
  itemGap,
  onEndReached,
  refreshing,
  onRefresh,
  onSwipeLeft,
  onSwipeRight,
  onBack,
  backLabel,
  disableSwipeBack = false,
  stickyHeader = false,
}: ScreenListProps<T>) {
  const router = useRouter();
  const pathname = usePathname() ?? '/';
  const insideTab = useIsInsideTab();
  const { colors, insets, wide, density, screenWidth, handler, largeStyle, pinnedStyle, ruleStyle } = useScreenChrome();
  const { height: windowHeight } = useWindowDimensions();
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

  const effectiveSwipeRight =
    onSwipeRight ?? (Platform.OS !== 'android' && onBack && !disableSwipeBack ? onBack : undefined);

  const maxWidth = wide ? 880 : undefined;
  const isNarrow = screenWidth < 360;
  const side = gutter ?? (wide ? space.xxl : isNarrow ? space.md : space.lg);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      {stickyHeader ? (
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
        <View style={{ flex: 1, minHeight: 0, width: '100%', maxWidth, alignSelf: 'center' }}>
          <AnimatedFlashList
          data={data as unknown[]}
          renderItem={({ item, index }: { item: T; index: number }) => renderItem(item, index)}
          keyExtractor={(item: T, index: number) => keyExtractor(item, index)}
          estimatedItemSize={estimatedItemSize}
          estimatedListSize={{
            width: Math.max(280, (maxWidth ? Math.min(screenWidth, maxWidth) : screenWidth) - side * 2),
            height: Math.max(320, windowHeight - insets.top - 120),
          }}
          extraData={extraData}
          getItemType={getItemType ? (item: T) => getItemType(item) : undefined}
          overrideItemLayout={overrideItemLayout}
          onScroll={handler}
          scrollEventThrottle={16}
          onEndReached={onEndReached}
          onEndReachedThreshold={0.5}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          contentContainerStyle={{
            paddingHorizontal: side,
            paddingBottom: insideTab
              ? Math.max(insets.bottom, space.xs + 2) + floatingClearance.tab
              : insets.bottom + floatingClearance.stack,
          }}
          ItemSeparatorComponent={
            itemGap ? () => <View style={{ height: itemGap }} /> : undefined
          }
          ListHeaderComponent={
            <View style={{ marginBottom: data.length > 0 ? space.sm : 0 }}>
              <ScreenHeader
                title={title}
                eyebrow={eyebrow}
                subtitle={subtitle}
                info={info}
                headerExtra={headerExtra}
                largeStyle={stickyHeader ? largeStyle : undefined}
                inline={!stickyHeader}
                right={!stickyHeader ? right : undefined}
                onBack={!stickyHeader ? onBack : undefined}
                backLabel={!stickyHeader ? backLabel : undefined}
              />
              {header ? <View style={{ gap: space.md }}>{header}</View> : null}
            </View>
          }
          ListFooterComponent={footer ? <View style={{ paddingTop: space.md }}>{footer}</View> : null}
          ListEmptyComponent={empty as React.ReactElement | null}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={!!refreshing}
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
        />
        </View>
      </SwipeDeck>
    </View>
  );
}
