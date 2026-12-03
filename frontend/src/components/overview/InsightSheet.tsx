import { ArrowRight } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { TrendBars, type TrendPoint } from './TrendBars';

export interface InsightBar {
  label: string;
  value: number;
  display: string;
  note?: string;
  tone?: 'positive' | 'warning' | 'neutral';
}

export interface InsightPoint {
  label: string;
  value: number;
  secondary?: number;
}

export interface InsightRow {
  label: string;
  display: string;
  meta?: string;
  onOpen?: () => void;
}

export interface InsightSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle: string;
  headline: string;
  headlineLabel: string;
  headlineNote?: string;
  bars?: InsightBar[];
  barsTitle?: string;
  points?: InsightPoint[];
  pointsTitle?: string;
  pointsCaption?: string;
  rows?: InsightRow[];
  rowsTitle?: string;
  emptyCopy?: string;
  footnote?: string;
  actionLabel?: string;
  onAction?: () => void;
  resizeKey: string;
}

const barTone: Record<NonNullable<InsightBar['tone']>, string> = {
  positive: 'bg-chart-1',
  warning: 'bg-chart-3',
  neutral: 'bg-chart-2',
};

/** A resizable drill-in window: one number, how it is built, and where each part comes from. */
export function InsightSheet({
  open,
  onOpenChange,
  title,
  subtitle,
  headline,
  headlineLabel,
  headlineNote,
  bars,
  barsTitle,
  points,
  pointsTitle,
  pointsCaption,
  rows,
  rowsTitle,
  emptyCopy,
  footnote,
  actionLabel,
  onAction,
  resizeKey,
}: InsightSheetProps) {
  const barMax = Math.max(1, ...(bars ?? []).map((bar) => Math.abs(bar.value)));
  const hasContent = Boolean(bars?.length || points?.length || rows?.length);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent resizeKey={resizeKey} className="w-[min(760px,94vw)] @container">
        <DialogHeader className="pr-8">
          <p className="eyebrow">{headlineLabel}</p>
          <DialogTitle className="text-[19px]">{title}</DialogTitle>
          <DialogDescription>{subtitle}</DialogDescription>
        </DialogHeader>

        <div className="rounded-panel border border-border bg-surface/60 p-4">
          <p className="stat-value text-[28px] leading-none text-foreground">{headline}</p>
          {headlineNote ? <p className="mono mt-2 text-[11px] text-muted-foreground">{headlineNote}</p> : null}
        </div>

        {!hasContent && emptyCopy ? (
          <p className="rounded-panel border border-dashed border-border p-4 text-[13px] leading-relaxed text-muted-foreground">
            {emptyCopy}
          </p>
        ) : null}

        {points?.length ? (
          <TrendBars points={points as TrendPoint[]} title={pointsTitle ?? 'Trend'} caption={pointsCaption} />
        ) : null}

        {bars?.length ? (
          <section aria-label={barsTitle ?? 'Breakdown'} className="space-y-2.5">
            {barsTitle ? <p className="eyebrow">{barsTitle}</p> : null}
            <ul className="space-y-2.5">
              {bars.map((bar) => (
                <li key={bar.label} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-[13px] text-foreground">{bar.label}</span>
                    <span className="mono shrink-0 text-[12px] tabular-nums text-foreground">{bar.display}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <span
                      className={cn('block h-full rounded-full', barTone[bar.tone ?? 'neutral'])}
                      style={{ width: `${Math.max(2, (Math.abs(bar.value) / barMax) * 100)}%` }}
                    />
                  </div>
                  {bar.note ? <p className="mono text-[10px] text-muted-foreground">{bar.note}</p> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {rows?.length ? (
          <section aria-label={rowsTitle ?? 'Details'} className="space-y-1.5">
            {rowsTitle ? <p className="eyebrow">{rowsTitle}</p> : null}
            <ul className="divide-y divide-border/70 overflow-hidden rounded-panel border border-border">
              {rows.map((row) => (
                <li key={row.label}>
                  <button
                    type="button"
                    onClick={row.onOpen}
                    disabled={!row.onOpen}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-accent disabled:cursor-default disabled:hover:bg-transparent"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] text-foreground">{row.label}</span>
                      {row.meta ? <span className="mono block text-[10px] text-muted-foreground">{row.meta}</span> : null}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span className="mono text-[12px] tabular-nums text-foreground">{row.display}</span>
                      {row.onOpen ? <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" /> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {footnote ? <p className="text-[11px] leading-relaxed text-muted-foreground">{footnote}</p> : null}

        {actionLabel && onAction ? (
          <div className="flex justify-end border-t border-border/70 pt-3">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                onOpenChange(false);
                onAction();
              }}
              className="gap-1.5"
            >
              {actionLabel}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
