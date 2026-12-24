import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithRetry } from '@/lib/lazy-retry';
import {
  Camera,
  Check,
  Cloud,
  Download,
  ExternalLink,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Link2,
  Loader2,
  Maximize2,
  Paperclip,
  Pencil,
  PlusCircle,
  Search,
  Trash2,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { formatBytes } from '@/lib/image-compress';
import { formatINR } from '@/lib/finance';
import { cn } from '@/lib/utils';
import {
  useAttachmentsInfinite,
  useAttachmentUsage,
  useDeleteAttachment,
  useGetTransactionPage,
  useTransactionAttachments,
  useUnlinkedAttachments,
  useUpdateAttachment,
  useUploadAttachment,
  type Transaction,
  type TransactionAttachment,
} from '@/hooks/useQueries';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
const PdfDocumentPreview = lazyWithRetry(() => import('./PdfPreview').then((m) => ({ default: m.PdfDocumentPreview })));

const ACCEPT_ATTR = 'image/png,image/jpeg,image/webp,image/heic,application/pdf';
const MAX_CLIENT_FILES_PER_TX = 10;

export function isPreviewableImage(mimeType: string): boolean {
  return mimeType === 'image/png' || mimeType === 'image/jpeg' || mimeType === 'image/webp';
}

export function isPdfAttachment(attachment: Pick<TransactionAttachment, 'mimeType' | 'filename'>): boolean {
  const mime = (attachment.mimeType || '').toLowerCase();
  return mime === 'application/pdf' || mime === 'application/x-pdf' || attachment.filename.toLowerCase().endsWith('.pdf');
}

export function filenameToDescription(filename: string): string {
  return filename
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function useAuthenticatedAttachment(
  attachmentId: string | null,
  mimeType: string | undefined,
  enabled = true
) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!attachmentId || !enabled) {
      setBlobUrl(null);
      setBuffer(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(false);

    api
      .get<ArrayBuffer>(`/attachments/${attachmentId}/file`, { responseType: 'arraybuffer' })
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        const SAFE_PREVIEW_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
        const rawMime = (mimeType || '').toLowerCase();
        const blob = new Blob([data], { type: SAFE_PREVIEW_MIMES.has(rawMime) ? rawMime : 'application/octet-stream' });
        createdUrl = URL.createObjectURL(blob);
        setBuffer(rawMime === 'application/pdf' ? data : null);
        setBlobUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [attachmentId, mimeType, enabled]);

  return { blobUrl, buffer, loading, error };
}

async function downloadAttachment(attachment: TransactionAttachment) {
  try {
    const res = await api.get<ArrayBuffer>(`/attachments/${attachment.id}/file`, { responseType: 'arraybuffer' });
    const SAFE_PREVIEW_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
    const rawMime = (attachment.mimeType || '').toLowerCase();
    const blob = new Blob([res.data], { type: SAFE_PREVIEW_MIMES.has(rawMime) ? rawMime : 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.filename || 'receipt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    toast.error('Could not download attachment');
  }
}

function InlineRenameControl({
  attachment,
  onRenamed,
  titleClassName,
}: {
  attachment: TransactionAttachment;
  onRenamed?: (updated: TransactionAttachment) => void;
  titleClassName?: string;
}) {
  const updateAttachment = useUpdateAttachment();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(attachment.filename);

  useEffect(() => {
    if (!editing) setDraft(attachment.filename);
  }, [attachment.filename, editing]);

  const commit = async () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      toast.error('File name cannot be empty');
      return;
    }
    if (trimmed === attachment.filename) {
      setEditing(false);
      return;
    }
    try {
      const updated = await updateAttachment.mutateAsync({ id: attachment.id, filename: trimmed });
      toast.success(`Renamed to ${updated.filename}`);
      setEditing(false);
      onRenamed?.(updated);
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || 'Could not rename receipt');
    }
  };

  if (editing) {
    return (
      <div className="flex items-center gap-1">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setDraft(attachment.filename);
              setEditing(false);
            }
          }}
          className="h-7 px-2 text-xs"
          autoFocus
          disabled={updateAttachment.isPending}
          aria-label="New receipt file name"
        />
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="size-6 shrink-0 text-primary"
          aria-label="Save file name"
          disabled={updateAttachment.isPending}
          onClick={() => void commit()}
        >
          {updateAttachment.isPending ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3.5" />}
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="size-6 shrink-0"
          aria-label="Cancel rename"
          disabled={updateAttachment.isPending}
          onClick={() => {
            setDraft(attachment.filename);
            setEditing(false);
          }}
        >
          <X className="size-3.5" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-1">
      <p className={cn('min-w-0 flex-1 truncate text-xs font-medium text-foreground', titleClassName)} title={attachment.filename}>
        {attachment.filename}
      </p>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
        aria-label={`Rename ${attachment.filename}`}
        onClick={() => {
          setDraft(attachment.filename);
          setEditing(true);
        }}
      >
        <Pencil className="size-3" />
      </Button>
    </div>
  );
}

