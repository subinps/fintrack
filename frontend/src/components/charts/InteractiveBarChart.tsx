import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { barProps, barGradientDefs, barAxisTick, barCursor, barGrid, useBarScope } from './bars';
import { ChartTooltip } from './ChartTooltip';

interface DataItem {
    name: string;
    [key: string]: any;
}

interface InteractiveBarChartProps {
    data: DataItem[];
    bars: {
        key: string;
        name: string;
        color: string;
        stackId?: string;
        isActive?: boolean;
    }[];
    onBarClick?: (data: DataItem) => void;
    height?: number;
    formatter?: (value: number) => string;
    xAxisKey?: string;
}

export function InteractiveBarChart({
    data,
    bars,
    onBarClick,
    height = 300,
    formatter,
    xAxisKey = "name"
}: InteractiveBarChartProps) {
    const scope = useBarScope('interactive');

    return (
        <div style={{ width: '100%', height }}>
            <ResponsiveContainer>
                <BarChart
                    data={data}
                    barGap={3}
                    barCategoryGap="26%"
                    margin={{ top: 8, right: 16, bottom: 0, left: 0 }}
                    onClick={(state) => {
                        if (state && state.activePayload && state.activePayload.length > 0) {
                            onBarClick?.(state.activePayload[0].payload);
                        }
                    }}
                >
                    {barGradientDefs({ scope, series: bars.map((bar) => ({ key: bar.key, color: bar.color })) })}
                    <CartesianGrid {...barGrid} />
                    <XAxis
                        dataKey={xAxisKey}
                        tick={barAxisTick}
                        tickLine={false}
                        axisLine={false}
                        dy={10}
                        minTickGap={16}
                        // Keep the first and last month labels inside the card at 360–390px.
                        padding={{ left: 8, right: 8 }}
                    />
                    <YAxis
                        tick={barAxisTick}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={formatter}
                        width={72}
                    />
                    <Tooltip
                        content={
                            <ChartTooltip
                                formatter={formatter}
                                colors={Object.fromEntries(bars.map((bar) => [bar.key, bar.color]))}
                            />
                        }
                        cursor={barCursor}
                    />
                    {bars.map((bar) => (
                        <Bar
                            key={bar.key}
                            {...barProps({
                                scope,
                                dataKey: bar.key,
                                name: bar.name,
                                color: bar.color,
                                stackId: bar.stackId,
                                maxBarSize: 54,
                                className: `
                                cursor-pointer transition-opacity duration-feedback ease-vault hover:opacity-85
                                ${bar.isActive ? 'animate-pulse-subtle' : ''}
                            `,
                            })}
                        />
                    ))}
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
}
