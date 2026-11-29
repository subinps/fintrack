import React from 'react';
import {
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
  eyebrow?: string;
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

const BAR = 56;

/**
 * Every screen sits on this shell: a large header that collapses to a pinned bar on scroll, phone
 * gutters, a tablet max-width, pull-to-refresh and a safe area on top.
 */
export function Screen({
  title,
  eyebrow,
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

  const titleStyle = useAnimatedStyle(() => {
    const progress = interpolate(y.value, [0, 72], [1, 0], Extrapolation.CLAMP);
    return {
      transform: [{ translateY: interpolate(y.value, [0, 72], [0, -12], Extrapolation.CLAMP) }],
      opacity: progress,
    };
  });
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [12, 48], [0, 1], Extrapolation.CLAMP),
  }));
  const pinnedTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [36, 64], [0, 1], Extrapolation.CLAMP),
  }));

  const maxWidth = wide ? 760 : undefined;
  const side = gutter ?? (wide ? space.xxl : space.xl);

  const header = (
    <View style={{ paddingTop: space.sm }}>
      {eyebrow ? (
        <Text variant="eyebrow" tone="strong" style={styles.eyebrow}>
          {eyebrow}
        </Text>
      ) : null}
      <Animated.Text
        accessibilityRole="header"
        numberOfLines={1}
        style={[
          styles.largeTitle,
          { color: colors.foreground },
          titleStyle,
        ]}
      >
        {title}
      </Animated.Text>
      {headerExtra}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      <View style={[styles.bar, { height: BAR }]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.barBackground, { backgroundColor: colors.background }, barStyle]} />
        <Animated.Text
          numberOfLines={1}
          accessibilityElementsHidden
          style={[
            styles.pinnedTitle,
            { color: colors.foreground, left: side },
            pinnedTitleStyle,
          ]}
        >
          {title}
        </Animated.Text>
        <View style={styles.actions}>{right}</View>
        <View style={[styles.barRule, { backgroundColor: colors.border }, barStyle]} />
      </View>

      {scroll ? (
        <AnimatedScroll
          onScroll={handler}
          scrollEventThrottle={16}
          contentContainerStyle={{ paddingBottom: 112 }}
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
            <View style={[{ gap: space.lg, marginTop: space.lg }, contentStyle]}>{children}</View>
          </View>
        </AnimatedScroll>
      ) : (
        <View style={{ flex: 1, width: '100%', maxWidth, alignSelf: 'center', paddingHorizontal: side }}>
          {header}
          <View style={[{ flex: 1, gap: space.lg, marginTop: space.lg }, contentStyle]}>{children}</View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { justifyContent: 'center' },
  barBackground: { borderBottomWidth: 0 },
  barRule: { position: 'absolute', bottom: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth },
  pinnedTitle: {
    position: 'absolute',
    right: 132,
    fontSize: 18,
    lineHeight: 22,
    letterSpacing: -0.3,
    fontFamily: fontFamily.semibold,
  },
  actions: {
    position: 'absolute',
    right: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  eyebrow: { textTransform: 'uppercase' },
  largeTitle: {
    fontFamily: fontFamily.bold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.9,
    marginTop: space.xs,
    marginBottom: space.xs,
  },
});
