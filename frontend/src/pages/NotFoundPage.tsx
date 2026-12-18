import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Wordmark } from '@/components/system/Wordmark';

/** Catch-all 404 (H14): preserves the URL so a bad link stays diagnosable. */
export function NotFoundPage() {
  const { pathname } = useLocation();
  const { user } = useAuth();

  useEffect(() => {
    document.title = 'Page not found · fynd.money';
    console.warn(`[fynd] unmatched route: ${pathname}`);
  }, [pathname]);

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background text-foreground">
      <header className="mx-auto flex w-full max-w-6xl items-center px-5 py-4 sm:px-8">
        <Link to="/" aria-label="fynd.money home">
          <Wordmark />
        </Link>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="max-w-md text-center">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">404</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Page not found</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Nothing lives at <code className="font-mono text-foreground">{pathname}</code>. The link may be mistyped or out of date.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/"
              className="inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {user ? 'Back to your ledger' : 'Go to fynd.money'}
            </Link>
            {!user && (
              <Link
                to="/login"
                className="inline-flex h-10 items-center rounded-full border border-border px-5 text-sm font-medium transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
