import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';
import { prefersReducedMotion } from '@/lib/ui-prefs';
import {
  GRID_COLUMNS,
  GRID_GAP,
  MAX_H,
  MIN_H,
  MIN_W,
  OVERVIEW_CARDS,
  ROW_PITCH,
  canvasHeight,
  type CardBox,
  type OverviewCardId,
  type OverviewLayout,
} from '@/lib/overview-layout';
import { LayoutCard, cardStyle, type ResizeEdge } from './LayoutChrome';

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

interface Session {
  id: OverviewCardId;
  edge: ResizeEdge | 'move';
  pointer: { x: number; y: number };
  box: CardBox;
  target: CardBox;
  /** Pixels per grid column, measured once when the gesture starts. */
  colPitch: number;
  node: HTMLElement;
}

interface Listeners {
  move: (event: PointerEvent) => void;
  up: () => void;
  cancel: () => void;
  key: (event: KeyboardEvent) => void;
}

const describe = (id: OverviewCardId, box: CardBox) =>
  `${OVERVIEW_CARDS[id].title}: column ${box.x + 1} of ${GRID_COLUMNS}, row ${box.y + 1}, ` +
  `${box.w} columns wide, ${box.h} rows tall`;

const sameBox = (a: CardBox, b: CardBox) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

function clearInline(node: HTMLElement) {
  for (const property of ['transform', 'width', 'height', 'transition']) node.style.removeProperty(property);
}

/**
 * The overview as the person arranged it. On a wide screen each card sits on a free canvas and
 * can be dropped anywhere or sized from its right edge, bottom edge or corner; on a phone the
 * same cards stack in reading order so nothing has to be squeezed.
 *
 * A gesture moves only the card under the finger, at pixel precision, and commits once on
 * release — so dragging a chart-heavy card never re-renders the charts on every frame.
 */
