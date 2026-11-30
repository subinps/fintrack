import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Maximize2, Minimize2, RotateCcw, X } from 'lucide-react';
import { DialogOverlay, DialogPortal } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const MIN_W = 360;
const MIN_H = 260;
const STORE_PREFIX = 'fintrack.dialog.';

interface Size {
  w: number;
  h: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function readSize(id: string): Size | null {
  try {
    const raw = window.localStorage.getItem(STORE_PREFIX + id);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Size>;
    if (typeof parsed.w !== 'number' || typeof parsed.h !== 'number') return null;
    return { w: parsed.w, h: parsed.h };
  } catch {
    return null;
  }
}

function writeSize(id: string, size: Size | null) {
  try {
    if (size) window.localStorage.setItem(STORE_PREFIX + id, JSON.stringify(size));
    else window.localStorage.removeItem(STORE_PREFIX + id);
  } catch {
    /* Private mode or a full quota: the dialog still works, it just forgets. */
  }
}

function useNarrow(maxWidth = 639) {
  const query = `(max-width: ${maxWidth}px)`;
  const [narrow, setNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(query);
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [query]);
  return narrow;
}

type Axis = 'x' | 'y' | 'both';

export interface ResizableDialogProps {
  /** Stable id used to remember this dialog's size, e.g. "add-transaction". */
  id: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Extra controls in the header, left of reset/maximize/close. */
  actions?: ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Start wider than the content-fit default, e.g. for tables. */
  defaultWidth?: number;
  /** `top` anchors the dialog near the top of the viewport, for search palettes. */
  placement?: 'center' | 'top';
  onOpenAutoFocus?: (event: Event) => void;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  /** Portal target; defaults to <body>. */
  container?: HTMLElement | null;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  onInteractOutside?: (event: Event) => void;
}

/**
 * The one dialog shell for FinTrack: fits its content by default, can be resized
 * from the edge handles (mouse, touch or arrow keys), maximised, reset, and it
 * remembers the size per id. On a phone it becomes a full-screen sheet with no
 * handles, because dragging corners on a phone is not a thing people do.
 */
export function ResizableDialog({
  id,
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  actions,
  className,
  bodyClassName,
  defaultWidth,
  placement = 'center',
  onOpenAutoFocus,
  onKeyDown,
  container,
  onEscapeKeyDown,
  onInteractOutside,
}: ResizableDialogProps) {
  const narrow = useNarrow();
  const contentRef = useRef<HTMLDivElement>(null);
  const sizeRef = useRef<Size | null>(null);
  const dragRef = useRef<{ axis: Axis; startX: number; startY: number; w: number; h: number } | null>(null);
  const [size, setSize] = useState<Size | null>(() => (typeof window === 'undefined' ? null : readSize(id)));
  const [maxed, setMaxed] = useState(false);

  useEffect(() => {
    if (open) setSize(readSize(id));
  }, [id, open]);

  const applySize = useCallback(
    (next: Size | null) => {
      sizeRef.current = next;
      setSize(next);
    },
    [],
  );

  const bounds = () => ({
    maxW: Math.round((typeof window === 'undefined' ? 1280 : window.innerWidth) * 0.9),
    maxH: Math.round((typeof window === 'undefined' ? 800 : window.innerHeight) * 0.9),
  });

  const persist = useCallback(() => {
    writeSize(id, sizeRef.current);
  }, [id]);

  const toggleMax = useCallback(() => {
    setMaxed((wasMaxed) => {
      if (wasMaxed) {
        applySize(readSize(id));
        return false;
      }
      const { maxW, maxH } = bounds();
      applySize({ w: maxW, h: maxH });
      return true;
    });
  }, [applySize, id]);

  const reset = useCallback(() => {
    setMaxed(false);
    applySize(null);
    writeSize(id, null);
  }, [applySize, id]);

  const startDrag = (axis: Axis) => (event: React.PointerEvent<HTMLDivElement>) => {
    if (narrow || maxed) return;
    event.preventDefault();
    const rect = contentRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = { axis, startX: event.clientX, startY: event.clientY, w: rect.width, h: rect.height };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
    setMaxed(false);
  };

  const onDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { maxW, maxH } = bounds();
    const w = drag.axis === 'y' ? drag.w : clamp(drag.w + (event.clientX - drag.startX), MIN_W, maxW);
    const h = drag.axis === 'x' ? drag.h : clamp(drag.h + (event.clientY - drag.startY), MIN_H, maxH);
    applySize({ w: Math.round(w), h: Math.round(h) });
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    persist();
  };

