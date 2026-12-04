import React, { useMemo, useState } from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import Animated, {
  FadeIn,
  useAnimatedProps,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { alpha, radius, space } from './tokens';

const AnimatedPath = Animated.createAnimatedComponent(Path);

export interface Point {
  label: string;
  value: number;
}

function buildPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    const controlX = (current.x + next.x) / 2;
    path += ` C ${controlX} ${current.y}, ${controlX} ${next.y}, ${next.x} ${next.y}`;
  }
  return path;
}

/**
 * Smooth gradient line with optional touch scrubbing. Values are raw numbers (pass minor units and
 * format with `formatValue`) so the same chart serves net worth, cash flow and balances.
 */
export function ChartLine({
  data,
  height = 180,
  color,
  formatValue,
  scrub = true,
  showDots = false,
  style,
  emptyLabel = 'Not enough history yet',
}: {
  data: Point[];
  height?: number;
  color?: string;
  formatValue?: (value: number) => string;
  scrub?: boolean;
  showDots?: boolean;
  style?: StylePropCompat;
  emptyLabel?: string;
}) {
  const { colors, reduceMotion } = useTheme();
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const stroke = color ?? colors.primary;
  const progress = useSharedValue(reduceMotion ? 1 : 0);
  const padding = { top: 16, right: 6, bottom: 14, left: 6 };

  React.useEffect(() => {
    progress.value = withTiming(1, { duration: 700 });
  }, [progress]);

  const geometry = useMemo(() => {
    if (width === 0 || data.length === 0) return null;
    const values = data.map((point) => point.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const innerWidth = width - padding.left - padding.right;
    const innerHeight = height - padding.top - padding.bottom;
    const points = data.map((point, index) => ({
      x: padding.left + (data.length === 1 ? innerWidth / 2 : (index / (data.length - 1)) * innerWidth),
      y: padding.top + innerHeight - ((point.value - min) / span) * innerHeight,
    }));
    const line = buildPath(points);
    const area = `${line} L ${points[points.length - 1].x} ${height - padding.bottom} L ${points[0].x} ${height - padding.bottom} Z`;
    const length = points.slice(1).reduce((total, point, index) => {
      const previous = points[index];
      return total + Math.hypot(point.x - previous.x, point.y - previous.y);
    }, 0);
    return { points, line, area, min, max, length };
  }, [data, width, height, padding.bottom, padding.left, padding.right, padding.top]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: (geometry?.length ?? 0) * (1 - progress.value),
  }));

  if (data.length < 2) {
    return (
      <View style={[{ height: Math.min(height, 88), alignItems: 'center', justifyContent: 'center' }, style as ViewStyle]}>
        <Text variant="caption" tone="muted">
          {emptyLabel}
        </Text>
      </View>
    );
  }

  const activePoint = active !== null && geometry ? geometry.points[active] : null;
  const activeDatum = active !== null ? data[active] : null;

  return (
    <View
      style={[{ height, width: '100%' }, style as ViewStyle]}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => scrub}
      onMoveShouldSetResponder={() => scrub}
      onResponderGrant={(event) => {
        if (!geometry) return;
        const x = event.nativeEvent.locationX;
        const ratio = Math.max(0, Math.min(1, (x - padding.left) / (width - padding.left - padding.right)));
        setActive(Math.round(ratio * (data.length - 1)));
      }}
      onResponderMove={(event) => {
        if (!geometry) return;
        const x = event.nativeEvent.locationX;
        const ratio = Math.max(0, Math.min(1, (x - padding.left) / (width - padding.left - padding.right)));
        setActive(Math.round(ratio * (data.length - 1)));
      }}
      onResponderRelease={() => setActive(null)}
      accessibilityRole="image"
      accessibilityLabel={`Line chart with ${data.length} points, from ${formatValue?.(data[0].value) ?? data[0].value} to ${formatValue?.(data[data.length - 1].value) ?? data[data.length - 1].value}`}
    >
      {geometry ? (
        <Svg width={width} height={height}>
          <Defs>
            <LinearGradient id="lineFill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={stroke} stopOpacity={0.34} />
              <Stop offset="1" stopColor={stroke} stopOpacity={0.01} />
            </LinearGradient>
          </Defs>
          <Path d={geometry.area} fill="url(#lineFill)" />
          <AnimatedPath
            d={geometry.line}
            stroke={stroke}
            strokeWidth={2.5}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={[geometry.length, geometry.length]}
            animatedProps={animatedProps}
          />
          {showDots
            ? geometry.points.map((point, index) => (
                <Circle key={index} cx={point.x} cy={point.y} r={2.4} fill={stroke} opacity={0.8} />
              ))
            : null}
          {activePoint ? (
            <G>
              <Line
                x1={activePoint.x}
                y1={padding.top}
                x2={activePoint.x}
                y2={height - padding.bottom}
                stroke={colors.borderStrong}
                strokeWidth={1}
                strokeDasharray="3 4"
              />
              <Circle cx={activePoint.x} cy={activePoint.y} r={6} fill={alpha(stroke, 0.25)} />
              <Circle cx={activePoint.x} cy={activePoint.y} r={3.5} fill={stroke} stroke={colors.card} strokeWidth={1.5} />
            </G>
          ) : null}
        </Svg>
      ) : null}
      {activeDatum && formatValue ? (
        <View style={[styles.tooltip, { backgroundColor: colors.card, borderColor: colors.border }]} pointerEvents="none">
          <Text variant="caption" tone="muted">
            {activeDatum.label}
          </Text>
          <Text variant="label" tabular monoSize="caption">
            {formatValue(activeDatum.value)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Axis hints under a chart: first / middle / last label. */
export function ChartAxis({ labels }: { labels: string[] }) {
  const { colors } = useTheme();
  if (labels.length === 0) return null;
  return (
    <View style={styles.axis}>
      {labels.map((label, index) => (
        <Text
          key={`${label}-${index}`}
          variant="caption"
          color={colors.mutedForeground}
          style={{ flex: 1, textAlign: index === 0 ? 'left' : index === labels.length - 1 ? 'right' : 'center' }}
        >
          {label}
        </Text>
      ))}
    </View>
  );
}

export function Sparkline({
  data,
  color,
  height = 36,
  width = 96,
}: {
  data: number[];
  color?: string;
  height?: number;
  width?: number;
}) {
  const { colors } = useTheme();
  if (data.length < 2) return <View style={{ height, width }} />;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const points = data.map((value, index) => ({
    x: (index / (data.length - 1)) * width,
    y: height - 3 - ((value - min) / span) * (height - 6),
  }));
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" accessible={false}>
      <Svg width={width} height={height}>
        <Path d={buildPath(points)} stroke={color ?? colors.primary} strokeWidth={2} fill="none" strokeLinecap="round" />
      </Svg>
    </View>
  );
}

/** Animated allocation donut. Segments are drawn as dash arcs so it stays cheap on mid-range phones. */
export function ChartDonut({
  segments,
  size = 148,
  thickness = 16,
  centerLabel,
  centerValue,
}: {
  segments: { label: string; value: number; color: string }[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
}) {
  const { colors, reduceMotion } = useTheme();
  const total = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0) || 1;
  const radiusValue = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radiusValue;
  let offset = 0;

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.duration(320)}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={radiusValue} stroke={colors.surfaceStrong} strokeWidth={thickness} fill="none" />
        {segments.map((segment) => {
          const share = Math.max(0, segment.value) / total;
          const dash = Math.max(0, share * circumference - 2);
          const rotation = (offset / circumference) * 360 - 90;
          offset += share * circumference;
          if (dash <= 0) return null;
          return (
            <Circle
              key={segment.label}
              cx={size / 2}
              cy={size / 2}
              r={radiusValue}
              stroke={segment.color}
              strokeWidth={thickness}
              strokeDasharray={`${dash} ${circumference}`}
              strokeLinecap="round"
              fill="none"
              rotation={rotation}
              origin={`${size / 2}, ${size / 2}`}
            />
          );
        })}
      </Svg>
      <View style={{ alignItems: 'center' }}>
        {centerLabel ? (
          <Text variant="caption" tone="muted">
            {centerLabel}
          </Text>
        ) : null}
        {centerValue ? (
          <Text variant="h3" tabular monoSize="title">
            {centerValue}
          </Text>
        ) : null}
      </View>
    </Animated.View>
  );
}

