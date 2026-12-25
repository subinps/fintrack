/**
 * Background-refetch affordance: lists keep showing cached rows
 * after a mutation, so say when fresher data is on its way instead of
 * leaving stale figures unexplained.
 */
export function RefreshingIndicator({ isFetching, isLoading }: { isFetching: boolean; isLoading?: boolean }) {
  if (!isFetching || isLoading) return null;
  return (
    <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
      <span className="ft-spark-bars scale-75" aria-hidden="true">
        <span className="ft-spark-bar" style={{ animationDelay: '0ms' }} />
        <span className="ft-spark-bar" style={{ animationDelay: '120ms' }} />
        <span className="ft-spark-bar" style={{ animationDelay: '240ms' }} />
      </span>
      Syncing…
    </span>
  );
}
