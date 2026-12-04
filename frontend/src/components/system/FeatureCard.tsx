import type { LucideIcon } from 'lucide-react';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export type FeatureTone = 'blue' | 'violet' | 'outline';

type FeatureCardProps = {
  tone: FeatureTone;
  icon: LucideIcon;
  label: string;
  title: string;
  body: string;
  action: { label: string; onClick: () => void };
  watermark?: LucideIcon;
  className?: string;
};

/**
 * The feature surface from the reference: a 24px card on true black, either a diagonal
 * blue or violet gradient, or an outlined black card. One badge pill, one white pill action.
 */
export function FeatureCard({
  tone,
  icon: Icon,
  label,
  title,
  body,
  action,
  watermark: Watermark,
  className,
}: FeatureCardProps) {
  const gradient = tone !== 'outline';

  return (
    <article
      className={cn(
        'feature-card flex min-h-[260px] flex-col p-6 sm:p-7',
        tone === 'blue' && 'surface-gradient-blue',
        tone === 'violet' && 'surface-gradient-violet',
        tone === 'outline' && 'border border-border bg-card',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <span className={cn('badge-pill', gradient ? 'badge-pill-on-gradient' : 'badge-pill-on-card')}>
          <Icon className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden="true" />
          {label}
        </span>
        {Watermark && (
          <Watermark
            className={cn(
              'h-8 w-8 shrink-0',
              gradient ? 'text-white/25' : 'text-muted-foreground/30',
            )}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        )}
      </div>

      <h3 className="mt-6 max-w-[16ch] text-[22px] font-bold leading-[1.15] tracking-[-0.02em] text-white">
        {title}
      </h3>
      <p
        className={cn(
          'mt-3 max-w-[34ch] text-[13.5px] leading-relaxed',
          gradient ? 'text-white/85' : 'text-muted-foreground',
        )}
      >
        {body}
      </p>

      <div className="mt-auto pt-6">
        <button
          type="button"
          onClick={action.onClick}
          className={cn(
            'btn-white-pill min-h-[44px]',
            tone === 'violet' ? 'text-[hsl(var(--feature-violet-ink))]' : 'text-primary-solid',
          )}
        >
          {action.label}
          <ArrowRight className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}
