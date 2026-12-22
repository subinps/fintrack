import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Download, FileText, Loader2, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui/button';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfPageCanvasProps {
  doc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  scale: number;
}

function PdfPageCanvas({ doc, pageNumber, scale }: PdfPageCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [shouldRender, setShouldRender] = useState(pageNumber <= 2);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setShouldRender(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setShouldRender(entry.isIntersecting || pageNumber <= 2);
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [pageNumber]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!shouldRender) {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      return;
    }

    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    doc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return;
        const targetCanvas = canvasRef.current;
        if (!targetCanvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });
        targetCanvas.width = Math.floor(viewport.width * dpr);
        targetCanvas.height = Math.floor(viewport.height * dpr);
        targetCanvas.style.width = `${Math.floor(viewport.width)}px`;
        targetCanvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = targetCanvas.getContext('2d');
        if (!ctx) return;
        renderTask = page.render({
          canvas: targetCanvas,
          canvasContext: ctx,
          viewport,
          transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0],
        });
        return renderTask.promise;
      })
      .catch(() => {
        // Cancelled or closed document on unmount/zoom change.
      });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [doc, pageNumber, scale, shouldRender]);

  return (
    <div ref={containerRef} className="flex min-h-[240px] flex-col items-center gap-1">
      <canvas ref={canvasRef} className="max-w-full rounded border border-border bg-white shadow-sm" />
      <span className="font-mono text-[10px] text-muted-foreground">Page {pageNumber}</span>
    </div>
  );
}

export function PdfDocumentPreview({
  data,
  blobUrl,
}: {
  data: ArrayBuffer;
  blobUrl?: string | null;
}) {
  const [doc, setDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: pdfjsLib.PDFDocumentProxy | null = null;
    setLoading(true);
    setError(false);
    setDoc(null);
    setNumPages(0);

    // Clone the ArrayBuffer so pdf.js transferring it to the worker does not detach caller state.
    const loadingTask = pdfjsLib.getDocument({ data: data.slice(0) });
    loadingTask.promise
      .then((pdf) => {
        if (cancelled) {
          void pdf.cleanup();
          return;
        }
        loadedDoc = pdf;
        setDoc(pdf);
        setNumPages(pdf.numPages);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy();
      if (loadedDoc) void loadedDoc.cleanup();
    };
  }, [data]);

  if (loading) {
    return (
      <div className="flex h-[56vh] w-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
        <span>Rendering PDF…</span>
      </div>
    );
  }

  if (error || !doc) {
    return (
      <div className="flex h-[48vh] w-full flex-col items-center justify-center gap-3 text-center text-xs text-muted-foreground">
        <FileText className="size-8 text-muted-foreground/60" />
        <p>Could not render this PDF inline.</p>
        {blobUrl && (
          <Button asChild size="sm" variant="outline">
            <a href={blobUrl} download="receipt.pdf">
              <Download className="size-3.5" />
              Download PDF
            </a>
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-[65vh] w-full flex-col gap-2">
      <div className="flex items-center justify-between rounded-control border border-border bg-card px-2.5 py-1 text-xs">
        <span className="font-mono text-[11px] text-muted-foreground">
          {numPages} {numPages === 1 ? 'page' : 'pages'}
        </span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="size-6"
            aria-label="Zoom out"
            disabled={scale <= 0.6}
            onClick={() => setScale((s) => Math.max(0.6, Math.round((s - 0.2) * 10) / 10))}
          >
            <ZoomOut className="size-3.5" />
          </Button>
          <span className="w-10 text-center font-mono text-[11px] text-muted-foreground">{Math.round(scale * 100)}%</span>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="size-6"
            aria-label="Zoom in"
            disabled={scale >= 2.2}
            onClick={() => setScale((s) => Math.min(2.2, Math.round((s + 0.2) * 10) / 10))}
          >
            <ZoomIn className="size-3.5" />
          </Button>
          {blobUrl && (
            <Button
              asChild
              size="sm"
              variant="ghost"
              className="ml-1 h-6 px-2 text-[11px]"
            >
              <a href={blobUrl} download="receipt.pdf">
                <Download className="size-3" /> Download
              </a>
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto rounded-control border border-border bg-surface/40 p-3">
        {Array.from({ length: numPages }, (_, idx) => (
          <PdfPageCanvas key={idx + 1} doc={doc} pageNumber={idx + 1} scale={scale} />
        ))}
      </div>
    </div>
  );
}