  const resizeByKey = (axis: Axis) => (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (narrow) return;
    const step = event.shiftKey ? 96 : 24;
    let dw = 0;
    let dh = 0;
    if (event.key === 'ArrowLeft') dw = -step;
    else if (event.key === 'ArrowRight') dw = step;
    else if (event.key === 'ArrowUp') dh = -step;
    else if (event.key === 'ArrowDown') dh = step;
    else return;
    event.preventDefault();
    const { maxW, maxH } = bounds();
    const current = size ?? {
      w: contentRef.current?.getBoundingClientRect().width ?? defaultWidth ?? 640,
      h: contentRef.current?.getBoundingClientRect().height ?? 480,
    };
    applySize({
      w: axis === 'y' ? current.w : clamp(current.w + dw, MIN_W, maxW),
      h: axis === 'x' ? current.h : clamp(current.h + dh, MIN_H, maxH),
    });
    setMaxed(false);
    persist();
  };

  const style = narrow || (!size && !defaultWidth)
    ? undefined
    : maxed || size
      ? { width: `${size?.w ?? defaultWidth}px`, height: `${size?.h ?? undefined}px` }
      : { width: `${defaultWidth}px` };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPortal container={container}>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={contentRef}
          style={style}
          data-dialog-id={id}
          className={cn(
            'fixed left-[50%] top-[50%] z-50 flex translate-x-[-50%] translate-y-[-50%] flex-col overflow-hidden border border-border bg-card shadow-lifted duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
            narrow
              ? 'inset-0 h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 rounded-none'
              : 'w-auto max-h-[90dvh] max-w-[90vw] rounded-panel',
            narrow ? null : placement === 'top' ? 'top-[10%] translate-y-0' : null,
            className,
          )}
          onOpenAutoFocus={onOpenAutoFocus}
          onKeyDown={onKeyDown}
          onEscapeKeyDown={onEscapeKeyDown}
          onInteractOutside={onInteractOutside}
          onDoubleClick={(event) => {
            if (narrow) return;
            const target = event.target as HTMLElement;
            if (target.closest('button, a, input, textarea, select, [role="button"]')) return;
            toggleMax();
          }}
        >
          <div className="flex shrink-0 items-start gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0 space-y-1">
              <DialogPrimitive.Title className="text-lg font-semibold leading-tight tracking-[-0.02em]">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="text-[12.5px] leading-relaxed text-muted-foreground">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {actions}
              {!narrow && (
                <>
                  <button
                    type="button"
                    onClick={reset}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-feedback hover:bg-surface-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label="Reset dialog size"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only">Reset dialog size</span>
                  </button>
                  <button
                    type="button"
                    onClick={toggleMax}
                    aria-pressed={maxed}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-feedback hover:bg-surface-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={maxed ? 'Restore dialog size' : 'Maximise dialog'}
                  >
                    {maxed ? (
                      <Minimize2 className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Maximize2 className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span className="sr-only">{maxed ? 'Restore dialog size' : 'Maximise dialog'}</span>
                  </button>
                </>
              )}
              <DialogPrimitive.Close
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-feedback hover:bg-surface-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Close dialog"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">Close</span>
              </DialogPrimitive.Close>
            </div>
          </div>

          <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4', bodyClassName)}>
            {children}
          </div>

          {footer ? (
            <div className="shrink-0 border-t border-border bg-card px-5 py-3">{footer}</div>
          ) : null}

          {!narrow && (
            <>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize dialog width"
                tabIndex={0}
                onPointerDown={startDrag('x')}
                onPointerMove={onDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={resizeByKey('x')}
                className="absolute inset-y-0 right-0 w-2 cursor-ew-resize touch-none focus-visible:bg-primary/20 focus-visible:outline-none"
              />
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize dialog height"
                tabIndex={0}
                onPointerDown={startDrag('y')}
                onPointerMove={onDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={resizeByKey('y')}
                className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize touch-none focus-visible:bg-primary/20 focus-visible:outline-none"
              />
              <div
                role="separator"
                aria-label="Resize dialog"
                tabIndex={0}
                onPointerDown={startDrag('both')}
                onPointerMove={onDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={resizeByKey('both')}
                className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize touch-none rounded-tl-md border-l border-t border-border/60 bg-surface-strong/60 focus-visible:bg-primary/30 focus-visible:outline-none"
              />
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPortal>
    </DialogPrimitive.Root>
  );
}