export function OverviewCanvas({
  layout,
  cards,
  bodies,
  editing,
  canvas,
  onMove,
  onResize,
  onNudge,
  onNudgeSize,
  onHide,
  onFit,
  onAnnounce,
}: {
  layout: OverviewLayout;
  cards: OverviewCardId[];
  bodies: Record<OverviewCardId, ReactNode>;
  editing: boolean;
  canvas: boolean;
  onMove: (id: OverviewCardId, x: number, y: number) => void;
  onResize: (id: OverviewCardId, w: number, h: number) => void;
  onNudge: (id: OverviewCardId, dx: number, dy: number) => void;
  onNudgeSize: (id: OverviewCardId, dw: number, dh: number) => void;
  onHide: (id: OverviewCardId) => void;
  /** Grows a card the person has not sized until its measured content fits. */
  onFit: (id: OverviewCardId, rows: number) => void;
  onAnnounce: (message: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const listenersRef = useRef<Listeners | null>(null);
  const frameRef = useRef<number | null>(null);
  const latestRef = useRef<PointerEvent | null>(null);
  const [ghost, setGhost] = useState<{ id: OverviewCardId; box: CardBox } | null>(null);
  const [active, setActive] = useState<OverviewCardId | null>(null);

  const detach = () => {
    const listeners = listenersRef.current;
    if (listeners) {
      window.removeEventListener('pointermove', listeners.move);
      window.removeEventListener('pointerup', listeners.up);
      window.removeEventListener('pointercancel', listeners.cancel);
      window.removeEventListener('keydown', listeners.key);
    }
    listenersRef.current = null;
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    latestRef.current = null;
    document.body.style.removeProperty('cursor');
    document.body.style.removeProperty('user-select');
  };

  const finish = (commit: boolean) => {
    const session = sessionRef.current;
    const container = containerRef.current;
    if (!session) return;
    sessionRef.current = null;
    detach();
    setActive(null);
    setGhost(null);

    const { node, edge, box, target, id } = session;

    if (!commit || !container) {
      clearInline(node);
      return;
    }

    if (edge === 'move') {
      if (target.x === box.x && target.y === box.y) {
        clearInline(node);
        return;
      }
      if (!prefersReducedMotion()) {
        // Hand the card over from the finger to the slot, then let it settle.
        const bounds = container.getBoundingClientRect();
        const rect = node.getBoundingClientRect();
        const offsetX = rect.left - bounds.left - target.x * session.colPitch;
        const offsetY = rect.top - bounds.top - target.y * ROW_PITCH;
        node.style.transition = 'none';
        node.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`;
        onMove(id, target.x, target.y);
        requestAnimationFrame(() => {
          node.style.transition = 'transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)';
          node.style.transform = 'translate3d(0, 0, 0)';
        });
        const settled = () => clearInline(node);
        node.addEventListener('transitionend', settled, { once: true });
        window.setTimeout(settled, 320);
      } else {
        onMove(id, target.x, target.y);
        clearInline(node);
      }
      onAnnounce(`Moved. ${describe(id, target)}`);
      return;
    }

    onResize(id, target.w, target.h);
    clearInline(node);
    onAnnounce(`Resized. ${describe(id, target)}`);
  };

  const step = (event: PointerEvent) => {
    const session = sessionRef.current;
    if (!session) return;
    const dx = event.clientX - session.pointer.x;
    const dy = event.clientY - session.pointer.y;
    const { box, colPitch, node, edge } = session;

    let next: CardBox;
    if (edge === 'move') {
      const x = clamp(Math.round(box.x + dx / colPitch), 0, GRID_COLUMNS - box.w);
      const y = Math.max(0, Math.round(box.y + dy / ROW_PITCH));
      node.style.transform = `translate3d(${((box.x + dx / colPitch - x) * colPitch).toFixed(2)}px, ${(
        (box.y + dy / ROW_PITCH - y) * ROW_PITCH
      ).toFixed(2)}px, 0)`;
      next = { ...box, x, y };
    } else {
      const w =
        edge === 'height' ? box.w : clamp(Math.round(box.w + dx / colPitch), MIN_W, GRID_COLUMNS - box.x);
      const h = edge === 'width' ? box.h : clamp(Math.round(box.h + dy / ROW_PITCH), MIN_H, MAX_H);
      if (edge !== 'height') node.style.width = `${Math.max(box.w * colPitch - GRID_GAP + dx, colPitch * MIN_W - GRID_GAP)}px`;
      if (edge !== 'width') node.style.height = `${Math.max(box.h * ROW_PITCH - GRID_GAP + dy, MIN_H * ROW_PITCH - GRID_GAP)}px`;
      next = { ...box, w, h };
    }

    if (sameBox(session.target, next)) return;
    session.target = next;
    setGhost({ id: session.id, box: next });
  };

  const begin = (id: OverviewCardId, edge: ResizeEdge | 'move', event: ReactPointerEvent) => {
    if (!canvas || event.button !== 0) return;
    const container = containerRef.current;
    const node = (event.currentTarget as HTMLElement).closest<HTMLElement>('[data-card-slot]');
    const box = layout.boxes[id];
    if (!container || !node || !box) return;
    event.preventDefault();

    const width = container.getBoundingClientRect().width;
    sessionRef.current = {
      id,
      edge,
      pointer: { x: event.clientX, y: event.clientY },
      box,
      target: box,
      colPitch: (width + GRID_GAP) / GRID_COLUMNS,
      node,
    };
    setActive(id);
    setGhost({ id, box });
    document.body.style.cursor = edge === 'move' ? 'grabbing' : edge === 'width' ? 'ew-resize' : edge === 'height' ? 'ns-resize' : 'nwse-resize';
    document.body.style.userSelect = 'none';

    const listeners: Listeners = {
      move: (pointerEvent) => {
        latestRef.current = pointerEvent;
        if (frameRef.current !== null) return;
        frameRef.current = requestAnimationFrame(() => {
          frameRef.current = null;
          const latest = latestRef.current;
          if (latest) step(latest);
        });
      },
      up: () => finish(true),
      cancel: () => finish(false),
      key: (keyEvent) => {
        if (keyEvent.key === 'Escape') {
          keyEvent.preventDefault();
          finish(false);
        }
      },
    };
    listenersRef.current = listeners;
    window.addEventListener('pointermove', listeners.move);
    window.addEventListener('pointerup', listeners.up);
    window.addEventListener('pointercancel', listeners.cancel);
    window.addEventListener('keydown', listeners.key);
  };

  const containerStyle = canvas
    ? ({ height: canvasHeight(layout) || undefined, minHeight: 120 } as const)
    : undefined;

  // Cards are drawn at the width the canvas gives them, so only the browser knows how tall their
  // content really is. A card nobody has sized grows until it fits; one sized by hand keeps its box.
  useEffect(() => {
    if (!canvas) return;
    const container = containerRef.current;
    if (!container) return;
    let frame = 0;

    const sweep = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        for (const id of cards) {
          const box = layout.boxes[id];
          if (!box || layout.sized?.includes(id)) continue;
          const slot = container.querySelector<HTMLElement>(`[data-card-slot="${id}"]`);
          const body = slot?.querySelector<HTMLElement>(`[data-card-body="${id}"]`);
          if (!body) continue;
          const header = slot?.querySelector<HTMLElement>(`[data-card-header="${id}"]`);
          const needed = body.scrollHeight + (header?.offsetHeight ?? 0) + GRID_GAP;
          const rows = Math.ceil(needed / ROW_PITCH);
          if (rows > box.h) onFit(id, rows);
        }
      });
    };

    sweep();
    const observer = new ResizeObserver(sweep);
    observer.observe(container);
    for (const id of cards) {
      const body = container.querySelector(`[data-card-body="${id}"]`);
      if (body) observer.observe(body);
    }
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [canvas, cards, layout, onFit]);

  return (
    <div
      ref={containerRef}
      data-overview-canvas={canvas ? 'grid' : 'stack'}
      style={containerStyle}
      className={cn('relative', !canvas && 'space-y-4')}
    >
      {canvas && ghost ? (
        <div
          aria-hidden="true"
          style={cardStyle(ghost.box)}
          className="pointer-events-none absolute rounded-panel border-2 border-dashed border-primary/45 bg-primary/[0.06] transition-[left,top,width,height] duration-150 ease-out"
        />
      ) : null}

      {cards.map((id) => {
        const box = layout.boxes[id];
        const isGhosted = ghost?.id === id;
        return (
          <LayoutCard
            key={id}
            id={id}
            box={box}
            canvas={canvas}
            editing={editing}
            dragging={active === id}
            live={isGhosted ? ghost.box : null}
            style={canvas && box ? cardStyle(box) : undefined}
            className={cn(
              active === id && 'ring-2 ring-primary/70 shadow-lift',
              isGhosted && active === id && 'opacity-95',
            )}
            onBeginDrag={(cardId, event) => begin(cardId, 'move', event)}
            onBeginResize={(cardId, edge, event) => begin(cardId, edge, event)}
            onNudge={onNudge}
            onNudgeSize={onNudgeSize}
            onHide={onHide}
          >
            {bodies[id]}
          </LayoutCard>
        );
      })}
    </div>
  );
}
