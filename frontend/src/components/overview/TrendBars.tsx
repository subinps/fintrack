import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  barAxisTick,
  barColor,
  barCursor,
  barFill,
  barGradientDefs,
  barGrid,
  barProps,
  useBarScope,
} from '@/components/charts/bars';
import { ChartTooltip } from '@/components/charts/ChartTooltip';
import { formatINR } from '@/lib/finance';

export interface TrendPoint {
  label: string;
  value: number;
  secondary?: number;
}

interface TrendBarsProps {
  points: TrendPoint[];
  title: string;
  caption?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
}

/**
 * Interactive capsule bar chart used inside drill-in insight sheets. Supports both
 * single-series trends (spending, net, savings rate) and paired income-vs-spend bars
 * with semantic hues, Y-axis ticks, gridlines, and hover tooltips.
 */
export function TrendBars({
  points,
  title,
  caption,
  primaryLabel,
  secondaryLabel,
}: TrendBarsProps) {
  const barScope = useBarScope('insight-trend');
  const hasSecondary = useMemo(() => points.some((point) => point.secondary !== undefined), [points]);
  const hasNegative = useMemo(() => points.some((point) => point.value < 0), [points]);
  const isPercent = useMemo(() => /rate|percent/i.test(`${title} ${caption ?? ''}`), [title, caption]);
  const isOutflow = useMemo(() => /spend|debt|liabilit/i.test(title), [title]);

  const seriesPrimaryName = primaryLabel ?? (hasSecondary ? 'Income' : title);
  const seriesSecondaryName = secondaryLabel ?? 'Spend';
  const primaryHue = hasSecondary
    ? barColor.income
    : isOutflow
      ? barColor.expense
      : barColor.net;
  const secondaryHue = barColor.expense;

  const formatValue = (val: number) => (isPercent ? `${Math.round(val)}%` : formatINR(val));
  const formatTick = (val: number) =>
    isPercent ? `${Math.round(val)}%` : formatINR(val, { compact: true });

  const totals = useMemo(() => {
    const primarySum = points.reduce((sum, p) => sum + (Number.isFinite(p.value) ? p.value : 0), 0);
    const secondarySum = points.reduce((sum, p) => sum + (Number.isFinite(p.secondary ?? 0) ? (p.secondary ?? 0) : 0), 0);
    return { primarySum, secondarySum };
  }, [points]);

  return (
    <section
      aria-label={title}
      className="rounded-panel border border-border bg-surface/40 p-3.5"
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow">{title}</p>
        {hasSecondary ? (
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span
                className="h-2 w-2 rounded-full ring-1 ring-inset ring-white/20"
                style={{ backgroundColor: primaryHue }}
              />
              <span>{seriesPrimaryName}</span>
              <span className="mono font-medium tabular-nums text-foreground">
                {formatTick(totals.primarySum)}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span
                className="h-2 w-2 rounded-full ring-1 ring-inset ring-white/20"
                style={{ backgroundColor: secondaryHue }}
              />
              <span>{seriesSecondaryName}</span>
              <span className="mono font-medium tabular-nums text-foreground">
                {formatTick(totals.secondarySum)}
              </span>
            </span>
          </div>
        ) : caption ? (
          <span className="mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">{caption}</span>
        ) : null}
      </div>

      <div className="h-[196px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={points}
            margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
            barGap={3}
            barCategoryGap={hasSecondary ? '24%' : '30%'}
          >
            {barGradientDefs({
              scope: barScope,
              series: [
                { key: 'value', color: primaryHue },
                { key: 'positive', color: barColor.income },
                { key: 'negative', color: barColor.expense },
                { key: 'secondary', color: secondaryHue },
              ],
            })}
            <CartesianGrid {...barGrid} />
            {hasNegative ? (
              <ReferenceLine y={0} stroke="hsl(var(--border-strong, var(--border)))" strokeWidth={1} />
            ) : null}
            <XAxis
              dataKey="label"
              tick={barAxisTick}
              axisLine={false}
              tickLine={false}
              dy={4}
              interval="preserveStartEnd"
              padding={{ left: 4, right: 6 }}
            />
            <YAxis
              tick={barAxisTick}
              axisLine={false}
              tickLine={false}
              width={isPercent ? 38 : 50}
              tickMargin={4}
              tickFormatter={formatTick}
            />
            <Tooltip
              cursor={barCursor}
              content={
                <ChartTooltip
                  formatter={formatValue}
                  colors={{
                    value: primaryHue,
                    secondary: secondaryHue,
                  }}
                />
              }
            />
            <Bar
              {...barProps({
                scope: barScope,
                dataKey: 'value',
                name: seriesPrimaryName,
                color: primaryHue,
                maxBarSize: hasSecondary ? 16 : 22,
              })}
            >
              {!hasSecondary && hasNegative
                ? points.map((entry, idx) => (
                    <Cell
                      key={`${entry.label}-${idx}`}
                      fill={barFill(barScope, entry.value >= 0 ? 'positive' : 'negative')}
                    />
                  ))
                : null}
            </Bar>
            {hasSecondary ? (
              <Bar
                {...barProps({
                  scope: barScope,
                  dataKey: 'secondary',
                  name: seriesSecondaryName,
                  color: secondaryHue,
                  maxBarSize: 16,
                })}
              />
            ) : null}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
