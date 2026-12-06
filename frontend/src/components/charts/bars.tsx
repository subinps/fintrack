import { useId, type ReactElement } from 'react';
import { type BarProps } from 'recharts';

/**
 * One bar language for the whole app, matching the mobile `ChartBars`: a lit
 * capsule with a gradient from full hue at the cap to a translucent foot so the
 * column reads as an instrument rather than a block.
 */
export const BAR_RADIUS = 6;
export const BAR_MAX_SIZE = 24;

/** JetBrains Mono has no rupee sign; Lexend next in the stack supplies it. */
const BAR_TICK_FONT = 'JetBrains Mono Variable, Lexend Variable, monospace';

export const barAxisTick = {
  fontSize: 10,
  fontFamily: BAR_TICK_FONT,
  fill: 'hsl(var(--muted-foreground))',
};

export const barGrid = {
  stroke: 'hsl(var(--border))',
  strokeDasharray: '2 6',
  vertical: false,
} as const;

export const barCursor = { fill: 'hsl(var(--foreground) / 0.045)', radius: 8 };

/** Recharts animates bars from zero height; honour a stated preference to skip that. */
function barAnimationDuration() {
  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return reduced ? 0 : 520;
}

/** Money hues carry meaning, so every flow chart uses these, not the palette order. */
export const barColor = {
  income: 'hsl(var(--income))',
  expense: 'hsl(var(--expense))',
  net: 'hsl(var(--chart-1))',
  neutral: 'hsl(var(--muted-foreground))',
} as const;

/**
 * Gradient ids must be unique per chart instance (two charts can both draw an
 * "income" bar) and the returned id is stable across renders.
 */
export function useBarScope(name: string) {
  const id = useId();
  return `${name}-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

export function barFill(scope: string, key: string) {
  return `url(#bar-${scope}-${key})`;
}

/**
 * Recharts only keeps children that are plain SVG tags or its own chart parts
 * (`renderByOrder` in `ReactUtils`), so a custom `<GradientDefs />` component is
 * dropped and every `fill="url(#…)"` resolves to nothing. Calling this helper
 * returns the `<defs>` element itself, which Recharts does render.
 */
export function barGradientDefs({
  scope,
  series,
}: {
  scope: string;
  series: { key: string; color: string }[];
}): ReactElement {
  return (
    <defs>
      {series.map(({ key, color }) => (
        <linearGradient key={key} id={`bar-${scope}-${key}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={1} />
          <stop offset="62%" stopColor={color} stopOpacity={0.88} />
          <stop offset="100%" stopColor={color} stopOpacity={0.34} />
        </linearGradient>
      ))}
    </defs>
  );
}

type ShapeProps = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  value?: number | string;
};

/**
 * Recharts' default rectangle has one radius for every corner. The capsule
 * needs the small bar radius at the foot and a 1.5px lit cap along the top so a
 * gradient column reads as glass rather than a fading fill.
 */
function LitBar(props: any): ReactElement {
  const { x = 0, y = 0, width = 0, height = 0, fill, value = 0 } = props as ShapeProps;
  if (!width || !height || height <= 0) return <g />;

  const radius = Math.min(width / 2, BAR_RADIUS);
  const capHeight = Math.min(3, Math.max(1.5, height * 0.22));
  const capWidth = Math.max(0, width - 2);
  const downward = Number(value) < 0;

  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={radius} fill={fill} />
      {height > 7 ? (
        <rect
          x={x + 1}
          y={downward ? y + height - capHeight - 1 : y + 1}
          width={capWidth}
          height={capHeight}
          rx={Math.min(capWidth / 2, radius)}
          fill="hsl(0 0% 100% / 0.26)"
        />
      ) : null}
    </g>
  );
}

/**
 * Props for a real `<Bar>`. A wrapper component cannot be used: Recharts only
 * renders its own chart parts inside a chart, so `<BarSeries />` was silently
 * dropped and no bar ever reached the SVG. Spread these on `<Bar {...barProps(…)} />`.
 */
export function barProps({
  scope,
  dataKey,
  name,
  color,
  maxBarSize = BAR_MAX_SIZE,
  stackId,
  className,
}: {
  scope: string;
  dataKey: string;
  name: string;
  color: string;
  maxBarSize?: number;
  stackId?: string;
  className?: string;
}): Omit<BarProps, 'ref'> {
  return {
    className,
    dataKey,
    name,
    stackId,
    fill: barFill(scope, dataKey),
    stroke: color,
    strokeOpacity: 0,
    shape: LitBar,
    maxBarSize,
    animationDuration: barAnimationDuration(),
    animationEasing: 'ease-out',
    activeBar: { strokeOpacity: 0.55 },
  };
}
