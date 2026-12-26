"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"

const RESIZE_MIN_W = 320
const RESIZE_MIN_H = 220
const RESIZE_STORE = 'fynd.dialog.'

type ResizeAxis = 'x' | 'y' | 'both'
interface DialogSize { w: number; h: number }

const clampPx = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

function readDialogSize(key: string): DialogSize | null {
  try {
    const raw = window.localStorage.getItem(RESIZE_STORE + key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<DialogSize>
    if (typeof parsed.w !== 'number' || typeof parsed.h !== 'number') return null
    return { w: parsed.w, h: parsed.h }
  } catch {
    return null
  }
}

function writeDialogSize(key: string, size: DialogSize | null) {
  try {
    if (size) window.localStorage.setItem(RESIZE_STORE + key, JSON.stringify(size))
    else window.localStorage.removeItem(RESIZE_STORE + key)
  } catch {
    /* Private mode or a full quota: resizing still works, it just forgets. */
  }
}

/**
 * Drag-to-resize for a dialog body. Sizes are kept per `resizeKey` so a window
 * opens at the size the user last gave it; the handles stay off on phones,
 * where the dialog is a full-width sheet.
 */
function useDialogResize(resizeKey: string | undefined, enabled: boolean, element: React.RefObject<HTMLDivElement>) {
  const [size, setSize] = React.useState<DialogSize | null>(null)
  const sizeRef = React.useRef<DialogSize | null>(null)
  const dragRef = React.useRef<{ axis: ResizeAxis; startX: number; startY: number; w: number; h: number } | null>(null)
  const [wide, setWide] = React.useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches)

  React.useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)')
    const sync = () => setWide(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  React.useEffect(() => {
    const stored = resizeKey ? readDialogSize(resizeKey) : null
    sizeRef.current = stored
    setSize(stored)
  }, [resizeKey])

  const apply = (next: DialogSize | null) => {
    sizeRef.current = next
    setSize(next)
  }
  const bounds = () => ({
    maxW: Math.round((window.innerWidth || 1280) * 0.92),
    maxH: Math.round((window.innerHeight || 800) * 0.92),
  })

  const startDrag = (axis: ResizeAxis) => (event: React.PointerEvent<HTMLDivElement>) => {
    if (!enabled || !wide || event.button !== 0) return
    const rect = element.current?.getBoundingClientRect()
    if (!rect) return
    event.preventDefault()
    dragRef.current = { axis, startX: event.clientX, startY: event.clientY, w: rect.width, h: rect.height }
    event.currentTarget.setPointerCapture(event.pointerId)
    apply({ w: Math.round(rect.width), h: Math.round(rect.height) })
  }

  const onDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const { maxW, maxH } = bounds()
    apply({
      w: Math.round(drag.axis === 'y' ? drag.w : clampPx(drag.w + (event.clientX - drag.startX), RESIZE_MIN_W, maxW)),
      h: Math.round(drag.axis === 'x' ? drag.h : clampPx(drag.h + (event.clientY - drag.startY), RESIZE_MIN_H, maxH)),
    })
  }

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    dragRef.current = null
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    if (resizeKey) writeDialogSize(resizeKey, sizeRef.current)
  }

  const resizeByKey = (axis: ResizeAxis) => (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!enabled || !wide) return
    const step = event.shiftKey ? 96 : 24
    let dw = 0
    let dh = 0
    if (event.key === 'ArrowLeft') dw = -step
    else if (event.key === 'ArrowRight') dw = step
    else if (event.key === 'ArrowUp') dh = -step
    else if (event.key === 'ArrowDown') dh = step
    else return
    event.preventDefault()
    const current = sizeRef.current ?? {
      w: element.current?.getBoundingClientRect().width ?? RESIZE_MIN_W,
      h: element.current?.getBoundingClientRect().height ?? RESIZE_MIN_H,
    }
    const { maxW, maxH } = bounds()
    apply({
      w: Math.round(axis === 'y' ? current.w : clampPx(current.w + dw, RESIZE_MIN_W, maxW)),
      h: Math.round(axis === 'x' ? current.h : clampPx(current.h + dh, RESIZE_MIN_H, maxH)),
    })
  }

  const reset = () => {
    apply(null)
    if (resizeKey) writeDialogSize(resizeKey, null)
  }

  return { size, wide, startDrag, onDrag, endDrag, resizeByKey, reset }
}

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md dark:bg-black/75 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    showClose?: boolean
    container?: HTMLElement | null
    /** Name the size is remembered under; without it a resize lasts only while the dialog is open. */
    resizeKey?: string
    /** Turn the drag handles off for dialogs that should not be resized. */
    resizable?: boolean
    /** Render full-screen on mobile so soft-keyboard open/close never causes sheet jumps. */
    mobileFullScreen?: boolean
  }
