import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Activity, ArrowLeft, Database, Gauge, ScrollText, Server, Settings2, Users2 } from 'lucide-react';
import { FyndFullLogo } from '@/components/system/FyndLogo';
import { RadialThemeToggle } from '@/components/system/SurfacePrimitives';
import { cn } from '@/lib/utils';
import type { AdminIdentity } from '@/lib/adminApi';

const NAV_GROUPS = [
    {
        label: 'Overview',
        items: [
            { to: '/admin', end: true, label: 'Dashboard', icon: Gauge },
            { to: '/admin/traffic', label: 'Traffic', icon: Activity },
            { to: '/admin/storage', label: 'Database & R2', icon: Database },
            { to: '/admin/server', label: 'Server & Queues', icon: Server },
        ],
    },
    {
        label: 'Operations',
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
 * Operator console shell aligned with fynd.money Obsidian Dark / Paper Light Copper system.
 */
export function AdminShell({ identity }: { identity: AdminIdentity }) {
    const navigate = useNavigate();

    return (
        <div className="admin-workspace min-h-screen bg-background text-foreground">
            <a
                href="#admin-main"
                className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-primary focus:px-3.5 focus:py-2 focus:text-primary-foreground"
            >
                Skip to content
            </a>

            <div className="lg:flex">
                <aside className="flex flex-col border-b border-border/80 bg-surface lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:flex-shrink-0 lg:border-b-0 lg:border-r">
                    <div className="flex flex-col gap-3.5 px-4 py-3.5 lg:gap-4 lg:px-5 lg:py-5">
                        <div className="flex w-full items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                                <FyndFullLogo className="h-5 w-auto" />
                                <span className="eyebrow rounded-full border border-primary/35 bg-primary-soft px-2 py-0.5 text-primary">
                                    admin
                                </span>
                            </div>
                            <RadialThemeToggle compact />
                        </div>
                        <p className="hidden text-xs leading-relaxed text-muted-foreground lg:block">
                            Operator workspace. Every privileged action writes to the append-only audit trail.
                        </p>
                        <button
                            type="button"
                            onClick={() => navigate('/')}
                            className="inline-flex min-h-10 w-fit items-center gap-1.5 rounded-xl border border-border/70 bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                            Back to app
                        </button>
                    </div>

                    <nav aria-label="Admin sections" className="lg:px-3">
                        <div className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:gap-5 lg:overflow-visible lg:px-0 lg:pb-0">
                            {NAV_GROUPS.map((group) => (
                                <div key={group.label} className="flex gap-1 lg:block">
                                    <p className="eyebrow hidden px-3 pb-1.5 text-muted-foreground/75 lg:block">{group.label}</p>
                                    <div className="flex gap-1 lg:flex-col lg:gap-1">
                                        {group.items.map((item) => (
                                            <NavLink
                                                key={item.to}
                                                to={item.to}
                                                end={item.end}
                                                className={({ isActive }) =>
                                                    cn(
                                                        'inline-flex min-h-10 shrink-0 items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-colors',
                                                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                                        isActive
                                                            ? 'border border-primary/25 bg-primary-soft text-primary'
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

                    <div className="hidden border-t border-border/60 px-5 py-4 lg:mt-auto lg:block">
                        <p className="eyebrow text-muted-foreground/75">Signed in</p>
                        <p className="mt-1 truncate text-xs font-medium text-foreground" title={identity.admin.email}>
                            {identity.admin.email}
                        </p>
                        <p className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
                            <span className="status-dot text-success" aria-hidden />
                            Audit logging active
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
