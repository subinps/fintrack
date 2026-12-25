import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, ChevronRight, Trash2, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useClearNotifications, useGetNotifications, useMarkNotificationsRead } from '../hooks/useQueries';
import { toast } from 'sonner';
import { formatDistanceToNow } from 'date-fns';
import { cn } from '@/lib/utils';

export function sanitizeNotificationHref(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.split('').some((ch) => ch.charCodeAt(0) < 32)) return null;
  if (trimmed.startsWith('/')) {
    return trimmed.startsWith('//') ? null : trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return parsed.toString();
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function resolveNotificationTarget(
  type?: string | null,
  href?: string | null,
): { url: string; external: boolean } | null {
  const safe = sanitizeNotificationHref(href);
  if (safe) {
    if (!safe.startsWith('/')) {
      return { url: safe, external: true };
    }
    const [rawPath = '/', rawQuery = ''] = safe.split('#')[0].split('?');
    const path = rawPath.toLowerCase();
    const params = new URLSearchParams(rawQuery);
    const editTxMatch = rawPath.match(/^\/edit-transaction\/(\d+)/i);
    if (editTxMatch) {
      return { url: `/?tab=transactions&tx=${editTxMatch[1]}`, external: false };
    }
    if (path === '/splits' || path.startsWith('/splits/')) {
      return { url: '/?tab=shared', external: false };
    }
    if (path === '/settings' || path.startsWith('/settings/')) {
      return { url: '/?tab=profile', external: false };
    }
    if (path === '/connect-ai') {
      return { url: '/?tab=connect-ai', external: false };
    }
    if (path === '/ai-agent') {
      return { url: '/?tab=ai-agent', external: false };
    }
    if (path === '/recurring' || path.startsWith('/recurring/')) {
      return { url: '/?tab=recurring', external: false };
    }
    if (path === '/automation' || path.startsWith('/automation') || path === '/automations') {
      return { url: '/?tab=automations', external: false };
    }
    if (path === '/budgets' || path.startsWith('/budget')) {
      return { url: '/?tab=budgets', external: false };
    }
    if (path === '/transactions' || path === '/(tabs)/transactions') {
      const txId = params.get('draft') ?? params.get('tx');
      return {
        url: txId ? `/?tab=transactions&tx=${encodeURIComponent(txId)}` : '/?tab=transactions',
        external: false,
      };
    }
    if (path === '/' && params.get('tab') === 'transactions' && params.get('draft') && !params.get('tx')) {
      params.set('tx', params.get('draft')!);
      params.delete('draft');
      return { url: `/?${params.toString()}`, external: false };
    }
    return { url: safe, external: false };
  }

  const normalized = (type ?? '').trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.startsWith('split_')) return { url: '/?tab=shared', external: false };
  if (normalized === 'recurring_confirm') return { url: '/?tab=transactions', external: false };
  if (normalized === 'recurring_posted') return { url: '/?tab=transactions', external: false };
  if (normalized.startsWith('recurring')) return { url: '/?tab=recurring', external: false };
  if (normalized === 'budget') return { url: '/?tab=budgets', external: false };
  if (normalized.startsWith('automation') || normalized === 'job_failed') {
    return { url: '/?tab=automations', external: false };
  }
  if (normalized === 'security') return { url: '/?tab=connect-ai', external: false };
  if (normalized === 'parsed_alert' || normalized === 'notification_parsed' || normalized === 'share_draft') {
    return { url: '/?tab=transactions', external: false };
  }
  if (normalized.startsWith('share_')) return { url: '/?tab=ai-agent', external: false };
  if (normalized === 'transaction') return { url: '/?tab=transactions', external: false };
  if (normalized === 'account') return { url: '/?tab=accounts', external: false };
  if (normalized === 'networth') return { url: '/?tab=overview', external: false };
  if (normalized === 'price' || normalized === 'investment') return { url: '/?tab=investments', external: false };
  if (normalized === 'goal') return { url: '/?tab=goals', external: false };
  if (normalized === 'debt') return { url: '/?tab=debts', external: false };
  return null;
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useGetNotifications();
  const markRead = useMarkNotificationsRead();
  const clear = useClearNotifications();

  const unread = data?.unread ?? 0;
  const items = data?.items ?? [];

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next && unread > 0) markRead.mutate();
  };

  const clearAll = () =>
    clear.mutate(undefined, {
      onSuccess: ({ deleted }) => toast.success(deleted ? `Cleared ${deleted} notification${deleted === 1 ? '' : 's'}` : 'Nothing to clear'),
      onError: () => toast.error('Could not clear notifications.'),
    });

  const clearOne = (id: number) =>
    clear.mutate(id, { onError: () => toast.error('Could not remove that notification.') });

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
          className="relative h-10 w-10 rounded-full border border-border/80 bg-surface/90 text-muted-foreground hover:border-border-strong hover:text-foreground"
        >
          <Bell className="h-4 w-4" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 font-mono text-[9px] font-bold leading-none text-white shadow-sm">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] max-w-[calc(100vw-2rem)] rounded-[22px] p-0 shadow-lifted">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="eyebrow">Notifications</span>
          <div className="flex items-center gap-3">
            {unread > 0 && (
              <button
                type="button"
                onClick={() => markRead.mutate()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary-strong hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Mark all read
              </button>
            )}
            {items.length > 0 && (
              <button
                type="button"
                onClick={clearAll}
                disabled={clear.isPending}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear all
              </button>
            )}
          </div>
        </div>

        <div className="max-h-[22rem] overflow-y-auto">
          {isLoading && (
            <div className="space-y-3 p-4" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-3 w-2/3" />
                  <Skeleton className="h-2.5 w-full" />
                </div>
              ))}
            </div>
          )}

          {isError && (
            <div className="p-4 text-[13px] text-muted-foreground">
              Could not load notifications.{' '}
              <button type="button" onClick={() => refetch()} className="font-medium text-primary-strong hover:underline">
                Try again
              </button>
            </div>
          )}

          {!isLoading && !isError && items.length === 0 && (
            <div className="px-4 py-10 text-center">
              <Bell className="mx-auto h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
              <p className="mt-3 text-[13px] font-medium text-foreground">Nothing yet</p>
              <p className="mt-1 text-[12px] text-muted-foreground">Jobs, syncs and automation results land here.</p>
            </div>
          )}

          {items.map((item) => {
            const target = resolveNotificationTarget(item.type, item.href);
            const openItem = () => {
              if (!target) return;
              setOpen(false);
              if (target.external) {
                window.open(target.url, '_blank', 'noopener,noreferrer');
              } else {
                navigate(target.url);
              }
            };
            return (
              <div
                key={item.id}
                role={target ? 'button' : undefined}
                tabIndex={target ? 0 : undefined}
                onClick={target ? openItem : undefined}
                onKeyDown={
                  target
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openItem();
                        }
                      }
                    : undefined
                }
                className={cn(
                  'group border-b border-border/70 px-4 py-3 last:border-0 transition-colors',
                  !item.readAt && 'bg-primary-soft/40',
                  target && 'cursor-pointer hover:bg-surface-strong/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[13px] font-medium leading-snug text-foreground">{item.title}</p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                      {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        clearOne(item.id);
                      }}
                      aria-label={`Remove notification: ${item.title}`}
                      title="Remove"
                      className="rounded p-0.5 text-muted-foreground/60 transition-colors hover:bg-card hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{item.body}</p>
                {target ? (
                  <span className="mt-2 inline-flex items-center gap-0.5 text-[12px] font-medium text-primary-strong group-hover:underline">
                    Open
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
