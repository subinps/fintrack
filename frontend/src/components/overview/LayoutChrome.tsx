import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { ChevronLeft, ChevronRight, GripVertical, LayoutGrid, Plus, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  OVERVIEW_CARDS,
  SPAN_CLASS,
  SPAN_LABEL,
  type OverviewCardId,
  type Span,
} from '@/lib/overview-layout';

/** One card in the overview grid: plain when browsing, movable and resizable while editing. */
export function LayoutCard({
  id,
  span,
  editing,
  dragging,
  onBeginDrag,
  onBeginResize,
  onWiden,
  onNudge,
  onHide,
  className,
  children,
}: {
  id: OverviewCardId;
  span: Span;
  editing: boolean;
  dragging: boolean;
  onBeginDrag: (id: OverviewCardId, event: ReactPointerEvent) => void;
  onBeginResize: (id: OverviewCardId, event: ReactPointerEvent) => void;
  onWiden: (id: OverviewCardId, direction: 1 | -1) => void;
  onNudge: (id: OverviewCardId, steps: number) => void;
  onHide: (id: OverviewCardId) => void;
  className?: string;
  children: ReactNode;
}) {
  const title = OVERVIEW_CARDS[id].title;
  return (
    <div
      data-card-slot={id}
      className={cn(
        'min-w-0',
        SPAN_CLASS[span],
        editing && 'rounded-[24px] ring-1 ring-primary/25',
        dragging && 'opacity-60',
        className,
      )}
    >
      {editing ? (
        <div className="flex items-center gap-1.5 rounded-t-[24px] border-b border-border/70 bg-card/95 px-2 py-1.5">
          <button
            type="button"
            className="flex h-7 w-6 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground active:cursor-grabbing"
            aria-label={`Move ${title}: drag, or use the arrow keys`}
            onPointerDown={(event) => onBeginDrag(id, event)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
                event.preventDefault();
                onNudge(id, -1);
              }
              if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
                event.preventDefault();
                onNudge(id, 1);
              }
            }}
          >
            <GripVertical className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="truncate text-[11.5px] font-medium text-foreground">{title}</span>
          <span className="ml-auto flex items-center gap-0.5">
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              aria-label={`Make ${title} narrower`}
              onClick={() => onWiden(id, -1)}
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="mono w-[62px] text-center text-[10px] uppercase tracking-[0.08em] text-muted-foreground" title={`${SPAN_LABEL[span]} width`}>
              {SPAN_LABEL[span]}
            </span>
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              aria-label={`Make ${title} wider`}
              onClick={() => onWiden(id, 1)}
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="ml-1 flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
              aria-label={`Hide ${title}`}
              onClick={() => onHide(id)}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </span>
        </div>
      ) : null}
      <div className="relative">
        {children}
        {editing ? (
          <button
            type="button"
            className="absolute right-0 top-1/2 hidden h-16 w-2.5 -translate-y-1/2 cursor-ew-resize touch-none rounded-full bg-primary/40 hover:bg-primary/70 lg:block"
            aria-label={`Resize ${title} by dragging`}
            title={`Drag to resize ${title}`}
            onPointerDown={(event) => onBeginResize(id, event)}
          />
        ) : null}
      </div>
    </div>
  );
}

/** The strip that explains customise mode and holds the cards that are currently hidden. */
export function CustomiseBar({
  hidden,
  canReset,
  onAdd,
  onReset,
  onDone,
}: {
  hidden: OverviewCardId[];
  canReset: boolean;
  onAdd: (id: OverviewCardId) => void;
  onReset: () => void;
  onDone: () => void;
}) {
  return (
    <section className="panel space-y-3 p-4" aria-label="Customise the overview">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary">
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[13px] font-medium text-foreground">Arrange it your way</p>
            <p className="mt-0.5 max-w-xl text-[11.5px] leading-relaxed text-muted-foreground">
              Drag a card by its handle to move it, use the arrows to make it narrower or wider, and
              hide what you do not need. Your arrangement is saved in this browser.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" className="gap-1.5" onClick={onReset} disabled={!canReset}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset layout
          </Button>
          <Button size="sm" variant="outline" onClick={onDone}>
            Done
          </Button>
        </div>
      </div>

      {hidden.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
          <span className="mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            Hidden cards
          </span>
          {hidden.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onAdd(id)}
              className="flex items-center gap-1.5 rounded-full border border-border bg-background/60 px-2.5 py-1 text-[11.5px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
              aria-label={`Add ${OVERVIEW_CARDS[id].title} back to the overview`}
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              {OVERVIEW_CARDS[id].title}
            </button>
          ))}
        </div>
      ) : (
        <p className="border-t border-border/70 pt-3 text-[11px] text-muted-foreground">
          Every card is showing. Hiding one keeps it here so you can add it back any time.
        </p>
      )}
    </section>
  );
}
