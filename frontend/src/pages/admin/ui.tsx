import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Inbox } from 'lucide-react';
import { cn } from '@/lib/utils';

export const formatNumber = (value: number | null | undefined): string =>
    typeof value === 'number' ? new Intl.NumberFormat('en-US').format(value) : '-';

export const formatBytes = (bytes: number | null | undefined): string => {
    if (typeof bytes !== 'number' || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / 1024 ** exponent;
    return `${value >= 10 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
};

export const formatDuration = (ms: number | null | undefined): string => {
    if (ms === null || ms === undefined) return '-';
    if (ms < 1000) return `${Math.round(ms)} ms`;
    const seconds = Math.floor(ms / 1000);
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ${minutes % 60}m`;
    return `${Math.floor(hours / 24)}d ${hours % 24}h`;
};

export const formatDateTime = (iso: string | null | undefined): string => {
    if (!iso) return '-';
    const date = new Date(iso);
    return Number.isNaN(date.getTime())
        ? '-'
        : date.toLocaleString(undefined, { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
};

export const formatRelative = (iso: string | null | undefined): string => {
    if (!iso) return 'never';
    const diff = Date.now() - new Date(iso).getTime();
    if (Number.isNaN(diff)) return 'never';
    const minutes = Math.round(diff / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.round(hours / 24);
    if (days < 30) return `${days}d ago`;
    return formatDateTime(iso);
};

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description?: string; actions?: ReactNode }) {
    return (
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1.5">
                <p className="eyebrow text-muted-foreground">{eyebrow}</p>
                <h1 className="text-[22px] font-semibold leading-[1.15] tracking-[-0.025em] text-foreground sm:text-[26px]">{title}</h1>
                {description ? <p className="max-w-[62ch] text-[13px] leading-[1.55] text-muted-foreground">{description}</p> : null}
            </div>
            {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </header>
    );
}

/**
 * One figure in the overview band. The band is the panel's focal point, so a
 * cell carries a label, one number and the single most useful comparison;
 * nothing else competes for the eye.
 */
export function BandCell({
    label,
    icon,
    value,
    unit,
    hint,
    tone = 'default',
    to,
}: {
    label: string;
    icon?: ReactNode;
    value: ReactNode;
    unit?: string;
    hint?: ReactNode;
    tone?: 'default' | 'warn' | 'good';
    to?: string;
}) {
    const body = (
        <>
            <span className="aw-cell-label">
                {icon}
                {label}
            </span>
            <span
                className={cn(
                    'aw-cell-value',
                    tone === 'warn' ? 'text-destructive' : tone === 'good' ? 'text-success' : 'text-foreground'
                )}
            >
                {value}
                {unit ? (
                    <>
                        {' '}
                        <span className="aw-cell-unit">{unit}</span>
                    </>
                ) : null}
            </span>
            {hint ? <span className="aw-cell-hint">{hint}</span> : null}
        </>
    );

    if (to) {
        return (
            <Link to={to} className="aw-cell">
                {body}
            </Link>
        );
    }
    return <div className="aw-cell">{body}</div>;
}

export function StatTile({
    label,
    value,
    hint,
    tone = 'default',
}: {
    label: string;
    value: ReactNode;
    hint?: ReactNode;
    tone?: 'default' | 'warn' | 'good';
}) {
    return (
        <div className="panel p-4">
            <p className="eyebrow text-muted-foreground">{label}</p>
            <p
                className={cn(
                    'stat-value mt-1.5 text-[22px] leading-none',
                    tone === 'warn' ? 'text-destructive' : tone === 'good' ? 'text-success' : 'text-foreground'
                )}
            >
                {value}
            </p>
            {hint ? <p className="mt-1.5 text-xs leading-snug text-muted-foreground">{hint}</p> : null}
        </div>
    );
}

export function StatusPill({ status }: { status: 'ACTIVE' | 'SUSPENDED' | string }) {
    const suspended = status === 'SUSPENDED';
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                suspended
                    ? 'border-destructive/30 bg-destructive/10 text-destructive'
                    : 'border-success/30 bg-success/10 text-success'
            )}
        >
            <span className="status-dot" aria-hidden />
            {suspended ? 'Suspended' : 'Active'}
        </span>
    );
}

export function RoleBadge({ role }: { role: 'USER' | 'ADMIN' }) {
    return (
        <span
            className={cn(
                'inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider',
                role === 'ADMIN' ? 'border-primary/40 bg-primary/10 text-primary-strong' : 'border-border bg-muted/40 text-muted-foreground'
            )}
        >
            {role}
        </span>
    );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
    return (
        <div className="panel flex flex-col items-center gap-3 px-6 py-14 text-center">
            <Inbox className="h-6 w-6 text-muted-foreground" aria-hidden />
            <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">{title}</p>
                <p className="max-w-sm text-sm text-muted-foreground">{body}</p>
            </div>
            {action}
        </div>
    );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
    return (
        <div className="panel flex flex-col items-start gap-3 border-destructive/30 p-5" role="alert">
            <div className="flex items-center gap-2 text-sm font-medium text-destructive">
                <AlertTriangle className="h-4 w-4" aria-hidden />
                Something went wrong
            </div>
            <p className="text-sm text-muted-foreground">{message}</p>
            {onRetry ? (
                <button
                    type="button"
                    onClick={onRetry}
                    className="min-h-11 rounded-md border border-border px-3 text-sm text-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                    Try again
                </button>
            ) : null}
        </div>
    );
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
    return (
        <div className="space-y-2" aria-busy="true" aria-live="polite">
            {Array.from({ length: rows }).map((_, index) => (
                <div key={index} className="panel h-14 animate-pulse bg-muted/30" />
            ))}
        </div>
    );
}
