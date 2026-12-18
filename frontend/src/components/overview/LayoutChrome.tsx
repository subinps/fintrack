import { useLayoutEffect, useRef } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, GripVertical, LayoutGrid, Plus, RotateCcw, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  GRID_COLUMNS,
  GRID_GAP,
  OVERVIEW_CARDS,
  ROW_PITCH,
  type CardBox,
  type OverviewCardId,
} from '@/lib/overview-layout';

export type ResizeEdge = 'width' | 'height' | 'both';

/**
 * Where a card sits on the canvas. The card's slot is `w` columns wide with a gutter removed from
 * its right edge, so `left + width` of the last card lands exactly on the container edge.
 */
export function cardStyle(box: CardBox): CSSProperties {
  const fraction = (n: number) => Number((n / GRID_COLUMNS).toFixed(6));
  return {
    left: `calc((100% + ${GRID_GAP}px) * ${fraction(box.x)})`,
    width: `calc((100% + ${GRID_GAP}px) * ${fraction(box.w)} - ${GRID_GAP}px)`,
    top: box.y * ROW_PITCH,
    height: box.h * ROW_PITCH - GRID_GAP,
  };
}

/** Below this a card is unreadable; the content is clipped rather than shrunk further. */
const MIN_SCALE = 0.45;

/**
 * A card's content shrinks to fit the card rather than scrolling inside it: the whole block is
 * scaled from its top centre so charts, rows and captions keep their proportions and nothing is
 * ever hidden behind a scrollbar or spills into the card below.
 */
interface FitTask {
  clearTransform: () => void;
  measure: () => number | null;
  apply: (scale: number | null) => void;
}

const pendingFitTasks = new Set<FitTask>();
let sharedFitRaf = 0;

function scheduleFitTask(task: FitTask) {
  pendingFitTasks.add(task);
  if (sharedFitRaf !== 0) return;
  sharedFitRaf = requestAnimationFrame(() => {
    sharedFitRaf = 0;
    const tasks = Array.from(pendingFitTasks);
    pendingFitTasks.clear();
    // Phase 1a: reset existing transforms together before any layout reads.
    for (const item of tasks) item.clearTransform();
    // Phase 1b: batch all geometry reads across sibling cards (one reflow for all cards).
    const scales = tasks.map((item) => item.measure());
    // Phase 2: apply all computed scales together without interleaving further reads.
    for (let i = 0; i < tasks.length; i += 1) {
      tasks[i].apply(scales[i]);
    }
  });
}

function FitBox({
  id,
  children,
  onMeasure,
}: {
  id: OverviewCardId;
  children: ReactNode;
  onMeasure?: (id: OverviewCardId, height: number) => void;
}) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef(onMeasure);
  measureRef.current = onMeasure;

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const content = contentRef.current;
    if (!frame || !content) return;

    const task: FitTask = {
      clearTransform: () => {
        if (content.style.transform) content.style.transform = '';
      },
      measure: () => {
        const available = frame.clientHeight;
        const natural = content.offsetHeight;
        // Reported before the scale is applied, and read off the untransformed layout box, so the
        // number is the space the content itself needs and does not depend on the card's height.
        if (natural > 0) measureRef.current?.(id, natural);
        if (!available || natural <= available + 1) return null;
        return Math.max(available / natural, MIN_SCALE);
      },
      apply: (scale) => {
        if (scale == null) return;
        content.style.transformOrigin = 'top center';
        content.style.transform = `scale(${scale})`;
      },
    };

    // Measured once before the first paint, so a fitted height never flashes oversized.
    task.clearTransform();
    task.apply(task.measure());

    const observer = new ResizeObserver(() => scheduleFitTask(task));
    observer.observe(frame);
    observer.observe(content);
    return () => {
      pendingFitTasks.delete(task);
      observer.disconnect();
    };
  }, [id]);

  return (
    <div ref={frameRef} className="relative h-full">
      <div ref={contentRef} data-card-content={id}>
        {children}
      </div>
    </div>
  );
}

const handleClass =
  'flex items-center justify-center rounded-md text-muted-foreground transition-colors duration-feedback ease-vault hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-0 active:bg-muted';

