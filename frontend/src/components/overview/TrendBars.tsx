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
  secondary === undefined || value >= secondary ? 'hsl(var(--chart-1))' : 'hsl(var(--expense))';

/** Same lit-capsule language as the recharts bars: hue at the cap, translucent foot. */
const barPaint = (color: string, height: number) => ({
  height,
  background: `linear-gradient(to top, color-mix(in srgb, ${color} 28%, transparent), ${color})`,
});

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
              <span className="relative flex h-full w-full max-w-6 items-end justify-center">
                <span className="absolute inset-0 rounded-[4px] bg-foreground/[0.045]" aria-hidden="true" />
                <span
                  className="relative w-full rounded-t-[4px] rounded-b-[2px] shadow-[inset_0_2px_0_rgba(255,255,255,0.22)]"
                  style={barPaint(pointTone(point.value, point.secondary), trendBarHeight(point.value, max, BAR_TRACK_PX))}
                />
              </span>
              {point.secondary === undefined ? null : (
                <span className="relative flex h-full w-full max-w-6 items-end justify-center">
                  <span className="absolute inset-0 rounded-[4px] bg-foreground/[0.045]" aria-hidden="true" />
                  <span
                    className="relative w-full rounded-t-[4px] rounded-b-[2px] shadow-[inset_0_2px_0_rgba(255,255,255,0.16)]"
                    style={barPaint('hsl(var(--foreground) / 0.24)', trendBarHeight(point.secondary, max, BAR_TRACK_PX))}
                  />
                </span>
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