/** Grouped income/expense bars for the last N months. */
export function ChartBars({
  data,
  height = 132,
  incomeColor,
  expenseColor,
  formatValue,
}: {
  data: { label: string; income: number; expense: number }[];
  height?: number;
  incomeColor?: string;
  expenseColor?: string;
  formatValue?: (value: number) => string;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const income = incomeColor ?? colors.income;
  const expense = expenseColor ?? colors.expense;
  const max = Math.max(1, ...data.flatMap((row) => [row.income, row.expense]));
  const gap = 10;
  const group = data.length > 0 ? (width - gap * (data.length - 1)) / data.length : 0;
  const barWidth = Math.max(4, (group - 4) / 2);

  return (
    <View style={{ gap: space.md }}>
      <View style={{ height }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Svg width={width} height={height}>
            {data.map((row, index) => {
              const x = index * (group + gap);
              const incomeHeight = (row.income / max) * (height - 20);
              const expenseHeight = (row.expense / max) * (height - 20);
              return (
                <G key={`${row.label}-${index}`}>
                  <Rect x={x} y={height - 18 - incomeHeight} width={barWidth} height={incomeHeight} rx={3} fill={income} opacity={0.95} />
                  <Rect x={x + barWidth + 3} y={height - 18 - expenseHeight} width={barWidth} height={expenseHeight} rx={3} fill={expense} opacity={0.8} />
                </G>
              );
            })}
          </Svg>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap }}>
        {data.map((row, index) => (
          <Text
            key={`${row.label}-${index}`}
            variant="caption"
            tone="muted"
            numberOfLines={1}
            style={{ flex: 1, minWidth: 0, textAlign: 'center' }}
          >
            {row.label}
          </Text>
        ))}
      </View>
      {formatValue ? (
        <Text variant="caption" tone="muted">
          Peak {formatValue(max)}
        </Text>
      ) : null}
    </View>
  );
}

export function ChartLegend({ items }: { items: { label: string; color: string; value?: string }[] }) {
  return (
    <View style={{ gap: space.sm }}>
      {items.map((item) => (
        <View key={item.label} style={styles.legendRow}>
          <View style={[styles.dot, { backgroundColor: item.color }]} />
          <Text variant="label" style={{ flex: 1 }} numberOfLines={1}>
            {item.label}
          </Text>
          {item.value ? (
            <Text variant="label" tabular monoSize="caption">
              {item.value}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

type StylePropCompat = ViewStyle | ViewStyle[] | undefined;

const styles = StyleSheet.create({
  tooltip: {
    position: 'absolute',
    top: 0,
    right: 0,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: space.sm,
    paddingVertical: 3,
    alignItems: 'flex-end',
  },
  axis: { flexDirection: 'row', marginTop: space.xs },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 22 },
  dot: { width: 8, height: 8, borderRadius: radius.pill },
});
