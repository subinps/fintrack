import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';

const NAV = [
  { label: 'Product', to: '/landing' },
  { label: 'API reference', to: '/api-docs' },
  { label: 'finScript', to: '/finscript' },
];

const REPO = 'https://github.com/subinps/fintrack';

function Mark() {
  return (
    <span className="flex h-7 w-7 items-center justify-center rounded-[3px] border border-[hsl(var(--ed-ink)/0.85)] bg-[hsl(var(--ed-ink))] text-[hsl(var(--ed-paper))]">
      <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
        <g stroke="currentColor" strokeWidth="1.1" strokeLinecap="round">
          <path d="M3 3.2h10" />
          <path d="M3 8h10" opacity="0.55" />
          <path d="M3 12.8h10" opacity="0.55" />
        </g>
        <circle cx="12.4" cy="3.2" r="1.3" fill="hsl(var(--ed-accent))" stroke="none" />
      </svg>
    </span>
  );
}

export function Wordmark({ small = false }: { small?: boolean }) {
  return (
    <Link
      to="/landing"
      className="group flex items-center gap-2.5 rounded-[3px] py-1 pr-1 focus-visible:outline-none"
      aria-label="FinTrack home"
    >
      <Mark />
      <span
        className={cn(
          'ed-serif font-medium tracking-[-0.02em] text-foreground transition-colors group-hover:text-[hsl(var(--ed-accent))]',
          small ? 'text-[17px]' : 'text-[19px]'
        )}
      >
        FinTrack
      </span>
    </Link>
  );
}

export function EditorialShell({
  children,
  wide = false,
}: {
  children: React.ReactNode;
  wide?: boolean;
}) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="editorial min-h-screen bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[3px] focus:bg-foreground focus:px-4 focus:py-2 focus:text-sm focus:text-background"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 relative border-b border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper)/0.92)] backdrop-blur-[6px]">
        <div className={cn('flex h-16 items-center justify-between gap-4', wide ? 'ed-shell' : 'ed-shell-narrow')}>
          <Wordmark />

          <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
            {NAV.map((item) => {
              const active = pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'rounded-[3px] px-3 py-2 text-[13.5px] transition-colors',
                    active
                      ? 'text-foreground underline decoration-[hsl(var(--ed-accent))] decoration-1 underline-offset-[6px]'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
            <a
              href={REPO}
              target="_blank"
              rel="noreferrer"
              className="ml-1 inline-flex items-center gap-1 rounded-[3px] px-3 py-2 text-[13.5px] text-muted-foreground transition-colors hover:text-foreground"
            >
              GitHub <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              to={user ? '/' : '/login'}
              className="hidden h-9 items-center rounded-[3px] bg-[hsl(var(--ed-ink))] px-4 text-[13px] font-medium text-[hsl(var(--ed-paper))] transition-colors hover:bg-[hsl(var(--ed-accent-strong))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))] focus-visible:ring-offset-2 focus-visible:ring-offset-[hsl(var(--ed-paper))] sm:inline-flex"
            >
              {user ? 'Open dashboard' : 'Sign in'}
            </Link>
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-controls="editorial-menu"
              aria-label={open ? 'Close menu' : 'Open menu'}
              className="flex h-11 w-11 items-center justify-center rounded-[3px] border border-[hsl(var(--ed-rule-strong))] text-foreground transition-colors hover:bg-[hsl(var(--ed-ink)/0.05)]"
            >
              {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {open ? (
          <div
            id="editorial-menu"
            className="border-t border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper))] md:absolute md:right-4 md:top-16 md:w-72 md:rounded-[4px] md:border md:shadow-[0_18px_44px_-28px_rgba(27,26,23,0.55)]"
          >
            <div className="flex flex-col px-5 py-2 md:px-3">
              {NAV.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="border-b border-[hsl(var(--ed-rule)/0.6)] py-3.5 text-[15px] text-foreground last:border-0"
                >
                  {item.label}
                </Link>
              ))}
              <a href={REPO} target="_blank" rel="noreferrer" className="flex items-center gap-1 py-3.5 text-[15px] text-muted-foreground">
                GitHub <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <Link
                to={user ? '/' : '/login'}
                className="mt-3 mb-2 flex h-11 items-center justify-center rounded-[3px] bg-[hsl(var(--ed-ink))] text-[14px] font-medium text-[hsl(var(--ed-paper))]"
              >
                {user ? 'Open dashboard' : 'Sign in'}
              </Link>
            </div>
          </div>
        ) : null}
      </header>

      <main id="main">{children}</main>

      <footer className="mt-20 border-t border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper))]">
        <div className={cn('py-12', wide ? 'ed-shell' : 'ed-shell-narrow')}>
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
            <div>
              <Wordmark small />
              <p className="ed-prose mt-3 max-w-[34ch] text-[13.5px]">
                Double-entry personal finance. One ledger behind the dashboard, the phone app, the API and the MCP server.
              </p>
              <p className="ed-label mt-4 text-[10.5px]">Self-hosted · Postgres · MIT licence</p>
            </div>

            <FooterColumn
              title="Product"
              links={[
                { label: 'Overview', to: '/landing#ledger' },
                { label: 'Budgets & goals', to: '/landing#budgets' },
                { label: 'Investments', to: '/landing#investments' },
                { label: 'Shared splits', to: '/landing#shared' },
                { label: 'Reports & tax', to: '/landing#reports' },
              ]}
            />
            <FooterColumn
              title="Developers"
              links={[
                { label: 'API reference', to: '/api-docs' },
                { label: 'Authentication', to: '/api-docs#authentication' },
                { label: 'MCP server', to: '/api-docs#mcp' },
                { label: 'finScript manual', to: '/finscript' },
                { label: 'Sandbox', to: '/finscript#sandbox' },
              ]}
            />
            <div>
              <h2 className="ed-label text-[10.5px]">Account</h2>
              <ul className="mt-3 space-y-2 text-[13.5px]">
                {[
                  { label: 'Sign in', to: '/login' },
                  { label: 'Create an account', to: '/login' },
                  { label: 'Privacy', to: '/privacy' },
                  { label: 'Terms', to: '/terms' },
                ].map((link) => (
                  <li key={link.label}>
                    <Link to={link.to} className="ed-link text-muted-foreground no-underline hover:text-foreground hover:underline">
                      {link.label}
                    </Link>
                  </li>
                ))}
                <li>
                  <a
                    href={REPO}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Source <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col gap-2 border-t border-[hsl(var(--ed-rule))] pt-5 text-[12px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <span>© {new Date().getFullYear()} FinTrack · every rupee has a ledger line</span>
            <span className="ed-num text-[11px]">v1.0 · API v1 · 68 MCP tools</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

function FooterColumn({ title, links }: { title: string; links: { label: string; to: string }[] }) {
  return (
    <div>
      <h2 className="ed-label text-[10.5px]">{title}</h2>
      <ul className="mt-3 space-y-2 text-[13.5px]">
        {links.map((link) => (
          <li key={link.label}>
            <Link
              to={link.to}
              className="text-muted-foreground no-underline transition-colors hover:text-foreground hover:underline hover:decoration-[hsl(var(--ed-accent))] hover:underline-offset-2"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