/** One card on the overview: plain when browsing, movable and resizable while editing. */
export function LayoutCard({
  id,
  box,
  canvas,
  editing,
  dragging,
  live,
  onBeginDrag,
  onBeginResize,
  onNudge,
  onNudgeSize,
  onHide,
  onFit,
  style,
  className,
  children,
}: {
  id: OverviewCardId;
  box: CardBox;
  /** True on a wide screen, where cards are absolutely placed and can be dragged anywhere. */
  canvas: boolean;
  editing: boolean;
  dragging: boolean;
  /** The size the card is being dragged to right now, shown in the header while resizing. */
  live: { w: number; h: number } | null;
  onBeginDrag: (id: OverviewCardId, event: ReactPointerEvent) => void;
  onBeginResize: (id: OverviewCardId, edge: ResizeEdge, event: ReactPointerEvent) => void;
  onNudge: (id: OverviewCardId, dx: number, dy: number) => void;
  onNudgeSize: (id: OverviewCardId, dw: number, dh: number) => void;
  onHide: (id: OverviewCardId) => void;
  /** Reports the height this card's content needs, so a card the person never sized fits it. */
  onFit?: (id: OverviewCardId, height: number) => void;
  style?: CSSProperties;
  className?: string;
  children: ReactNode;
}) {
  const title = OVERVIEW_CARDS[id].title;
  const size = live ?? { w: box.w, h: box.h };

  return (
    <div
      data-card-slot={id}
      style={style}
      className={cn(
        'min-w-0',
        canvas && 'absolute will-change-[left,top,width,height] transition-[left,top,width,height] duration-200 ease-out',
        canvas && editing && 'rounded-panel ring-1 ring-primary/25 hover:ring-primary/45',
        dragging && 'z-20 transition-none',
        className,
      )}
    >
      <div className={cn(canvas && 'flex h-full flex-col')}>
        {editing ? (
          <div
            data-card-header={id}
            className="flex items-center gap-1 rounded-t-panel border-b border-border/70 bg-card/95 px-1.5 py-1"
          >
            <button
              type="button"
              className={cn(handleClass, 'h-7 w-6 cursor-grab touch-none active:cursor-grabbing')}
              aria-label={`Move ${title}: drag it, or use the arrow keys`}
              title={`Drag ${title} anywhere on the canvas`}
              onPointerDown={(event) => onBeginDrag(id, event)}
              onKeyDown={(event) => {
                const moves: Record<string, [number, number]> = {
                  ArrowLeft: [-1, 0],
                  ArrowRight: [1, 0],
                  ArrowUp: [0, -1],
                  ArrowDown: [0, 1],
                };
                const move = moves[event.key];
                if (!move) return;
                event.preventDefault();
                onNudge(id, move[0], move[1]);
              }}
            >
              <GripVertical className="h-4 w-4" aria-hidden="true" />
            </button>

            <span className="truncate text-[11.5px] font-medium text-foreground">{title}</span>

            {canvas ? (
              <span
                className="mono ml-auto hidden shrink-0 items-center gap-1 text-[10px] uppercase tracking-[0.08em] text-muted-foreground xl:flex"
                title={`${size.w} of ${GRID_COLUMNS} columns, ${size.h} rows tall`}
                aria-hidden="true"
              >
                {size.w} × {size.h}
              </span>
            ) : (
              <span className="ml-auto flex items-center gap-0.5">
                <button
                  type="button"
                  className={cn(handleClass, 'h-7 w-7')}
                  aria-label={`Move ${title} up`}
                  onClick={() => onNudge(id, 0, -1)}
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={cn(handleClass, 'h-7 w-7')}
                  aria-label={`Move ${title} down`}
                  onClick={() => onNudge(id, 0, 1)}
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            )}

            {canvas ? (
              <span className="ml-1 flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  className={cn(handleClass, 'h-7 w-6')}
                  aria-label={`Make ${title} narrower`}
                  title="Narrower"
                  onClick={() => onNudgeSize(id, -1, 0)}
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={cn(handleClass, 'h-7 w-6')}
                  aria-label={`Make ${title} wider`}
                  title="Wider"
                  onClick={() => onNudgeSize(id, 1, 0)}
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            ) : null}

            <button
              type="button"
              className={cn(
                handleClass,
                'ml-1 h-7 w-7 hover:bg-destructive/15 hover:text-destructive',
                !canvas && 'ml-auto',
              )}
              aria-label={`Hide ${title}`}
              onClick={() => onHide(id)}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <div
          data-card-body={id}
          className={cn(
            'relative',
            canvas &&
              'min-h-0 flex-1 overflow-y-auto rounded-panel [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          )}
        >
          {canvas ? (
            <FitBox id={id} onMeasure={onFit}>
              {children}
            </FitBox>
          ) : (
            children
          )}
        </div>

        {canvas && editing ? (
          <>
            <button
              type="button"
              className="absolute -right-1 top-8 bottom-3 z-10 w-2 touch-none cursor-ew-resize rounded-full bg-primary/0 transition-colors duration-feedback hover:bg-primary/50 focus-visible:bg-primary/60 focus-visible:outline-none"
              aria-label={`Resize ${title} width: drag the right edge, or use the left and right arrow keys`}
              title="Drag to change width"
              onPointerDown={(event) => onBeginResize(id, 'width', event)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                event.preventDefault();
                onNudgeSize(id, event.key === 'ArrowRight' ? 1 : -1, 0);
              }}
            />
            <button
              type="button"
              className="absolute -bottom-1 left-3 right-3 z-10 h-2 touch-none cursor-ns-resize rounded-full bg-primary/0 transition-colors duration-feedback hover:bg-primary/50 focus-visible:bg-primary/60 focus-visible:outline-none"
              aria-label={`Resize ${title} height: drag the bottom edge, or use the up and down arrow keys`}
              title="Drag to change height"
              onPointerDown={(event) => onBeginResize(id, 'height', event)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                onNudgeSize(id, 0, event.key === 'ArrowDown' ? 1 : -1);
              }}
            />
            <button
              type="button"
              className="absolute -bottom-1 -right-1 z-10 flex h-6 w-6 touch-none cursor-nwse-resize items-center justify-center rounded-md text-primary/70 hover:bg-primary/15 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label={`Resize ${title}: drag the corner for width and height, or use the arrow keys`}
              title="Drag to resize in both directions"
              onPointerDown={(event) => onBeginResize(id, 'both', event)}
              onKeyDown={(event) => {
                const resizes: Record<string, [number, number]> = {
                  ArrowLeft: [-1, 0],
                  ArrowRight: [1, 0],
                  ArrowUp: [0, -1],
                  ArrowDown: [0, 1],
                };
                const resize = resizes[event.key];
                if (!resize) return;
                event.preventDefault();
                onNudgeSize(id, resize[0], resize[1]);
              }}
            >
              <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden="true" focusable="false">
                <path d="M11 3 3 11M11 7l-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
              </svg>
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}

/** The strip that explains customise mode and holds the cards that are currently hidden. */
export function CustomiseBar({
  hidden,
  onAdd,
  onTidy,
  onReset,
  onDone,
}: {
  hidden: OverviewCardId[];
  onAdd: (id: OverviewCardId) => void;
  onTidy: () => void;
  onReset: () => void;
  onDone: () => void;
}) {
  return (
    <section className="panel space-y-3 p-4" aria-label="Customise the overview">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary-strong">
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[13px] font-medium text-foreground">Arrange it your way</p>
            <p className="mt-0.5 max-w-xl text-[11.5px] leading-relaxed text-muted-foreground">
              Drag a card by its handle to drop it anywhere on the canvas, and drag its{' '}
              <strong className="font-medium text-foreground">right edge</strong>,{' '}
              <strong className="font-medium text-foreground">bottom edge</strong> or{' '}
              <strong className="font-medium text-foreground">corner</strong> to size it. Cards move
              out of the way when one lands on them. Saved in this browser.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" className="gap-1.5" onClick={onTidy} title="Close the gaps between cards">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Tidy up
          </Button>
          <Button size="sm" variant="ghost" className="gap-1.5" onClick={onReset} title="Put every card back where it opened">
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
              className="flex min-h-[32px] items-center gap-1.5 rounded-full border border-border bg-background/60 px-2.5 py-1 text-[11.5px] text-muted-foreground transition-colors duration-feedback hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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