>(({ className, children, showClose = true, container, resizeKey, resizable = true, mobileFullScreen = false, ...props }, ref) => {
  const innerRef = React.useRef<HTMLDivElement | null>(null)
  const { size, wide, startDrag, onDrag, endDrag, resizeByKey, reset } = useDialogResize(resizeKey, resizable, innerRef)
  const setRefs = (node: HTMLDivElement | null) => {
    innerRef.current = node
    if (typeof ref === "function") ref(node)
    else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node
  }
  const handles = resizable && wide
  const hasCustomWidth = /\b(?:max-w-|w-\[)/.test(className ?? "")
  const handleClass =
    "absolute z-10 hidden touch-none sm:block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

  return (
    <DialogPortal container={container ?? undefined}>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={setRefs}
        style={
          size
            ? { width: `${size.w}px`, height: `${size.h}px`, maxWidth: "92vw", maxHeight: "92dvh" }
            : undefined
        }
        className={cn(
          mobileFullScreen
            ? "fixed inset-0 z-50 flex h-full max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col overflow-hidden rounded-none border-0 bg-card p-0 pt-[env(safe-area-inset-top)] shadow-lifted duration-200 sm:inset-auto sm:left-[50%] sm:top-[50%] sm:h-auto sm:max-h-[90dvh] sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-[26px] sm:border sm:border-border/85 sm:pt-0 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 max-sm:data-[state=closed]:slide-out-to-bottom-6 max-sm:data-[state=open]:slide-in-from-bottom-6 sm:data-[state=closed]:zoom-out-95 sm:data-[state=open]:zoom-in-95 [&>*]:min-w-0"
            : "fixed inset-x-0 bottom-0 top-auto z-50 grid w-full max-w-none translate-x-0 translate-y-0 gap-4 overflow-y-auto overscroll-y-contain border-t border-x border-border/85 bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-lifted duration-200 max-h-[92dvh] rounded-t-[26px] rounded-b-none sm:left-[50%] sm:top-[50%] sm:bottom-auto sm:right-auto sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-[26px] sm:border sm:p-6 sm:pb-6 sm:max-h-[90dvh] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 max-sm:data-[state=closed]:slide-out-to-bottom max-sm:data-[state=open]:slide-in-from-bottom sm:data-[state=closed]:zoom-out-95 sm:data-[state=open]:zoom-in-95 sm:data-[state=closed]:slide-out-to-left-1/2 sm:data-[state=closed]:slide-out-to-top-[48%] sm:data-[state=open]:slide-in-from-left-1/2 sm:data-[state=open]:slide-in-from-top-[48%] [&>*]:min-w-0",
          !hasCustomWidth && "sm:w-full sm:max-w-lg",
          hasCustomWidth && "sm:max-w-[96vw]",
          className
        )}
        {...props}
      >
        {!mobileFullScreen && (
          <div
            aria-hidden="true"
            className="mx-auto -mt-1.5 mb-0.5 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30 sm:hidden"
          />
        )}
        {children}
        {showClose ? (
          <DialogPrimitive.Close className="absolute right-3 top-3 inline-flex h-10 w-10 items-center justify-center rounded-full border border-transparent text-muted-foreground opacity-80 ring-offset-background transition-colors hover:border-border hover:bg-surface-strong hover:text-foreground hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none sm:right-3.5 sm:top-3.5 sm:h-8 sm:w-8" aria-label="Close">
            <X className="h-4 w-4" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        ) : null}
        {handles ? (
          <>
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize dialog width"
              title="Drag to resize"
              tabIndex={0}
              onPointerDown={startDrag("x")}
              onPointerMove={onDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={resizeByKey("x")}
              className={cn(handleClass, "right-0 top-0 h-full w-1.5 cursor-ew-resize")}
            />
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize dialog height"
              title="Drag to resize"
              tabIndex={0}
              onPointerDown={startDrag("y")}
              onPointerMove={onDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={resizeByKey("y")}
              className={cn(handleClass, "bottom-0 left-0 h-1.5 w-full cursor-ns-resize")}
            />
            <div
              role="separator"
              aria-label="Resize dialog width and height"
              title="Drag to resize, double-click to reset"
              tabIndex={0}
              onPointerDown={startDrag("both")}
              onPointerMove={onDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={resizeByKey("both")}
              onDoubleClick={reset}
              className={cn(handleClass, "bottom-0 right-0 h-4 w-4 cursor-nwse-resize")}
            >
              <span className="pointer-events-none absolute bottom-1 right-1 h-2 w-2 border-b-2 border-r-2 border-muted-foreground/60" />
            </div>
          </>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-none tracking-[-0.02em]",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
