import React from 'react';
import {
  Platform,
  RefreshControl,
  ScrollViewProps,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [12, 40], [0, 1], Extrapolation.CLAMP),
  }));
  const pinnedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [32, 56], [0, 1], Extrapolation.CLAMP),
  }));
  const ruleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [0, 8], [0, 1], Extrapolation.CLAMP),
  }));

  const maxWidth = wide ? 760 : undefined;
  const side = gutter ?? (wide ? space.xxl : space.lg);

  const header = (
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

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      <View style={styles.bar}>
        <Animated.Text
          numberOfLines={1}
          accessibilityElementsHidden
          style={[styles.pinnedTitle, { color: colors.foreground, left: side }, pinnedStyle]}
        >
          {title}
        </Animated.Text>
        <View style={[styles.actions, { right: space.sm }]}>{right}</View>
        <Animated.View style={[styles.rule, { backgroundColor: colors.border }, ruleStyle]} />
      </View>

      {scroll ? (
        <AnimatedScroll
          onScroll={handler}
          scrollEventThrottle={16}
          contentContainerStyle={{
            paddingBottom: (Platform.OS === 'web' ? 128 : 120) + insets.bottom,
          }}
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
          {...scrollProps}
        >
          <View style={{ width: '100%', maxWidth, alignSelf: 'center', paddingHorizontal: side }}>
            {header}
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
            paddingBottom: insets.bottom,
          }}
        >
          {header}
          <View style={[{ flex: 1, gap: space.md }, contentStyle]}>{children}</View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: BAR, justifyContent: 'center' },
  pinnedTitle: {
    position: 'absolute',
    right: 140,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.2,
    fontFamily: fontFamily.semibold,
  },
  actions: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  rule: { position: 'absolute', bottom: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth },
  largeHeader: { paddingTop: space.xs, paddingBottom: space.sm },
  eyebrow: { textTransform: 'uppercase', letterSpacing: 1.2 },
  largeTitle: {
    fontFamily: fontFamily.bold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.8,
  },
  subtitle: { marginTop: 2 },
});
