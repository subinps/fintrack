import { Loader2 } from 'lucide-react';

/**
 * Background-refetch affordance (L28): lists keep showing cached rows
 * after a mutation, so say when fresher data is on its way instead of
 * leaving stale figures unexplained.
 */
export function RefreshingIndicator({ isFetching, isLoading }: { isFetching: boolean; isLoading?: boolean }) {
  if (!isFetching || isLoading) return null;
  return (
    <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
      <Loader2 className="size-3 animate-spin" aria-hidden />
      Updating…
    </span>
  );
}
