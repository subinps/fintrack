import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Activity, ArrowLeft, Gauge, ScrollText, Server, Settings2, Users2 } from 'lucide-react';
import { FyndFullLogo } from '@/components/system/FyndLogo';
import { cn } from '@/lib/utils';
import type { AdminIdentity } from '@/lib/adminApi';

const NAV_GROUPS = [
    {
        label: 'Overview',
        items: [
            { to: '/admin', end: true, label: 'Dashboard', icon: Gauge },
            { to: '/admin/traffic', label: 'Traffic', icon: Activity },
            { to: '/admin/server', label: 'Server', icon: Server },
        ],
    },
    {
        label: 'People',
        items: [
            { to: '/admin/users', label: 'Users', icon: Users2 },
            { to: '/admin/audit-log', label: 'Audit log', icon: ScrollText },
        ],
    },
    {
        label: 'Controls',
        items: [{ to: '/admin/settings', label: 'Settings', icon: Settings2 }],
    },
];

/**
 * Operator console shell. A persistent rail on desktop, a scrollable top bar on
 * phones, and a live status line in the footer so the operator always knows
 * which account and environment they are acting on.
 */
export function AdminShell({ identity }: { identity: AdminIdentity }) {
    const navigate = useNavigate();

    return (
        <div className="admin-workspace min-h-screen bg-background text-foreground">
            <a
                href="#admin-main"
                className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
            >
                Skip to content
            </a>

            <div className="lg:flex">
                <aside className="border-b border-border bg-card lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:flex-shrink-0 lg:border-b-0 lg:border-r">
                    <div className="flex items-center justify-between gap-3 px-4 py-3.5 lg:flex-col lg:items-start lg:gap-5 lg:px-4 lg:py-5">
                        <div className="flex items-center gap-2.5">
                            <FyndFullLogo className="h-5 w-auto" />
                            <span className="eyebrow rounded-[3px] border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-primary">fynd admin</span>
                        </div>
                        <p className="hidden text-xs leading-relaxed text-muted-foreground lg:block">
                            Operate the deployment. Every action here is written to the audit log.
                        </p>
                        <button
                            type="button"
                            onClick={() => navigate('/')}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                            Back to app
                        </button>
                    </div>

                    <nav aria-label="Admin sections" className="lg:px-3">
                        <div className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:gap-5 lg:overflow-visible lg:px-0 lg:pb-0">
                            {NAV_GROUPS.map((group) => (
                                <div key={group.label} className="flex gap-1 lg:block">
                                    <p className="eyebrow hidden px-2 pb-1.5 text-muted-foreground/70 lg:block">{group.label}</p>
                                    <div className="flex gap-1 lg:flex-col lg:gap-0.5">
                                        {group.items.map((item) => (
                                            <NavLink
                                                key={item.to}
                                                to={item.to}
                                                end={item.end}
                                                className={({ isActive }) =>
                                                    cn(
                                                        'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md px-3 text-sm transition-colors',
                                                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                                                        isActive
                                                            ? 'bg-primary/10 text-primary lg:shadow-[inset_2px_0_0_0_hsl(var(--primary))]'
                                                            : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                                                    )
                                                }
                                            >
                                                <item.icon className="h-4 w-4" aria-hidden />
                                                {item.label}
                                            </NavLink>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </nav>

                    <div className="hidden px-5 py-5 lg:mt-auto lg:block">
                        <p className="eyebrow text-muted-foreground/70">Signed in</p>
                        <p className="mt-1 truncate text-xs text-foreground" title={identity.admin.email}>
                            {identity.admin.email}
                        </p>
                        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span className="status-dot text-success" aria-hidden />
                            Audit logging on
                        </p>
                    </div>
                </aside>

                <main id="admin-main" className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
                    <div className="mx-auto w-full max-w-6xl">
                        <Outlet />
                    </div>
                </main>
            </div>
        </div>
    );
}