function AttachmentThumbnail({
  attachment,
  onClick,
  className,
}: {
  attachment: TransactionAttachment;
  onClick?: () => void;
  className?: string;
}) {
  const canPreviewImage = isPreviewableImage(attachment.mimeType);
  const isPdf = isPdfAttachment(attachment);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (!canPreviewImage || inView) return;
    const node = buttonRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [canPreviewImage, inView]);

  const { blobUrl, loading, error } = useAuthenticatedAttachment(
    attachment.id,
    attachment.mimeType,
    canPreviewImage && inView
  );

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      className={cn(
        'group relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-control border border-border bg-surface text-muted-foreground transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
        className
      )}
      aria-label={`Preview ${attachment.filename}`}
    >
      {canPreviewImage ? (
        loading ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : blobUrl && !error ? (
          <img
            src={blobUrl}
            alt={attachment.filename}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <ImageIcon className="size-5 text-muted-foreground/60" />
        )
      ) : (
        <div className="flex flex-col items-center gap-1 px-2 text-center">
          <FileText className="size-6 text-primary" />
          <span className="max-w-full truncate font-mono text-[10px] uppercase text-muted-foreground">
            {isPdf ? 'PDF' : 'FILE'}
          </span>
        </div>
      )}
      <span className="pointer-events-none absolute right-1.5 top-1.5 rounded-full bg-background/85 p-1 text-foreground opacity-0 shadow-sm backdrop-blur-sm transition-opacity group-hover:opacity-100">
        <Maximize2 className="size-3" />
      </span>
    </button>
  );
}

