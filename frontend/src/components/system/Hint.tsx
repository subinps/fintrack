import { cn } from '@/lib/utils';

/**
 * Hover and keyboard-focus tooltip for icon-only controls. CSS only, so it
 * costs nothing, works before hydration and follows prefers-reduced-motion.
 */
export function Hint({
    label,
    side = 'top',
    className,
    children,
}: {
    label: string;
    side?: 'top' | 'bottom';
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <span className={cn('group/hint relative inline-flex', className)}>
            {children}
            <span
                role="tooltip"
                className={cn(
                    'pointer-events-none absolute left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-[11px] font-medium text-popover-foreground opacity-0 shadow-lg transition-opacity duration-150',
                    'group-hover/hint:opacity-100 group-focus-within/hint:opacity-100',
                    side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                )}
            >
                {label}
            </span>
        </span>
    );
}
