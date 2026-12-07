import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cloud,
  Download,
  ExternalLink,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Paperclip,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { formatBytes } from '@/lib/image-compress';
import { cn } from '@/lib/utils';
import {
  useAllAttachments,
  useAttachmentUsage,
  useDeleteAttachment,
  useTransactionAttachments,
  useUploadAttachment,
  type TransactionAttachment,
} from '@/hooks/useQueries';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

const ACCEPT_ATTR = 'image/png,image/jpeg,image/webp,image/heic,application/pdf';
const MAX_CLIENT_FILES_PER_TX = 10;

export function isPreviewableImage(mimeType: string): boolean {
  return mimeType === 'image/png' || mimeType === 'image/jpeg' || mimeType === 'image/webp';
}

function useAuthenticatedBlobUrl(attachmentId: string | null, enabled = true) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!attachmentId || !enabled) {
      setBlobUrl(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(false);

    api
      .get(`/attachments/${attachmentId}/file`, { responseType: 'blob' })
      .then((res) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(res.data as Blob);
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
  }, [attachmentId, enabled]);

  return { blobUrl, loading, error };
}

async function downloadAttachment(attachment: TransactionAttachment) {
  try {
    const res = await api.get(`/attachments/${attachment.id}/file`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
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
  const { blobUrl, loading, error } = useAuthenticatedBlobUrl(attachment.id, canPreviewImage);

  return (
    <button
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
            {attachment.mimeType === 'application/pdf' ? 'PDF' : 'FILE'}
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
}: {
  attachment: TransactionAttachment | null;
  onClose: () => void;
}) {
  const isImage = attachment ? isPreviewableImage(attachment.mimeType) : false;
  const isPdf = attachment?.mimeType === 'application/pdf';
  const { blobUrl, loading, error } = useAuthenticatedBlobUrl(
    attachment?.id ?? null,
    Boolean(attachment && (isImage || isPdf))
  );

  return (
    <Dialog open={attachment != null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-5 py-3.5 pr-12">
          <DialogTitle className="truncate text-sm font-medium">{attachment?.filename ?? 'Receipt'}</DialogTitle>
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
          ) : error || !blobUrl ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center text-xs text-muted-foreground">
              <FileText className="size-8 text-muted-foreground/60" />
              <p>Preview unavailable for this file type. Download it to view locally.</p>
            </div>
          ) : isPdf ? (
            <iframe src={blobUrl} title={attachment?.filename ?? 'PDF preview'} className="h-[65vh] w-full rounded-control border border-border bg-white" />
          ) : (
            <img
              src={blobUrl}
              alt={attachment?.filename ?? 'Receipt preview'}
              className="max-h-[66vh] max-w-full rounded-control object-contain shadow-sm"
            />
          )}
        </div>

        {attachment && (
          <div className="flex items-center justify-between border-t border-border px-5 py-3">
            <span className="font-mono text-[11px] text-muted-foreground">{attachment.mimeType}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void downloadAttachment(attachment)}>
              <Download className="size-3.5" />
              Download
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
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
  const { data: attachments = [], isLoading } = useTransactionAttachments(transactionId);
  const uploadAttachment = useUploadAttachment();
  const deleteAttachment = useDeleteAttachment();
  const [preview, setPreview] = useState<TransactionAttachment | null>(null);
  const [dragging, setDragging] = useState(false);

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
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Paperclip className="size-3.5 text-muted-foreground" aria-hidden />
          <h3 id={`tx-attachments-${transactionId}`} className="eyebrow text-muted-foreground">
            Receipts & Attachments ({attachments.length}/10)
          </h3>
        </div>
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
          <span className="text-[11px] text-muted-foreground">Images are compressed automatically before saving</span>
        </button>
      ) : (
        <div className={cn('grid gap-2.5', compact ? 'grid-cols-3' : 'grid-cols-2')}>
          {attachments.map((item) => (
            <div key={item.id} className="rounded-control border border-border bg-card p-1.5">
              <AttachmentThumbnail attachment={item} onClick={() => setPreview(item)} />
              <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-medium text-foreground" title={item.filename}>
                    {item.filename}
                  </p>
                  <p className="font-mono text-[10px] text-muted-foreground">{formatBytes(item.sizeBytes)}</p>
                </div>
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
          ))}
        </div>
      )}

      <AttachmentLightbox attachment={preview} onClose={() => setPreview(null)} />
    </section>
  );
}