function AttachmentLightbox({
  attachment,
  onClose,
  onUpdated,
  onCreateTransaction,
}: {
  attachment: TransactionAttachment | null;
  onClose: () => void;
  onUpdated?: (updated: TransactionAttachment) => void;
  onCreateTransaction?: (attachment: TransactionAttachment) => void;
}) {
  const isImage = attachment ? isPreviewableImage(attachment.mimeType) : false;
  const isPdf = attachment ? isPdfAttachment(attachment) : false;
  const effectiveMime = isPdf ? 'application/pdf' : attachment?.mimeType;
  const { blobUrl, buffer, loading, error } = useAuthenticatedAttachment(
    attachment?.id ?? null,
    effectiveMime,
    Boolean(attachment && (isImage || isPdf))
  );

  return (
    <Dialog open={attachment != null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-5 py-3.5 pr-12">
          <DialogTitle asChild>
            <div>
              {attachment ? (
                <InlineRenameControl
                  attachment={attachment}
                  titleClassName="text-sm font-medium"
                  onRenamed={onUpdated}
                />
              ) : (
                <span className="text-sm font-medium">Receipt</span>
              )}
            </div>
          </DialogTitle>
          <DialogDescription className="flex items-center gap-2 text-xs">
            {attachment && (
              <>
                <span>{formatBytes(attachment.sizeBytes)}</span>
                <span>·</span>
                <span>{new Date(attachment.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex max-h-[72vh] min-h-[16rem] items-center justify-center bg-surface/60 p-4">
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
              <span>Loading receipt…</span>
            </div>
          ) : error || (!buffer && !blobUrl) ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center text-xs text-muted-foreground">
              <FileText className="size-8 text-muted-foreground/60" />
              <p>Preview unavailable for this file type. Download it to view locally.</p>
            </div>
          ) : isPdf && buffer ? (
            <Suspense fallback={<div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin" /><span>Preparing PDF…</span></div>}>
              <PdfDocumentPreview data={buffer} blobUrl={blobUrl} />
            </Suspense>
          ) : blobUrl ? (
            <img
              src={blobUrl}
              alt={attachment?.filename ?? 'Receipt preview'}
              className="max-h-[66vh] max-w-full rounded-control object-contain shadow-sm"
            />
          ) : null}
        </div>

        {attachment && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3">
            <span className="font-mono text-[11px] text-muted-foreground">{attachment.mimeType}</span>
            <div className="flex flex-wrap items-center gap-2">
              {attachment.transactionId == null && onCreateTransaction && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const target = attachment;
                    onClose();
                    onCreateTransaction(target);
                  }}
                >
                  <PlusCircle className="size-3.5" />
                  Create transaction
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" onClick={() => void downloadAttachment(attachment)}>
                <Download className="size-3.5" />
                Download
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Reusable popover to pick an unlinked saved receipt from the Receipts tray.
 */
function LinkSavedReceiptPopover({
  excludedIds,
  disabled,
  onSelect,
  label = 'Link saved',
}: {
  excludedIds?: Set<string>;
  disabled?: boolean;
  onSelect: (attachment: TransactionAttachment) => void | Promise<void>;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { data: unlinked = [], isLoading } = useUnlinkedAttachments(open);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unlinked.filter((item) => {
      if (excludedIds?.has(item.id)) return false;
      if (!q) return true;
      return item.filename.toLowerCase().includes(q);
    });
  }, [unlinked, excludedIds, search]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch('');
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" disabled={disabled}>
          <Link2 className="size-3" /> {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(18rem,calc(100vw-2rem))] p-2">
        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute left-2 top-2 size-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search unlinked receipts…"
              className="h-7 pl-7 text-xs"
            />
          </div>
          {isLoading ? (
            <div className="flex items-center justify-center py-4 text-xs text-muted-foreground">
              <Loader2 className="mr-1.5 size-3.5 animate-spin" /> Loading…
            </div>
          ) : visible.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">
              {search ? 'No matching unlinked receipts' : 'No unlinked receipts saved'}
            </p>
          ) : (
            <ul className="max-h-56 space-y-1 overflow-y-auto">
              {visible.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      void onSelect(item);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-control px-2 py-1.5 text-left text-xs transition-colors hover:bg-surface"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {isPdfAttachment(item) ? (
                        <FileText className="size-3.5 shrink-0 text-primary" />
                      ) : (
                        <ImageIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate font-medium text-foreground">{item.filename}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{formatBytes(item.sizeBytes)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Receipt gallery + uploader for a saved transaction (used in TransactionDetailDrawer and edit mode in TransactionDialog).
 */
export function TransactionAttachmentsPanel({
  transactionId,
  compact = false,
}: {
  transactionId: number;
  compact?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const { data: attachments = [], isLoading } = useTransactionAttachments(transactionId);
  const uploadAttachment = useUploadAttachment();
  const updateAttachment = useUpdateAttachment();
  const deleteAttachment = useDeleteAttachment();
  const [preview, setPreview] = useState<TransactionAttachment | null>(null);
  const [dragging, setDragging] = useState(false);

  const attachedIds = useMemo(() => new Set(attachments.map((item) => item.id)), [attachments]);

  const uploadFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    const remainingSlots = Math.max(0, MAX_CLIENT_FILES_PER_TX - attachments.length);
    if (remainingSlots === 0) {
      toast.error('This entry already has 10 attachments.');
      return;
    }

    for (const file of list.slice(0, remainingSlots)) {
      try {
        const result = await uploadAttachment.mutateAsync({ file, transactionId });
        if (result.compressed) {
          toast.success(`Attached ${result.attachment.filename}`, {
            description: `Compressed ${formatBytes(result.originalBytes)} → ${formatBytes(result.finalBytes)}`,
          });
        } else {
          toast.success(`Attached ${result.attachment.filename}`);
        }
      } catch (err) {
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
        toast.error(msg || `Could not attach ${file.name}`);
      }
    }
  };

  const linkSaved = async (item: TransactionAttachment) => {
    if (attachments.length >= MAX_CLIENT_FILES_PER_TX) {
      toast.error('This entry already has 10 attachments.');
      return;
    }
    try {
      await updateAttachment.mutateAsync({ id: item.id, transactionId });
      toast.success(`Linked ${item.filename}`);
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || `Could not link ${item.filename}`);
    }
  };

  const handleDelete = async (item: TransactionAttachment) => {
    try {
      await deleteAttachment.mutateAsync(item.id);
      toast.success('Receipt removed');
    } catch {
      toast.error('Could not remove receipt');
    }
  };

  return (
    <section
      aria-labelledby={`tx-attachments-${transactionId}`}
      className="space-y-2.5"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void uploadFiles(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Paperclip className="size-3.5 text-muted-foreground" aria-hidden />
          <h3 id={`tx-attachments-${transactionId}`} className="eyebrow text-muted-foreground">
            Receipts & Attachments ({attachments.length}/10)
          </h3>
        </div>
        <div className="flex items-center gap-1.5">
          <LinkSavedReceiptPopover
            excludedIds={attachedIds}
            disabled={updateAttachment.isPending || attachments.length >= MAX_CLIENT_FILES_PER_TX}
            onSelect={linkSaved}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            disabled={uploadAttachment.isPending || attachments.length >= MAX_CLIENT_FILES_PER_TX}
            onClick={() => cameraInputRef.current?.click()}
          >
            <Camera className="size-3.5" />
            Take photo
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            disabled={uploadAttachment.isPending || attachments.length >= MAX_CLIENT_FILES_PER_TX}
            onClick={() => inputRef.current?.click()}
          >
            {uploadAttachment.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            Attach
          </Button>
        </div>
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void uploadFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_ATTR}
          multiple
          className="hidden"
          onChange={(e) => {
            void uploadFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 gap-2">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : attachments.length === 0 ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={cn(
            'flex w-full flex-col items-center justify-center gap-1 rounded-control border border-dashed px-3 text-center transition-colors',
            compact ? 'py-3' : 'py-5',
            dragging
              ? 'border-primary bg-primary/5 text-primary'
              : 'border-border bg-surface/40 text-muted-foreground hover:border-primary/40 hover:text-foreground'
          )}
        >
          <ImageIcon className="size-4" />
          <span className="text-xs font-medium">Drop a receipt photo or PDF, or click to upload</span>
          <span className="text-[11px] text-muted-foreground">Or use Link saved above to attach an uploaded receipt</span>
        </button>
      ) : (
        <div className={cn('grid gap-2.5', compact ? 'grid-cols-3' : 'grid-cols-2')}>
          {attachments.map((item) => (
            <div key={item.id} className="rounded-control border border-border bg-card p-1.5">
              <AttachmentThumbnail attachment={item} onClick={() => setPreview(item)} />
              <div className="mt-1.5 space-y-1 px-0.5">
                <InlineRenameControl attachment={item} titleClassName="text-[11px]" />
                <div className="flex items-center justify-between gap-1">
                  <p className="font-mono text-[10px] text-muted-foreground">{formatBytes(item.sizeBytes)}</p>
                  <div className="flex shrink-0 items-center">
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      className="size-6"
                      aria-label={`Download ${item.filename}`}
                      onClick={() => void downloadAttachment(item)}
                    >
                      <Download className="size-3" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      className="size-6 text-destructive hover:text-destructive"
                      aria-label={`Delete ${item.filename}`}
                      disabled={deleteAttachment.isPending}
                      onClick={() => void handleDelete(item)}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <AttachmentLightbox
        attachment={preview}
        onClose={() => setPreview(null)}
        onUpdated={(updated) => setPreview(updated)}
      />
    </section>
  );
}

/**
 * File + saved-receipt queue used while creating a brand-new transaction before an ID exists.
 */
export function PendingAttachmentsPicker({
  files,
  onChange,
  linkedReceipts = [],
  onLinkedChange,
}: {
  files: File[];
  onChange: (next: File[]) => void;
  linkedReceipts?: TransactionAttachment[];
  onLinkedChange?: (next: TransactionAttachment[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const previews = useMemo(
    () =>
      files.map((file) => ({
        file,
        url: isPreviewableImage(file.type) ? URL.createObjectURL(file) : null,
      })),
    [files]
  );

  useEffect(() => {
    return () => {
      previews.forEach((p) => {
        if (p.url) URL.revokeObjectURL(p.url);
      });
    };
  }, [previews]);

  const linkedIds = useMemo(() => new Set(linkedReceipts.map((item) => item.id)), [linkedReceipts]);
  const totalCount = files.length + linkedReceipts.length;

  const addFiles = (incoming: FileList | null) => {
    if (!incoming || incoming.length === 0) return;
    const remaining = Math.max(0, MAX_CLIENT_FILES_PER_TX - linkedReceipts.length);
    const next = [...files, ...Array.from(incoming)].slice(0, remaining);
    onChange(next);
  };

  return (
    <div className="space-y-1.5 border-t border-border pt-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Paperclip className="size-3.5 text-muted-foreground" /> Receipts (optional)
        </span>
        <div className="flex items-center gap-1.5">
          {onLinkedChange && (
            <LinkSavedReceiptPopover
              excludedIds={linkedIds}
              disabled={totalCount >= MAX_CLIENT_FILES_PER_TX}
              onSelect={(item) => onLinkedChange([...linkedReceipts, item])}
            />
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            disabled={totalCount >= MAX_CLIENT_FILES_PER_TX}
            onClick={() => cameraInputRef.current?.click()}
          >
            <Camera className="size-3" /> Take photo
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            disabled={totalCount >= MAX_CLIENT_FILES_PER_TX}
            onClick={() => inputRef.current?.click()}
          >
            <Upload className="size-3" /> Add file
          </Button>
        </div>
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_ATTR}
          multiple
          className="hidden"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {totalCount > 0 && (
        <div className="flex flex-wrap gap-2">
          {linkedReceipts.map((item) => (
            <div
              key={item.id}
              className="flex items-center gap-2 rounded-control border border-primary/40 bg-primary/5 py-1 pl-2 pr-1 text-xs"
            >
              <Link2 className="size-3.5 shrink-0 text-primary" />
              <div className="max-w-[10rem]">
                <p className="truncate text-[11px] font-medium text-foreground">{item.filename}</p>
                <p className="font-mono text-[10px] text-muted-foreground">Saved · {formatBytes(item.sizeBytes)}</p>
              </div>
              {onLinkedChange && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  className="size-6"
                  aria-label={`Unlink ${item.filename}`}
                  onClick={() => onLinkedChange(linkedReceipts.filter((r) => r.id !== item.id))}
                >
                  <X className="size-3" />
                </Button>
              )}
            </div>
          ))}
          {previews.map(({ file, url }, idx) => (
            <div
              key={`${file.name}-${file.size}-${idx}`}
              className="flex items-center gap-2 rounded-control border border-border bg-surface/70 py-1 pl-1.5 pr-1 text-xs"
            >
              {url ? (
                <img src={url} alt={file.name} className="size-7 rounded object-cover" />
              ) : (
                <FileText className="size-5 shrink-0 text-primary" />
              )}
              <div className="max-w-[9rem]">
                <p className="truncate text-[11px] font-medium">{file.name}</p>
                <p className="font-mono text-[10px] text-muted-foreground">{formatBytes(file.size)}</p>
              </div>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="size-6"
                aria-label={`Remove ${file.name}`}
                onClick={() => onChange(files.filter((_, i) => i !== idx))}
              >
                <X className="size-3" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LinkToTransactionPopover({
  attachment,
}: {
  attachment: TransactionAttachment;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { data: txPage, isLoading } = useGetTransactionPage({ limit: 40 }, { enabled: open });
  const updateAttachment = useUpdateAttachment();

  const matching = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (txPage?.data ?? []) as Transaction[];
    if (!q) return list;
    return list.filter(
      (tx) =>
        (tx.description || '').toLowerCase().includes(q) ||
        `#${tx.id}`.includes(q)
    );
  }, [txPage?.data, search]);

  const txAmount = (tx: Transaction) =>
    tx.splits.reduce((sum, split) => sum + Math.max(Number(split.amount), 0), 0);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch('');
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs">
          <Link2 className="size-3" /> Link
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(18rem,calc(100vw-2rem))] p-2">
        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute left-2 top-2 size-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search transaction or #id…"
              className="h-7 pl-7 text-xs"
            />
          </div>
          {isLoading ? (
            <div className="flex items-center justify-center py-4 text-xs text-muted-foreground">
              <Loader2 className="mr-1.5 size-3.5 animate-spin" /> Loading entries…
            </div>
          ) : matching.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">No matching transactions</p>
          ) : (
            <ul className="max-h-56 space-y-1 overflow-y-auto">
              {matching.map((tx) => (
                <li key={tx.id}>
                  <button
                    type="button"
                    disabled={updateAttachment.isPending}
                    onClick={() => {
                      setOpen(false);
                      void updateAttachment
                        .mutateAsync({ id: attachment.id, transactionId: tx.id })
                        .then(
                          () => toast.success(`Moved ${attachment.filename} to Entry #${tx.id}`),
                          (err) => {
                            const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
                            toast.error(msg || 'Could not link receipt');
                          }
                        );
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-control px-2 py-1.5 text-left text-xs transition-colors hover:bg-surface"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{tx.description || `Entry #${tx.id}`}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        #{tx.id} · {new Date(tx.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] font-medium text-foreground">
                      {formatINR(txAmount(tx))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Full Receipts inbox & archive view inside TransactionsTab.
 * Unlinked receipts stay here until linked or turned into a transaction, then move to that transaction.
 */
export function ReceiptsVaultView({
  onOpenTransaction,
  onCreateTransaction,
}: {
  onOpenTransaction: (txId: number) => void;
  onCreateTransaction?: (attachment: TransactionAttachment) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [scope, setScope] = useState<'unlinked' | 'linked' | 'all'>('unlinked');
  const {
    data: pagedAttachments,
    isLoading,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useAttachmentsInfinite(24, { unlinked: scope === 'unlinked' });
  const attachments = useMemo(() => pagedAttachments?.pages.flat() ?? [], [pagedAttachments]);
  const { data: usage } = useAttachmentUsage(true);
  const uploadAttachment = useUploadAttachment();
  const updateAttachment = useUpdateAttachment();
  const deleteAttachment = useDeleteAttachment();
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<TransactionAttachment | null>(null);

  const counts = useMemo(() => {
    const unlinked = attachments.filter((item) => item.transactionId == null).length;
    return { unlinked, linked: attachments.length - unlinked, all: attachments.length };
  }, [attachments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return attachments.filter((item) => {
      if (scope === 'unlinked' && item.transactionId != null) return false;
      if (scope === 'linked' && item.transactionId == null) return false;
      if (!q) return true;
      return (
        item.filename.toLowerCase().includes(q) ||
        (item.transactionId != null && `#${item.transactionId}`.includes(q))
      );
    });
  }, [attachments, scope, search]);

  const displayUsed =
    usage?.provider === 'google_drive' && usage.externalUsedBytes != null ? usage.externalUsedBytes : (usage?.usedBytes ?? 0);
  const displayMax =
    usage?.provider === 'google_drive' ? (usage.externalMaxBytes ?? usage.maxBytes ?? null) : (usage?.maxBytes ?? null);
  const usedPercent =
    displayMax != null && displayMax > 0 ? Math.min(100, Math.round((displayUsed / displayMax) * 100)) : 0;

  const uploadStandalone = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      try {
        const res = await uploadAttachment.mutateAsync({ file });
        toast.success(`Uploaded ${res.attachment.filename}`, {
          description: res.compressed
            ? `Compressed ${formatBytes(res.originalBytes)} → ${formatBytes(res.finalBytes)}`
            : undefined,
        });
      } catch (err) {
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
        toast.error(msg || `Could not upload ${file.name}`);
      }
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-col gap-4 p-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-foreground">Receipt Storage</span>
                {usage && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground">
                    {usage.provider === 'r2' || usage.provider === 'google_drive' ? (
                      <Cloud className="size-3 text-primary" />
                    ) : (
                      <HardDrive className="size-3" />
                    )}
                    {usage.provider === 'r2'
                      ? 'Cloudflare R2'
                      : usage.provider === 'google_drive'
                        ? 'Google Drive'
                        : usage.provider === 'telegram'
                          ? 'Telegram'
                          : 'Local storage'}
                  </span>
                )}
                <span className="font-mono text-xs text-muted-foreground">
                  {usage
                    ? usage.provider === 'google_drive'
                      ? displayMax != null
                        ? `${formatBytes(displayUsed)} / ${formatBytes(displayMax)} Drive (${usage.count} receipts · ${formatBytes(usage.usedBytes)})`
                        : usage.externalUsedBytes != null
                          ? `${formatBytes(usage.externalUsedBytes)} Drive (${usage.count} receipts)`
                          : `${formatBytes(usage.usedBytes)} (${usage.count} receipts)`
                      : `${formatBytes(usage.usedBytes)} / ${
                          usage.maxBytes == null ? 'Unlimited' : formatBytes(usage.maxBytes)
                        } (${usage.count} files)`
                    : 'Loading…'}
                </span>
              </div>
              <div className="h-2 w-full max-w-md overflow-hidden rounded-full bg-surface">
                <div
                  className={cn(
                    'h-full rounded-full transition-all',
                    usedPercent > 85 ? 'bg-destructive' : usedPercent > 65 ? 'bg-warning' : 'bg-primary'
                  )}
                  style={{ width: `${usedPercent}%` }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by file or #id…"
                  className="h-9 pl-8 text-xs"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={uploadAttachment.isPending}
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera className="size-4" />
                Take photo
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={uploadAttachment.isPending}
                onClick={() => inputRef.current?.click()}
              >
                {uploadAttachment.isPending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                Upload receipt
              </Button>
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void uploadStandalone(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={inputRef}
                type="file"
                accept={ACCEPT_ATTR}
                multiple
                className="hidden"
                onChange={(e) => {
                  void uploadStandalone(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <div className="inline-flex rounded-full border border-border bg-surface p-0.5 text-xs">
              {(
                [
                  { id: 'unlinked', label: 'Unlinked', count: counts.unlinked },
                  { id: 'linked', label: 'Linked to entries', count: counts.linked },
                  { id: 'all', label: 'All', count: counts.all },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScope(tab.id)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors',
                    scope === tab.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {tab.label}
                  <span className="font-mono text-[10px] text-muted-foreground">{tab.count}</span>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Upload bills to keep, rename them, and move them to a transaction when posted.
            </p>
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, idx) => (
            <Skeleton key={idx} className="h-44 w-full rounded-panel" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-panel border border-dashed border-border py-14 text-center text-muted-foreground">
          <ImageIcon className="mx-auto mb-2 size-7 opacity-50" />
          <p className="text-sm font-medium text-foreground">
            {search
              ? 'No matching receipts found'
              : scope === 'unlinked'
                ? 'No unlinked receipts waiting'
                : scope === 'linked'
                  ? 'No receipts linked to transactions yet'
                  : 'No receipts saved yet'}
          </p>
          <p className="mt-1 text-xs">
            {scope === 'unlinked' && counts.linked > 0
              ? `${counts.linked} receipt${counts.linked === 1 ? ' is' : 's are'} already moved onto transactions.`
              : 'Upload a bill or photo here to save it and create a transaction later.'}
          </p>
          {scope === 'unlinked' && counts.linked > 0 && !search && (
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setScope('linked')}>
              View linked receipts ({counts.linked})
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {filtered.map((item) => (
            <Card key={item.id} className="overflow-hidden">
              <CardContent className="space-y-2.5 p-3">
                <AttachmentThumbnail attachment={item} onClick={() => setPreview(item)} />
                <div className="space-y-1">
                  <InlineRenameControl attachment={item} />
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span className="font-mono">{formatBytes(item.sizeBytes)}</span>
                    <span>
                      {new Date(item.createdAt).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-border pt-2">
                  {item.transactionId != null ? (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs text-primary"
                        onClick={() => onOpenTransaction(item.transactionId!)}
                      >
                        <ExternalLink className="size-3" /> Entry #{item.transactionId}
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        className="size-7 text-muted-foreground"
                        title="Unlink from transaction"
                        aria-label={`Unlink ${item.filename}`}
                        disabled={updateAttachment.isPending}
                        onClick={() =>
                          void updateAttachment
                            .mutateAsync({ id: item.id, transactionId: null })
                            .then(
                              () => toast.success(`Moved ${item.filename} back to Unlinked`),
                              () => toast.error('Could not unlink receipt')
                            )
                        }
                      >
                        <Unlink className="size-3" />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1">
                      {onCreateTransaction && (
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => onCreateTransaction(item)}
                        >
                          <PlusCircle className="size-3" /> Create tx
                        </Button>
                      )}
                      <LinkToTransactionPopover attachment={item} />
                    </div>
                  )}
                  <div className="flex items-center">
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      className="size-7"
                      aria-label={`Download ${item.filename}`}
                      onClick={() => void downloadAttachment(item)}
                    >
                      <Download className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      className="size-7 text-destructive hover:text-destructive"
                      aria-label={`Delete ${item.filename}`}
                      disabled={deleteAttachment.isPending}
                      onClick={() =>
                        void deleteAttachment.mutateAsync(item.id).then(
                          () => toast.success('Receipt deleted'),
                          () => toast.error('Could not delete receipt')
                        )
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {hasNextPage && (
        <div className="flex justify-center pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchNextPage()}
            disabled={isFetchingNextPage}
          >
            {isFetchingNextPage ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
            {isFetchingNextPage ? 'Loading receipts…' : 'Load more receipts'}
          </Button>
        </div>
      )}

      <AttachmentLightbox
        attachment={preview}
        onClose={() => setPreview(null)}
        onUpdated={(updated) => setPreview(updated)}
        onCreateTransaction={onCreateTransaction}
      />
    </div>
  );
}
