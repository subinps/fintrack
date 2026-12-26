import React, { useId, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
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
import { selectionHaptic } from '../lib/haptics';

const AnimatedPath = Animated.createAnimatedComponent(Path);

export interface Point {
  label: string;
  value: number;
}

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    const controlX = ((current.x + next.x) / 2).toFixed(1);
    path += ` C ${controlX} ${current.y.toFixed(1)}, ${controlX} ${next.y.toFixed(1)}, ${next.x.toFixed(1)} ${next.y.toFixed(1)}`;
  }
  return path;
}

function buildLinearPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  return points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(' ');
}

function downsampleIndices(count: number, maxDots: number): number[] {
  if (count <= maxDots) return Array.from({ length: count }, (_, i) => i);
  const result = new Set<number>([0, count - 1]);
  const step = (count - 1) / (maxDots - 1);
  for (let i = 1; i < maxDots - 1; i += 1) {
    result.add(Math.round(i * step));
  }
  return [...result].sort((a, b) => a - b);
}

/**
 * Smooth gradient trend chart with optional dual-wave ribbon depth (`ribbon`), hollow data-node
 * rings (`nodes`), touch scrubbing tooltip, and animated reveal.
 */
export function ChartLine({
  data,
  height = 180,
  color,
  formatValue,
  scrub = true,
  showDots = false,
  variant = 'ribbon',
  style,
  emptyLabel = 'Not enough history yet',
}: {
  data: Point[];
  height?: number;
  color?: string;
  formatValue?: (value: number) => string;
  scrub?: boolean;
  showDots?: boolean;
  variant?: 'ribbon' | 'nodes' | 'smooth';
  style?: StylePropCompat;
  emptyLabel?: string;
}) {
  const { colors, reduceMotion, privacy } = useTheme();
  const uid = useId().replace(/[:]/g, '');
  const gradId = `lineFill_${uid}`;
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const lastActiveRef = useRef<number | null>(null);
  const stroke = color ?? colors.primary;
  const progress = useSharedValue(reduceMotion ? 1 : 0);
  const padding = { top: 20, right: 10, bottom: 16, left: 10 };

  React.useEffect(() => {
    progress.value = reduceMotion ? 1 : 0;
    if (!reduceMotion) {
      progress.value = withTiming(1, { duration: 680 });
    }
  }, [progress, reduceMotion, data.length]);

  const geometry = useMemo(() => {
    if (width === 0 || data.length === 0) return null;
    const values = data.map((point) => point.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const isFlat = max === min;
    const span = max - min || 1;
    const innerWidth = Math.max(1, width - padding.left - padding.right);
    const innerHeight = Math.max(1, height - padding.top - padding.bottom);
    const points =
      data.length === 1
        ? [
            { x: padding.left, y: padding.top + innerHeight * 0.5 },
            { x: padding.left + innerWidth, y: padding.top + innerHeight * 0.5 },
          ]
        : data.map((point, index) => ({
            x: padding.left + (index / (data.length - 1)) * innerWidth,
            y: isFlat
              ? padding.top + innerHeight * 0.5
              : padding.top + innerHeight - ((point.value - min) / span) * innerHeight,
          }));

    const useNodes = variant === 'nodes' && data.length > 1;
    const line = useNodes ? buildLinearPath(points) : buildSmoothPath(points);
    const area = `${line} L ${points[points.length - 1].x.toFixed(1)} ${(height - padding.bottom).toFixed(1)} L ${points[0].x.toFixed(1)} ${(height - padding.bottom).toFixed(1)} Z`;

    // Secondary echo/shadow wave underneath primary ribbon for layered depth.
    const echoPoints = points.map((pt, index) => {
      const wave = Math.sin((index / Math.max(1, points.length - 1)) * Math.PI) * 5;
      return {
        x: pt.x,
        y: Math.min(height - padding.bottom - 2, pt.y + 6 + wave),
      };
    });
    const echoLine = variant === 'ribbon' ? buildSmoothPath(echoPoints) : '';

    const length = points.slice(1).reduce((total, point, index) => {
      const previous = points[index];
      return total + Math.hypot(point.x - previous.x, point.y - previous.y);
    }, 0);

    const nodeIndices = useNodes || (showDots && data.length > 1) ? downsampleIndices(points.length, 10) : [];
    const guideYs = [0.22, 0.56, 0.9].map((ratio) => padding.top + innerHeight * ratio);

    return { points, line, echoLine, area, min, max, length: Math.max(1, length), nodeIndices, guideYs };
  }, [data, width, height, padding.bottom, padding.left, padding.right, padding.top, variant, showDots]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: (geometry?.length ?? 0) * (1 - progress.value),
  }));

  const updateActiveFromX = (x: number) => {
    if (!geometry || width <= padding.left + padding.right) return;
    const ratio = Math.max(0, Math.min(1, (x - padding.left) / (width - padding.left - padding.right)));
    const next = data.length <= 1 ? 0 : Math.round(ratio * (data.length - 1));
    if (next !== lastActiveRef.current) {
      lastActiveRef.current = next;
      setActive(next);
      void selectionHaptic();
    }
  };

  if (data.length === 0) {
    return (
      <View style={[{ height: Math.min(height, 88), alignItems: 'center', justifyContent: 'center' }, style as ViewStyle]}>
        <Text variant="caption" tone="muted">
          {emptyLabel}
        </Text>
      </View>
    );
  }

  const activePoint =
    active !== null && geometry
      ? data.length === 1
        ? geometry.points[geometry.points.length - 1]
        : geometry.points[active]
      : null;
  const activeDatum = active !== null ? data[active] : null;
  const lastPoint = geometry ? geometry.points[geometry.points.length - 1] : null;
  const alignTooltipLeft = activePoint && width > 0 && activePoint.x > width * 0.56;

  return (
    <View
      style={[{ height, width: '100%' }, style as ViewStyle]}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => scrub}
      onMoveShouldSetResponder={() => scrub}
      onResponderGrant={(event) => updateActiveFromX(event.nativeEvent.locationX)}
      onResponderMove={(event) => updateActiveFromX(event.nativeEvent.locationX)}
      onResponderRelease={() => {
        lastActiveRef.current = null;
        setActive(null);
      }}
      onResponderTerminate={() => {
        lastActiveRef.current = null;
        setActive(null);
      }}
      accessibilityRole="image"
      accessibilityLabel={
        privacy
          ? 'Line chart, balances hidden'
          : data.length === 1
            ? `Line chart showing ${data[0].label}: ${formatValue?.(data[0].value) ?? data[0].value}`
            : `Line chart with ${data.length} points, from ${formatValue?.(data[0].value) ?? data[0].value} to ${formatValue?.(data[data.length - 1].value) ?? data[data.length - 1].value}`
      }
    >
      {geometry ? (
        <Svg width={width} height={height}>
          <Defs>
            <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={stroke} stopOpacity={variant === 'nodes' ? 0.3 : 0.36} />
              <Stop offset="0.72" stopColor={stroke} stopOpacity={0.07} />
              <Stop offset="1" stopColor={stroke} stopOpacity={0.0} />
            </LinearGradient>
          </Defs>

          {geometry.guideYs.map((y, index) => (
            <Line
              key={`g-${index}`}
              x1={padding.left}
              y1={y}
              x2={width - padding.right}
              y2={y}
              stroke={alpha(colors.borderStrong, 0.5)}
              strokeWidth={1}
              strokeDasharray="3 5"
            />
          ))}

          <Path d={geometry.area} fill={`url(#${gradId})`} />

          {geometry.echoLine ? (
            <Path
              d={geometry.echoLine}
              stroke={alpha(stroke, 0.24)}
              strokeWidth={2}
              fill="none"
              strokeLinecap="round"
            />
          ) : null}

          <AnimatedPath
            d={geometry.line}
            stroke={stroke}
            strokeWidth={variant === 'nodes' ? 2.4 : 2.8}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={[geometry.length, geometry.length]}
            animatedProps={animatedProps}
          />

          {geometry.nodeIndices.map((idx) => {
            const point = geometry.points[idx];
            if (!point) return null;
            if (variant === 'nodes') {
              return (
                <Circle
                  key={`n-${idx}`}
                  cx={point.x}
                  cy={point.y}
                  r={3.5}
                  fill={colors.card}
                  stroke={stroke}
                  strokeWidth={2.2}
                />
              );
            }
            return <Circle key={`d-${idx}`} cx={point.x} cy={point.y} r={2.5} fill={stroke} opacity={0.85} />;
          })}

          {!activePoint && lastPoint && variant !== 'nodes' ? (
            <G>
              <Circle cx={lastPoint.x} cy={lastPoint.y} r={6.5} fill={alpha(stroke, 0.22)} />
              <Circle cx={lastPoint.x} cy={lastPoint.y} r={3.4} fill={stroke} stroke={colors.card} strokeWidth={1.6} />
            </G>
          ) : null}

          {activePoint ? (
            <G>
              <Line
                x1={activePoint.x}
                y1={padding.top - 4}
                x2={activePoint.x}
                y2={height - padding.bottom}
                stroke={colors.borderStrong}
                strokeWidth={1.2}
                strokeDasharray="3 4"
              />
              <Circle cx={activePoint.x} cy={activePoint.y} r={7.5} fill={alpha(stroke, 0.25)} />
              <Circle cx={activePoint.x} cy={activePoint.y} r={4} fill={stroke} stroke={colors.card} strokeWidth={2} />
            </G>
          ) : null}
        </Svg>
      ) : null}
      {geometry && formatValue && !privacy && geometry.max !== geometry.min ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {[
            { y: geometry.guideYs[0], value: geometry.max },
            { y: geometry.guideYs[1], value: (geometry.max + geometry.min) / 2 },
            { y: geometry.guideYs[2], value: geometry.min },
          ].map((tick, idx) => (
            <Text
              key={`yl-${idx}`}
              variant="eyebrow"
              tone="muted"
              tabular
              numberOfLines={1}
              style={{
                position: 'absolute',
                left: padding.left,
                top: Math.max(0, tick.y - 14),
                fontSize: 9.5,
                lineHeight: 12,
                opacity: 0.72,
              }}
            >
              {formatValue(tick.value)}
            </Text>
          ))}
        </View>
      ) : null}
      {activeDatum && formatValue ? (
        <View
          style={[
            styles.tooltip,
            alignTooltipLeft ? { left: padding.left, alignItems: 'flex-start' } : { right: padding.right, alignItems: 'flex-end' },
            { backgroundColor: colors.card, borderColor: colors.borderStrong },
          ]}
          pointerEvents="none"
        >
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
  const { colors, privacy } = useTheme();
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
  const { colors, privacy } = useTheme();
  const uid = useId().replace(/[:]/g, '');
  if (data.length < 2) return <View style={{ height, width }} />;
  const stroke = color ?? colors.primary;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const points = data.map((value, index) => ({
    x: 2 + (index / (data.length - 1)) * (width - 4),
    y: height - 4 - ((value - min) / span) * (height - 8),
  }));
  const path = buildSmoothPath(points);
  const area = `${path} L ${points[points.length - 1].x.toFixed(1)} ${height} L ${points[0].x.toFixed(1)} ${height} Z`;
  const last = points[points.length - 1];
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" accessible={false}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id={`spark_${uid}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={stroke} stopOpacity={0.28} />
            <Stop offset="1" stopColor={stroke} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d={area} fill={`url(#spark_${uid})`} />
        <Path d={path} stroke={stroke} strokeWidth={2.2} fill="none" strokeLinecap="round" />
        <Circle cx={last.x} cy={last.y} r={2.5} fill={stroke} />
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
  const { colors, reduceMotion, privacy } = useTheme();
  const total = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0) || 1;
  const radiusValue = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radiusValue;
  let offset = 0;

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.duration(320)}
      accessibilityRole="image"
      accessibilityLabel={
        privacy
          ? 'Allocation chart, balances hidden'
          : `${centerLabel ? `${centerLabel}: ` : ''}${centerValue ?? 'Allocation chart'}`
      }
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={radiusValue} stroke={colors.surfaceStrong} strokeWidth={thickness} fill="none" />
        {segments.map((segment) => {
          const share = Math.max(0, segment.value) / total;
          const gap = segments.length > 1 ? 4 : 0;
          const dash = Math.max(0, share * circumference - gap);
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
      <View style={{ alignItems: 'center', paddingHorizontal: thickness + 4 }}>
        {centerLabel ? (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {centerLabel}
          </Text>
        ) : null}
        {centerValue ? (
          <Text variant="h3" tabular monoSize="title" numberOfLines={1} adjustsFontSizeToFit>
            {privacy ? '••••' : centerValue}
          </Text>
        ) : null}
      </View>
    </Animated.View>
  );
}

export function abbreviateCategoryLabel(label: string, maxLength = 8): string {
  const trimmed = label.trim();
  if (trimmed.length <= maxLength) return trimmed;
  const words = trimmed.split(/[\s&/]+/).filter(Boolean);
  if (words.length >= 2 && words[0].length <= maxLength) {
    return `${words[0].slice(0, maxLength - 1)}.`;
  }
  return `${trimmed.slice(0, Math.max(3, maxLength - 1))}.`;
}

/**
 * Floating-track pill-capsule bars with vertical gradient fills and touch/tap inspection.
 * Replaces plain flat-topped rectangles with soft full-rounded capsule columns.
 */
export function ChartBars({
  data,
  height = 140,
  incomeColor,
  expenseColor,
  formatValue,
  onPressIndex,
}: {
  data: { label: string; income: number; expense: number }[];
  height?: number;
  incomeColor?: string;
  expenseColor?: string;
  formatValue?: (value: number) => string;
  onPressIndex?: (index: number) => void;
}) {
  const { colors, privacy } = useTheme();
  const uid = useId().replace(/[:]/g, '');
  const incGrad = `barInc_${uid}`;
  const expGrad = `barExp_${uid}`;
  const [width, setWidth] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const lastIndexRef = useRef<number | null>(null);

  const income = incomeColor ?? colors.income;
  const expense = expenseColor ?? colors.expense;
  const max = Math.max(1, ...data.flatMap((row) => [row.income, row.expense]));
  const gap = 10;
  const padTop = 8;
  const padBottom = 10;
  const usableHeight = Math.max(24, height - padTop - padBottom);
  const group = data.length > 0 ? Math.max(0, (width - gap * (data.length - 1)) / data.length) : 0;
  const barWidth = Math.max(6, Math.min(14, (group - 6) / 2));
  const rx = barWidth / 2;

  const updateSelected = (x: number) => {
    if (width <= 0 || data.length === 0) return;
    const step = group + gap;
    const idx = Math.max(0, Math.min(data.length - 1, Math.floor(x / Math.max(1, step))));
    if (idx !== lastIndexRef.current) {
      lastIndexRef.current = idx;
      setSelectedIndex(idx);
      void selectionHaptic();
    }
  };

  const activeRow = selectedIndex !== null ? data[selectedIndex] : null;
  const activeColIdx = selectedIndex ?? data.length - 1;

  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.barsMetaRow}>
        {activeRow ? (
          <View style={[styles.barInspectPill, { backgroundColor: colors.surfaceStrong, borderColor: colors.border }]}>
            <Text variant="caption" style={{ fontFamily: undefined }} tone="default">
              {activeRow.label}
            </Text>
            <Text variant="caption" tone="income" tabular>
              {privacy ? '••••' : `+${formatValue ? formatValue(activeRow.income) : Math.round(activeRow.income)}`}
            </Text>
            <Text variant="caption" tone="muted">
              ·
            </Text>
            <Text variant="caption" tone="expense" tabular>
              {privacy ? '••••' : `-${formatValue ? formatValue(activeRow.expense) : Math.round(activeRow.expense)}`}
            </Text>
          </View>
        ) : (
          <Text variant="caption" tone="muted">
            {privacy
              ? 'Balances hidden · Tap bars to inspect'
              : formatValue
                ? `Peak ${formatValue(max)} · Tap bars to inspect`
                : 'Tap bars to inspect'}
          </Text>
        )}
      </View>

      <View
        style={{ height }}
        accessibilityRole="image"
        accessibilityLabel={privacy ? 'Bar chart, balances hidden' : `Bar chart with ${data.length} columns`}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => data.length > 0}
        onMoveShouldSetResponder={() => data.length > 0}
        onResponderGrant={(event) => updateSelected(event.nativeEvent.locationX)}
        onResponderMove={(event) => updateSelected(event.nativeEvent.locationX)}
        onResponderRelease={() => {
          lastIndexRef.current = null;
          setSelectedIndex(null);
        }}
        onResponderTerminate={() => {
          lastIndexRef.current = null;
          setSelectedIndex(null);
        }}
      >
        {width > 0 ? (
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id={incGrad} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={income} stopOpacity={1} />
                <Stop offset="1" stopColor={income} stopOpacity={0.55} />
              </LinearGradient>
              <LinearGradient id={expGrad} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={expense} stopOpacity={0.95} />
                <Stop offset="1" stopColor={expense} stopOpacity={0.48} />
              </LinearGradient>
            </Defs>

            {[0, 0.25, 0.6].map((ratio, idx) => (
              <Line
                key={`bg-${idx}`}
                x1={0}
                y1={padTop + usableHeight * ratio}
                x2={width}
                y2={padTop + usableHeight * ratio}
                stroke={alpha(colors.borderStrong, 0.4)}
                strokeWidth={1}
                strokeDasharray="3 5"
              />
            ))}

            {data.map((row, index) => {
              const colX = index * (group + gap);
              const pairTotalWidth = barWidth * 2 + 4;
              const startX = colX + (group - pairTotalWidth) / 2;
              const bottomY = height - padBottom;
              const incH = row.income > 0 ? Math.max(barWidth, (row.income / max) * usableHeight) : barWidth * 0.65;
              const expH = row.expense > 0 ? Math.max(barWidth, (row.expense / max) * usableHeight) : barWidth * 0.65;
              const isSelected = selectedIndex === index;
              const isLatest = selectedIndex === null && index === activeColIdx;
              const dimmed = selectedIndex !== null && !isSelected;
              const trackOpacity = isSelected ? 0.9 : 0.45;

              return (
                <G key={`${row.label}-${index}`} opacity={dimmed ? 0.42 : 1}>
                  {isSelected || isLatest ? (
                    <Rect
                      x={colX + 2}
                      y={padTop - 4}
                      width={Math.max(pairTotalWidth + 6, group - 4)}
                      height={usableHeight + 8}
                      rx={10}
                      fill={alpha(colors.primary, isSelected ? 0.12 : 0.06)}
                    />
                  ) : null}

                  {/* Background track pills */}
                  <Rect
                    x={startX}
                    y={padTop}
                    width={barWidth}
                    height={usableHeight}
                    rx={rx}
                    fill={alpha(colors.surfaceStrong, trackOpacity)}
                  />
                  <Rect
                    x={startX + barWidth + 4}
                    y={padTop}
                    width={barWidth}
                    height={usableHeight}
                    rx={rx}
                    fill={alpha(colors.surfaceStrong, trackOpacity)}
                  />

                  {/* Income & expense filled gradient pills */}
                  <Rect
                    x={startX}
                    y={bottomY - incH}
                    width={barWidth}
                    height={incH}
                    rx={rx}
                    fill={row.income > 0 ? `url(#${incGrad})` : alpha(colors.borderStrong, 0.4)}
                  />
                  <Rect
                    x={startX + barWidth + 4}
                    y={bottomY - expH}
                    width={barWidth}
                    height={expH}
                    rx={rx}
                    fill={row.expense > 0 ? `url(#${expGrad})` : alpha(colors.borderStrong, 0.4)}
                  />
                </G>
              );
            })}
          </Svg>
        ) : null}
        {width > 0 && formatValue && !privacy && max > 1 ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {[
              { ratio: 0, value: max },
              { ratio: 0.25, value: max * 0.75 },
              { ratio: 0.6, value: max * 0.4 },
            ].map((tick, idx) => (
              <Text
                key={`byl-${idx}`}
                variant="eyebrow"
                tone="muted"
                tabular
                numberOfLines={1}
                style={{
                  position: 'absolute',
                  left: 2,
                  top: Math.max(0, padTop + usableHeight * tick.ratio - 12),
                  fontSize: 9.5,
                  lineHeight: 12,
                  opacity: 0.72,
                }}
              >
                {formatValue(tick.value)}
              </Text>
            ))}
          </View>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', gap }}>
        {data.map((row, index) => {
          const highlighted = selectedIndex === index || (selectedIndex === null && index === activeColIdx);
          if (onPressIndex) {
            return (
              <Pressable
                key={`${row.label}-${index}`}
                accessibilityRole="button"
                accessibilityLabel={`Inspect ${row.label} transactions`}
                onPress={() => {
                  void selectionHaptic();
                  onPressIndex(index);
                }}
                style={({ pressed }) => ({
                  flex: 1,
                  minWidth: 0,
                  paddingVertical: 4,
                  borderRadius: radius.xs,
                  backgroundColor: pressed ? alpha(colors.primary, 0.12) : 'transparent',
                })}
              >
                <Text
                  variant="caption"
                  color={highlighted ? colors.primaryStrong : colors.mutedForeground}
                  weight={highlighted ? '600' : undefined}
                  numberOfLines={1}
                  style={{ textAlign: 'center' }}
                >
                  {row.label}
                </Text>
              </Pressable>
            );
          }
          return (
            <Text
              key={`${row.label}-${index}`}
              variant="caption"
              color={highlighted ? colors.foreground : colors.mutedForeground}
              numberOfLines={1}
              style={{ flex: 1, minWidth: 0, textAlign: 'center' }}
            >
              {row.label}
            </Text>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Compact vertical pill histogram inspired by minimalist activity/water widgets:
 * soft tinted pills for normal points and a glowing vibrant pill for the peak or active point.
 */
export function ChartPillHistogram({
  data,
  height = 68,
  color,
  highlightIndex,
  showLabels = false,
  onSelect,
}: {
  data: Point[];
  height?: number;
  color?: string;
  highlightIndex?: number;
  showLabels?: boolean;
  onSelect?: (point: Point, index: number) => void;
}) {
  const { colors, privacy } = useTheme();
  const [width, setWidth] = useState(0);
  const [tapped, setTapped] = useState<number | null>(null);
  const accent = color ?? colors.primary;
  const max = Math.max(1, ...data.map((d) => Math.max(0, d.value)));
  const peakIdx = useMemo(() => {
    if (highlightIndex !== undefined) return highlightIndex;
    let best = 0;
    data.forEach((d, idx) => {
      if (d.value >= (data[best]?.value ?? -Infinity)) best = idx;
    });
    return best;
  }, [data, highlightIndex]);

  const activeIdx = tapped ?? peakIdx;
  const count = Math.max(1, data.length);
  const pillSlot = width > 0 ? width / count : 0;
  const pillW = Math.max(6, Math.min(14, pillSlot * 0.56));
  const rx = pillW / 2;

  return (
    <View style={{ gap: space.xs }}>
      <View
        style={{ height, width: '100%' }}
        accessibilityRole="image"
        accessibilityLabel={
          privacy
            ? 'Category breakdown chart, balances hidden'
            : `Category breakdown chart with ${data.length} bars`
        }
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => Boolean(onSelect) || data.length > 0}
        onResponderRelease={(e) => {
          if (width <= 0 || data.length === 0) return;
          const idx = Math.max(0, Math.min(data.length - 1, Math.floor(e.nativeEvent.locationX / Math.max(1, pillSlot))));
          setTapped((prev) => (prev === idx ? null : idx));
          void selectionHaptic();
          onSelect?.(data[idx], idx);
        }}
      >
        {width > 0 && data.length > 0 ? (
          <Svg width={width} height={height}>
            {data.map((point, index) => {
              const ratio = Math.max(0, point.value) / max;
              const pillH = Math.max(14, ratio * (height - 8));
              const x = index * pillSlot + (pillSlot - pillW) / 2;
              const y = height - 4 - pillH;
              const isFocus = index === activeIdx;
              const fillColor = isFocus
                ? accent
                : ratio > 0.45
                  ? alpha(accent, 0.52)
                  : alpha(accent, 0.22);
              return (
                <G key={`${point.label}-${index}`}>
                  {isFocus ? (
                    <Rect
                      x={x - 3}
                      y={y - 3}
                      width={pillW + 6}
                      height={pillH + 6}
                      rx={(pillW + 6) / 2}
                      fill={alpha(accent, 0.16)}
                    />
                  ) : null}
                  <Rect x={x} y={y} width={pillW} height={pillH} rx={rx} fill={fillColor} />
                </G>
              );
            })}
          </Svg>
        ) : null}
      </View>
      {showLabels && data.length > 0 ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', paddingTop: data.length >= 4 ? 4 : 0 }}>
          {data.map((point, index) => {
            const tight = data.length >= 4;
            const label = tight ? abbreviateCategoryLabel(point.label, 8) : point.label;
            return (
              <Text
                key={`${point.label}-${index}`}
                variant="caption"
                color={index === activeIdx ? colors.foreground : colors.mutedForeground}
                numberOfLines={1}
                style={{
                  flex: 1,
                  textAlign: 'center',
                  fontSize: 10,
                  paddingHorizontal: 1,
                  transform: tight ? [{ rotate: '-14deg' }] : undefined,
                }}
              >
                {label}
              </Text>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** Single circular activity-style gauge ring with optional centered icon or percentage text. */
export function ChartRing({
  progress,
  size = 64,
  thickness = 6,
  color,
  icon,
  label,
  valueLabel,
  onPress,
}: {
  progress: number;
  size?: number;
  thickness?: number;
  color?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  label?: string;
  valueLabel?: string;
  onPress?: () => void;
}) {
  const { colors, privacy } = useTheme();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const ringColor = color ?? colors.primary;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const dash = Math.max(clamped > 0 ? 4 : 0, clamped * c);

  const content = (
    <View style={{ alignItems: 'center', gap: space.xs }}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.surfaceStrong} strokeWidth={thickness} fill="none" />
          {clamped > 0 ? (
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={ringColor}
              strokeWidth={thickness}
              strokeDasharray={`${dash} ${c}`}
              strokeLinecap="round"
              fill="none"
              rotation={-90}
              origin={`${size / 2}, ${size / 2}`}
            />
          ) : null}
        </Svg>
        {icon ? (
          <Ionicons name={icon} size={Math.round(size * 0.34)} color={ringColor} />
        ) : (
          <Text variant="caption" tabular style={{ color: colors.foreground }}>
            {privacy ? '••%' : `${Math.round(clamped * 100)}%`}
          </Text>
        )}
      </View>
      {label ? (
        <Text variant="caption" numberOfLines={1} style={{ maxWidth: size + 30, textAlign: 'center', color: colors.foreground }}>
          {label}
        </Text>
      ) : null}
      {valueLabel ? (
        <Text variant="caption" tone="muted" tabular numberOfLines={1} style={{ maxWidth: size + 30, textAlign: 'center' }}>
          {privacy ? '••••' : valueLabel}
        </Text>
      ) : null}
    </View>
  );

  if (!onPress) return content;
  return (
    <Pressable
      onPress={() => {
        void selectionHaptic();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={
        label
          ? privacy
            ? `${label}, hidden`
            : `${label} ${valueLabel ?? ''}`
          : undefined
      }
      style={({ pressed }) => [{ opacity: pressed ? 0.72 : 1 }]}
    >
      {content}
    </Pressable>
  );
}

/** Horizontal row of circular metric rings (ideal for budgets, goals, or health ratios). */
export function ChartRingsRow({
  items,
  size = 62,
}: {
  items: {
    key: string;
    label: string;
    valueLabel?: string;
    progress: number;
    color?: string;
    icon?: keyof typeof Ionicons.glyphMap;
    onPress?: () => void;
  }[];
  size?: number;
}) {
  if (items.length === 0) return null;
  return (
    <View style={[styles.ringsRow, { justifyContent: items.length < 3 ? 'space-around' : 'space-between' }]}>
      {items.map((item) => (
        <View key={item.key} style={styles.ringCell}>
          <ChartRing
            progress={item.progress}
            size={size}
            color={item.color}
            icon={item.icon}
            label={item.label}
            valueLabel={item.valueLabel}
            onPress={item.onPress}
          />
        </View>
      ))}
    </View>
  );
}

export function ChartLegend({
  items,
}: {
  items: { label: string; color: string; value?: string; onPress?: () => void }[];
}) {
  const { colors, privacy } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      {items.map((item) =>
        item.onPress ? (
          <Pressable
            key={item.label}
            accessibilityRole="button"
            accessibilityLabel={
              item.value
                ? privacy
                  ? `Inspect ${item.label}, balances hidden`
                  : `Inspect ${item.label} (${item.value})`
                : `Inspect ${item.label}`
            }
            onPress={() => {
              void selectionHaptic();
              item.onPress?.();
            }}
            style={({ pressed }) => [
              styles.legendRow,
              styles.legendInteractive,
              pressed && { backgroundColor: alpha(colors.primary, 0.08) },
            ]}
          >
            <View style={[styles.dot, { backgroundColor: item.color }]} />
            <Text variant="label" style={{ flex: 1 }} numberOfLines={1}>
              {item.label}
            </Text>
            {item.value ? (
              <Text variant="label" tabular monoSize="caption">
                {privacy ? '••%' : item.value}
              </Text>
            ) : null}
          </Pressable>
        ) : (
          <View key={item.label} style={styles.legendRow}>
            <View style={[styles.dot, { backgroundColor: item.color }]} />
            <Text variant="label" style={{ flex: 1 }} numberOfLines={1}>
              {item.label}
            </Text>
            {item.value ? (
              <Text variant="label" tabular monoSize="caption">
                {privacy ? '••%' : item.value}
              </Text>
            ) : null}
          </View>
        ),
      )}
    </View>
  );
}

type StylePropCompat = ViewStyle | ViewStyle[] | undefined;

const styles = StyleSheet.create({
  tooltip: {
    position: 'absolute',
    top: 0,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: space.sm,
    paddingVertical: 4,
  },
  barsMetaRow: {
    minHeight: 24,
    justifyContent: 'center',
  },
  barInspectPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 3,
  },
  ringsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-around',
    gap: space.sm,
  },
  ringCell: {
    flex: 1,
    alignItems: 'center',
  },
  axis: { flexDirection: 'row', marginTop: space.xs },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 32 },
  legendInteractive: { minHeight: 44, paddingHorizontal: space.xs, paddingVertical: 6, borderRadius: radius.xs, marginHorizontal: -space.xs },
  dot: { width: 8, height: 8, borderRadius: radius.pill },
});
