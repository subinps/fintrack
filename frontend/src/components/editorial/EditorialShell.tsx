import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, Menu, Smartphone, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ThemeToggle } from '@/components/ThemeToggle';
import { IosInstallGuideDialog, usePwaInstall } from '@/components/system/InstallAppPrompt';
import { cn } from '@/lib/utils';
import { PLAY_STORE_URL, REPO_URL } from '@/lib/page-meta';
import { Wordmark as SharedWordmark } from '@/components/system/Wordmark';
import { useHashScroll } from '@/hooks/useHashScroll';

const NAV = [
  { label: 'Features', to: '/landing#modules' },
  { label: 'Guide & FAQ', to: '/guide' },
  { label: 'Mobile app', to: '/landing#mobile' },
  { label: 'Developers', to: '/api-docs' },
];

const REPO = REPO_URL;

export function Wordmark({ small = false, className }: { small?: boolean; className?: string }) {
  return (
    <Link
      to="/landing"
      className="group rounded-[8px] py-1 pr-1 focus-visible:outline-none"
      aria-label="fynd.money home"
    >
      <SharedWordmark serif compact={small} className={className} />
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
  useHashScroll();
  const [open, setOpen] = useState(false);
  const pwaInstall = usePwaInstall();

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
    <div className="editorial min-h-[100dvh] bg-background text-foreground pb-[env(safe-area-inset-bottom)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[8px] focus:bg-primary-solid focus:px-4 focus:py-2 focus:text-sm focus:text-white"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper)/0.92)] pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className={cn('flex min-h-[4rem] items-center justify-between gap-1.5 py-2.5 sm:min-h-[4.5rem] sm:gap-4 sm:py-3.5', wide ? 'ed-shell' : 'ed-shell-narrow')}>
          <div className="min-w-0 shrink overflow-hidden">
            <Wordmark className="gap-2 sm:gap-2.5" />
          </div>

          <nav className={cn('hidden shrink-0 items-center gap-1 lg:flex', open && 'lg:hidden')} aria-label="Primary">
            {NAV.map((item) => {
              const active = pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative whitespace-nowrap rounded-[8px] px-3 py-2 text-[13.5px] transition-colors',
                    active ? 'font-medium text-foreground' : 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground'
                  )}
                >
                  {item.label}
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[hsl(var(--ed-accent))]"
                    />
                  ) : null}
                </Link>
              );
            })}
            <a
              href={REPO}
              target="_blank"
              rel="noreferrer"
              className="ml-1 inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[8px] px-3 py-2 text-[13.5px] text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
            >
              GitHub <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <ThemeToggle compact />
            <Link
              to={user ? '/' : '/login'}
              className="inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-[8px] bg-primary-solid px-2.5 text-[12.5px] font-medium text-white shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] transition-colors hover:bg-primary-solid/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))] focus-visible:ring-offset-2 focus-visible:ring-offset-[hsl(var(--ed-paper))] sm:px-4 sm:text-[13px]"
            >
              {user ? (
                <>
                  <span className="sm:hidden">Open app</span>
                  <span className="hidden sm:inline">Open dashboard</span>
                </>
              ) : (
                'Sign in'
              )}
            </Link>
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-controls="editorial-menu"
              aria-label={open ? 'Close menu' : 'Open menu'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] text-foreground transition-colors hover:bg-foreground/[0.07] sm:h-10 sm:w-10 lg:hidden"
            >
              {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {open ? (
          <div
            id="editorial-menu"
            className="border-t border-b border-[hsl(var(--ed-rule))] bg-[hsl(var(--popover))]"
          >
            <div className="flex flex-col px-5 py-2 md:mx-auto md:max-w-[1240px] md:flex-row md:items-center md:justify-end md:gap-1 md:px-8 md:py-2">
              {NAV.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="border-b border-[hsl(var(--ed-rule)/0.6)] py-3.5 text-[15px] text-foreground last:border-0 md:rounded-[8px] md:border-0 md:px-3 md:py-2 md:text-[13.5px] md:text-muted-foreground md:transition-colors md:hover:bg-foreground/[0.04] md:hover:text-foreground"
                >
                  {item.label}
                </Link>
              ))}
              <a
                href={REPO}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 py-3.5 text-[15px] text-muted-foreground md:rounded-[8px] md:px-3 md:py-2 md:text-[13.5px] md:transition-colors md:hover:bg-foreground/[0.04] md:hover:text-foreground"
              >
                GitHub <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                href="mailto:admin@fynd.money"
                className="flex items-center gap-1 py-3.5 text-[15px] text-muted-foreground md:rounded-[8px] md:px-3 md:py-2 md:text-[13.5px] md:transition-colors md:hover:bg-foreground/[0.04] md:hover:text-foreground"
              >
                Contact support
              </a>
              {!pwaInstall.standalone ? (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    void pwaInstall.triggerInstall();
                  }}
                  className="mt-1 flex h-11 items-center justify-center gap-2 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] bg-foreground/[0.03] text-[14px] font-medium text-foreground md:hidden"
                >
                  <Smartphone className="h-4 w-4 text-[hsl(var(--ed-accent))]" />
                  Install fynd.money app
                </button>
              ) : null}
              <Link
                to={user ? '/' : '/login'}
                className="mt-3 mb-2 flex h-11 items-center justify-center rounded-[8px] bg-primary-solid text-[14px] font-medium text-white md:hidden"
              >
                {user ? 'Open dashboard' : 'Sign in'}
              </Link>
            </div>
          </div>
        ) : null}
      </header>
      <IosInstallGuideDialog open={pwaInstall.guideOpen} onOpenChange={pwaInstall.setGuideOpen} platform={pwaInstall.platform} />

      <main id="main">{children}</main>

      <footer className="mt-20 border-t border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))]">
        <div className={cn('py-12', wide ? 'ed-shell' : 'ed-shell-narrow')}>
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
            <div>
              <Wordmark small />
              <p className="ed-prose mt-3 max-w-[34ch] text-[13.5px]">
                Personal finance without ads or clutter. Track banks, cards, budgets, investments, and shared bills on web and mobile.
              </p>
              <p className="ed-label mt-4 text-[10.5px]">Free to use · Private &amp; ad-free · Web &amp; Android</p>
            </div>

            <FooterColumn
              title="Product"
              links={[
                { label: 'User guide & FAQ', to: '/guide' },
                { label: 'Connect AI (MCP)', to: '/guide#mcp' },
                { label: 'Overview', to: '/landing#overview' },
                { label: 'Budgets & goals', to: '/landing#budgets' },
                { label: 'Investments', to: '/landing#investments' },
                { label: 'Shared splits', to: '/landing#shared' },
                { label: 'Reports & tax', to: '/landing#reports' },
                { label: 'Download Android app', to: '/landing#mobile' },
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
                  { label: 'Create an account', to: '/login?mode=register' },
                  { label: 'Privacy', to: '/privacy' },
                  { label: 'Terms', to: '/terms' },
                  { label: 'Delete account', to: '/delete-account' },
                ].map((link) => (
                  <li key={link.label}>
                    <Link to={link.to} className="ed-link text-muted-foreground no-underline hover:text-foreground hover:underline">
                      {link.label}
                    </Link>
                  </li>
                ))}
                <li>
                  <a
                    href="mailto:admin@fynd.money"
                    className="inline-flex min-h-6 items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Contact support
                  </a>
                </li>
                <li>
                  <a
                    href={PLAY_STORE_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-6 items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Google Play <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </a>
                </li>
                <li>
                  <a
                    href={REPO}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-6 items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Source <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col gap-2 border-t border-[hsl(var(--ed-rule))] pt-5 text-[12px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <span>© {new Date().getFullYear()} fynd.money · finds where your money went</span>
            <span className="ed-num text-[11px]">v1.0 · fynd.money</span>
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
