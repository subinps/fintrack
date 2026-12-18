import { FyndMark } from '@/components/system/FyndLogo';
import { cn } from '@/lib/utils';

/**
 * One brand lockup for every shell (L25): orb mark + name + tagline.
 * Variants only change sizing/serif treatment, never the mark itself.
 */
export function Wordmark({
  tagline = 'Finds where your money went',
  compact = false,
  serif = false,
  className,
}: {
  tagline?: string | null;
  compact?: boolean;
  serif?: boolean;
  className?: string;
}) {
  return (
    <span className={cn('flex shrink-0 items-center gap-2.5', className)}>
      <span className="ft-orb relative flex h-9 w-9 shrink-0 items-center justify-center text-white">
        <FyndMark className="h-[20px] w-[20px]" />
        <span className="ft-live-dot absolute -right-0.5 -top-0.5 h-2 w-2 ring-2 ring-card" aria-hidden="true" />
      </span>
      {!compact && (
        <span className="flex flex-col gap-0.5 whitespace-nowrap">
          <span
            className={cn(
              'block text-[15px] font-bold leading-[1.2] tracking-[-0.025em] text-foreground',
              serif && 'ed-serif font-semibold tracking-[-0.02em]',
            )}
          >
            fynd.money
          </span>
          {tagline ? (
            <span className="hidden font-mono text-[11px] uppercase leading-[1.3] tracking-[0.18em] text-muted-foreground sm:block">
              {tagline}
            </span>
          ) : null}
        </span>
      )}
    </span>
  );
}