/**
 * File queue used while creating a brand-new transaction before an ID exists.
 */
export function PendingAttachmentsPicker({
  files,
  onChange,
}: {
  files: File[];
  onChange: (next: File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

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

  const addFiles = (incoming: FileList | null) => {
    if (!incoming || incoming.length === 0) return;
    const next = [...files, ...Array.from(incoming)].slice(0, MAX_CLIENT_FILES_PER_TX);
    onChange(next);
  };

  return (
    <div className="space-y-1.5 border-t border-border pt-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Paperclip className="size-3.5 text-muted-foreground" /> Receipts (optional)
        </span>
        <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => inputRef.current?.click()}>
          <Upload className="size-3" /> Add file
        </Button>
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

      {files.length > 0 && (
        <div className="flex flex-wrap gap-2">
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

/**
 * Full Receipts vault view inside TransactionsTab showing storage usage, provider, and all receipts.
 */
export function ReceiptsVaultView({ onOpenTransaction }: { onOpenTransaction: (txId: number) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { data: attachments = [], isLoading } = useAllAttachments(true);
  const { data: usage } = useAttachmentUsage(true);
  const uploadAttachment = useUploadAttachment();
  const deleteAttachment = useDeleteAttachment();
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<TransactionAttachment | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return attachments;
    return attachments.filter(
      (item) =>
        item.filename.toLowerCase().includes(q) ||
        (item.transactionId != null && `#${item.transactionId}`.includes(q))
    );
  }, [attachments, search]);

  const usedPercent = usage && usage.maxBytes > 0 ? Math.min(100, Math.round((usage.usedBytes / usage.maxBytes) * 100)) : 0;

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
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-foreground">Receipt Storage</span>
              {usage && (
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground">
                  {usage.provider === 'r2' ? <Cloud className="size-3 text-primary" /> : <HardDrive className="size-3" />}
                  {usage.provider === 'r2' ? 'Cloudflare R2' : 'Local storage'}
                </span>
              )}
              <span className="font-mono text-xs text-muted-foreground">
                {usage ? `${formatBytes(usage.usedBytes)} / ${formatBytes(usage.maxBytes)} (${usage.count} files)` : 'Loading…'}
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
              disabled={uploadAttachment.isPending}
              onClick={() => inputRef.current?.click()}
            >
              {uploadAttachment.isPending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              Upload receipt
            </Button>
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
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, idx) => (
            <Skeleton key={idx} className="h-44 w-full rounded-panel" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-panel border border-dashed border-border py-16 text-center text-muted-foreground">
          <ImageIcon className="mx-auto mb-2 size-7 opacity-50" />
          <p className="text-sm font-medium text-foreground">
            {search ? 'No matching receipts found' : 'No receipts saved yet'}
          </p>
          <p className="mt-1 text-xs">
            Attach bills or photos directly from any transaction or upload here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {filtered.map((item) => (
            <Card key={item.id} className="overflow-hidden">
              <CardContent className="space-y-2.5 p-3">
                <AttachmentThumbnail attachment={item} onClick={() => setPreview(item)} />
                <div className="space-y-1">
                  <p className="truncate text-xs font-medium text-foreground" title={item.filename}>
                    {item.filename}
                  </p>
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
                <div className="flex items-center justify-between gap-1 border-t border-border pt-2">
                  {item.transactionId != null ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-primary"
                      onClick={() => onOpenTransaction(item.transactionId!)}
                    >
                      <ExternalLink className="size-3" /> Entry #{item.transactionId}
                    </Button>
                  ) : (
                    <span className="px-1 text-[11px] text-muted-foreground">Unlinked</span>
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

      <AttachmentLightbox attachment={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
