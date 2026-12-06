import { cn } from '@/lib/utils';
import { transactionSourceLabel, transactionSourceTone } from '@/lib/transaction-sources';

/**
 * Where a posting came from. Manual entries stay quiet; anything a machine
 * wrote gets a lit chip so nobody mistakes an automatic posting for their own.
 */
export function SourceBadge({ source, className }: { source?: string | null; className?: string }) {
    const tone = transactionSourceTone(source);
    return (
        <span
            title={`${transactionSourceLabel(source)} — ${source ? 'recorded by the server' : 'typed by you'}`}
            className={cn(
                'inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[9px] uppercase leading-4 tracking-[0.1em]',
                tone === 'manual' && 'border-border bg-transparent text-muted-foreground',
                tone === 'automatic' && 'border-primary/30 bg-primary-soft text-primary-strong',
                tone === 'external' && 'border-info/30 bg-info/10 text-info',
                className
            )}
        >
            {transactionSourceLabel(source)}
        </span>
    );
}
