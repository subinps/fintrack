import { cn } from '@/lib/utils';
import { formatINR, trendBarHeight } from '@/lib/finance';

export interface TrendPoint {
  label: string;
  value: number;
  secondary?: number;
}

interface TrendBarsProps {
  points: TrendPoint[];
  title: string;
  caption?: string;
}

/** Track height in px (Tailwind h-36) and the space the month label takes under the bars. */
const TRACK_PX = 144;
const LABEL_ROW_PX = 22;
const BAR_TRACK_PX = TRACK_PX - LABEL_ROW_PX;

const pointTone = (value: number, secondary?: number) =>
  secondary === undefined ? 'bg-chart-1' : value >= secondary ? 'bg-chart-1' : 'bg-destructive/80';

/**
 * Monthly trend as bars. Bar heights are pixels of a fixed track, not
 * percentages: a percentage height resolves against the column, and a column
 * sized by its own content had no height, so every bar drew at zero.
 */
export function TrendBars({ points, title, caption }: TrendBarsProps) {
  const max = Math.max(
    1,
    ...points.map((point) =>
      Math.max(Math.abs(Number.isFinite(point.value) ? point.value : 0), Math.abs(point.secondary ?? 0)),
    ),
  );

  return (
    <section aria-label={title}>
      <p className="eyebrow mb-3">{title}</p>
      <div
        className="flex items-stretch gap-1.5"
        style={{ height: TRACK_PX }}
        role="img"
        aria-label={`${title}: ${points.map((point) => `${point.label} ${formatINR(point.value)}`).join(', ')}`}
      >
        {points.map((point) => (
          <div key={point.label} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <div className="flex w-full items-end justify-center gap-0.5" style={{ height: BAR_TRACK_PX }}>
              <span
                className={cn('w-full max-w-6 rounded-t-[3px]', pointTone(point.value, point.secondary))}
                style={{ height: trendBarHeight(point.value, max, BAR_TRACK_PX) }}
              />
              {point.secondary === undefined ? null : (
                <span
                  className="w-full max-w-6 rounded-t-[3px] bg-muted"
                  style={{ height: trendBarHeight(point.secondary, max, BAR_TRACK_PX) }}
                />
              )}
            </div>
            <span className="mono w-full truncate text-center text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
              {point.label}
            </span>
          </div>
        ))}
      </div>
      {caption ? (
        <p className="mono mt-2 text-[10px] uppercase tracking-[0.1em] text-muted-foreground">{caption}</p>
      ) : null}
    </section>
  );
}
